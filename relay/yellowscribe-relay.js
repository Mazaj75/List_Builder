// Yellowscribe relay for the List Builder (a free Cloudflare Worker).
// Yellowscribe's server does not let other websites read its answers, so the List Builder sends the roster here,
// this passes it on to Yellowscribe unchanged and hands the code back to the page.
// Only the List Builder's own pages may use it (the live site, and any local test server on your computer),
// so other websites cannot run their traffic through your worker.
const LIVE = 'https://mazaj75.github.io';
const allowed = (o) => o === LIVE || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);
const TARGET = 'https://yellowscribe.link/makeArmyAndReturnCode';

export default {
  async fetch(request) {
    const origin = request.headers.get('Origin') || '';
    const ok = allowed(origin);
    const cors = { 'Access-Control-Allow-Origin': ok ? origin : 'null', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Vary': 'Origin' };
    if (request.method === 'OPTIONS') return new Response(null, { status: ok ? 204 : 403, headers: cors });
    if (!ok || request.method !== 'POST') return new Response('Not allowed', { status: 403, headers: cors });
    const body = await request.arrayBuffer();
    if (body.byteLength > 2 * 1024 * 1024) return new Response('Roster too large', { status: 413, headers: cors });
    const q = new URL(request.url).search;   // filename, allocationMode, modules
    let res;
    try { res = await fetch(TARGET + q, { method: 'POST', body, headers: { 'Content-Type': 'application/octet-stream' } }); }
    catch (e) { return new Response(JSON.stringify({ error: 'Yellowscribe could not be reached' }), { status: 502, headers: Object.assign({ 'Content-Type': 'application/json' }, cors) }); }
    return new Response(await res.text(), { status: res.status, headers: Object.assign({ 'Content-Type': 'application/json' }, cors) });
  }
};
