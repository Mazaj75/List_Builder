// Service worker: keeps the site working offline and loads it faster on repeat visits.
// VERSION changes on every deploy (the deploy also changes the ?v= in the pages) so phones pick up the new code.
// The data files are kept apart from that: each is saved under its own content hash, so an update only
// downloads the data files that really changed, not all 36 factions again.
const VERSION = '1796811408';
const SHELL = 'shell-' + VERSION;
const DATA = 'data';   // never renamed: it lives across updates
const SHELL_FILES = [
  "index.html",
  "listeditor.html",
  "menu.html",
  "combatsimulation.html",
  "style.css?v=1796811408",
  "script.js?v=1796811408",
  "sim.js?v=1796811408",
  "manifest.webmanifest",
  "icons/icon-192.png",
  "icons/icon-512.png"
];
// every data file and the hash of its content (written by the deploy)
const DATA_HASH = {
  "data/battle-sizes.json": "7332773a22",
  "data/factions/adepta-sororitas.json": "2d5e47c309",
  "data/factions/adeptus-custodes.json": "1b24ef2355",
  "data/factions/adeptus-mechanicus.json": "21734828b4",
  "data/factions/adeptus-titanicus.json": "c9dfa777a4",
  "data/factions/aeldari.json": "ddac013841",
  "data/factions/agents-of-the-imperium.json": "9434524da6",
  "data/factions/astra-militarum.json": "8d6d442637",
  "data/factions/black-templars.json": "a706f844e2",
  "data/factions/blood-angels.json": "921e8e9ce2",
  "data/factions/chaos-daemons.json": "bcdc90dba8",
  "data/factions/chaos-knights.json": "d422c6a458",
  "data/factions/chaos-space-marines.json": "1a67cf909f",
  "data/factions/dark-angels.json": "8216ef04b7",
  "data/factions/death-guard.json": "624545e90b",
  "data/factions/deathwatch.json": "582d157bbc",
  "data/factions/drukhari.json": "8a2f2a7a93",
  "data/factions/emperors-children.json": "37f946e7c9",
  "data/factions/genestealer-cults.json": "13bc3e2503",
  "data/factions/grey-knights.json": "e404ab69a1",
  "data/factions/imperial-fists.json": "afd115c395",
  "data/factions/imperial-knights.json": "4852f27986",
  "data/factions/iron-hands.json": "e20beb9b71",
  "data/factions/leagues-of-votann.json": "72fbe6f48e",
  "data/factions/necrons.json": "57e9d0bc0e",
  "data/factions/orks.json": "5876dd196f",
  "data/factions/raven-guard.json": "d66604bac6",
  "data/factions/salamanders.json": "141216c7a6",
  "data/factions/space-marines.json": "0e47e835f5",
  "data/factions/space-wolves.json": "aea94a2e7d",
  "data/factions/tau-empire.json": "15f31fad11",
  "data/factions/thousand-sons.json": "b897c3da7d",
  "data/factions/titanicus-traitoris.json": "164b819631",
  "data/factions/tyranids.json": "a8af079b63",
  "data/factions/ultramarines.json": "7c731a742e",
  "data/factions/white-scars.json": "1692e2097d",
  "data/factions/world-eaters.json": "6b0ad27bbc",
  "data/index.json": "b9fcaec871",
  "data/rules/adepta-sororitas.json": "01039f54d9",
  "data/rules/adeptus-custodes.json": "557e4ac1e3",
  "data/rules/adeptus-mechanicus.json": "8fba557bb9",
  "data/rules/adeptus-titanicus.json": "07c7056a55",
  "data/rules/aeldari.json": "54a617930c",
  "data/rules/agents-of-the-imperium.json": "f5f6a4c26b",
  "data/rules/astra-militarum.json": "5020e7ed1a",
  "data/rules/black-templars.json": "5633ef0d25",
  "data/rules/blood-angels.json": "eeadd47481",
  "data/rules/chaos-daemons.json": "e8657ff4a7",
  "data/rules/chaos-knights.json": "aff5bbf18d",
  "data/rules/chaos-space-marines.json": "8d95b408dc",
  "data/rules/core.json": "b5f9d78817",
  "data/rules/dark-angels.json": "ad48969bd6",
  "data/rules/death-guard.json": "849495c2c8",
  "data/rules/deathwatch.json": "f2d8438a78",
  "data/rules/drukhari.json": "a09504f16c",
  "data/rules/emperors-children.json": "12331de12d",
  "data/rules/genestealer-cults.json": "d69053de5f",
  "data/rules/grey-knights.json": "8f30d83a76",
  "data/rules/imperial-fists.json": "590e5e333f",
  "data/rules/imperial-knights.json": "359f0140d5",
  "data/rules/iron-hands.json": "9ea332d5e1",
  "data/rules/leagues-of-votann.json": "c4029003d6",
  "data/rules/necrons.json": "7972477ec9",
  "data/rules/orks.json": "4587efc337",
  "data/rules/raven-guard.json": "bf76f77145",
  "data/rules/salamanders.json": "c4715ce42a",
  "data/rules/space-marines.json": "1ab8c5aa31",
  "data/rules/space-wolves.json": "856b9e856e",
  "data/rules/tau-empire.json": "286303d648",
  "data/rules/thousand-sons.json": "308603ca1c",
  "data/rules/titanicus-traitoris.json": "f8da46d965",
  "data/rules/tyranids.json": "d9d6a18583",
  "data/rules/ultramarines.json": "e66287e923",
  "data/rules/white-scars.json": "214c4e5686",
  "data/rules/world-eaters.json": "a8297ae87d",
  "data/stratagems.json": "5cdedd688f"
};
const dataKey = (rel) => rel + '?h=' + DATA_HASH[rel];
const relOf = (url) => { const p = new URL(url).pathname; const i = p.indexOf('/data/'); return i < 0 ? null : p.slice(i + 1); };

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = [SHELL, DATA];
    for (const k of await caches.keys()) if (!keep.includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
  // not awaited: the site works while the data downloads. Only files whose hash changed come down again.
  caches.open(DATA).then(async (c) => {
    // drop saved copies whose content is out of date
    for (const req of await c.keys()) { const rel = relOf(req.url); const h = new URL(req.url).searchParams.get('h'); if (!rel || !DATA_HASH[rel] || h !== DATA_HASH[rel]) await c.delete(req); }
    for (const rel of Object.keys(DATA_HASH)) {
      try {
        if (await c.match(dataKey(rel))) continue;
        const res = await fetch(rel, { cache: 'reload' });
        if (res.ok) await c.put(dataKey(rel), res);
      } catch (e) { /* offline or missing: try again next time */ }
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
// script.js / sim.js / style.css carry ?v=, so a saved copy is always the right version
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
// data: the saved copy of this exact content if there is one, else the network (and save it)
async function dataFile(req) {
  const c = await caches.open(DATA);
  const rel = relOf(req.url);
  if (rel && DATA_HASH[rel]) {
    const hit = await c.match(dataKey(rel));
    if (hit) return hit;
    try {
      const res = await fetch(rel, { cache: 'no-cache' });
      if (res.ok) c.put(dataKey(rel), res.clone());
      return res;
    } catch (e) {
      return (await c.match(rel, { ignoreSearch: true })) || Response.error();
    }
  }
  // a file the list does not know: the network, or any saved copy when offline
  try { return await fetch(req, { cache: 'no-cache' }); } catch (e) { return (await c.match(req, { ignoreSearch: true })) || Response.error(); }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname.endsWith('/')) event.respondWith(networkFirst(req));
  else if (url.pathname.includes('/data/') && url.pathname.endsWith('.json')) event.respondWith(dataFile(req));
  else event.respondWith(cacheFirst(req));
});
