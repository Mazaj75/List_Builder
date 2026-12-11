// Service worker: keeps the site working offline and loads it faster on repeat visits.
// VERSION changes on every deploy (the deploy also changes the ?v= in the pages) so phones pick up the new code.
// The data files are kept apart from that: each is saved under its own content hash, so an update only
// downloads the data files that really changed, not all 36 factions again.
const VERSION = '1797006285';
const SHELL = 'shell-' + VERSION;
const DATA = 'data';   // never renamed: it lives across updates
const SHELL_FILES = [
  "index.html",
  "listeditor.html",
  "menu.html",
  "combatsimulation.html",
  "style.css?v=1797006285",
  "script.js?v=1797006285",
  "sim.js?v=1797006285",
  "manifest.webmanifest",
  "icons/icon-192.png",
  "icons/icon-512.png"
];
// every data file and the hash of its content (written by the deploy)
const DATA_HASH = {
  "data/battle-sizes.json": "7332773a22",
  "data/factions/adepta-sororitas.json": "96de063846",
  "data/factions/adeptus-custodes.json": "b40df37e78",
  "data/factions/adeptus-mechanicus.json": "56f28f25bc",
  "data/factions/adeptus-titanicus.json": "c9dfa777a4",
  "data/factions/aeldari.json": "00db26a3aa",
  "data/factions/agents-of-the-imperium.json": "48cfa2e63a",
  "data/factions/astra-militarum.json": "50abbca2fe",
  "data/factions/black-templars.json": "d1532f3867",
  "data/factions/blood-angels.json": "2319525347",
  "data/factions/chaos-daemons.json": "392c2e5a0a",
  "data/factions/chaos-knights.json": "5558efc2e0",
  "data/factions/chaos-space-marines.json": "f2b56ccc66",
  "data/factions/dark-angels.json": "60d35f9f3e",
  "data/factions/death-guard.json": "1060976163",
  "data/factions/deathwatch.json": "5fcceaad60",
  "data/factions/drukhari.json": "a1872b4d4f",
  "data/factions/emperors-children.json": "fc663f3ec2",
  "data/factions/genestealer-cults.json": "7fa35509f9",
  "data/factions/grey-knights.json": "d0e5ac5a11",
  "data/factions/imperial-fists.json": "2e0dfdce6c",
  "data/factions/imperial-knights.json": "41493c24c8",
  "data/factions/iron-hands.json": "095db59e33",
  "data/factions/leagues-of-votann.json": "a0cb9b4a2d",
  "data/factions/necrons.json": "0d9f0bdb12",
  "data/factions/orks.json": "f07929bce9",
  "data/factions/raven-guard.json": "733c9065b4",
  "data/factions/salamanders.json": "903d150f3c",
  "data/factions/space-marines.json": "7e8ec0cd76",
  "data/factions/space-wolves.json": "354c72b588",
  "data/factions/tau-empire.json": "f8d6e69101",
  "data/factions/thousand-sons.json": "9f8bc43ef5",
  "data/factions/titanicus-traitoris.json": "164b819631",
  "data/factions/tyranids.json": "36cde7ac02",
  "data/factions/ultramarines.json": "bc0bf88c04",
  "data/factions/white-scars.json": "8bab2c522c",
  "data/factions/world-eaters.json": "acd3cfcd15",
  "data/index.json": "b9fcaec871",
  "data/rules/adepta-sororitas.json": "8129005cb2",
  "data/rules/adeptus-custodes.json": "3dc969c4f0",
  "data/rules/adeptus-mechanicus.json": "137f2b2cc1",
  "data/rules/adeptus-titanicus.json": "07c7056a55",
  "data/rules/aeldari.json": "867fb49614",
  "data/rules/agents-of-the-imperium.json": "500e590053",
  "data/rules/astra-militarum.json": "b5dbeb0e1b",
  "data/rules/black-templars.json": "27118630c3",
  "data/rules/blood-angels.json": "e54f94d226",
  "data/rules/chaos-daemons.json": "7d3f4cf0e6",
  "data/rules/chaos-knights.json": "edc116e533",
  "data/rules/chaos-space-marines.json": "8aa9d8fc81",
  "data/rules/core.json": "6c54bfa618",
  "data/rules/dark-angels.json": "b8ef6be97e",
  "data/rules/death-guard.json": "ab1fda8947",
  "data/rules/deathwatch.json": "fc0af4ac03",
  "data/rules/drukhari.json": "d0bdd4e144",
  "data/rules/emperors-children.json": "6f241ff7e6",
  "data/rules/genestealer-cults.json": "e97c5e8f7b",
  "data/rules/grey-knights.json": "e42391ebd1",
  "data/rules/imperial-fists.json": "5bb5fdec7e",
  "data/rules/imperial-knights.json": "5af86f8327",
  "data/rules/iron-hands.json": "b9fce69a95",
  "data/rules/leagues-of-votann.json": "b87a67bf1b",
  "data/rules/necrons.json": "861ff8a6d1",
  "data/rules/orks.json": "54713cd892",
  "data/rules/raven-guard.json": "ad6867c483",
  "data/rules/salamanders.json": "4f1de599db",
  "data/rules/space-marines.json": "f96bdf0a84",
  "data/rules/space-wolves.json": "05776626b2",
  "data/rules/tau-empire.json": "f4b2012975",
  "data/rules/thousand-sons.json": "7dc3f58593",
  "data/rules/titanicus-traitoris.json": "f8da46d965",
  "data/rules/tyranids.json": "3589807f46",
  "data/rules/ultramarines.json": "057d23d500",
  "data/rules/white-scars.json": "b275f28d4a",
  "data/rules/world-eaters.json": "9017c07a70",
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
