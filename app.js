// Christmas wishlist — runs entirely in the browser. All data lives in your
// Supabase project, and the privacy rules in supabase/schema.sql decide who
// can read what, so nothing here has to be trusted to keep secrets.
(() => {
'use strict';

/* ------------------------------------------------------------------ basics */
const $ = s => document.querySelector(s);
const app = $('#app');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const CATS = ['Tech','Clothing & shoes','Books','Games','Toys','Home','Kitchen','Beauty','Sports & outdoors','Music','Experiences','Gift cards','Other'];
const BR = [
  {k:'a', l:'Under $25', lo:0, hi:25},
  {k:'b', l:'$25 to $50', lo:25, hi:50},
  {k:'c', l:'$50 to $100', lo:50, hi:100},
  {k:'d', l:'$100 to $250', lo:100, hi:250},
  {k:'e', l:'$250 and up', lo:250, hi:Infinity}
];
const PRI = {1:'Must have', 2:'Would love', 3:'Nice to have'};
const NOW = new Date().getFullYear();
const BUCKET = 'gift-pictures';
const num = v => (v === null || v === undefined || v === '') ? 0 : +v;
const bracket = p => BR.find(b => p >= b.lo && p < b.hi) || BR[0];
const money = n => '$' + num(n).toLocaleString('en-US', {minimumFractionDigits: num(n) % 1 ? 2 : 0, maximumFractionDigits: 2});
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const safeUrl = u => typeof u === 'string' && /^https:\/\/[^\s<>"']+$/i.test(u) ? u : '';
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return 'Open link'; } };
const uuid = () => crypto.randomUUID ? crypto.randomUUID() : ([1e7]+-1e3+-4e3+-8e3+-1e11).replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
const GIFT = `<svg viewBox="0 0 100 100" aria-hidden="true"><ellipse cx="50" cy="93" rx="38" ry="5" fill="#0000001a"/><rect x="14" y="42" width="72" height="50" rx="4" fill="#b3122e"/><rect x="14" y="42" width="72" height="9" fill="#8d0d23"/><rect x="10" y="30" width="80" height="16" rx="4" fill="#d01f3c"/><rect x="10" y="30" width="80" height="5" rx="3" fill="#e8475f"/><rect x="44" y="30" width="12" height="62" fill="#ebbd4e"/><rect x="44" y="30" width="4" height="62" fill="#f6d989"/><path d="M50 30C38 12 22 14 26 24c3 7 16 7 24 6zM50 30c12-18 28-16 24-6-3 7-16 7-24 6z" fill="#ebbd4e"/><circle cx="50" cy="29" r="5" fill="#c99a2b"/></svg>`;
const GARLAND = (() => {
  const cols = ['#ebbd4e','#ffffff','#0f4d34','#ebbd4e','#f0e2c4','#2f7a58'];
  let s = '<path d="' + Array.from({length:7}, (_, i) => `${i ? '' : 'M0 6 '}Q${i*200+100} 46 ${i*200+200} 6`).join(' ') + '" fill="none" stroke="#ffffff55" stroke-width="2"/>';
  for (let i = 0; i < 6; i++) for (const t of [0.3, 0.7]) {
    const x = i*200 + t*200, y = 6 + 80*t*(1-t), r = t < .5 ? 9 : 7, c = cols[(i*2 + (t > .5)) % cols.length];
    s += `<line x1="${x}" y1="${y}" x2="${x}" y2="${y+10}" stroke="#ffffff66"/><rect x="${x-3}" y="${y+8}" width="6" height="5" rx="1" fill="#c9a24a"/><circle cx="${x}" cy="${y+13+r}" r="${r}" fill="${c}"/><circle cx="${x-r*.35}" cy="${y+13+r*.6}" r="${r*.28}" fill="#ffffffaa"/>`;
  }
  return `<svg class="garland" viewBox="0 0 1200 70" preserveAspectRatio="xMidYMin slice" aria-hidden="true">${s}</svg>`;
})();

/* ------------------------------------------------------------------ toast */
let tTimer, undoFn = null;
function toast(msg, undo) {
  $('#tmsg').textContent = msg; undoFn = undo || null;
  $('#tundo').style.display = undo ? '' : 'none';
  $('#toast').classList.add('on'); clearTimeout(tTimer);
  tTimer = setTimeout(() => { $('#toast').classList.remove('on'); undoFn = null; }, undo ? 7000 : 4500);
}
$('#tundo').onclick = () => { const f = undoFn; undoFn = null; $('#toast').classList.remove('on'); if (f) f(); };
document.addEventListener('click', e => { const b = e.target.closest('[data-close]'); if (b) b.closest('dialog').close(); });

/* ------------------------------------------------------------------ config checks */
const C = {...(window.WISHLIST_CONFIG || {})};
// Accept the URL however it was copied, e.g. with a trailing /rest/v1/.
if (C.supabaseUrl) C.supabaseUrl = String(C.supabaseUrl).trim().replace(/\/(rest|auth)\/v1\/?$/, '').replace(/\/+$/, '');
function keyProblem(k) {
  if (!k || !C.supabaseUrl) return 'missing';
  if (/^sb_secret_/.test(k)) return 'secret';
  try {
    const p = JSON.parse(atob(k.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (p.role === 'service_role') return 'secret';
  } catch (e) { /* publishable keys aren't JWTs; that's fine */ }
  return '';
}
const problem = keyProblem(C.supabaseAnonKey);
if (problem || !window.supabase) {
  app.innerHTML = `<div class="setup">${
    problem === 'secret'
      ? `<h1>Stop: wrong key in config.js</h1><p>The key in <code>config.js</code> is your Supabase <b>secret / service_role</b> key. That key ignores every privacy rule and must never be put in a website. Replace it with the <b>publishable</b> (or <b>anon public</b>) key, and since this one may already be public, create a new secret key in Supabase (Project settings &gt; API keys) and delete the old one.</p>`
      : problem === 'missing'
        ? `<h1>Almost there</h1><p>Open <code>config.js</code> and fill in your Supabase project URL and publishable key. The README walks through it step by step.</p>`
        : `<h1>Couldn't load</h1><p>The sign-in library didn't load. Check your internet connection and refresh the page.</p>`
  }</div>`;
  return;
}
const sb = window.supabase.createClient(C.supabaseUrl, C.supabaseAnonKey, {auth: {persistSession: true, autoRefreshToken: true, detectSessionInUrl: true}});
const ok = ({data, error}) => { if (error) throw error; return data; };
function oops(e, msg) { console.error(e); toast(msg || 'Something went wrong. Please try again.'); }

/* ------------------------------------------------------------------ state */
const S = {
  session: null, me: null, recovery: false, authMode: 'in', authMsg: '',
  route: 'mine', friendName: '',
  my: {items: [], years: new Set()},
  inc: [], out: [], gOut: [], gIn: [], people: new Map(),
  fr: {profile: null, years: [], items: [], claims: new Map()},
  year: NOW, fyear: null,
  group: 'price', cat: 'all', br: 'all', q: '', sort: 'price-asc', hideGot: false,
  urls: new Map(), loaded: false
};
try { const u = JSON.parse(localStorage.getItem('wl-ui') || '{}'); for (const k of ['year','group','sort']) if (k in u) S[k] = u[k]; } catch (e) {}
const saveUi = () => { try { localStorage.setItem('wl-ui', JSON.stringify({year:S.year, group:S.group, sort:S.sort})); } catch (e) {} };
const uid = () => S.session?.user?.id;
const nameOf = p => p ? (p.display_name || p.username) : 'Someone';

/* ------------------------------------------------------------------ data */
async function loadMine() {
  const [items, lists] = await Promise.all([
    sb.from('items').select('*').eq('owner', uid()).order('created_at'),
    sb.from('lists').select('year').eq('owner', uid())
  ]);
  S.my.items = ok(items);
  S.my.years = new Set(ok(lists).map(l => l.year));
}
async function loadSocial() {
  const me = uid();
  const [inc, out, gOut, gIn] = await Promise.all([
    sb.from('access_requests').select('*').eq('owner', me).order('created_at'),
    sb.from('access_requests').select('*').eq('requester', me).order('created_at'),
    sb.from('grants').select('*').eq('owner', me),
    sb.from('grants').select('*').eq('viewer', me)
  ]);
  S.inc = ok(inc); S.out = ok(out); S.gOut = ok(gOut); S.gIn = ok(gIn);
  // View-only link (needs supabase/updates/001-view-only-links.sql).
  const link = await sb.from('share_links').select('token, years').eq('owner', me).maybeSingle();
  S.linkReady = !link.error; S.link = link.error ? null : link.data;
  const ids = [...new Set([...S.inc.map(r => r.requester), ...S.out.map(r => r.owner)])];
  S.people = new Map();
  if (ids.length) ok(await sb.from('profiles').select('id, username, display_name').in('id', ids)).forEach(p => S.people.set(p.id, p));
}
async function loadFriend() {
  const p = [...S.people.values()].find(p => p.username === S.friendName);
  const years = p ? [...new Set(S.gIn.filter(g => g.owner === p.id).map(g => g.year))].sort((a, b) => b - a) : [];
  S.fr = {profile: p || null, years, items: [], claims: new Map()};
  if (!p || !years.length) return;
  if (!years.includes(S.fyear)) S.fyear = years.includes(NOW) ? NOW : years[0];
  S.fr.items = ok(await sb.from('items').select('*').eq('owner', p.id).order('created_at'));
  const ids = S.fr.items.map(i => i.id);
  if (ids.length) ok(await sb.from('claims').select('item_id, claimer').in('item_id', ids)).forEach(c => S.fr.claims.set(c.item_id, c.claimer));
}
async function signUrls(items) {
  const soon = Date.now() + 5 * 60e3;
  const paths = [...new Set(items.map(i => i.img_path).filter(p => p && !(S.urls.get(p)?.exp > soon)))];
  if (!paths.length) return;
  const {data, error} = await sb.storage.from(BUCKET).createSignedUrls(paths, 3600);
  if (error) return console.error(error);
  for (const d of data || []) if (d.signedUrl && !d.error) S.urls.set(d.path, {url: d.signedUrl, exp: Date.now() + 3500e3});
}
const imgUrl = path => (path && S.urls.get(path)?.url) || '';

async function refresh() {
  try {
    if (S.route === 'mine') { await Promise.all([loadMine(), loadSocial()]); await signUrls(S.my.items); }
    else if (S.route === 'friend') { await loadSocial(); await loadFriend(); await signUrls(S.fr.items); }
    else await Promise.all([loadMine(), loadSocial()]);
    S.loaded = true;
  } catch (e) { oops(e, "Couldn't load your wishlist. Check your connection and refresh."); }
  render();
}

/* ------------------------------------------------------------------ routing + auth */
// Invite links look like  …/#/ask/<username>. Remember one across sign-up
// (the confirmation email brings people back without the #part).
const INVITE_KEY = 'wl-invite';
function rememberInvite() {
  const m = location.hash.match(/^#\/?ask\/([a-z0-9_]{3,20})$/i);
  if (m) try { localStorage.setItem(INVITE_KEY, m[1].toLowerCase()); } catch (e) {}
}
const pendingInvite = () => { try { return localStorage.getItem(INVITE_KEY) || ''; } catch (e) { return ''; } };
const forgetInvite = () => { try { localStorage.removeItem(INVITE_KEY); } catch (e) {} };
const inviteLink = () => location.origin + location.pathname + '#/ask/' + S.me.username;
rememberInvite();
if (pendingInvite()) S.authMode = 'up';

function readRoute() {
  const h = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
  if (h === 'people' || h.startsWith('ask/')) { S.route = 'people'; }
  else if (h.startsWith('u/')) { S.route = 'friend'; S.friendName = h.slice(2).toLowerCase(); }
  else S.route = 'mine';
}
window.addEventListener('hashchange', () => {
  const view = location.hash.match(VIEW_RE);
  if (view) { window.scrollTo(0, 0); return showPublic(view[1]); }
  if (S.route === 'public') { S.route = 'mine'; return boot(); }
  rememberInvite(); if (!S.me) { if (!S.session) renderAuth(); return; } readRoute(); S.cat = 'all'; S.br = 'all'; S.q = ''; S.hideGot = false; S.loaded = false; render(); refresh(); window.scrollTo(0, 0); });
let lastFocus = Date.now();
window.addEventListener('focus', () => { if (S.me && S.route !== 'public' && Date.now() - lastFocus > 30e3 && !document.querySelector('dialog[open]')) { lastFocus = Date.now(); refresh(); } });

sb.auth.onAuthStateChange((event, session) => {
  if (event === 'PASSWORD_RECOVERY') S.recovery = true;
  const changed = session?.user?.id !== S.session?.user?.id;
  S.session = session;
  // Never await Supabase calls inside this callback; hand off instead.
  if (event === 'INITIAL_SESSION' || changed || event === 'PASSWORD_RECOVERY') setTimeout(boot, 0);
});

const VIEW_RE = /^#\/?view\/([0-9a-f]{64})$/;
const viewLink = token => location.origin + location.pathname + '#/view/' + token;

// Someone opened a view-only link: no sign-in needed.
async function showPublic(token) {
  S.route = 'public'; S.loaded = false; S.pub = null; S.pubUrls = {}; S.cat = 'all'; S.br = 'all'; S.q = ''; S.hideGot = false;
  render();
  const {data, error} = await sb.rpc('public_list', {p_token: token});
  if (S.route !== 'public') return;
  if (!error && data) {
    S.pub = {owner: String(data.owner || 'Someone'), years: (data.years || []).map(Number).sort((a, b) => b - a), items: data.items || []};
    S.fyear = S.pub.years.includes(NOW) ? NOW : S.pub.years[0];
  }
  S.loaded = true; render();
  if (S.pub && S.pub.items.some(i => i.has_picture)) {
    const r = await sb.functions.invoke('public-pictures', {body: {token}}).catch(() => ({}));
    if (S.route === 'public' && r && r.data && r.data.urls) { S.pubUrls = r.data.urls; render(); }
  }
}

async function boot() {
  const view = location.hash.match(VIEW_RE);
  if (view) return showPublic(view[1]);
  if (!S.session || S.recovery) { S.me = null; return renderAuth(); }
  try {
    S.me = ok(await sb.from('profiles').select('*').eq('id', uid()).maybeSingle());
  } catch (e) { S.me = null; oops(e, "Couldn't load your account."); }
  if (!S.me) return renderUsername();
  const inv = pendingInvite();
  if (inv && !/^#\/?ask\//.test(location.hash)) { location.hash = '#/ask/' + inv; return; }
  readRoute(); S.loaded = false; render(); refresh();
}

/* ------------------------------------------------------------------ auth screens */
const privacyPoints = `<ul class="points">
  <li>Your lists are private. Nobody can see them until you approve them.</li>
  <li>You choose which years each person can see, and can take access away any time.</li>
  <li>People find you only by your exact username. Your email is never shown to anyone.</li>
  <li>Friends can mark a gift "I'm getting this" without you ever seeing it.</li>
</ul>`;
function renderAuth() {
  const m = S.recovery ? 'recover' : S.authMode;
  const form = {
    in: `<h2>Welcome back</h2>
      <label>Email<input id="aEmail" type="email" autocomplete="email" required></label>
      <label>Password<input id="aPass" type="password" autocomplete="current-password" required></label>
      <button class="add" id="aGo">Sign in</button>
      <button type="button" class="link2" data-mode="forgot">Forgot your password?</button>`,
    up: `<h2>Create your account</h2>
      <label>Email <small>Only used to sign in. Never shown to anyone.</small><input id="aEmail" type="email" autocomplete="email" required></label>
      <label>Password <small>At least 8 characters</small><input id="aPass" type="password" autocomplete="new-password" minlength="8" required></label>
      <button class="add" id="aGo">Create account</button>`,
    forgot: `<h2>Reset your password</h2>
      <label>Email<input id="aEmail" type="email" autocomplete="email" required></label>
      <button class="add" id="aGo">Email me a reset link</button>
      <button type="button" class="link2" data-mode="in">Back to sign in</button>`,
    recover: `<h2>Choose a new password</h2>
      <label>New password <small>At least 8 characters</small><input id="aPass" type="password" autocomplete="new-password" minlength="8" required></label>
      <button class="add" id="aGo">Save new password</button>`
  }[m];
  app.innerHTML = `<header class="band auth">${GARLAND}<div class="wrap">
    <div><h1>Christmas wishlist</h1><p class="lede">A list for every Christmas, sorted by price and by kind of gift, with pictures and links. Shared only with the people you say yes to.</p>${privacyPoints}</div>
    <form class="box" id="authForm" novalidate>
      ${pendingInvite() && m !== 'recover' ? `<p class="invite"><b>@${esc(pendingInvite())}</b> invited you to see their Christmas wishlist. Create an account (or sign in), and you'll be able to ask with one tap.</p>` : ''}
      ${m === 'in' || m === 'up' ? `<div class="tabs"><button type="button" data-mode="in" aria-pressed="${m === 'in'}">Sign in</button><button type="button" data-mode="up" aria-pressed="${m === 'up'}">Create account</button></div>` : ''}
      ${form}
      <p class="${S.authMsg.startsWith('!') ? 'err' : 'ok'}" id="aMsg">${esc(S.authMsg.replace(/^!/, ''))}</p>
    </form></div></header>`;
  app.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { S.authMode = b.dataset.mode; S.authMsg = ''; renderAuth(); });
  $('#authForm').onsubmit = async e => {
    e.preventDefault();
    const email = $('#aEmail')?.value.trim(), pass = $('#aPass')?.value || '';
    const msg = (t, bad) => { $('#aMsg').className = bad ? 'err' : 'ok'; $('#aMsg').textContent = t; };
    if ($('#aEmail') && !/^\S+@\S+\.\S+$/.test(email)) return msg('Enter your email address.', 1);
    if ((m === 'up' || m === 'recover') && pass.length < 8) return msg('Use at least 8 characters for your password.', 1);
    if (m === 'in' && !pass) return msg('Enter your password.', 1);
    const btn = $('#aGo'); btn.disabled = true;
    const here = location.origin + location.pathname;
    try {
      if (m === 'in') ok(await sb.auth.signInWithPassword({email, password: pass}));
      else if (m === 'up') {
        const d = ok(await sb.auth.signUp({email, password: pass, options: {emailRedirectTo: here}}));
        if (!d.session) { S.authMode = 'in'; S.authMsg = 'Check your email and click the link to confirm your account, then sign in.'; renderAuth(); }
      } else if (m === 'forgot') {
        ok(await sb.auth.resetPasswordForEmail(email, {redirectTo: here}));
        msg('If that email has an account, a reset link is on its way.');
      } else {
        ok(await sb.auth.updateUser({password: pass}));
        S.recovery = false; history.replaceState(null, '', here); toast('Password changed'); boot();
      }
    } catch (er) {
      // Same message for unknown email and wrong password, so nobody can test which emails have accounts.
      msg(m === 'in' ? 'That email and password don\'t match an account (or the email isn\'t confirmed yet).' : (er.message || 'Something went wrong.'), 1);
    }
    btn.disabled = false;
  };
}

function renderUsername() {
  app.innerHTML = `<header class="band auth">${GARLAND}<div class="wrap">
    <div><h1>Pick a username</h1><p class="lede">This is how friends and family find you to ask to see your list. It's the only thing they'll see about you, along with the name you choose below.</p></div>
    <form class="box" id="unForm" novalidate>
      <label>Username <small>3 to 20 lowercase letters, numbers or _</small><input id="unName" autocomplete="username" maxlength="20" pattern="[a-z0-9_]{3,20}" required></label>
      <label>Your name <small>Optional, like "Grandma Jo"</small><input id="unDisp" maxlength="40" autocomplete="nickname"></label>
      <button class="add" id="unGo">Continue</button>
      <button type="button" class="link2" id="unOut">Sign out</button>
      <p class="err" id="unMsg"></p>
    </form></div></header>`;
  $('#unName').oninput = e => { e.target.value = e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''); };
  $('#unOut').onclick = () => sb.auth.signOut();
  $('#unForm').onsubmit = async e => {
    e.preventDefault();
    const username = $('#unName').value.trim(), display_name = $('#unDisp').value.trim();
    if (!/^[a-z0-9_]{3,20}$/.test(username)) return $('#unMsg').textContent = 'Use 3 to 20 lowercase letters, numbers or _.';
    $('#unGo').disabled = true;
    const {error} = await sb.from('profiles').insert({id: uid(), username, display_name});
    $('#unGo').disabled = false;
    if (error) return $('#unMsg').textContent = error.code === '23505' ? 'That username is taken. Try another.' : 'Couldn\'t save that. Please try again.';
    boot();
  };
}

/* ------------------------------------------------------------------ main render */
function render() {
  if (S.route === 'public') {
    app.innerHTML = listView(`<nav aria-label="Main"><a href="#/" class="me">Make your own wishlist</a></nav>`);
    return wire();
  }
  if (!S.me) return;
  const pending = S.inc.filter(r => r.status === 'pending').length;
  const nav = `<nav aria-label="Main">
    <a href="#/" ${S.route === 'mine' ? 'aria-current="page"' : ''}>My wishlist</a>
    <a href="#/people" ${S.route === 'people' ? 'aria-current="page"' : ''}>Friends &amp; family${pending ? `<span class="badge" aria-label="${pending} new requests">${pending}</span>` : ''}</a>
    <button type="button" class="me" id="acct">@${esc(S.me.username)}</button>
  </nav>`;
  if (S.route === 'people') app.innerHTML = peopleView(nav);
  else app.innerHTML = listView(nav);
  wire();
}

function ownYears() {
  const ys = new Set([NOW, ...S.my.years, ...S.my.items.map(i => i.year)]);
  return [...ys].sort((a, b) => b - a);
}

function listView(nav) {
  const mine = S.route === 'mine', pub = S.route === 'public';
  const fr = S.fr;
  if (!S.loaded) return `<header class="band">${GARLAND}<div class="wrap">${nav}<h1>${mine ? 'Christmas wishlist' : 'Loading…'}</h1></div></header><div class="loading">Unwrapping…</div>`;
  if (pub && !S.pub) {
    return `<header class="band">${GARLAND}<div class="wrap">${nav}<h1>This link isn't working</h1><p class="lede">It may have been turned off or replaced. Ask the person who sent it for a new one.</p></div></header>
      <main class="band"><div class="wrap empty">${GIFT}</div></main>`;
  }
  const owner = pub ? S.pub.owner : nameOf(fr.profile);
  if (!mine && !pub && (!fr.profile || !fr.years.length)) {
    return `<header class="band">${GARLAND}<div class="wrap">${nav}<h1>Wishlist not shared with you</h1><p class="lede">Either this person hasn't approved you yet, or they haven't picked any years for you to see.</p></div></header>
      <main class="band"><div class="wrap empty">${GIFT}<a class="btn2" href="#/people" style="display:inline-flex;align-items:center;text-decoration:none">Go to Friends &amp; family</a></div></main>`;
  }
  const years = mine ? ownYears() : pub ? S.pub.years : fr.years;
  if (mine && !years.includes(+S.year)) S.year = NOW;
  const year = mine ? +S.year : S.fyear;
  const all = (mine ? S.my.items : pub ? S.pub.items : fr.items).filter(i => i.year === year);
  const total = all.reduce((a, i) => a + num(i.price), 0);
  const claimedByMe = mine || pub ? [] : all.filter(i => fr.claims.get(i.id) === uid());

  let subs;
  if (!all.length) subs = `<span>Nothing on the ${year} list yet</span>`;
  else if (mine) {
    const got = all.filter(i => i.got).length, left = all.filter(i => !i.got).reduce((a, i) => a + num(i.price), 0);
    subs = `<span><b>${all.length}</b> ${all.length === 1 ? 'gift' : 'gifts'} on the ${year} list</span><span><b>${got}</b> received</span><span><b>${esc(money(left))}</b> still to get</span>`;
  } else if (pub) {
    subs = `<span><b>${all.length}</b> ${all.length === 1 ? 'gift' : 'gifts'} on the ${year} list</span>`;
  } else {
    const spend = claimedByMe.reduce((a, i) => a + num(i.price), 0);
    subs = `<span><b>${all.length}</b> ${all.length === 1 ? 'gift' : 'gifts'} on the ${year} list</span><span>You're getting <b>${claimedByMe.length}</b>${claimedByMe.length ? ` (${esc(money(spend))})` : ''}</span>`;
  }
  const counts = BR.map(b => { const its = all.filter(i => bracket(num(i.price)) === b); return {b, n: its.length, sum: its.reduce((a, i) => a + num(i.price), 0)}; });
  const maxN = Math.max(1, ...counts.map(c => c.n));
  const bars = counts.map(c => `<button type="button" class="bar" data-br="${c.b.k}" aria-pressed="${S.br === c.b.k}"><span>${c.b.l}</span><span class="tr"><span class="fl" style="width:${c.n / maxN * 100}%"></span></span><small>${c.n} · ${esc(money(c.sum))}</small></button>`).join('')
    + `<p class="hint">${S.br === 'all' ? 'Tap a price range to show only those gifts' : 'Showing one price range. Tap it again to show all.'}</p>`;
  const title = mine ? 'Christmas wishlist' : `${esc(owner)}'s wishlist`;

  const catCount = {};
  all.forEach(i => { catCount[i.category || 'Other'] = (catCount[i.category || 'Other'] || 0) + 1; });
  const cats = Object.keys(catCount).sort((a, b) => catCount[b] - catCount[a] || a.localeCompare(b));
  if (S.cat !== 'all' && !catCount[S.cat]) S.cat = 'all';

  const header = `<header class="band">${GARLAND}<div class="wrap">${nav}
    <div class="top"><div><h1>${title}</h1>
      <div class="years" role="group" aria-label="Wishlist year">${years.map(y => `<button type="button" data-y="${y}" aria-pressed="${y === year}">${y}</button>`).join('')}${mine ? '<button type="button" class="new" id="newYear">+ New year</button>' : ''}</div></div>
      ${mine ? '<div class="topbtns"><a class="ghost" href="#/people">Share my list</a><button class="add" type="button" id="addBtn">Add a gift</button></div>' : ''}</div>
    <div class="sum"><div><div class="big">${esc(money(total))}</div><div class="subs">${subs}</div></div><div class="bars" role="group" aria-label="Price ranges">${bars}</div></div>
  </div></header>`;

  const ctl = all.length ? `<div class="ctl band"><div class="wrap">
    <div class="seg" role="group" aria-label="Group by"><button type="button" data-g="price" aria-pressed="${S.group === 'price'}">By price</button><button type="button" data-g="cat" aria-pressed="${S.group === 'cat'}">By category</button></div>
    <input type="search" id="q" placeholder="Search gifts" aria-label="Search gifts" value="${esc(S.q)}">
    <select id="sort" aria-label="Sort">${[['price-asc','Price: low to high'],['price-desc','Price: high to low'],['pri','Most wanted first'],['new','Newest first'],['name','Name A–Z']].map(([v, l]) => `<option value="${v}" ${S.sort === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <label class="chk"><input type="checkbox" id="hideGot" ${S.hideGot ? 'checked' : ''}> ${mine ? 'Hide gifts I got' : pub ? 'Hide gifts they already have' : 'Hide gifts already taken'}</label>
    <div class="chips" role="group" aria-label="Item category"><button type="button" data-c="all" aria-pressed="${S.cat === 'all'}">All categories<span>${all.length}</span></button>${cats.map(c => `<button type="button" data-c="${esc(c)}" aria-pressed="${S.cat === c}">${esc(c)}<span>${catCount[c]}</span></button>`).join('')}</div>
  </div></div>` : '';

  let body;
  if (!all.length) {
    if (mine) {
      const prev = years.filter(y => y !== year && S.my.items.some(i => i.year === y && !i.got))[0];
      body = `<div class="empty">${GIFT}<h2>Your ${year} list is empty</h2><p>Add the first gift with its picture, price and a link to where it's sold. It'll be sorted into price ranges and categories for you.</p><button type="button" class="add" data-act="add">Add a gift</button>`
        + (prev ? `<button type="button" class="btn2" data-act="copy" data-from="${prev}">Copy gifts I didn't get from ${prev}</button>` : '')
        + (S.my.years.has(year) && year !== NOW ? `<button type="button" class="btn2" data-act="rmyear">Remove the ${year} list</button>` : '') + '</div>';
    } else body = `<div class="empty">${GIFT}<h2>Nothing here yet</h2><p>${esc(owner)} hasn't added any gifts to their ${year} list. Check back later.</p></div>`;
  } else {
    const q = S.q.trim().toLowerCase();
    const taken = i => mine || pub ? i.got : (i.got || fr.claims.has(i.id));
    const vis = all.filter(i => (S.cat === 'all' || (i.category || 'Other') === S.cat)
      && (S.br === 'all' || bracket(num(i.price)).k === S.br)
      && (!S.hideGot || !taken(i) || (!mine && !pub && fr.claims.get(i.id) === uid()))
      && (!q || [i.name, i.category, i.notes, i.url].join(' ').toLowerCase().includes(q)));
    const sorters = {
      'price-asc': (a, b) => num(a.price) - num(b.price),
      'price-desc': (a, b) => num(b.price) - num(a.price),
      'pri': (a, b) => a.priority - b.priority || num(a.price) - num(b.price),
      'new': (a, b) => String(b.created_at).localeCompare(String(a.created_at)),
      'name': (a, b) => String(a.name).localeCompare(String(b.name))
    };
    vis.sort(sorters[S.sort] || sorters['price-asc']);
    if (!vis.length) body = `<div class="empty"><h2>No gifts match</h2><p>Try another search, category or price range.</p><button type="button" class="btn2" data-act="clear">Show all gifts</button></div>`;
    else {
      let groups;
      if (S.group === 'price') groups = BR.map(b => ({t: b.l, its: vis.filter(i => bracket(num(i.price)) === b)}));
      else { const m = new Map(); vis.forEach(i => { const c = i.category || 'Other'; if (!m.has(c)) m.set(c, []); m.get(c).push(i); }); groups = [...m].map(([t, its]) => ({t, its})).sort((a, b) => b.its.length - a.its.length || a.t.localeCompare(b.t)); }
      body = groups.filter(g => g.its.length).map(g => `<section class="g"><div class="gh"><h2>${esc(g.t)}</h2><p>${plural(g.its.length, 'gift', 'gifts')} · <b>${esc(money(g.its.reduce((a, i) => a + num(i.price), 0)))}</b></p></div><div class="grid">${g.its.map(i => card(i, mine)).join('')}</div></section>`).join('');
    }
  }
  const foot = mine
    ? 'Add a photo by choosing a file, dragging one in, or pasting a copied image into the gift form. Only you can see your lists until you approve someone on the Friends &amp; family page.'
    : pub ? `${esc(owner)} shared this list with a private link. Buying something from it? Make an account and ask ${esc(owner)} to approve you, so you can mark gifts "I'm getting this" and nobody buys the same thing.`
    : `Only ${esc(owner)} and the people they approved can see this list. ${esc(owner)} can't see who is getting what.`;
  return header + ctl + `<main class="band"><div class="wrap">${body}</div></main><footer class="band"><div class="wrap">${foot}</div></footer>`;
}

function card(i, mine) {
  const pub = S.route === 'public';
  const src = pub ? (S.pubUrls[i.id] || '') : imgUrl(i.img_path), url = safeUrl(i.url), p = i.priority || 2, id = esc(i.id);
  const claimer = mine || pub ? null : S.fr.claims.get(i.id);
  let ribbon = '', acts = '';
  if (pub) {
    if (i.got) ribbon = '<span class="ribbon">Already received</span>';
  } else if (mine) {
    if (i.got) ribbon = '<span class="ribbon">Got it</span>';
    acts = `<button type="button" class="gt" data-act="got" data-id="${id}">${i.got ? 'Not yet' : 'Got it'}</button><button type="button" data-act="edit" data-id="${id}">Edit</button><button type="button" data-act="del" data-id="${id}">Delete</button>`;
  } else if (i.got) {
    ribbon = '<span class="ribbon">Already received</span>';
    acts = '<span class="note">They already have this</span>';
  } else if (claimer === uid()) {
    ribbon = '<span class="ribbon mine">You\'re getting this</span>';
    acts = `<button type="button" data-act="unclaim" data-id="${id}">I'm not getting it after all</button>`;
  } else if (claimer) {
    ribbon = '<span class="ribbon">Someone\'s getting this</span>';
    acts = '<span class="note">Already taken</span>';
  } else acts = `<button type="button" class="claim" data-act="claim" data-id="${id}">I'm getting this</button>`;
  const dim = mine || pub ? i.got : (i.got || (claimer && claimer !== uid()));
  return `<article class="card${i.got ? ' got' : ''}${dim ? ' dim' : ''}">
    <div class="pic">${src && /^https:\/\//.test(src) || src.startsWith('blob:') ? `<img src="${esc(src)}" alt="${esc(i.name)}" loading="lazy" referrerpolicy="no-referrer">` : GIFT}</div>
    ${ribbon}
    <div class="body">
      <div class="meta"><span>${esc(i.category || 'Other')}</span><span class="p${p}">${PRI[p]}</span></div>
      <h3>${esc(i.name)}</h3>
      <div class="row"><b class="price">${i.price === null ? 'No price' : esc(money(i.price))}</b>${url ? `<a class="link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(host(url))} ↗</a>` : ''}</div>
      ${i.notes ? `<p class="notes">${esc(i.notes)}</p>` : ''}
      ${acts ? `<div class="acts">${acts}</div>` : ''}
    </div></article>`;
}

function peopleView(nav) {
  const P = id => S.people.get(id);
  const who = (p, extra) => `<div class="who"><b>${esc(nameOf(p))}</b><small>@${esc(p?.username || 'unknown')}${extra ? ' · ' + extra : ''}</small></div>`;
  const yearsFor = id => S.gOut.filter(g => g.viewer === id).map(g => g.year).sort((a, b) => b - a);
  const incPending = S.inc.filter(r => r.status === 'pending');
  const incApproved = S.inc.filter(r => r.status === 'approved');
  const incDeclined = S.inc.filter(r => r.status === 'declined');
  const sharedWithMe = S.out.filter(r => r.status === 'approved');
  const waiting = S.out.filter(r => r.status !== 'approved');
  const list = (rows, fn, none) => rows.length ? rows.map(fn).join('') : `<p class="none">${none}</p>`;

  return `<header class="band">${GARLAND}<div class="wrap">${nav}<h1>Friends &amp; family</h1>
    <p class="lede">Share your list with a link, ask to see someone else's, and decide who sees what. Nobody sees anything until it's approved.</p></div></header>
  <main class="band"><div class="wrap people">
    <section class="panel">
      <h2>Share your list</h2>
      <p>Send this link to family and friends. They make an account and tap "Ask", their request shows up right below, and you approve it and pick which years they see.</p>
      <div class="ask"><input id="shareLink" readonly value="${esc(inviteLink())}" aria-label="Your share link"><button class="add" type="button" id="copyLink">Copy link</button>${navigator.share ? '<button class="btn2" type="button" id="shareBtn">Share…</button>' : ''}</div>
      <p class="msg" id="shareMsg">Or just tell them your username: <b>@${esc(S.me.username)}</b></p>
      <h2 style="margin-top:28px">View-only link</h2>
      ${!S.linkReady ? `<p>View-only links need a one-time database update. Run <code>supabase/updates/001-view-only-links.sql</code> in the Supabase SQL Editor (see the README).</p>`
        : S.link ? `<p>Anyone with this link can see your ${esc(S.link.years.slice().sort((a, b) => b - a).join(', '))} list without signing in. They can't see or mark which gifts are taken. Only send it to people you trust, because they could pass it on.</p>
      <div class="ask"><input id="viewLink" readonly value="${esc(viewLink(S.link.token))}" aria-label="Your view-only link"><button class="add" type="button" id="copyView">Copy link</button></div>
      <p class="msg" id="viewMsg"></p>
      <div class="btns" style="display:flex;gap:6px;flex-wrap:wrap"><button type="button" class="btn3" data-act="vyears">Change years</button><button type="button" class="btn3" data-act="vnew">Make a new link</button><button type="button" class="btn3 danger" data-act="voff">Turn off</button></div>`
        : `<p>Want someone to see your list without making an account? Make a private link. Anyone who has it can look but can't mark gifts as taken. You can turn it off any time.</p>
      <button type="button" class="btn2" data-act="von">Make a view-only link</button>`}
      <h2 style="margin-top:28px">Requests for you</h2>
      ${list(incPending, r => `<div class="person">${who(P(r.requester), 'wants to see your list')}<div class="btns"><button type="button" class="add" style="min-height:42px;font-size:15px;box-shadow:none" data-act="approve" data-id="${esc(r.requester)}">Approve</button><button type="button" class="btn3" data-act="decline" data-id="${esc(r.requester)}">Decline</button></div></div>`, 'No new requests.')}
      <h2 style="margin-top:28px">Who can see your lists</h2>
      ${list(incApproved, r => { const ys = yearsFor(r.requester);
        return `<div class="person">${who(P(r.requester))}<div class="btns"><button type="button" class="btn3" data-act="years" data-id="${esc(r.requester)}">Change years</button><button type="button" class="btn3 danger" data-act="remove" data-id="${esc(r.requester)}">Remove</button></div><div class="yrs">${ys.length ? ys.map(y => `<span>${y}</span>`).join('') : '<span>No years picked, so they see nothing</span>'}</div></div>`; }, 'Nobody yet. Your lists are private until you approve someone.')}
      ${incDeclined.length ? `<h2 style="margin-top:28px">Declined or removed</h2><p>They can't see anything and can't ask again unless you approve them here.</p>` + incDeclined.map(r => `<div class="person">${who(P(r.requester))}<div class="btns"><button type="button" class="btn3" data-act="approve" data-id="${esc(r.requester)}">Approve after all</button><button type="button" class="btn3" data-act="forget" data-id="${esc(r.requester)}">Let them ask again</button></div></div>`).join('') : ''}
      <div class="privacy"><h3>What other people can see</h3><ul>
        <li>Only your username and display name, and only after one of you has sent a request.</li>
        <li>Your gifts, only for the years you picked for them. Never your email.</li>
        <li>You never see who is getting which of your gifts. Approved people can see that a gift is taken, not who took it.</li>
      </ul></div>
    </section>
    <section class="panel">
      <h2>See someone's wishlist</h2>
      <p>Type their exact username. They'll get a request and can say yes or no.</p>
      <form class="ask" id="findForm" novalidate><input id="findName" placeholder="Their username" autocomplete="off" autocapitalize="none" maxlength="20" aria-label="Their username"><button class="add" id="findGo">Find</button></form>
      <div class="found" id="found"></div>
      <h2 style="margin-top:28px">Shared with you</h2>
      ${list(sharedWithMe, r => { const p = P(r.owner); const ys = [...new Set(S.gIn.filter(g => g.owner === r.owner).map(g => g.year))].sort((a, b) => b - a);
        return `<div class="person">${who(p, ys.length ? ys.join(', ') : 'no years shared yet')}<div class="btns">${ys.length && p ? `<a class="add" style="display:inline-flex;align-items:center;text-decoration:none;min-height:42px;font-size:15px;box-shadow:none" href="#/u/${encodeURIComponent(p.username)}">Open list</a>` : ''}</div></div>`; }, 'Nobody has shared a list with you yet.')}
      ${waiting.length ? `<h2 style="margin-top:28px">Your requests</h2>` + waiting.map(r => `<div class="person">${who(P(r.owner), r.status === 'pending' ? 'waiting for an answer' : 'not shared with you')}<div class="btns">${r.status === 'pending' ? `<button type="button" class="btn3" data-act="cancelreq" data-id="${esc(r.owner)}">Cancel request</button>` : ''}</div></div>`).join('') : ''}
    </section>
  </div></main><footer class="band"><div class="wrap">Removing someone takes their access away right away, including the pictures.</div></footer>`;
}

/* ------------------------------------------------------------------ events */
function wire() {
  $('#acct')?.addEventListener('click', openAccount);
  const yb = app.querySelector('.years');
  if (yb) yb.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'newYear') return openNewYear();
    if (S.route === 'mine') { S.year = +b.dataset.y; saveUi(); } else S.fyear = +b.dataset.y;
    S.br = 'all'; S.cat = 'all'; render();
  };
  $('#addBtn')?.addEventListener('click', () => openGift());
  const bars = app.querySelector('.bars');
  if (bars) bars.onclick = e => { const b = e.target.closest('.bar'); if (!b) return; S.br = S.br === b.dataset.br ? 'all' : b.dataset.br; render(); };
  const chips = app.querySelector('.chips');
  if (chips) chips.onclick = e => { const b = e.target.closest('button'); if (!b) return; S.cat = b.dataset.c; render(); };
  const seg = app.querySelector('.seg');
  if (seg) seg.onclick = e => { const b = e.target.closest('button'); if (!b) return; S.group = b.dataset.g; saveUi(); render(); };
  const q = $('#q');
  if (q) q.oninput = e => { S.q = e.target.value; const pos = e.target.selectionStart; render(); const n = $('#q'); n.focus(); n.setSelectionRange(pos, pos); };
  $('#sort')?.addEventListener('change', e => { S.sort = e.target.value; saveUi(); render(); });
  $('#hideGot')?.addEventListener('change', e => { S.hideGot = e.target.checked; render(); });
  $('#findForm')?.addEventListener('submit', findPerson);
  $('#copyLink')?.addEventListener('click', async () => {
    const link = inviteLink(), msg = $('#shareMsg');
    try { await navigator.clipboard.writeText(link); }
    catch (e) { const i = $('#shareLink'); i.focus(); i.select(); try { document.execCommand('copy'); } catch (er) {} }
    msg.textContent = 'Link copied. Paste it into a text, email or family chat.';
  });
  $('#copyView')?.addEventListener('click', async () => {
    const link = $('#viewLink').value;
    try { await navigator.clipboard.writeText(link); }
    catch (e) { const i = $('#viewLink'); i.focus(); i.select(); try { document.execCommand('copy'); } catch (er) {} }
    $('#viewMsg').textContent = 'Link copied. Anyone you send it to can see your list without signing in.';
  });
  $('#shareBtn')?.addEventListener('click', () => navigator.share({title: 'My Christmas wishlist', text: `Here's my Christmas wishlist. Make an account and ask to see it, and I'll approve you.`, url: inviteLink()}).catch(() => {}));
  // Arrived from someone's invite link: look them up straight away.
  const ask = location.hash.match(/^#\/?ask\/([a-z0-9_]{3,20})$/i)?.[1]?.toLowerCase();
  if (S.route === 'people' && S.loaded && ask && S.inviteDone !== ask) {
    S.inviteDone = ask; forgetInvite();
    if (ask === S.me.username) $('#found').innerHTML = '<p class="msg">This is your own share link. Send it to the people you want to share your list with.</p>';
    else { $('#findName').value = ask; findPerson({preventDefault() {}}); $('#findForm').scrollIntoView({block: 'center'}); }
  }
  const main = app.querySelector('main');
  if (main) main.onclick = onAction;
}

async function onAction(e) {
  const b = e.target.closest('button[data-act]'); if (!b) return;
  const a = b.dataset.act, id = b.dataset.id;
  const it = S.my.items.find(i => i.id === id);
  try {
    switch (a) {
      case 'add': return openGift();
      case 'clear': S.q = ''; S.cat = 'all'; S.br = 'all'; S.hideGot = false; return render();
      case 'copy': b.disabled = true; await addYear(+S.year); await copyUnbought(+b.dataset.from, +S.year); return refresh();
      case 'rmyear': { const y = +S.year; ok(await sb.from('lists').delete().eq('owner', uid()).eq('year', y)); S.year = NOW; saveUi(); toast(`Removed the ${y} list`); return refresh(); }
      case 'edit': return it && openGift(it);
      case 'got': if (!it) return; ok(await sb.from('items').update({got: !it.got}).eq('id', id)); it.got = !it.got; return render();
      case 'del': {
        if (!it) return;
        ok(await sb.from('items').delete().eq('id', id));
        S.my.items = S.my.items.filter(i => i !== it); render();
        let undone = false;
        toast(`Deleted ${it.name}`, async () => {
          undone = true;
          try { const {owner, created_at, ...row} = it; ok(await sb.from('items').insert(row)); refresh(); } catch (er) { oops(er, "Couldn't bring it back."); }
        });
        setTimeout(() => { if (!undone) removePicture(it.img_path); }, 8000);
        return;
      }
      case 'claim': {
        b.disabled = true;
        const {error} = await sb.from('claims').insert({item_id: id});
        if (error) toast(error.code === '23505' ? 'Someone else just took that one.' : 'Couldn\'t save that. Please try again.');
        else toast('Marked as yours. They won\'t see it.');
        return refresh();
      }
      case 'unclaim': ok(await sb.from('claims').delete().eq('item_id', id).eq('claimer', uid())); toast('Okay, it\'s open again.'); return refresh();
      case 'approve': return openYears(id, true);
      case 'years': return openYears(id, false);
      case 'decline': ok(await sb.from('access_requests').update({status: 'declined'}).eq('owner', uid()).eq('requester', id)); toast('Declined. They won\'t see your list.'); return refresh();
      case 'remove': return confirmBox(`Remove ${nameOf(S.people.get(id))}?`, 'They will lose access to all your lists right away. They won\'t be able to ask again unless you approve them later.', 'Remove access', async () => {
        ok(await sb.from('access_requests').update({status: 'declined'}).eq('owner', uid()).eq('requester', id)); toast('Access removed'); refresh();
      });
      case 'forget': ok(await sb.from('access_requests').delete().eq('owner', uid()).eq('requester', id)); toast('They can send a new request now.'); return refresh();
      case 'von': return openLinkYears(null);
      case 'vyears': return openLinkYears(S.link);
      case 'vnew': return confirmBox('Make a new link?', 'Your current view-only link stops working right away. Send the new one to anyone who should still see your list.', 'Make new link', async () => {
        const years = S.link.years;
        ok(await sb.from('share_links').delete().eq('owner', uid()));
        ok(await sb.from('share_links').insert({years}));
        toast('New link made. The old one no longer works.'); refresh();
      });
      case 'voff': return confirmBox('Turn off your view-only link?', 'Anyone using it will no longer see your list. You can make a new link later.', 'Turn off', async () => {
        ok(await sb.from('share_links').delete().eq('owner', uid()));
        toast('View-only link turned off'); refresh();
      });
      case 'cancelreq': ok(await sb.from('access_requests').delete().eq('requester', uid()).eq('owner', id)); toast('Request cancelled'); return refresh();
      case 'sendreq': {
        b.disabled = true;
        const {error} = await sb.from('access_requests').insert({owner: id});
        if (error && error.code !== '23505') { b.disabled = false; return oops(error); }
        toast(error ? 'You\'ve already asked them.' : 'Request sent. Their list shows up here once they approve it.');
        return refresh();
      }
    }
  } catch (er) { oops(er); }
}

async function findPerson(e) {
  e.preventDefault();
  const name = $('#findName').value.trim().toLowerCase().replace(/^@/, '');
  const out = $('#found');
  if (!/^[a-z0-9_]{3,20}$/.test(name)) { out.innerHTML = '<p class="msg">Usernames are 3 to 20 lowercase letters, numbers or _.</p>'; return; }
  if (name === S.me.username) { out.innerHTML = '<p class="msg">That\'s you!</p>'; return; }
  const {data, error} = await sb.rpc('find_profile', {p_username: name});
  if (error) return oops(error);
  const p = data && data[0];
  if (!p) { out.innerHTML = '<p class="msg">Nobody has that username. Check the spelling with them.</p>'; return; }
  const existing = S.out.find(r => r.owner === p.id);
  out.innerHTML = `<div class="person"><div class="who"><b>${esc(nameOf(p))}</b><small>@${esc(p.username)}</small></div><div class="btns">${
    existing ? `<span class="none">${existing.status === 'approved' ? 'Already shared with you' : 'Request already sent'}</span>` : `<button type="button" class="add" style="min-height:42px;font-size:15px;box-shadow:none" data-act="sendreq" data-id="${esc(p.id)}">Ask to see their list</button>`
  }</div></div>`;
}

/* ------------------------------------------------------------------ dialogs */
function confirmBox(title, text, go, fn, extra = '') {
  $('#askT').textContent = title; $('#askP').textContent = text; $('#askGo').textContent = go;
  $('#askExtra').innerHTML = extra; $('#askErr').textContent = '';
  $('#askForm').onsubmit = async e => {
    e.preventDefault(); $('#askGo').disabled = true;
    try { const r = await fn(); if (r !== false) $('#askDlg').close(); } catch (er) { $('#askErr').textContent = er.message || 'Something went wrong.'; }
    $('#askGo').disabled = false;
  };
  $('#askDlg').showModal();
}

function openAccount() {
  confirmBox(`Signed in as @${S.me.username}`, `Your email (${S.session.user.email}) is only used to sign in. Nobody else can see it.`, 'Sign out', async () => { await sb.auth.signOut(); },
    `<label>Display name <small>What approved people see next to your username</small><input id="dispName" maxlength="40" value="${esc(S.me.display_name)}"></label>
     <div class="foot" style="justify-content:flex-start"><button type="button" class="btn3" id="saveDisp">Save name</button><button type="button" class="btn3 danger" id="delAcct">Delete my account…</button></div>`);
  $('#saveDisp').onclick = async () => {
    const v = $('#dispName').value.trim();
    const {error} = await sb.from('profiles').update({display_name: v}).eq('id', uid());
    if (error) return $('#askErr').textContent = 'Couldn\'t save that.';
    S.me.display_name = v; toast('Name saved');
  };
  $('#delAcct').onclick = () => {
    $('#askDlg').close();
    confirmBox('Delete your account?', 'This permanently deletes your account, every wishlist, all pictures, your requests and your claims. It can\'t be undone.', 'Delete everything', async () => {
      if ($('#delType').value.trim().toLowerCase() !== 'delete') { $('#askErr').textContent = 'Type DELETE to confirm.'; return false; }
      const folder = uid();
      const files = ok(await sb.storage.from(BUCKET).list(folder, {limit: 1000}));
      if (files.length) ok(await sb.storage.from(BUCKET).remove(files.map(f => `${folder}/${f.name}`)));
      ok(await sb.rpc('delete_my_account'));
      await sb.auth.signOut();
    }, '<label>Type DELETE to confirm<input id="delType" autocomplete="off"></label>');
  };
}

function openLinkYears(link) {
  const have = new Set(link ? link.years : []);
  const ys = ownYears();
  if (!link) have.add(ys.includes(NOW) ? NOW : ys[0]);
  $('#ysT').textContent = link ? 'What your link shows' : 'Make a view-only link';
  $('#ysP').textContent = 'Pick which of your lists people with the link can see. They won\'t need an account.';
  $('#ysList').innerHTML = ys.map(y => `<label class="inl"><input type="checkbox" value="${y}" ${have.has(y) ? 'checked' : ''}> ${y}</label>`).join('');
  $('#ysSave').textContent = link ? 'Save' : 'Make link';
  $('#ysErr').textContent = '';
  $('#yearsForm').onsubmit = async e => {
    e.preventDefault();
    const years = [...$('#ysList').querySelectorAll('input:checked')].map(i => +i.value);
    if (!years.length) return $('#ysErr').textContent = link ? 'Pick at least one year, or use Turn off instead.' : 'Pick at least one year.';
    $('#ysSave').disabled = true;
    try {
      if (link) ok(await sb.from('share_links').update({years}).eq('owner', uid()));
      else ok(await sb.from('share_links').insert({years}));
      $('#yearsDlg').close();
      toast(link ? 'Saved' : 'Link made. Copy it and send it to anyone you like.');
      refresh();
    } catch (er) { console.error(er); $('#ysErr').textContent = 'Couldn\'t save that. Please try again.'; }
    $('#ysSave').disabled = false;
  };
  $('#yearsDlg').showModal();
}

function openYears(viewerId, approving) {
  const p = S.people.get(viewerId);
  const have = new Set(S.gOut.filter(g => g.viewer === viewerId).map(g => g.year));
  const ys = ownYears();
  if (approving && !have.size) have.add(ys.includes(NOW) ? NOW : ys[0]);
  $('#ysT').textContent = approving ? `Share with ${nameOf(p)}?` : `What ${nameOf(p)} can see`;
  $('#ysP').textContent = `Pick which of your lists @${p?.username || ''} can see. You can change this any time.`;
  $('#ysList').innerHTML = ys.map(y => `<label class="inl"><input type="checkbox" value="${y}" ${have.has(y) ? 'checked' : ''}> ${y}</label>`).join('');
  $('#ysSave').textContent = approving ? 'Approve' : 'Save';
  $('#ysErr').textContent = '';
  $('#yearsForm').onsubmit = async e => {
    e.preventDefault();
    const pick = new Set([...$('#ysList').querySelectorAll('input:checked')].map(i => +i.value));
    if (!pick.size) return $('#ysErr').textContent = approving ? 'Pick at least one year.' : 'Pick at least one year, or use Remove to take away access.';
    $('#ysSave').disabled = true;
    try {
      if (approving) ok(await sb.from('access_requests').update({status: 'approved'}).eq('owner', uid()).eq('requester', viewerId));
      const now = approving ? new Set() : have;
      const add = [...pick].filter(y => !now.has(y)), del = [...now].filter(y => !pick.has(y));
      if (add.length) ok(await sb.from('grants').insert(add.map(year => ({viewer: viewerId, year}))));
      if (del.length) ok(await sb.from('grants').delete().eq('owner', uid()).eq('viewer', viewerId).in('year', del));
      $('#yearsDlg').close();
      toast(approving ? `${nameOf(p)} can now see ${[...pick].sort().join(', ')}` : 'Saved');
      refresh();
    } catch (er) { $('#ysErr').textContent = 'Couldn\'t save that. Please try again.'; console.error(er); }
    $('#ysSave').disabled = false;
  };
  $('#yearsDlg').showModal();
}

/* new year */
async function addYear(y) {
  const {error} = await sb.from('lists').insert({year: y});
  if (error && error.code !== '23505') throw error;
}
async function copyUnbought(from, to) {
  const src = S.my.items.filter(i => i.year === from && !i.got);
  if (!src.length) return;
  // Copies get their own picture file, so deleting one gift never breaks another.
  const rows = [];
  for (const i of src) {
    let img_path = null;
    if (i.img_path) {
      const np = `${uid()}/${uuid()}.jpg`;
      const {error} = await sb.storage.from(BUCKET).copy(i.img_path, np);
      if (!error) img_path = np;
    }
    rows.push({year: to, name: i.name, price: i.price, category: i.category, url: i.url, img_path, notes: i.notes, priority: i.priority, got: false});
  }
  ok(await sb.from('items').insert(rows));
  toast(`Copied ${plural(rows.length, 'gift', 'gifts')} from ${from}`);
}
function openNewYear() {
  const ys = ownYears();
  $('#yNum').value = Math.max(...ys) + 1;
  const n = S.my.items.filter(i => i.year === +S.year && !i.got).length;
  $('#yCopyL').textContent = n ? `Copy the ${plural(n, 'gift', 'gifts')} I didn't get from ${S.year}` : `Nothing to copy from ${S.year}`;
  $('#yCopy').checked = !!n; $('#yCopy').disabled = !n;
  $('#yErr').textContent = '';
  $('#yearDlg').showModal();
}
$('#yearForm').onsubmit = async e => {
  e.preventDefault();
  const y = Math.round(+$('#yNum').value);
  if (!(y >= 1990 && y <= 2200)) return $('#yErr').textContent = `Enter a year like ${NOW + 1}.`;
  const from = +S.year, copy = $('#yCopy').checked && !$('#yCopy').disabled;
  $('#yearDlg').close();
  try {
    await addYear(y);
    if (copy && y !== from) await copyUnbought(from, y);
    S.year = y; saveUi();
  } catch (er) { oops(er); }
  refresh();
};

/* gift form */
let editing = null, pic = {path: null, preview: ''}, fresh = [], busy = false;
function showPic() {
  const src = pic.preview || imgUrl(pic.path);
  $('#prev').innerHTML = src ? `<img src="${esc(src)}" alt="Gift picture">` : GIFT;
  $('#rmImg').style.display = pic.path ? '' : 'none';
}
function openGift(it) {
  editing = it || null; fresh = [];
  $('#giftT').textContent = it ? 'Edit gift' : 'Add a gift';
  $('#fName').value = it ? it.name : '';
  $('#fPrice').value = it && it.price !== null ? it.price : '';
  $('#fCat').value = it ? it.category : (S.cat !== 'all' ? S.cat : '');
  $('#fUrl').value = it ? it.url || '' : '';
  $('#fPri').value = String(it ? it.priority : 2);
  $('#fNotes').value = it ? it.notes : '';
  $('#fGot').checked = !!(it && it.got);
  $('#fYear').innerHTML = ownYears().map(y => `<option value="${y}">${y}</option>`).join('');
  $('#fYear').value = String(it ? it.year : S.year);
  $('#catList').innerHTML = [...new Set([...CATS, ...S.my.items.map(i => i.category)])].map(c => `<option value="${esc(c)}">`).join('');
  pic = {path: it ? it.img_path : null, preview: ''};
  $('#imgMsg').textContent = 'Picture: choose a file, drop one here, or paste a copied image.';
  $('#fErr').textContent = '';
  $('#urlMsg').textContent = ''; lookupId++;
  showPic();
  $('#giftDlg').showModal();
}
async function takeImage(file) {
  if (!file || !/^image\//.test(file.type)) { $('#imgMsg').textContent = 'That file is not a picture.'; return; }
  busy = true; $('#fSave').disabled = true; $('#imgMsg').textContent = 'Uploading picture…';
  try {
    const u = URL.createObjectURL(file);
    const im = new Image(); im.src = u; await im.decode();
    // Re-draw the picture: shrinks it, and strips hidden data like GPS location from phone photos.
    const s = Math.min(1, 900 / Math.max(im.naturalWidth, im.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(im.naturalWidth * s)); c.height = Math.max(1, Math.round(im.naturalHeight * s));
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
    URL.revokeObjectURL(u);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .85));
    const path = `${uid()}/${uuid()}.jpg`;
    ok(await sb.storage.from(BUCKET).upload(path, blob, {contentType: 'image/jpeg', upsert: false}));
    fresh.push(path);
    pic = {path, preview: URL.createObjectURL(blob)};
    $('#imgMsg').textContent = 'Picture added. Choose another to replace it.';
  } catch (e) { console.error(e); $('#imgMsg').textContent = "That picture couldn't be uploaded. Try a JPEG or PNG."; }
  busy = false; $('#fSave').disabled = false; showPic();
}
async function removePicture(path) {
  if (!path || S.my.items.some(i => i.img_path === path)) return;
  await sb.storage.from(BUCKET).remove([path]);
}
$('#fImg').onchange = e => { takeImage(e.target.files[0]); e.target.value = ''; };
$('#rmImg').onclick = () => { pic = {path: null, preview: ''}; showPic(); $('#imgMsg').textContent = 'Picture removed.'; };
const drop = $('#drop');
drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); const f = [...(e.dataTransfer.files || [])].find(f => /^image\//.test(f.type)); if (f) takeImage(f); });
$('#giftDlg').addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])].find(f => /^image\//.test(f.type)); if (f) { e.preventDefault(); takeImage(f); } });
$('#giftDlg').addEventListener('close', () => {
  // Clean up pictures uploaded in a form that was never saved.
  const unused = fresh.filter(p => p !== pic.saved);
  if (unused.length) sb.storage.from(BUCKET).remove(unused);
  fresh = [];
});
/* fill the form in from a store link (supabase/functions/fetch-product) */
let lookupId = 0;
function normUrl(v) {
  let url = v.trim();
  if (!url) return '';
  url = url.replace(/^http:\/\//i, 'https://');
  if (!/^https:\/\//i.test(url)) url = 'https://' + url;
  try { new URL(url); } catch (e) { return ''; }
  return safeUrl(url);
}
async function lookup(force) {
  const url = normUrl($('#fUrl').value), msg = t => { $('#urlMsg').textContent = t; };
  if (!url) return msg('Paste a link to the store page first.');
  const id = ++lookupId, btn = $('#fFill');
  btn.disabled = true; msg('Reading the store page…');
  let data = null, problem = '';
  try {
    const {data: d, error} = await sb.functions.invoke('fetch-product', {body: {url}});
    if (error) {
      try { problem = (await error.context.json()).error; } catch (e) { /* not a JSON error */ }
      if (!problem && error.context?.status === 401) problem = 'Link lookup needs one more setting: in Supabase, turn off "Verify JWT" for the fetch-product function.';
      if (!problem) problem = error.name === 'FunctionsFetchError' || error.context?.status === 404
        ? "Link lookup isn't set up yet. Fill in the details yourself."
        : "Couldn't read that page. Fill in the details yourself.";
    } else data = d;
  } catch (e) { problem = "Couldn't read that page. Fill in the details yourself."; }
  if (id !== lookupId || !$('#giftDlg').open) return;   // form was closed or another lookup started
  btn.disabled = false;
  if (!data) return msg(problem);
  $('#fUrl').value = url;
  const got = [];
  if (data.name && (force || !$('#fName').value.trim())) { $('#fName').value = String(data.name).slice(0, 140); got.push('name'); }
  if (typeof data.price === 'number' && (force || !$('#fPrice').value)) { $('#fPrice').value = data.price; got.push('price'); }
  const wantPic = typeof data.image === 'string' && /^data:image\/(jpeg|png|webp|gif|avif);base64,/.test(data.image) && (force || !pic.path);
  if (wantPic) got.push('picture');
  const missing = ['name', 'price', 'picture'].filter(k => !got.includes(k) && !(k === 'name' && $('#fName').value) && !(k === 'price' && $('#fPrice').value) && !(k === 'picture' && pic.path));
  let note = got.length ? `Filled in the ${got.join(', ').replace(/, ([^,]*)$/, ' and $1')} from ${data.site || 'the store'}. Check it looks right.` : 'Nothing new to fill in from that page.';
  if (missing.length) note += ` Couldn't find the ${missing.join(' or ')}, so add ${missing.length > 1 ? 'them' : 'it'} yourself.`;
  if (got.includes('price') && data.currency && data.currency !== 'USD') note += ` The price is in ${data.currency}, so change it to dollars if needed.`;
  msg(note);
  if (wantPic) {
    try { await takeImage(await (await fetch(data.image)).blob()); }
    catch (e) { msg(note + " The picture couldn't be added."); }
  }
}
$('#fFill').onclick = () => lookup(true);
$('#fUrl').addEventListener('paste', () => setTimeout(() => { if (!$('#fName').value.trim()) lookup(false); }, 0));

$('#giftForm').onsubmit = async e => {
  e.preventDefault();
  if (busy) return;
  const err = t => { $('#fErr').textContent = t; };
  const name = $('#fName').value.trim();
  if (!name) { $('#fName').focus(); return err('Give the gift a name.'); }
  const pv = $('#fPrice').value.trim();
  const price = pv === '' ? null : Math.round(parseFloat(pv) * 100) / 100;
  if (pv !== '' && !(price >= 0)) return err('Enter the price as a number, like 49.99.');
  const url = normUrl($('#fUrl').value);
  if ($('#fUrl').value.trim() && !url) return err("That link doesn't look like a web address.");
  const row = {name, price, url: url || null, category: $('#fCat').value.trim() || 'Other', priority: +$('#fPri').value,
    notes: $('#fNotes').value.trim(), got: $('#fGot').checked, year: +$('#fYear').value, img_path: pic.path};
  $('#fSave').disabled = true;
  try {
    const oldPath = editing?.img_path;
    if (editing) ok(await sb.from('items').update(row).eq('id', editing.id));
    else ok(await sb.from('items').insert(row));
    pic.saved = pic.path;
    $('#giftDlg').close();
    if (row.year !== +S.year) toast(`Saved to your ${row.year} list`); else toast(editing ? 'Gift updated' : 'Gift added');
    await refresh();
    if (oldPath && oldPath !== row.img_path) removePicture(oldPath);
  } catch (er) { console.error(er); err('Couldn\'t save the gift. Please try again.'); }
  $('#fSave').disabled = false;
};

})();
