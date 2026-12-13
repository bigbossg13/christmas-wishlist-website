// Tests for supabase/functions/public-pictures. Run: PUBLIC_PICTURES_TEST=1 deno test --allow-env tests/public-pictures.test.ts
import {handler} from '../supabase/functions/public-pictures/index.ts';

const eq = (a: unknown, b: unknown, msg: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg}: got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`); };
const TOKEN = 'ab'.repeat(32);
const ID1 = '11111111-0000-0000-0000-000000000001', ID2 = '11111111-0000-0000-0000-000000000002';
const OWNER = 'a0000000-0000-0000-0000-000000000001';

Deno.env.set('SUPABASE_URL', 'https://proj.supabase.co');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'service-key');

// Fake Supabase: records every request the helper makes.
function fakeSupabase(pictures: Record<string, string>) {
  const calls: {url: string, body: any}[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input), body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({url, body});
    if (url.endsWith('/rest/v1/rpc/public_pictures')) return new Response(JSON.stringify(body.p_token === TOKEN ? pictures : {}));
    if (url.endsWith('/storage/v1/object/sign/gift-pictures'))
      return new Response(JSON.stringify(body.paths.map((p: string) => ({path: p, signedURL: `/object/sign/gift-pictures/${p}?token=t`, error: null}))));
    return new Response('unexpected', {status: 500});
  }) as typeof fetch;
  return calls;
}
const call = (body: unknown, origin = 'https://bigbossg13.github.io') =>
  handler(new Request('https://f.test/', {method: 'POST', headers: {origin}, body: JSON.stringify(body)}));

Deno.test('signs exactly the pictures the database allows, keyed by gift id', async () => {
  const calls = fakeSupabase({[ID1]: `${OWNER}/x.jpg`, [ID2]: `${OWNER}/y.jpg`});
  const res = await call({token: TOKEN});
  eq(res.status, 200, 'status');
  const {urls} = await res.json();
  eq(Object.keys(urls).sort(), [ID1, ID2], 'gift ids');
  eq(urls[ID1], `https://proj.supabase.co/storage/v1/object/sign/gift-pictures/${OWNER}/x.jpg?token=t`, 'full link');
  eq(calls[1].body, {expiresIn: 3600, paths: [`${OWNER}/x.jpg`, `${OWNER}/y.jpg`]}, 'only allowed files signed, for an hour');
});

Deno.test('a wrong or malformed link signs nothing', async () => {
  for (const token of ['', 'abc', 'AB'.repeat(32), 'ab'.repeat(31) + 'zz', TOKEN + '0']) {
    const calls = fakeSupabase({[ID1]: `${OWNER}/x.jpg`});
    eq((await call({token})).status, 400, `rejects ${token || 'empty'}`);
    eq(calls.length, 0, 'never touches the database for a malformed code');
  }
  const calls = fakeSupabase({[ID1]: `${OWNER}/x.jpg`});
  eq(await (await call({token: 'cd'.repeat(32)})).json(), {urls: {}}, 'unknown code gets no pictures');
  eq(calls.some(c => c.url.includes('/sign/')), false, 'nothing signed for an unknown code');
});

Deno.test('ignores odd file names even if the database returned them', async () => {
  const calls = fakeSupabase({[ID1]: '../../other-bucket/secret.jpg', 'not-an-id': `${OWNER}/x.jpg`, [ID2]: `${OWNER}/ok.jpg`});
  const {urls} = await (await call({token: TOKEN})).json();
  eq(Object.keys(urls), [ID2], 'only well-formed entries');
  eq(calls[1].body.paths, [`${OWNER}/ok.jpg`], 'only well-formed paths signed');
});

Deno.test('responses never contain picture file names or the secret key', async () => {
  fakeSupabase({[ID1]: `${OWNER}/x.jpg`});
  const text = await (await call({token: TOKEN})).text();
  eq(text.includes('service-key'), false, 'no key');
  eq(/"[^"]*\.jpg"\s*:/.test(text), false, 'file names are not used as keys');
});

Deno.test('only answers browsers on the wishlist site', async () => {
  const pre = await handler(new Request('https://f.test/', {method: 'OPTIONS', headers: {origin: 'https://evil.example'}}));
  eq(pre.headers.get('access-control-allow-origin'), 'https://bigbossg13.github.io', 'other sites are not allowed');
  eq((await handler(new Request('https://f.test/'))).status, 405, 'GET refused');
});
