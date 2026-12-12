// Tests for supabase/functions/fetch-product. Run: FETCH_PRODUCT_TEST=1 deno test --allow-env --allow-net tests/
import {checkUrl, decode, handler, isPrivateIp, looksBlocked, parsePrice, parseProduct} from '../supabase/functions/fetch-product/index.ts';

const eq = (a: unknown, b: unknown, msg: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg}: got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`); };
const refused = async (url: string) => { try { await checkUrl(url); } catch { return; } throw new Error(`should refuse ${url}`); };

Deno.test('reads a JSON-LD product (Shopify style)', () => {
  const html = `<html><head><title>Wool Runner | Allbirds</title>
  <script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Men&#39;s Wool Runners","image":["//cdn.shop.com/w.jpg"],
  "offers":[{"@type":"Offer","price":"110.00","priceCurrency":"USD"}]}</script></head></html>`;
  eq(parseProduct(html, 'https://www.allbirds.com/p'), {name: "Men's Wool Runners", price: 110, currency: 'USD', image: 'https://cdn.shop.com/w.jpg', site: 'allbirds.com'}, 'shopify');
});

Deno.test('reads @graph products and AggregateOffer lowPrice', () => {
  const html = `<script type="application/ld+json">{"@graph":[{"@type":"WebPage"},{"@type":["Product"],"name":"Cast Iron Pan",
  "image":{"@type":"ImageObject","url":"https://x.com/pan.png"},"offers":{"@type":"AggregateOffer","lowPrice":39.5,"priceCurrency":"usd"}}]}</script>`;
  const r = parseProduct(html, 'https://shop.example.com/pan');
  eq([r.name, r.price, r.currency, r.image], ['Cast Iron Pan', 39.5, 'USD', 'https://x.com/pan.png'], 'graph');
});

Deno.test('falls back to Open Graph tags and tidies the title', () => {
  const html = `<meta property="og:site_name" content="Target"><meta property="og:title" content="LEGO Castle Set &amp; Knights - Target">
  <meta content="http://img.example.com/lego.jpg" property="og:image"><meta property="product:price:amount" content="79.99">
  <meta property="product:price:currency" content="USD">`;
  eq(parseProduct(html, 'https://www.target.com/p/1'), {name: 'LEGO Castle Set & Knights', price: 79.99, currency: 'USD', image: 'https://img.example.com/lego.jpg', site: 'Target'}, 'og');
});

Deno.test('uses the page title when there is nothing else', () => {
  const r = parseProduct('<title>  Handmade Mug\n</title>', 'https://maker.example.org/mug');
  eq([r.name, r.price, r.image], ['Handmade Mug', null, ''], 'title only');
});

Deno.test('ignores broken JSON-LD', () => {
  const r = parseProduct('<script type="application/ld+json">{oops</script><meta property="og:title" content="Fine">', 'https://a.example.com/');
  eq(r.name, 'Fine', 'broken json');
});

Deno.test('parses prices in different formats', () => {
  eq([parsePrice('$1,299.99'), parsePrice('1.299,99 €'), parsePrice('19,99'), parsePrice('£25'), parsePrice(42), parsePrice('free'), parsePrice('0')],
     [1299.99, 1299.99, 19.99, 25, 42, null, null], 'prices');
});

Deno.test('decodes entities', () => eq(decode('Tom &amp; Jerry&#x27;s &quot;Cat&quot; &#8482;'), `Tom & Jerry's "Cat" ™`, 'entities'));

Deno.test('spots private network addresses', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1'])
    if (!isPrivateIp(ip)) throw new Error(`${ip} should be private`);
  for (const ip of ['8.8.8.8', '172.32.0.1', '151.101.1.69', '2606:4700::1111'])
    if (isPrivateIp(ip)) throw new Error(`${ip} should be public`);
});

Deno.test('refuses links that could reach private systems', async () => {
  for (const u of ['http://example.com/', 'https://127.0.0.1/', 'https://169.254.169.254/latest/meta-data/', 'https://[::1]/', 'https://localhost/',
    'https://printer.local/', 'https://db.internal/', 'https://intranet/', 'https://example.com:8443/', 'https://user:pw@example.com/',
    'file:///etc/passwd', 'javascript:alert(1)', 'https://0x7f000001/', 'not a url'])
    await refused(u);
});

Deno.test('only signed-in people can use it', async () => {
  Deno.env.set('SUPABASE_URL', 'https://project.invalid');
  const post = (h: Record<string, string>) => handler(new Request('https://f.test/', {method: 'POST', headers: {origin: 'https://bigbossg13.github.io', ...h}, body: '{"url":"https://example.com/"}'}));
  eq((await post({})).status, 401, 'no token');
  eq((await post({authorization: 'Bearer sb_publishable_abc'})).status, 401, 'publishable key is not a sign-in');
  eq((await post({authorization: 'Bearer a.b.c'})).status, 401, 'token the sign-in service rejects');
  const pre = await handler(new Request('https://f.test/', {method: 'OPTIONS', headers: {origin: 'https://evil.example'}}));
  eq([pre.status, pre.headers.get('access-control-allow-origin')], [204, 'https://bigbossg13.github.io'], 'other websites are not allowed to call it');
});

Deno.test('reads Amazon-style price boxes and pictures', () => {
  const html = `<title>Amazon.com: Sony WH-1000XM5 Headphones : Electronics</title>
  <div id="corePrice_feature_div"><span class="a-price apex-pricetopay-value"><span class="a-offscreen">$328.00</span></span></div>
  <img id="landingImage" data-old-hires="https://m.media-amazon.com/images/I/61.jpg" src="x">`;
  const r = parseProduct(html, 'https://www.amazon.com/dp/B09XS7JWHH');
  eq([r.name, r.price, r.currency, r.image], ['Sony WH-1000XM5 Headphones : Electronics', 328, 'USD', 'https://m.media-amazon.com/images/I/61.jpg'], 'amazon');
});

Deno.test('recognises robot-check pages', () => {
  eq(looksBlocked(parseProduct('<title>Amazon.com</title>', 'https://www.amazon.com/dp/1')), true, 'amazon robot page');
  eq(looksBlocked(parseProduct('<title>Robot Check</title>', 'https://www.amazon.com/dp/1')), true, 'robot check');
  eq(looksBlocked(parseProduct('<title>Robot or human?</title>', 'https://www.walmart.com/ip/1')), true, 'walmart');
  eq(looksBlocked(parseProduct('<title>Just a moment...</title>', 'https://shop.example.com/')), true, 'cloudflare');
  eq(looksBlocked(parseProduct('<title>Handmade Mug</title>', 'https://maker.example.org/mug')), false, 'real page');
});
