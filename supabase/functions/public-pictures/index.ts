// public-pictures: gives people who open a view-only link short-lived links
// to the gift pictures that link is allowed to show.
//
// Install: Supabase dashboard > Edge Functions > Deploy a new function >
// Via Editor, name it public-pictures, paste this whole file, Deploy. Then in
// the function's settings turn OFF "Verify JWT with legacy secret" (visitors
// to a view-only link are not signed in).
//
// Safety:
//  * The database decides which pictures a link may show (public_pictures()
//    in supabase/updates/001-view-only-links.sql, covered by the privacy
//    tests). This helper only signs exactly those files.
//  * Picture links expire after an hour, and stop being handed out the moment
//    the view-only link is turned off.
//  * Visitors never see picture file names, only gift ids and the links.

const ALLOWED_ORIGINS = ['https://bigbossg13.github.io', 'http://localhost:8000'];
const BUCKET = 'gift-pictures';
const EXPIRES = 3600;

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

// The project's secret key, which Supabase gives every Edge Function. It never leaves this function.
function serviceKey(): string {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (legacy) return legacy;
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
    return keys.default || Object.values(keys)[0] as string || '';
  } catch { return ''; }
}

export async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers: cors(req)});
  if (req.method !== 'POST') return json(req, 405, {error: 'Use POST.'});

  let token = '';
  try { token = String((await req.json())?.token || ''); } catch { /* bad body */ }
  if (!/^[0-9a-f]{64}$/.test(token)) return json(req, 400, {error: 'That link isn\'t valid.'});

  const base = Deno.env.get('SUPABASE_URL'), key = serviceKey();
  if (!base || !key) return json(req, 500, {error: 'Pictures aren\'t set up.'});
  const headers = {apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json'};

  // 1. Ask the database which pictures this link may show.
  const r = await fetch(`${base}/rest/v1/rpc/public_pictures`, {method: 'POST', headers, body: JSON.stringify({p_token: token}), signal: AbortSignal.timeout(8000)});
  if (!r.ok) return json(req, 502, {error: 'Couldn\'t load pictures.'});
  const files = await r.json() as Record<string, unknown>;
  const byPath = new Map<string, string>();
  for (const [id, path] of Object.entries(files || {})) {
    if (typeof path === 'string' && /^[0-9a-f-]{36}$/.test(id) && /^[0-9a-f-]{36}\/[\w.-]{1,100}$/.test(path)) byPath.set(path, id);
  }
  if (!byPath.size) return json(req, 200, {urls: {}});

  // 2. Sign exactly those files.
  const s = await fetch(`${base}/storage/v1/object/sign/${BUCKET}`, {
    method: 'POST', headers, body: JSON.stringify({expiresIn: EXPIRES, paths: [...byPath.keys()]}), signal: AbortSignal.timeout(8000)
  });
  if (!s.ok) return json(req, 502, {error: 'Couldn\'t load pictures.'});
  const signed = await s.json() as {path?: string, signedURL?: string, error?: string}[];
  const urls: Record<string, string> = {};
  for (const x of signed || []) {
    const id = x.path && byPath.get(x.path);
    if (id && x.signedURL && !x.error) urls[id] = `${base}/storage/v1${x.signedURL.startsWith('/') ? '' : '/'}${x.signedURL}`;
  }
  return json(req, 200, {urls});
}

if (!Deno.env.get('PUBLIC_PICTURES_TEST')) Deno.serve(handler);
