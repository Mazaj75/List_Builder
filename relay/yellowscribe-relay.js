// Yellowscribe relay for the List Builder (a free Cloudflare Worker).
// Yellowscribe's server does not let other websites read its answers, so the List Builder sends the roster here,
// this passes it on to Yellowscribe unchanged and hands the code back to the page.
// It also keeps lists for the "Sync Lists" button: POST /lists stores them for 7 days under a 6-character code,
// GET /lists/<code> gives them back. That part needs a KV namespace bound to this worker as LISTS.
// Only the List Builder's own pages may use it (the live site, and any local test server on your computer),
// so other websites cannot run their traffic through your worker.
const LIVE = 'https://mazaj75.github.io';
const allowed = (o) => o === LIVE || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);
const TARGET = 'https://yellowscribe.link/makeArmyAndReturnCode';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // no 0/O or 1/I, which are easy to mix up
const newCode = () => { const b = crypto.getRandomValues(new Uint8Array(6)); return [...b].map((x) => CODE_CHARS[x % 32]).join(''); };
const json = (obj, status, cors) => new Response(JSON.stringify(obj), { status, headers: Object.assign({ 'Content-Type': 'application/json' }, cors) });

async function lists(request, url, cors, env) {
  if (!env || !env.LISTS) return json({ error: 'Sync storage is not set up (bind a KV namespace as LISTS)' }, 503, cors);
  const kv = env.LISTS;
  if (request.method === 'POST' && url.pathname === '/lists') {
    const text = await request.text();
    if (text.length > 1024 * 1024) return json({ error: 'Too many lists for one code' }, 413, cors);
    let data;
    try { data = JSON.parse(text); } catch (e) { return json({ error: 'Not valid JSON' }, 400, cors); }
    if (!data || !Array.isArray(data.lists) || !data.lists.length) return json({ error: 'No lists' }, 400, cors);
    let code = newCode();
    for (let i = 0; i < 4 && (await kv.get('l:' + code)); i++) code = newCode();
    await kv.put('l:' + code, text, { expirationTtl: 7 * 24 * 3600 });
    return json({ code }, 200, cors);
  }
  const m = /^\/lists\/([A-Z0-9]{6})$/.exec(url.pathname);
  if (request.method === 'GET' && m) {
    const text = await kv.get('l:' + m[1]);
    if (!text) return json({ error: 'No lists for this code' }, 404, cors);
    return new Response(text, { status: 200, headers: Object.assign({ 'Content-Type': 'application/json' }, cors) });
  }
  return json({ error: 'Not found' }, 404, cors);
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const ok = allowed(origin);
    const cors = { 'Access-Control-Allow-Origin': ok ? origin : 'null', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Vary': 'Origin' };
    if (request.method === 'OPTIONS') return new Response(null, { status: ok ? 204 : 403, headers: cors });
    if (!ok) return new Response('Not allowed', { status: 403, headers: cors });
    const url = new URL(request.url);
    if (url.pathname === '/lists' || url.pathname.startsWith('/lists/')) return lists(request, url, cors, env);
    if (request.method !== 'POST') return new Response('Not allowed', { status: 403, headers: cors });
    const body = await request.arrayBuffer();
    if (body.byteLength > 2 * 1024 * 1024) return new Response('Roster too large', { status: 413, headers: cors });
    const q = url.search;   // filename, allocationMode, modules
    let res;
    try { res = await fetch(TARGET + q, { method: 'POST', body, headers: { 'Content-Type': 'application/octet-stream' } }); }
    catch (e) { return new Response(JSON.stringify({ error: 'Yellowscribe could not be reached' }), { status: 502, headers: Object.assign({ 'Content-Type': 'application/json' }, cors) }); }
    return new Response(await res.text(), { status: res.status, headers: Object.assign({ 'Content-Type': 'application/json' }, cors) });
  }
};
