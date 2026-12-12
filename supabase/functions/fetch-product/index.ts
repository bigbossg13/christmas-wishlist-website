// fetch-product: reads a store's product page and returns the gift's name,
// price and picture, so the wishlist form can fill itself in from a link.
//
// Install: Supabase dashboard > Edge Functions > Deploy a new function >
// Via Editor, name it fetch-product, paste this whole file, Deploy. Then in the
// function's settings turn OFF "Verify JWT with legacy secret" (this file
// checks that the caller is signed in itself).
//
// Safety:
//  * Only signed-in users of this project can use it.
//  * Only public https web pages: no IP addresses, local or internal names,
//    or anything that resolves to a private network address, checked again
//    on every redirect.
//  * Time and size limits on everything it downloads. It returns only the
//    few fields it found, never the raw page.

const ALLOWED_ORIGINS = ['https://bigbossg13.github.io', 'http://localhost:8000'];
const PAGE_LIMIT = 3_000_000;   // bytes of HTML to read
const IMAGE_LIMIT = 6_000_000;  // bytes of picture to read
const TIMEOUT_MS = 9000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

class Refused extends Error {}

/* ---------------------------------------------------------------- address checks */
export function isPrivateIp(ip: string): boolean {
  ip = ip.toLowerCase().replace(/^\[|\]$/g, '');
  if (ip.includes(':')) {
    if (ip.startsWith('::ffff:')) return isPrivateIp(ip.slice(7));
    return ip === '::' || ip === '::1' || /^f[cd]/.test(ip) || /^fe[89ab]/.test(ip) || ip.startsWith('ff') || ip.startsWith('64:ff9b') || ip.startsWith('2001:db8');
  }
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some(n => !(n >= 0 && n <= 255))) return true;
  return p[0] === 0 || p[0] === 10 || p[0] === 127 || p[0] >= 224 ||
    (p[0] === 100 && p[1] >= 64 && p[1] <= 127) ||
    (p[0] === 169 && p[1] === 254) ||
    (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
    (p[0] === 192 && p[1] === 168) ||
    (p[0] === 192 && p[1] === 0 && p[2] === 0) ||
    (p[0] === 198 && (p[1] === 18 || p[1] === 19));
}

export async function checkUrl(raw: string): Promise<URL> {
  let u: URL;
  try { u = new URL(raw); } catch { throw new Refused("That doesn't look like a web address."); }
  if (u.protocol !== 'https:') throw new Refused('Only https:// links can be read.');
  if (u.username || u.password) throw new Refused('Links with a username or password are not allowed.');
  if (u.port && u.port !== '443') throw new Refused('Only normal web pages can be read.');
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (/^[\d.]+$/.test(h) || h.includes(':') || /^0x/i.test(h)) throw new Refused('Links to IP addresses are not allowed.');
  if (!h.includes('.') || /(^|\.)(localhost|local|internal|intranet|lan|home|corp|arpa)$/.test(h)) throw new Refused('Only public websites can be read.');
  if (typeof Deno !== 'undefined' && typeof Deno.resolveDns === 'function') {
    const ips: string[] = [];
    for (const t of ['A', 'AAAA'] as const) {
      try { ips.push(...await Deno.resolveDns(h, t)); } catch { /* no records of this type */ }
    }
    if (!ips.length) throw new Refused("Couldn't find that website.");
    if (ips.some(isPrivateIp)) throw new Refused('Only public websites can be read.');
  }
  return u;
}

// Fetch with manual redirects so every hop is checked, and a size limit.
export async function safeFetch(raw: string, accept: string, limit: number): Promise<{url: URL, type: string, bytes: Uint8Array}> {
  let url = await checkUrl(raw);
  for (let hop = 0; hop < 5; hop++) {
    const res = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {'user-agent': UA, accept, 'accept-language': 'en-US,en;q=0.9'}
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      await res.body?.cancel();
      url = await checkUrl(new URL(res.headers.get('location')!, url).href);
      continue;
    }
    if (!res.ok) { await res.body?.cancel(); throw new Refused(`The store answered with an error (${res.status}). Some stores block this.`); }
    const reader = res.body!.getReader();
    const parts: Uint8Array[] = []; let n = 0;
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      n += value.length;
      if (n > limit) { await reader.cancel(); break; }
      parts.push(value);
    }
    const bytes = new Uint8Array(Math.min(n, limit)); let o = 0;
    for (const p of parts) { bytes.set(p.subarray(0, bytes.length - o), o); o += p.length; if (o >= bytes.length) break; }
    return {url, type: res.headers.get('content-type') || '', bytes};
  }
  throw new Refused('That link redirects too many times.');
}

/* ---------------------------------------------------------------- page parsing */
const ENT: Record<string, string> = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', trade: '™', reg: '®', copy: '©', hellip: '…'};
export const decode = (s: string) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => safeChar(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => safeChar(+d))
  .replace(/&([a-z]+);/gi, (m, e) => ENT[e.toLowerCase()] ?? m);
const safeChar = (c: number) => { try { return String.fromCodePoint(c); } catch { return ''; } };
const clean = (s: unknown) => typeof s === 'string' ? decode(s).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim() : '';

function attrs(tag: string): Record<string, string> {
  const a: Record<string, string> = {};
  for (const m of tag.matchAll(/([a-zA-Z_:.-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g)) a[m[1].toLowerCase()] = m[3] ?? m[4] ?? m[5] ?? '';
  return a;
}

export function parsePrice(v: unknown): number | null {
  if (typeof v === 'number') return v > 0 && v < 1e6 ? Math.round(v * 100) / 100 : null;
  if (typeof v !== 'string') return null;
  let s = v.replace(/[^\d.,]/g, '');
  if (!s) return null;
  const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
  if (lc > -1 && ld > -1) s = lc > ld ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (lc > -1) s = /,\d{2}$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  const n = parseFloat(s);
  return n > 0 && n < 1e6 ? Math.round(n * 100) / 100 : null;
}

type Found = {name: string, price: number | null, currency: string, image: string, site: string};

function fromJsonLd(html: string): Partial<Found> {
  const out: Partial<Found> = {};
  const isProduct = (o: any) => { const t = o?.['@type']; return (Array.isArray(t) ? t : [t]).some((x: unknown) => typeof x === 'string' && /^(Product|ProductGroup|IndividualProduct|Book|Vehicle)$/i.test(x)); };
  const pickImage = (im: any): string => typeof im === 'string' ? im : Array.isArray(im) ? pickImage(im[0]) : (im?.url || im?.contentUrl || '');
  const pickOffer = (of: any): {price: number | null, currency: string} => {
    const list = Array.isArray(of) ? of : of ? [of] : [];
    for (const o of list) {
      const p = parsePrice(o?.price ?? o?.lowPrice ?? o?.priceSpecification?.price ?? (Array.isArray(o?.priceSpecification) ? o.priceSpecification[0]?.price : undefined));
      if (p !== null) return {price: p, currency: String(o?.priceCurrency || o?.priceSpecification?.priceCurrency || '')};
      if (o?.offers) { const r = pickOffer(o.offers); if (r.price !== null) return r; }
    }
    return {price: null, currency: ''};
  };
  const walk = (o: any, depth: number): boolean => {
    if (!o || typeof o !== 'object' || depth > 8) return false;
    if (Array.isArray(o)) return o.some(x => walk(x, depth + 1));
    if (isProduct(o)) {
      out.name = clean(o.name);
      out.image = pickImage(o.image);
      let off = pickOffer(o.offers);
      if (off.price === null && Array.isArray(o.hasVariant)) for (const v of o.hasVariant) { off = pickOffer(v?.offers); if (off.price !== null) break; }
      if (off.price !== null) { out.price = off.price; out.currency = off.currency; }
      return true;
    }
    return walk(o['@graph'], depth + 1) || walk(o.mainEntity, depth + 1) || walk(o.itemListElement, depth + 1);
  };
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { if (walk(JSON.parse(m[1].trim()), 0)) break; } catch { /* broken JSON on the page */ }
  }
  return out;
}

export function parseProduct(html: string, pageUrl: string): Found {
  const meta: Record<string, string> = {};
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    const k = (a.property || a.name || a.itemprop || '').toLowerCase();
    if (k && a.content !== undefined && !(k in meta)) meta[k] = a.content;
  }
  const ld = fromJsonLd(html);
  const title = clean(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '');
  const site = clean(meta['og:site_name']) || new URL(pageUrl).hostname.replace(/^www\./, '');

  let name = ld.name || clean(meta['og:title']) || clean(meta['twitter:title']) || clean(meta['name']) || title;
  // Tidy "Product | Store" style titles.
  name = name.replace(/^amazon\.[a-z.]+\s*:\s*/i, '');
  for (const sep of [' | ', ' - ', ' – ', ' — ', ' : ']) {
    const i = name.lastIndexOf(sep);
    if (i > 0) {
      const tail = name.slice(i + sep.length).toLowerCase();
      if (tail === site.toLowerCase() || site.toLowerCase().includes(tail) || tail.includes(site.toLowerCase().split('.')[0])) name = name.slice(0, i);
    }
  }
  name = name.slice(0, 140).trim();

  let price = ld.price ?? null, currency = ld.currency || '';
  if (price === null) {
    for (const k of ['product:price:amount', 'og:price:amount', 'price', 'twitter:data1']) {
      const p = parsePrice(meta[k]);
      if (p !== null) { price = p; currency = meta['product:price:currency'] || meta['og:price:currency'] || meta['pricecurrency'] || ''; break; }
    }
  }
  if (price === null) {
    const m = html.match(/itemprop=["']price["'][^>]*content=["']([^"']+)["']/i) || html.match(/content=["']([^"']+)["'][^>]*itemprop=["']price["']/i);
    if (m) price = parsePrice(m[1]);
  }
  if (price === null) {
    // Amazon-style pages: the price shown to buyers, inside the main price box.
    const m = html.match(/apex-pricetopay-value[\s\S]{0,300}?class="a-offscreen">\s*([^<]*\d[^<]*)</i)
      || html.match(/(?:priceToPay|corePrice)[\s\S]{0,1500}?class="a-offscreen">\s*([^<]*\d[^<]*)</)
      || html.match(/"priceAmount":\s*"?(\d+(?:\.\d+)?)/);
    if (m) { price = parsePrice(m[1]); if (price !== null && !currency && /\$|priceAmount/.test(m[0])) currency = 'USD'; }
  }

  let image = ld.image || meta['og:image:secure_url'] || meta['og:image'] || meta['twitter:image'] || meta['twitter:image:src'] || meta['image']
    || html.match(/data-old-hires="(https:[^"]+)"/)?.[1] || html.match(/"hiRes":"(https:[^"]+)"/)?.[1]
    || attrs(html.match(/<link\b[^>]*rel=["']image_src["'][^>]*>/i)?.[0] || '').href || '';
  if (image) { try { image = new URL(decode(image), pageUrl).href.replace(/^http:/, 'https:'); } catch { image = ''; } }
  return {name, price, currency: currency.toUpperCase().slice(0, 3), image, site};
}

// Robot checks and "access denied" pages: better to say so than fill in junk.
export const looksBlocked = (f: Found) => f.price === null && (!f.name
  || /robot check|robot or human|verify you are (a )?human|captcha|access denied|just a moment|attention required|are you a human|page not found|^sorry\b|^amazon(\.[a-z.]+)?$/i.test(f.name)
  || f.name.toLowerCase() === f.site.toLowerCase());

function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

/* ---------------------------------------------------------------- the endpoint */
function cors(req: Request): Record<string, string> {
  const o = req.headers.get('origin') || '';
  return {
    'access-control-allow-origin': ALLOWED_ORIGINS.includes(o) ? o : ALLOWED_ORIGINS[0],
    'access-control-allow-headers': 'authorization, apikey, x-client-info, content-type',
    'access-control-allow-methods': 'POST, OPTIONS',
    'vary': 'origin'
  };
}
const json = (req: Request, status: number, body: unknown) =>
  new Response(JSON.stringify(body), {status, headers: {...cors(req), 'content-type': 'application/json', 'cache-control': 'no-store'}});

export async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers: cors(req)});
  if (req.method !== 'POST') return json(req, 405, {error: 'Use POST.'});

  // Signed-in users only: ask this project's sign-in service who is calling.
  const base = Deno.env.get('SUPABASE_URL');
  const apikey = req.headers.get('apikey') || Deno.env.get('SUPABASE_ANON_KEY') || '';
  const auth = req.headers.get('authorization') || '';
  if (!base || !/^Bearer\s+\S+\.\S+\.\S+$/.test(auth)) return json(req, 401, {error: 'Please sign in.'});
  const who = await fetch(`${base}/auth/v1/user`, {headers: {authorization: auth, apikey}, signal: AbortSignal.timeout(TIMEOUT_MS)}).catch(() => null);
  if (!who?.ok) return json(req, 401, {error: 'Please sign in.'});

  let url = '';
  try { url = String((await req.json())?.url || '').trim().slice(0, 2000); } catch { /* bad body */ }
  if (!url) return json(req, 400, {error: 'Send a link.'});

  try {
    const page = await safeFetch(url, 'text/html,application/xhtml+xml', PAGE_LIMIT);
    if (!/html|xml/i.test(page.type)) throw new Refused("That link isn't a web page.");
    const charset = page.type.match(/charset=([\w-]+)/i)?.[1] || 'utf-8';
    let html: string;
    try { html = new TextDecoder(charset).decode(page.bytes); } catch { html = new TextDecoder().decode(page.bytes); }
    const found = parseProduct(html, page.url.href);
    if (looksBlocked(found)) throw new Refused('That store blocked the lookup. Fill in the details yourself.');

    let image: string | null = null;
    if (found.image) {
      try {
        const pic = await safeFetch(found.image, 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8', IMAGE_LIMIT);
        const type = pic.type.split(';')[0].trim().toLowerCase();
        if (/^image\/(jpeg|png|webp|gif|avif)$/.test(type) && pic.bytes.length < IMAGE_LIMIT) image = `data:${type};base64,${toBase64(pic.bytes)}`;
      } catch { /* page details are still useful without the picture */ }
    }
    return json(req, 200, {name: found.name, price: found.price, currency: found.currency, site: found.site, image});
  } catch (e) {
    const msg = e instanceof Refused ? e.message
      : (e as Error)?.name === 'TimeoutError' ? 'That store took too long to answer.'
      : "Couldn't read that page. Some stores block this.";
    return json(req, 422, {error: msg});
  }
}

if (!Deno.env.get('FETCH_PRODUCT_TEST')) Deno.serve(handler);
