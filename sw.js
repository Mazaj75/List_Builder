// Service worker: keeps the site working offline and loads it faster on repeat visits.
// Bump VERSION on every deploy (deploy also changes the ?v= in the pages) so phones pick up the new files.
const VERSION = '1796679357';
const SHELL = 'shell-' + VERSION;
const DATA = 'data-' + VERSION;
const SHELL_FILES = [
  "index.html",
  "listeditor.html",
  "menu.html",
  "combatsimulation.html",
  "style.css?v=1796679357",
  "script.js?v=1796679357",
  "manifest.webmanifest",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "data/index.json",
  "data/rules/core.json",
  "data/stratagems.json",
  "data/battle-sizes.json"
];
// every data file, cached in the background after install so the whole builder works offline
const DATA_FILES = [
  "data/battle-sizes.json",
  "data/factions/adepta-sororitas.json",
  "data/factions/adeptus-custodes.json",
  "data/factions/adeptus-mechanicus.json",
  "data/factions/adeptus-titanicus.json",
  "data/factions/aeldari.json",
  "data/factions/agents-of-the-imperium.json",
  "data/factions/astra-militarum.json",
  "data/factions/black-templars.json",
  "data/factions/blood-angels.json",
  "data/factions/chaos-daemons.json",
  "data/factions/chaos-knights.json",
  "data/factions/chaos-space-marines.json",
  "data/factions/dark-angels.json",
  "data/factions/death-guard.json",
  "data/factions/deathwatch.json",
  "data/factions/drukhari.json",
  "data/factions/emperors-children.json",
  "data/factions/genestealer-cults.json",
  "data/factions/grey-knights.json",
  "data/factions/imperial-fists.json",
  "data/factions/imperial-knights.json",
  "data/factions/iron-hands.json",
  "data/factions/leagues-of-votann.json",
  "data/factions/necrons.json",
  "data/factions/orks.json",
  "data/factions/raven-guard.json",
  "data/factions/salamanders.json",
  "data/factions/space-marines.json",
  "data/factions/space-wolves.json",
  "data/factions/tau-empire.json",
  "data/factions/thousand-sons.json",
  "data/factions/titanicus-traitoris.json",
  "data/factions/tyranids.json",
  "data/factions/ultramarines.json",
  "data/factions/white-scars.json",
  "data/factions/world-eaters.json",
  "data/index.json",
  "data/rules/adepta-sororitas.json",
  "data/rules/adeptus-custodes.json",
  "data/rules/adeptus-mechanicus.json",
  "data/rules/adeptus-titanicus.json",
  "data/rules/aeldari.json",
  "data/rules/agents-of-the-imperium.json",
  "data/rules/astra-militarum.json",
  "data/rules/black-templars.json",
  "data/rules/blood-angels.json",
  "data/rules/chaos-daemons.json",
  "data/rules/chaos-knights.json",
  "data/rules/chaos-space-marines.json",
  "data/rules/core.json",
  "data/rules/dark-angels.json",
  "data/rules/death-guard.json",
  "data/rules/deathwatch.json",
  "data/rules/drukhari.json",
  "data/rules/emperors-children.json",
  "data/rules/genestealer-cults.json",
  "data/rules/grey-knights.json",
  "data/rules/imperial-fists.json",
  "data/rules/imperial-knights.json",
  "data/rules/iron-hands.json",
  "data/rules/leagues-of-votann.json",
  "data/rules/necrons.json",
  "data/rules/orks.json",
  "data/rules/raven-guard.json",
  "data/rules/salamanders.json",
  "data/rules/space-marines.json",
  "data/rules/space-wolves.json",
  "data/rules/tau-empire.json",
  "data/rules/thousand-sons.json",
  "data/rules/titanicus-traitoris.json",
  "data/rules/tyranids.json",
  "data/rules/ultramarines.json",
  "data/rules/white-scars.json",
  "data/rules/world-eaters.json",
  "data/stratagems.json"
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = [SHELL, DATA];
    for (const k of await caches.keys()) if (!keep.includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
  // not awaited: the site works while the rest of the data downloads
  caches.open(DATA).then(async (c) => {
    for (const f of DATA_FILES) {
      try { if (!(await c.match(f))) await c.add(new Request(f, { cache: 'reload' })); } catch (e) { /* offline or missing: try again next time */ }
    }
  });
});

// pages: the network first so changes show at once, the saved copy when offline
// (no-cache: GitHub Pages lets browsers keep pages for 10 minutes, this always asks the server)
async function networkFirst(req) {
  const c = await caches.open(SHELL);
  try {
    const res = await fetch(req, { cache: 'no-cache' });
    if (res.ok) c.put(req, res.clone());
    return res;
  } catch (e) {
    return (await c.match(req, { ignoreSearch: true })) || (await c.match('index.html')) || Response.error();
  }
}
// script.js / style.css carry ?v=, so a saved copy is always the right version
async function cacheFirst(req) {
  const c = await caches.open(SHELL);
  const hit = await c.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req, { cache: 'no-cache' });
    if (res.ok) c.put(req, res.clone());
    return res;
  } catch (e) {
    return (await c.match(req, { ignoreSearch: true })) || Response.error();
  }
}
// data: answer from the cache straight away and refresh it in the background
async function staleWhileRevalidate(req, event) {
  const c = await caches.open(DATA);
  const hit = (await c.match(req, { ignoreSearch: true })) || (await caches.match(req, { ignoreSearch: true }));
  const fresh = fetch(req, { cache: 'no-cache' }).then((res) => { if (res.ok) c.put(req.url.split('?')[0], res.clone()); return res; }).catch(() => null);
  if (hit) { event.waitUntil(fresh); return hit; }
  return (await fresh) || Response.error();
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname.endsWith('/')) event.respondWith(networkFirst(req));
  else if (url.pathname.includes('/data/') && url.pathname.endsWith('.json')) event.respondWith(staleWhileRevalidate(req, event));
  else event.respondWith(cacheFirst(req));
});
