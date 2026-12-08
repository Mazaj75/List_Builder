// Offline support: the service worker (sw.js) keeps the site and its data on the device.
// It only runs when the site is served over http(s) (or localhost), not when the file is opened directly.
// An installed app is often only resumed, never reloaded, so it looks for a new version every time it comes back
// to the screen (and every 30 minutes while open). When a new version has taken over, a bar offers to reload.
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  const hadController = !!navigator.serviceWorker.controller;
  let shown = false;
  const offerReload = () => {
    // only in the installed app: in a browser tab the next page load already brings the new version
    const installed = window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true;
    if (shown || !hadController || !installed) return;   // the very first install needs no reload
    shown = true;
    const bar = document.createElement('div');
    bar.className = 'update-bar';
    bar.innerHTML = '<span>A new version is ready.</span><button type="button">Reload</button>';
    bar.querySelector('button').addEventListener('click', () => location.reload());
    document.body.appendChild(bar);
  };
  navigator.serviceWorker.addEventListener('controllerchange', offerReload);
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
      const check = () => reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
      window.addEventListener('online', check);
      setInterval(check, 30 * 60 * 1000);
    }).catch(() => {});
  });
}

// Any element with a data-href attribute works as a link button.
document.querySelectorAll('[data-href]').forEach((el) => {
  el.addEventListener('click', () => {
    window.location.href = el.dataset.href;
  });
});

// ---------- Light / dark mode ----------
// Uses the saved choice, or the device's setting if nothing is saved yet.
function getTheme() {
  try {
    const saved = localStorage.getItem('theme');
    if (saved) return saved;
  } catch (e) {}
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem('theme', theme); } catch (e) {}
}

document.documentElement.dataset.theme = getTheme();

const themeSwitch = document.getElementById('ThemeSwitch');
if (themeSwitch) {
  themeSwitch.checked = getTheme() === 'dark';
  themeSwitch.addEventListener('change', () => {
    setTheme(themeSwitch.checked ? 'dark' : 'light');
  });
}

// ---------- Game data (the data/ folder) ----------
// data/index.json          groups and factions, and which file each faction uses
// data/battle-sizes.json   Incursion, Strike Force, custom
// data/factions/*.json     detachments (and later units) for one faction
const dataCache = {};

function loadJson(path) {
  if (!dataCache[path]) {
    dataCache[path] = fetch('data/' + path).then((res) => {
      if (!res.ok) throw new Error('Could not load data/' + path);
      return res.json();
    });
  }
  return dataCache[path];
}

const DATA_ERROR = 'Could not load the game data. Open the site through a web server (see README.md).';

// Force dispositions depend on the detachments chosen: a detachment may list the
// dispositions it allows. Detachments without a list allow every disposition.
function allowedDispositions(factionData, detachments) {
  if (!factionData) return [];
  const limited = detachments.filter((d) => d.dispositions);
  if (!detachments.length || limited.length < detachments.length) return factionData.dispositions;
  const ids = new Set();
  limited.forEach((d) => d.dispositions.forEach((id) => ids.add(id)));
  return factionData.dispositions.filter((x) => ids.has(x.id));
}

const DISPO_ICONS = {
  flame: '<svg class="flame" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-2 1-3.5 2-4.5.3 1.5 1 2.5 2 2.5C9.5 8 11 5 12 2z" fill="currentColor"/></svg>',
  star: '<svg class="flame" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l3 6.6 7.2.8-5.4 4.9 1.5 7.1L12 17.7 5.7 21.4l1.5-7.1L1.8 9.4 9 8.6z" fill="currentColor"/></svg>',
  bolt: '<svg class="flame" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 2L4.5 13.5H11L9.5 22 19.5 9.5H13z" fill="currentColor"/></svg>',
  crosshair: '<svg class="flame" viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="6"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/></g></svg>',
  castle: '<svg class="flame" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 3h4v3h2V3h4v3h2V3h4v7l-2.5 2v6L20 20v2H4v-2l2.5-2v-6L4 10z" fill="currentColor"/></svg>'
};
const dispoIcon = (icon) => DISPO_ICONS[icon] || DISPO_ICONS.flame;

// ----- Detachment rules window (used by the guided setup and the list editor) -----
// The rule texts live in data/rules/<faction>.json under "detachments" -> detachment id.
async function detachmentRules(factionFile, factionData, det) {
  const files = (factionData && factionData.rules) || (factionFile ? [factionFile.replace(/^factions\//, 'rules/')] : []);
  const out = [];
  for (const f of files) {
    let r = null;
    try { r = await loadJson(f); } catch (e) { continue; }
    const d = r && r.detachments && r.detachments[det.id];
    if (d) Object.keys(d).forEach((k) => { if (!out.some((x) => x.name === k)) out.push({ name: k, text: d[k] }); });
  }
  (det.rules || []).forEach((n) => {
    if (!out.some((x) => x.name.toLowerCase() === n.toLowerCase())) out.push({ name: n, text: '' });
  });
  return out;
}

// blue game words without the click-through (the editor passes its own renderer that adds it)
function plainTerms(text) {
  const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return esc(text).replace(/\[[^\]]+\]|\b[A-Z][A-Z'\-]*[A-Z](?:[ -][A-Z][A-Z'\-]*[A-Z])*\b/g, (m) => '<span class="r-term">' + m + '</span>');
}

let rulesWindow = null;
function closeRulesWindow() { if (rulesWindow) { rulesWindow.remove(); rulesWindow = null; } }
function openRulesWindow(title, cardTitle, items, render) {
  closeRulesWindow();
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  rulesWindow = el('div', 'term-overlay');
  const box = el('div', 'term-pop gear-pop');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  const head = el('div', 'term-pop-head');
  head.appendChild(el('div', 'term-pop-title', title));
  const x = el('button', 'term-pop-close');
  x.type = 'button';
  x.setAttribute('aria-label', 'Close');
  x.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4l16 16M20 4L4 20" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="square"/></svg>';
  x.addEventListener('click', closeRulesWindow);
  head.appendChild(x);
  box.appendChild(head);
  const card = el('div', 'gear-card');
  card.appendChild(el('div', 'gear-card-head', cardTitle));
  if (!items.length) card.appendChild(el('p', 'term-pop-text', 'No rules have been added for this yet.'));
  items.forEach((it) => {
    const item = el('div', 'rule-item');
    item.appendChild(el('div', 'rule-title', it.name + ':'));
    const body = el('p', 'rule-text' + (it.text ? '' : ' missing'));
    body.innerHTML = (render || plainTerms)(it.text || 'No summary yet: add one to data/rules/.', it.name);
    body.dataset.unit = '';
    item.appendChild(body);
    card.appendChild(item);
  });
  box.appendChild(card);
  rulesWindow.appendChild(box);
  rulesWindow.addEventListener('click', (e) => { if (e.target === rulesWindow) closeRulesWindow(); });
  // inside an open dialog (the Create List window) so it shows on top of it
  (document.querySelector('dialog[open]') || document.body).appendChild(rulesWindow);
  x.focus();
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && rulesWindow) { e.preventDefault(); closeRulesWindow(); } });

function addNote(list, text) {
  const li = document.createElement('li');
  li.className = 'data-note';
  li.textContent = text;
  list.appendChild(li);
}

// ---------- Create List dialog ----------
// "Imperium - Adeptus Astartes - Space Wolves", like NewRecruit
const facLabel = (group, faction) => group.name + ' - ' + (faction.prefix ? faction.prefix + ' - ' : '') + faction.name;

// a weapon or item name for comparing ('Plasma gun – Standard' = 'plasma gun')
const loG = (n) => String(n).split(' – ')[0].replace(/[‑‐‒]/g, '-').toLowerCase().trim();
// ----- Unit composition and wargear (p.lo): the same unit sizes, options, limits and costs as NewRecruit -----
// p.lo = { models: [{ name, key?, min, max, groups: [{ min, max, def, options: [{ items: [[name, n]], cost?, cap?: { total: most }, pool?, max? }] }],
//          fixed: [[name, n]], extras: [{ items, max, cost?, cap? }] }], unit?: { groups, fixed, extras },
//          tiers?: [{ modelKey: [min, max] }], role?: 'Leader' | 'Support', maxLeader?, maxSupport? }
// inst.counts: { modelKey: n }   inst.wg: { 'modelKey#group': [how many models take each option], 'modelKey#xN': n }
function loOf(info) { return (info && info.unit && info.unit.profile && info.unit.profile.lo) || null; }
const mKey = (m) => m.key || m.name;
function loTiers(lo) {
  return lo.tiers || [Object.fromEntries(lo.models.map((m) => [mKey(m), [m.min, m.max]]))];
}
// how many of each model: always one of the unit sizes the datasheet allows
function loCounts(inst, info) {
  const lo = loOf(info);
  const tiers = loTiers(lo);
  const want = lo.models.map((m) => { const v = inst.counts && inst.counts[mKey(m)]; return v === undefined ? null : v; });
  let best = null;
  tiers.forEach((t, ti) => {
    const r = lo.models.map((m) => t[mKey(m)] || [m.min, m.max]);
    const n = want.map((v, i) => (v === null ? r[i][0] : Math.max(r[i][0], Math.min(r[i][1], v))));
    const d = n.reduce((s, v, i) => s + (want[i] === null ? (ti ? 0.5 : 0) : Math.abs(v - want[i])), 0);
    if (!best || d < best.d) best = { d, n, ti };
  });
  return lo.models.map((m, i) => ({
    name: m.name, key: mKey(m), n: best.n[i], tier: best.ti,
    min: Math.min(...tiers.map((t) => (t[mKey(m)] || [m.min, m.max])[0])),
    max: Math.max(...tiers.map((t) => (t[mKey(m)] || [m.min, m.max])[1]))
  }));
}
// change one model count; going past what this unit size allows moves to the next size
function loSetCount(inst, info, key, v) {
  const lo = loOf(info);
  const now = loCounts(inst, info);
  const i = now.findIndex((c) => c.key === key);
  if (i < 0) return;
  const tiers = loTiers(lo).map((t) => lo.models.map((m) => t[mKey(m)] || [m.min, m.max]));
  const cur = now[i].n;
  let pick = null;
  if (v > cur) {
    tiers.forEach((r) => { if (r[i][1] >= v && (!pick || r[i][0] < pick[i][0])) pick = r; });
  } else if (v < cur) {
    tiers.forEach((r) => { if (r[i][0] <= v && (!pick || r[i][1] > pick[i][1])) pick = r; });
  }
  if (!pick) return;
  const n = v > cur ? Math.max(v, pick[i][0]) : Math.min(v, pick[i][1]);
  inst.counts = {};
  lo.models.forEach((m, j) => { inst.counts[mKey(m)] = j === i ? n : Math.max(pick[j][0], Math.min(pick[j][1], now[j].n)); });
}
// a limit that depends on the unit's size ({ "5": 1, "10": 2 })
function capAt(cap, total) {
  if (!cap) return Infinity;
  if (cap[total] !== undefined) return cap[total];
  const ks = Object.keys(cap).map(Number).sort((a, b) => a - b);
  let v = cap[ks[0]];
  ks.forEach((k) => { if (k <= total) v = cap[k]; });
  return v;
}
// every choice of the unit, cleaned up: counts add up, limits are kept, the default option takes the rest
function loState(inst, info) {
  const lo = loOf(info);
  const counts = loCounts(inst, info);
  const total = counts.reduce((s, c) => s + c.n, 0);
  const saved = inst.wg || {};
  const byId = {};   // how many took each option with a shared limit (option id -> count)
  const usedBy = (o) => (o.dec || []).reduce((a, d) => a + (byId[d] || 0), 0);
  const secs = lo.models.map((m, i) => ({ m, key: mKey(m), name: m.name, n: counts[i].n, count: counts[i] }));
  if (lo.unit) secs.push({ m: lo.unit, key: '@unit', name: '', n: 1, unit: true });
  secs.forEach((s) => {
    s.groups = (s.m.groups || []).map((g, gi) => {
      const k = s.key + '#' + gi;
      const per = Math.max(1, g.max || 1);
      const T = s.n * per;
      const sv = saved[k] || [];
      const caps = g.options.map((o) => Math.min(s.n * (o.max || 1), capAt(o.cap, total)));
      let left = T;
      const n = g.options.map((o, oi) => {
        if (oi === g.def) return 0;
        let v = Math.max(0, Math.min(sv[oi] || 0, caps[oi], left));
        // a limit other options use up ("1 heavy weapon per 5 models")
        if (o.dec) v = Math.min(v, Math.max(0, capAt(o.cap, total) - usedBy(o)));
        if (o.id !== undefined) byId[o.id] = v;
        left -= v;
        return v;
      });
      if (g.def >= 0) { n[g.def] = left; if (g.options[g.def].id !== undefined) byId[g.options[g.def].id] = left; }   // the default counts against shared limits too
      return { g, gi, k, n, caps, T, none: g.def >= 0 ? 0 : left };
    });
    s.extras = (s.m.extras || []).map((x, xi) => {
      const k = s.key + '#x' + xi;
      const cap = Math.min(s.n * (x.max || 1), capAt(x.cap, total));
      return { x, xi, k, cap, n: Math.max(0, Math.min(cap, saved[k] || 0)) };
    });
  });
  // options picked first can use up the limit of an option met earlier: take the excess back to the default
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    secs.forEach((s) => s.groups.forEach((sg) => sg.g.options.forEach((o, oi) => {
      if (!o.dec || oi === sg.g.def || !sg.n[oi]) return;
      const over = sg.n[oi] + usedBy(o) - capAt(o.cap, total);
      if (over <= 0) return;
      const cut = Math.min(over, sg.n[oi]);
      sg.n[oi] -= cut; byId[o.id] = sg.n[oi];
      if (sg.g.def >= 0) { sg.n[sg.g.def] += cut; const dfo = sg.g.options[sg.g.def]; if (dfo.id !== undefined) byId[dfo.id] = sg.n[sg.g.def]; } else sg.none += cut;
      changed = true;
    })));
    if (!changed) break;
  }
  // how many each option can have at most now: its own limit, less what the options sharing it have used
  secs.forEach((s) => s.groups.forEach((sg) => {
    sg.room = sg.g.options.map((o, oi) => (o.dec ? Math.max(0, Math.min(sg.caps[oi], capAt(o.cap, total) - usedBy(o))) : sg.caps[oi]));
  }));
  return { secs, total, counts };
}
// what each kind of model carries: [{ key, name, n, items: [{ name, count }] }]
function loItems(inst, info) {
  const st = loState(inst, info);
  return st.secs.map((s) => {
    // count: how many in total, models: how many models carry it, fixed: every model always has it
    const items = [];
    const add = (name, k, models, fixed) => {
      if (models <= 0) return;
      const ex = items.find((y) => loG(y.name) === loG(name));
      if (ex) { ex.count += k * models; ex.models += models; ex.fixed = ex.fixed && fixed; } else items.push({ name, count: k * models, models, fixed });
    };
    (s.m.fixed || []).forEach(([name, k]) => add(name, k, s.n, true));
    s.groups.forEach((sg) => sg.g.options.forEach((o, oi) => o.items.forEach(([name, k]) => add(name, k, sg.n[oi], sg.g.options.length === 1))));
    s.extras.forEach((sx) => sx.x.items.forEach(([name, k]) => add(name, k, sx.n, false)));
    return { key: s.key, name: s.name, n: s.n, unit: !!s.unit, items };
  });
}
// points the chosen wargear costs on top of the unit (a storm shield +5 per model...)
function loCost(inst, info) {
  if (!loOf(info)) return 0;
  const st = loState(inst, info);
  let c = 0;
  st.secs.forEach((s) => {
    s.groups.forEach((sg) => sg.g.options.forEach((o, oi) => { c += (o.cost || 0) * sg.n[oi]; }));
    s.extras.forEach((sx) => { c += (sx.x.cost || 0) * sx.n; });
  });
  return c;
}
// inst.gear keeps the names of everything carried, for the weapon tables and the rules it gives
function loSyncGear(inst, info) {
  const names = [];
  loItems(inst, info).forEach((m) => m.items.forEach((it) => { if (!names.some((x) => loG(x) === loG(it.name))) names.push(it.name); }));
  inst.gear = names;
}
// set how many models take an option (the default option gets the rest); a single model just switches
function loSetOption(inst, info, k, oi, v) {
  const st = loState(inst, info);
  let sg = null;
  st.secs.forEach((s) => s.groups.forEach((g) => { if (g.k === k) sg = g; }));
  if (!sg) return;
  const arr = sg.n.slice();
  if (sg.T === 1) { arr.fill(0); if (oi >= 0) arr[oi] = 1; } else arr[oi] = Math.max(0, v);
  if (sg.g.def >= 0) arr[sg.g.def] = 0;
  inst.wg = Object.assign({}, inst.wg, { [k]: arr });
}


// ----- rule names and game terms (shared by the list editor and the Combat Simulation) -----
// "Sustained Hits 2" -> "Sustained Hits", "anti-infantry 4+" -> "Anti"
function ruleBase(name) {
  if (/^anti-/i.test(name)) return 'Anti';
  if (/^hunter\b/i.test(name)) return 'Hunter';
  return name.replace(/\s*\(.*\)$/, '').replace(/\*+$/, '')
    .replace(/\s+(\d*D\d+(\+\d+)?|\d+\+?|\d+"|X\+?|X")$/i, '').trim();
}

// Warhammer terms in rule text turn blue: [PISTOL], NECRONS, Critical Hit, Hit roll, Command phase...
const TERMS = [
  'Critical Hits?', 'Critical Wounds?', 'Hit rolls?', 'Wound rolls?', 'Charge rolls?', 'Advance rolls?', 'Damage rolls?',
  'saving throws?', 'invulnerable saves?', 'mortal wounds?', 'Psychic Attacks?', 'Leadership tests?', 'Battle-shock(?:ed)? tests?',
  'Battle-shocked', 'Battle-shock step', 'Battle-shock', 'Desperate Escape tests?', 'hazard rolls?',
  'Command phase', 'Movement phase', 'Shooting phase', 'Charge phase', 'Fight phase', 'Reinforcements step',
  'Declare Battle Formations step', 'Resolve Pre-battle Abilities step', 'Muster Armies step', 'Select Targets step',
  'Allocation Order step', 'Resolve Fights First Combats step',
  'Normal moves?', 'Advance moves?', 'Fall Back moves?', 'Charge moves?', 'Pile-in moves?', 'Consolidation moves?',
  'ingress moves?', 'scout moves?', 'emergency disembark moves?', 'Remained Stationary', 'Fell Back', 'Advanced', 'Advances',
  'Engagement Range', 'Benefit of Cover', 'Strategic Reserves', 'Reserves', 'Starting Strength', 'Below Half-strength',
  'Objective Control', 'objective markers?', 'No Man\'s Land', 'deployment zones?',
  'Move characteristic', 'Strength characteristic', 'Damage characteristic', 'Attacks characteristic', 'Leadership characteristic',
  'Armour Penetration', 'Toughness', 'Wounds Remaining',
  'Stratagems?', 'Fire Overwatch', 'Heroic Intervention', 'Smokescreen', 'Rapid Ingress', 'Command Re-roll', 'Counter-offensive', 'Epic Challenge', 'Insane Bravery', 'Crushing Impact', 'snap shooting', 'Warlord', 'attached units?', 'bodyguard units?', 'Bodyguard',
  'Reanimation Protocols', 'Feel No Pain(?: \\d\\+)?', 'Deep Strike', 'Deadly Demise', 'Fights First', 'Lone Operative',
  'Stealth', 'Scouts(?: \\d+")?', 'Infiltrators', 'Leader', 'Hover', 'Super-heavy Walker', 'Aura', 'Epic Hero',
  'once per battle round', 'once per battle', 'once per turn', 'CP'
];
const TERM_RE = new RegExp('\\[[^\\]]+\\]|\\b(?:' + TERMS.join('|') + ')(?![\\w-])', 'gi');
const CAPS_RE = /(?<![\wÀ-ÿ])[A-ZÀ-Þ][A-ZÀ-Þ'’\-]*[A-ZÀ-Þ](?:[ -][A-ZÀ-Þ][A-ZÀ-Þ'’\-]*[A-ZÀ-Þ])*(?![\wÀ-ÿ])/g;   // keywords like NECRONS, EPIC HERO
// "[SUSTAINED HITS X]", "Sustained Hits 1" and "Sustained Hits" are the same rule
const ruleKey = (w) => ruleBase(w.replace(/^\[|\]$/g, '').replace(/ \(Aura\)$/, '')).toLowerCase();
const sameRule = (a, b) => ruleKey(a) === ruleKey(b);

const createDialog = document.getElementById('CreateListDialog');
if (createDialog) {
  document.getElementById('CreateListButton').addEventListener('click', () => {
    createDialog.showModal();
  });
  document.getElementById('CloseCreateList').addEventListener('click', () => {
    createDialog.close();
  });
  // Clicking the dimmed area outside the box closes it (Esc works automatically).
  createDialog.addEventListener('click', (e) => {
    if (e.target === createDialog) createDialog.close();
  });
}

// ---------- Faction -> sub-faction -> setup ----------
if (createDialog) {
  const nameField = document.getElementById('NameField');
  const factionView = document.getElementById('FactionView');
  const subView = document.getElementById('SubFactionView');
  const setupView = document.getElementById('SetupView');
  const battleView = document.getElementById('BattleView');
  const detachView = document.getElementById('DetachView');
  const dispoView = document.getElementById('DispoView');

  const factionList = document.getElementById('FactionList');
  const subTitle = document.getElementById('SubFactionTitle');
  const subList = document.getElementById('SubFactionList');
  const selectedFaction = document.getElementById('SelectedFaction');

  const chevronSvg = '<svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const eyeSvg = '<svg class="row-eye" viewBox="0 0 24 24" aria-hidden="true"><path d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12z" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="3.3" fill="currentColor"/></svg>';

  let sizes = null;   // data/battle-sizes.json
  let chosen = null;  // { group, faction } picked on the first screens
  let draft = {};     // the guided setup in progress

  // Screens: 'factions' | 'sub' | 'setup' | 'battle' | 'detach' | 'dispo'.
  // The List Name field only shows on 'factions' and 'setup'.
  function show(screen) {
    nameField.hidden = !(screen === 'factions' || screen === 'setup');
    factionView.hidden = screen !== 'factions';
    subView.hidden = screen !== 'sub';
    setupView.hidden = screen !== 'setup';
    battleView.hidden = screen !== 'battle';
    detachView.hidden = screen !== 'detach';
    dispoView.hidden = screen !== 'dispo';
  }

  // ----- Groups and factions (from data/index.json) -----
  loadJson('index.json').then((index) => {
    index.groups.forEach((group) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'faction-item';
      btn.innerHTML = '<span class="faction-name"></span><span class="faction-sub"></span>' + chevronSvg;
      btn.querySelector('.faction-name').textContent = group.name;
      btn.querySelector('.faction-sub').textContent = group.factions.length + ' sub-factions';
      btn.addEventListener('click', () => showSubFactions(group));
      li.appendChild(btn);
      factionList.appendChild(li);
    });
  }).catch(() => addNote(factionList, DATA_ERROR));

  function showSubFactions(group) {
    subTitle.textContent = group.name;
    subList.innerHTML = '';
    let lastPrefix = null;
    group.factions.forEach((faction) => {
      if ((faction.prefix || '') !== (lastPrefix || '')) {
        lastPrefix = faction.prefix || '';
        const h = document.createElement('li');
        h.className = 'faction-subhead';
        h.textContent = lastPrefix || 'Other ' + group.name + ' factions';
        subList.appendChild(h);
      }
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'faction-item simple';
      btn.innerHTML = '<span class="faction-name"></span>' + chevronSvg;
      btn.querySelector('.faction-name').textContent = faction.name;
      btn.addEventListener('click', () => {
        chosen = { group, faction };
        selectedFaction.textContent = facLabel(group, faction);
        show('setup');
      });
      li.appendChild(btn);
      subList.appendChild(li);
    });
    show('sub');
  }

  document.getElementById('BackToFactions').addEventListener('click', () => show('factions'));
  // The Faction box on the setup screen lets you pick a different faction.
  document.getElementById('FactionSelect').addEventListener('click', () => show('factions'));

  // ----- Saving the new list and opening the editor -----
  // Lists only store ids; the editor looks the names up in the data files.
  function finish(extra) {
    const list = Object.assign({
      name: document.getElementById('ListName').value.trim() || 'Unnamed list',
      factionId: chosen ? chosen.faction.id : '',
      mode: draft.mode
    }, extra);
    try { sessionStorage.setItem('newList', JSON.stringify(list)); } catch (e) {}
    window.location.href = 'listeditor.html';
  }

  // Army Roster / Crusade Force: skip straight to the editor, or start the guided setup.
  document.querySelectorAll('[data-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      draft = { mode: btn.dataset.mode, detachments: [] };
      if (document.getElementById('SkipSetup').checked) { finish({}); return; }
      show('battle');
    });
  });

  // ----- Battle size (from data/battle-sizes.json) -----
  const battleList = document.getElementById('BattleList');
  const customPts = document.getElementById('CustomPts');
  const customNext = document.getElementById('CustomNext');

  loadJson('battle-sizes.json').then((data) => {
    sizes = data;
    data.sizes.forEach((size) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'faction-item simple flush';
      btn.innerHTML = '<span class="faction-name"></span>' + chevronSvg;
      btn.querySelector('.faction-name').textContent = size.name;
      btn.addEventListener('click', () => startDetachments(size));
      li.appendChild(btn);
      battleList.appendChild(li);
    });
  }).catch(() => addNote(battleList, DATA_ERROR));

  customPts.addEventListener('input', () => {
    customNext.disabled = !(parseInt(customPts.value, 10) > 0);
  });
  customNext.addEventListener('click', () => {
    if (!sizes) return;
    const points = parseInt(customPts.value, 10);
    startDetachments({
      id: 'custom',
      name: 'Custom (' + points + ' Point limit)',
      points: points,
      detachmentPoints: sizes.custom.detachmentPoints
    });
  });
  document.getElementById('BackFromBattle').addEventListener('click', () => show('setup'));

  // ----- Detachments (from the faction's file) -----
  const detachList = document.getElementById('DetachList');
  const detachCounter = document.getElementById('DetachCounter');
  const detachNext = document.getElementById('DetachNext');

  function updateDetachments() {
    const total = draft.detachments.reduce((sum, d) => sum + d.points, 0);
    if (draft.size && draft.size.colloseum) {
      // Colloseum: exactly one detachment, and detachments cost nothing
      detachCounter.textContent = '';   // no Detachment Points in the Colloseum
      detachNext.disabled = draft.detachments.length !== 1;
      detachCounter.classList.remove('over');
    } else {
      detachCounter.textContent = total + ' / ' + draft.budget + ' Detachment Points';
      detachNext.disabled = !(total > 0 && total <= draft.budget);
      detachCounter.classList.toggle('over', total > draft.budget); // turns red when over the limit
    }
    detachList.querySelectorAll('.detach-row').forEach((row) => {
      const on = draft.detachments.some((d) => d.id === row.dataset.id);
      row.classList.toggle('selected', on);
      row.setAttribute('aria-pressed', on);
    });
  }

  async function startDetachments(size) {
    draft.size = size;
    draft.budget = size.detachmentPoints;
    draft.detachments = [];
    draft.data = null;
    detachList.innerHTML = '';
    detachView.scrollTop = 0;
    show('detach');
    updateDetachments();

    if (!chosen.faction.file) {
      addNote(detachList, 'No detachments have been added for this faction yet.');
      return;
    }
    try {
      draft.data = await loadJson(chosen.faction.file);
    } catch (e) {
      addNote(detachList, DATA_ERROR);
      return;
    }

    // Detachments that cost more than the whole budget can never be taken, so they're not listed.
    const colloseum = !!size.colloseum;
    draft.data.detachments.filter((d) => colloseum || d.points <= draft.budget).forEach((det) => {
      const li = document.createElement('li');
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'detach-row';
      row.dataset.id = det.id;
      row.innerHTML = '<span class="name"></span>' + (colloseum ? '' : '<span class="pts">' + det.points +
        ' Detachment Points</span>') + eyeSvg + '<span class="circle"></span>';
      row.querySelector('.name').textContent = det.name;
      // the eye shows the detachment's rules instead of picking the row
      row.querySelector('.row-eye').addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        openRulesWindow(det.name, 'Detachment Rule', await detachmentRules(chosen.faction.file, draft.data, det));
      });
      row.addEventListener('click', () => {
        const at = draft.detachments.findIndex((d) => d.id === det.id);
        if (at >= 0) draft.detachments.splice(at, 1);
        else if (colloseum) draft.detachments = [det];   // only one in the Colloseum
        else draft.detachments.push(det);
        updateDetachments();
      });
      li.appendChild(row);
      detachList.appendChild(li);
    });
  }

  document.getElementById('BackFromDetach').addEventListener('click', () => show('battle'));

  // ----- Force disposition (from the faction's file) -----
  const dispoList = document.getElementById('DispoList');

  detachNext.addEventListener('click', () => {
    dispoList.innerHTML = '';
    allowedDispositions(draft.data, draft.detachments).forEach((dispo) => {
      const li = document.createElement('li');
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'detach-row';
      row.innerHTML = dispoIcon(dispo.icon) + '<span class="name"></span>' + eyeSvg + '<span class="circle"></span>';
      row.querySelector('.name').textContent = dispo.name;
      // Picking one finishes the setup.
      row.addEventListener('click', () => {
        finish({
          battleSize: draft.size.id,
          customPoints: draft.size.id === 'custom' ? draft.size.points : undefined,
          detachments: draft.detachments.map((d) => d.id),
          dispo: dispo.id
        });
      });
      li.appendChild(row);
      dispoList.appendChild(li);
    });
    show('dispo');
  });
  document.getElementById('BackFromDispo').addEventListener('click', () => show('detach'));

  // Always reopen on the first screen.
  createDialog.addEventListener('close', () => {
    show('factions');
    customPts.value = '';
    customNext.disabled = true;
  });
}

// ---------- index.html: My Lists (lists saved in this browser) ----------
if (document.getElementById('MyLists')) initMyLists();

function initMyLists() {
  const area = document.getElementById('ListsArea');
  const myLists = document.getElementById('MyLists');
  const filter = document.getElementById('FactionFilter');
  const search = document.getElementById('ListSearch');
  const delBtn = document.getElementById('DeleteSelected');
  const delLabel = document.getElementById('DeleteLabel');
  const groupFaction = document.getElementById('GroupFaction');
  const groupDispo = document.getElementById('GroupDispo');
  const sortAlpha = document.getElementById('SortAlpha');

  const triSvg = '<svg class="group-tri" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h18l-9 12z" fill="currentColor"/></svg>';
  const copySvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="8" y="7" width="12" height="15" rx="2"/><path d="M5 17V4a2 2 0 0 1 2-2h8M11 12h6M11 16h6"/></g></svg>';
  const trashSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v8M14 10v8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  const selected = new Set();   // ids of lists picked with Ctrl/Shift-click
  const collapsed = new Set();  // group names that are folded shut
  let index = null;
  let renderToken = 0;

  const readLists = () => {
    try { return JSON.parse(localStorage.getItem('lists') || '[]'); } catch (e) { return []; }
  };
  const writeLists = (lists) => {
    try { localStorage.setItem('lists', JSON.stringify(lists)); } catch (e) {}
  };

  function findFaction(id) {
    if (index) {
      for (const g of index.groups) {
        const f = g.factions.find((x) => x.id === id);
        if (f) return { group: g, faction: f };
      }
    }
    return null;
  }

  // total points of a saved list, worked out from its faction file
  const factionFiles = {};
  async function listPoints(list) {
    if (typeof list.total === 'number') return list.total;   // saved by the editor (model counts, enhancements...)
    const found = findFaction(list.factionId);
    if (!found || !found.faction.file) return null;
    const file = found.faction.file;
    if (!factionFiles[file]) factionFiles[file] = loadJson(file).catch(() => null);
    const data = await factionFiles[file];
    if (!data) return null;
    const pts = {};
    data.categories.forEach((c) => c.units.forEach((u) => { pts[u.id] = u.points; }));
    (data.enhancements || []).forEach((e) => { pts[e.id] = e.points; });
    return (list.units || []).reduce((sum, u) => sum + (pts[u.unit] || 0) + (u.enh ? pts[u.enh] || 0 : 0), 0);
  }

  function factionName(id) {
    const found = findFaction(id);
    if (found) return facLabel(found.group, found.faction);
    return id || 'No faction';
  }

  async function dispoName(list) {
    const entry = (list.config || []).find((e) => e.type === 'dispo' && e.dispo);
    const dispoId = entry ? entry.dispo : list.dispo;
    if (!dispoId) return 'No force disposition';
    const found = findFaction(list.factionId);
    if (found && found.faction.file) {
      try {
        const data = await loadJson(found.faction.file);
        const d = data.dispositions.find((x) => x.id === dispoId);
        if (d) return d.name;
      } catch (e) {}
    }
    return dispoId;
  }

  function timeAgo(iso) {
    const secs = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
    if (!iso || isNaN(secs)) return '';
    if (secs < 60) return 'just now';
    const mins = Math.floor(secs / 60);
    if (mins < 60) return mins + (mins === 1 ? ' minute ago' : ' minutes ago');
    const hours = Math.floor(mins / 60);
    if (hours < 24) return hours + (hours === 1 ? ' hour ago' : ' hours ago');
    const days = Math.floor(hours / 24);
    if (days < 30) return days + (days === 1 ? ' day ago' : ' days ago');
    return new Date(iso).toLocaleDateString();
  }

  function openList(list) {
    try { sessionStorage.setItem('newList', JSON.stringify(list)); } catch (e) {}
    window.location.href = 'listeditor.html';
  }

  function duplicateList(list) {
    const copy = Object.assign({}, list, {
      id: 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: list.name + ' (copy)',
      updatedAt: new Date().toISOString()
    });
    writeLists([...readLists(), copy]);
    render();
  }

  // asks before deleting, in a small window like the original site ("Dont ask again" lasts for this session)
  function confirmDelete(subject, then) {
    let skip = false;
    try { skip = sessionStorage.getItem('skipDeleteConfirm') === '1'; } catch (e) {}
    if (skip) { then(); return; }
    const dlg = document.createElement('dialog');
    dlg.className = 'confirm-dlg';
    dlg.innerHTML = '<p class="cd-title"></p><p class="cd-text">The list will be deleted from this browser.</p>' +
      '<label class="check-row cd-check"><input type="checkbox"><span>Dont ask again (for this session)</span></label>' +
      '<div class="cd-btns"><button type="button" class="cd-btn" data-ok>Yes</button><button type="button" class="cd-btn">Cancel</button></div>';
    const title = dlg.querySelector('.cd-title');
    title.append(subject.label);
    if (subject.name) { const b = document.createElement('b'); b.textContent = subject.name; title.append(b); }
    title.append('?');
    if (subject.many) dlg.querySelector('.cd-text').textContent = 'The lists will be deleted from this browser.';
    document.body.appendChild(dlg);
    const close = (ok) => {
      if (ok && dlg.querySelector('input').checked) { try { sessionStorage.setItem('skipDeleteConfirm', '1'); } catch (e) {} }
      dlg.close();
      dlg.remove();
      if (ok) then();
    };
    dlg.querySelectorAll('.cd-btn').forEach((b) => b.addEventListener('click', () => close(b.hasAttribute('data-ok'))));
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(false); });
    dlg.addEventListener('click', (e) => { if (e.target === dlg) close(false); });
    dlg.showModal();
    dlg.querySelector('[data-ok]').focus();
  }

  function deleteLists(ids, subject) {
    confirmDelete(subject, () => {
      writeLists(readLists().filter((l) => !ids.includes(l.id)));
      ids.forEach((id) => selected.delete(id));
      render();
    });
  }

  async function render() {
    const token = ++renderToken;
    const all = readLists();
    selected.forEach((id) => { if (!all.some((l) => l.id === id)) selected.delete(id); });
    area.hidden = all.length === 0;

    // faction filter: "Any" plus the factions that have saved lists
    const current = filter.value;
    const present = [...new Set(all.map((l) => l.factionId || '_none'))];
    filter.innerHTML = '<option value="">Any</option>';
    present.forEach((key) => {
      const o = document.createElement('option');
      o.value = key;
      o.textContent = key === '_none' ? 'No faction' : factionName(key);
      filter.appendChild(o);
    });
    filter.value = present.includes(current) ? current : '';

    const q = search.value.trim().toLowerCase();
    const lists = all
      .filter((l) => !filter.value || (l.factionId || '_none') === filter.value)
      .filter((l) => !q || l.name.toLowerCase().includes(q))
      .sort(sortAlpha.checked
        ? (a, b) => a.name.localeCompare(b.name)
        : (a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

    // grouped by faction (default) or by force disposition
    const groups = new Map();
    for (const l of lists) {
      const label = groupDispo.checked ? await dispoName(l) : factionName(l.factionId);
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label).push(l);
    }
    if (token !== renderToken) return; // a newer render has taken over

    myLists.innerHTML = '';
    [...groups.keys()].sort((a, b) => a.localeCompare(b)).forEach((label) => {
      const card = document.createElement('section');
      card.className = 'list-group' + (collapsed.has(label) ? ' collapsed' : '');

      const head = document.createElement('button');
      head.type = 'button';
      head.className = 'group-head';
      head.innerHTML = '<span class="group-name"></span>' + triSvg;
      head.querySelector('.group-name').textContent = label;
      head.addEventListener('click', () => {
        if (collapsed.has(label)) collapsed.delete(label); else collapsed.add(label);
        card.classList.toggle('collapsed');
      });
      card.appendChild(head);

      groups.get(label).forEach((list) => {
        const row = document.createElement('div');
        row.className = 'list-row' + (selected.has(list.id) ? ' selected' : '');
        row.tabIndex = 0;
        row.setAttribute('role', 'button');
        row.innerHTML = '<span class="list-name"></span><span class="list-time"></span>' +
          '<button class="row-btn" type="button" data-act="copy" aria-label="Duplicate list">' + copySvg + '</button>' +
          '<button class="row-btn" type="button" data-act="delete" aria-label="Delete list">' + trashSvg + '</button>';
        row.querySelector('.list-name').textContent = list.name;
        listPoints(list).then((n) => {
          if (n === null) return;
          const pill = document.createElement('span');
          pill.className = 'pts-pill small list-pts';
          pill.textContent = n + ' pts';
          row.querySelector('.list-name').appendChild(pill);
        });
        row.querySelector('.list-time').textContent = timeAgo(list.updatedAt);

        row.addEventListener('click', (e) => {
          const act = e.target.closest('.row-btn');
          if (act) {
            if (act.dataset.act === 'copy') duplicateList(list);
            else deleteLists([list.id], { label: 'Delete List: ', name: list.name });
          } else if (e.ctrlKey || e.metaKey || e.shiftKey) {
            // Ctrl / Cmd / Shift + click picks lists for "Delete N Lists"
            if (selected.has(list.id)) selected.delete(list.id); else selected.add(list.id);
            row.classList.toggle('selected');
            updateDelete();
          } else {
            openList(list);
          }
        });
        row.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' && e.target === row) openList(list);
        });
        card.appendChild(row);
      });
      myLists.appendChild(card);
    });
    updateDelete();
  }

  function updateDelete() {
    delBtn.hidden = selected.size === 0;
    delLabel.textContent = 'Delete ' + selected.size + ' Lists';
  }

  delBtn.addEventListener('click', () => {
    deleteLists([...selected], { label: 'Delete ' + selected.size + ' Lists', many: true });
  });
  filter.addEventListener('change', render);
  search.addEventListener('input', render);
  sortAlpha.addEventListener('change', render);
  // the two grouping boxes work like a choice: faction (default) or force disposition
  groupFaction.addEventListener('change', () => { if (groupFaction.checked) groupDispo.checked = false; render(); });
  groupDispo.addEventListener('change', () => { if (groupDispo.checked) groupFaction.checked = false; render(); });
  window.addEventListener('pageshow', render); // coming back from the editor

  loadJson('index.json').then((data) => { index = data; render(); }).catch(() => {});
  render();
}

// ---------- listeditor.html ----------
const listEditor = document.getElementById('ListEditor');
if (listEditor) initEditor();

async function initEditor() {
  let list = { name: 'Unnamed list', factionId: '', mode: '' };
  try {
    const saved = sessionStorage.getItem('newList');
    if (saved) list = JSON.parse(saved);
  } catch (e) {}

  // Look up everything the list refers to by id.
  let index = null, sizes = null, factionData = null, group = null, faction = null;
  let coreRules = null, factionRules = null, stratData = null;
  try {
    index = await loadJson('index.json');
    sizes = await loadJson('battle-sizes.json');
    index.groups.forEach((g) => g.factions.forEach((f) => {
      if (f.id === list.factionId) { group = g; faction = f; }
    }));
    if (faction && faction.file) factionData = await loadJson(faction.file);
    // rule summaries: data/rules/core.json for everyone, data/rules/<faction>.json for the faction
    try { coreRules = await loadJson('rules/core.json'); } catch (e) {}
    try { stratData = await loadJson('stratagems.json'); } catch (e) {}
    // a Space Marine chapter uses the shared Space Marine rules plus its own (factionData.rules)
    if (faction && faction.file) {
      const files = (factionData && factionData.rules) || [faction.file.replace(/^factions\//, 'rules/')];
      factionRules = {};
      for (const f of files) {
        let r = null;
        try { r = await loadJson(f); } catch (e) {}
        if (!r) continue;
        Object.keys(r).forEach((k) => {
          if (r[k] && typeof r[k] === 'object' && !Array.isArray(r[k])) {
            factionRules[k] = factionRules[k] || {};
            Object.keys(r[k]).forEach((kk) => {
              const v = r[k][kk];
              factionRules[k][kk] = v && typeof v === 'object' && !Array.isArray(v) ? Object.assign({}, factionRules[k][kk], v) : v;
            });
          } else if (Array.isArray(r[k]) && Array.isArray(factionRules[k])) factionRules[k] = factionRules[k].concat(r[k]);
          else factionRules[k] = r[k];
        });
      }
    }
  } catch (e) {
    console.warn(DATA_ERROR);
  }

  const factionLabel = faction ? facLabel(group, faction) : list.factionId;

  document.getElementById('EditorListName').textContent = list.name;
  listEditor.querySelectorAll('.faction-title').forEach((el) => { el.textContent = factionLabel; });
  listEditor.querySelectorAll('.mode-name').forEach((el) => { el.textContent = list.mode; });

  // ----- What the list contains (recalculated by refresh() after every change) -----
  // list.config holds the Configuration rows. Every row is its own entry, so rows can be
  // duplicated and deleted: { id, type: 'battle' | 'detachment' | 'dispo' | 'show', ...value }
  const SHOW_OPTIONS = [
    ['crucible', 'Crucible Characters'], ['legends', 'Legends'],
    ['unaligned', 'Unaligned Forces'], ['fortifications', 'Unaligned Fortifications']
  ];
  const showDefaults = () => ({ crucible: true, legends: true, unaligned: true, fortifications: true });
  const TYPE_ORDER = ['battle', 'detachment', 'dispo', 'show'];
  const TYPE_LABEL = {
    battle: 'Battle Size', detachment: 'Detachment', dispo: 'Force Disposition', show: 'Show/Hide Options'
  };
  const TYPE_ERROR = { battle: 'battle-size', detachment: 'detachment', dispo: 'force-disposition' };
  const BATTLE = ['Battle Size', 'Battle Size'];
  const DETACH = ['Detachment', 'Detachment'];
  const DISPO = ['Force Disposition', 'Force Disposition'];
  const CHARACTER = ['Roster', 'Character'];
  let seq = 0;
  const newId = () => 'c' + Date.now().toString(36) + (seq++);
  const blankEntry = (type) => ({
    battle: { size: null }, detachment: { picks: [] }, dispo: { dispo: null }, show: { show: showDefaults() }
  })[type];
  let openId = null;   // the Configuration row whose details panel is open
  let openUnitId = null;   // the unit whose details panel is open

  // lists made before rows were separate entries are converted once
  if (!Array.isArray(list.config)) {
    list.config = [
      { id: newId(), type: 'battle', size: list.battleSize || null, customPoints: list.customPoints },
      { id: newId(), type: 'detachment', picks: list.detachments || [] },
      { id: newId(), type: 'dispo', dispo: list.dispo || null },
      { id: newId(), type: 'show', show: list.show || {} }
    ];
    ['battleSize', 'customPoints', 'detachments', 'dispo', 'show'].forEach((k) => { delete list[k]; });
  }
  list.config.forEach((e) => { if (e.type === 'show') e.show = Object.assign(showDefaults(), e.show); });

  // list.units holds the units added from the sidebar. Every unit is its own entry
  // ({ id, unit }) so it can be duplicated and deleted, like the Configuration rows.
  list.units = list.units || [];
  const unitIndex = {};   // unit id -> { unit, cat }
  ((factionData && factionData.categories) || []).forEach((cat) => {
    cat.units.forEach((unit) => { unitIndex[unit.id] = { unit: unit, cat: cat }; });
  });

  // lists saved before Unit Composition existed: keep the single models' weapon picks (from inst.gear)
  list.units.forEach((inst) => {
    const info = unitIndex[inst.unit];
    if (!loOf(info) || inst.wg || !inst.gear) return;
    const had = new Set(inst.gear.map(loG));
    const wg = {};
    loState(inst, info).secs.forEach((sec) => sec.groups.forEach((sg) => {
      if (sg.T !== 1 || sg.g.options.length < 2) return;
      let best = -1, len = -1;
      sg.g.options.forEach((o, oi) => { if (o.items.length > len && o.items.every(([n]) => had.has(loG(n)))) { best = oi; len = o.items.length; } });
      if (best >= 0 && best !== sg.g.def) wg[sg.k] = sg.g.options.map((o, oi) => (oi === best ? 1 : 0));
    }));
    if (Object.keys(wg).length) inst.wg = wg;
  });

  const state = {};
  const entryById = (id) => list.config.find((e) => e.id === id);
  const entriesOf = (type) => list.config.filter((e) => e.type === type);

  function addEntry(type) {
    const entry = Object.assign({ id: newId(), type: type }, blankEntry(type));
    let at = -1;   // goes after the last row of its own kind, else in the usual order
    list.config.forEach((e, i) => {
      if (e.type === type || (at < 0 || list.config[at].type !== type) && TYPE_ORDER.indexOf(e.type) < TYPE_ORDER.indexOf(type)) at = i;
    });
    list.config.splice(at + 1, 0, entry);
    return entry;
  }

  function sizeOf(e) {
    if (e.size === 'custom') {
      // a custom limit uses the unit limits of the largest standard size that fits under it
      const fits = sizes ? sizes.sizes.filter((s) => s.points <= e.customPoints) : [];
      const like = fits.length ? fits[fits.length - 1] : (sizes && sizes.sizes[0]);
      return {
        name: 'Custom (' + e.customPoints + ' Point limit)',
        budget: sizes ? sizes.custom.detachmentPoints : 0,
        points: e.customPoints,
        scale: like ? like.unitLimits : null
      };
    }
    const s = sizes && e.size ? sizes.sizes.find((x) => x.id === e.size) : null;
    return s ? { name: s.name, budget: s.detachmentPoints, points: s.points, scale: s.unitLimits, colloseum: !!s.colloseum } : null;
  }
  // how many of a unit are allowed depends on the battle size (for example 2 becomes 3 at 2000 pts)
  const scaleLimit = (max) => (state.scale && state.scale[max] !== undefined ? state.scale[max] : max);
  const picksOf = (e) => factionData
    ? e.picks.map((id) => factionData.detachments.find((d) => d.id === id)).filter(Boolean)
    : [];
  // in the Colloseum every detachment costs 0 Detachment Points
  const detCost = (d) => (state.colloseum ? 0 : d.points);
  const ptsOf = (e) => picksOf(e).reduce((sum, d) => sum + detCost(d), 0);

  // the enhancement a unit has (only if its detachment is picked) and the unit's points with it
  function enhOf(inst) {
    if (!inst.enh || !factionData) return null;
    const e = (factionData.enhancements || []).find((x) => x.id === inst.enh);
    return e && (state.picked || []).some((d) => d.id === e.detachment) ? e : null;
  }
  // how many models of each kind the unit has (the boxes in Unit Composition), and in total
  function modelCounts(inst, info) {
    if (loOf(info)) return loCounts(inst, info);
    const cs = (info.unit.profile && info.unit.profile.counts) || [];
    return cs.map((c) => {
      const want = inst.counts && inst.counts[c.name] !== undefined ? inst.counts[c.name] : c.min;
      return { name: c.name, min: c.min, max: c.max, n: Math.min(c.max, Math.max(c.min, want)) };
    });
  }
  const modelTotal = (inst, info) => {
    const cs = modelCounts(inst, info);
    return cs.length ? cs.reduce((s, c) => s + c.n, 0) : 1;
  };
  // the unit's cost: depends on how many models it has, and in 11th edition also on how many
  // copies of the same datasheet are in the army (the 3rd Lokhust Destroyers cost more)
  function basePts(inst, info) {
    const u = info.unit;
    const opts = u.pointsOptions;
    if (!opts || !opts.length) return u.points;
    const n = modelTotal(inst, info);
    const same = (state.units || []).filter((x) => x.inst.unit === inst.unit);
    let copy = same.findIndex((x) => x.inst === inst) + 1;
    if (copy <= 0) copy = same.length + 1;
    const fits = (o) => (o.unit_count_min == null || copy >= o.unit_count_min) && (o.unit_count_max == null || copy <= o.unit_count_max);
    let pool = opts.filter(fits);
    if (!pool.length) pool = opts;
    const o = pool.find((x) => n >= x.models && n <= (x.models_max || x.models)) ||
      pool.find((x) => x.models >= n) || pool[pool.length - 1];
    return o.cost;
  }
  // ----- Crucible champions: a base datasheet plus one Specialism, one Ability and picked weapons -----
  const cruOf = (info) => info && info.unit.profile && info.unit.profile.crucible;
  const cruState = (inst) => inst.crucible || (inst.crucible = { spec: null, ability: null, weapons: [] });
  const cruSpec = (inst, info) => { const c = cruOf(info); return c && inst.crucible && c.specialisms.find((x) => x.name === inst.crucible.spec); };
  const wBase = (n) => n.split(' – ')[0];
  // the keywords the model has with its Specialism (Ophydian Lord adds DESTROYER CULT)
  const cruKeywords = (inst, info) => (info.unit.profile.keywords || []).concat((cruSpec(inst, info) || {}).addKeywords || []);
  // the weapons it may pick: those with no keyword note, or with one of its keywords
  function cruWeapons(inst, info) {
    const p = info.unit.profile, kws = cruKeywords(inst, info), spec = cruSpec(inst, info) || {};
    const fit = (w) => !w.only || kws.includes(w.only);
    const ranged = spec.noRanged ? [] : p.ranged.filter(fit).map((w) => wBase(w.name));
    const melee = p.melee.filter(fit).map((w) => wBase(w.name));
    return { ranged: [...new Set(ranged)], melee: [...new Set(melee)] };
  }
  function cruPts(inst, info) {
    const c = cruOf(info);
    if (!c || !inst.crucible) return 0;
    const extra = Math.max(0, (inst.crucible.weapons || []).length - (c.freeWeapons || 2)) * (c.extraWeapon || 5);
    return ((cruSpec(inst, info) || {}).cost || 0) + extra;
  }
  // its choices work like rules on the datacard: the Specialism changes stats, United in Destruction its unit's weapons
  function crucibleMods(inst) {
    const info = unitIndex[inst.unit];
    if (!cruOf(info) || !inst.crucible) return [];
    const out = [];
    const spec = cruSpec(inst, info);
    if (spec) out.push({ rule: spec.name, from: [bareId(inst.unit)], target: 'self', set: spec.set, addKeywords: spec.addKeywords, addRule: spec.addRule });
    if (inst.crucible.ability === 'United In Destruction') out.push({ rule: 'United In Destruction', from: [bareId(inst.unit)], when: 'leading', meleeKeywords: ['lethal hits'] });
    return out;
  }
  const leadsOf = (info, inst) => {
    const spec = inst && cruSpec(inst, info);
    return (spec && spec.leads) || (info.unit.profile && info.unit.profile.leads);
  };
  const instPts = (inst, info) => basePts(inst, info) + ((enhOf(inst) || {}).points || 0) + cruPts(inst, info) + loCost(inst, info);

  function compute() {
    const first = entriesOf('battle').map(sizeOf).find(Boolean);
    state.sizeName = first ? first.name : '';
    state.budget = first ? first.budget : 0;
    state.limit = first ? first.points : 0;      // the points limit, for example 2000
    state.scale = first ? first.scale : null;
    state.colloseum = !!(first && first.colloseum);
    // A smaller battle size can't hold a detachment that costs more than its whole
    // budget, so those are unselected automatically.
    if (state.budget && factionData) {
      entriesOf('detachment').forEach((e) => {
        e.picks = e.picks.filter((id) => {
          const det = factionData.detachments.find((d) => d.id === id);
          return !det || det.points <= state.budget;
        });
      });
    }
    state.picked = [].concat(...entriesOf('detachment').map(picksOf));
    state.pts = state.picked.reduce((sum, d) => sum + detCost(d), 0);
    state.allowed = allowedDispositions(factionData, state.picked);
    // a disposition that the chosen detachments no longer allow is dropped
    entriesOf('dispo').forEach((e) => {
      if (e.dispo && !state.allowed.some((d) => d.id === e.dispo)) e.dispo = null;
    });
    state.done = {
      battle: !!first,
      detachment: state.colloseum ? state.picked.length >= 1 : state.pts > 0,
      dispo: entriesOf('dispo').some((e) => e.dispo)
    };

    // units: points total, how many of each unit and of each category
    state.units = list.units
      .map((inst) => ({ inst: inst, info: unitIndex[inst.unit] }))
      .filter((x) => x.info);
    // an enhancement only stays while its detachment is picked
    state.units.forEach((x) => {
      if (x.inst.enh && !enhOf(x.inst)) delete x.inst.enh;
      if (loOf(x.info)) loSyncGear(x.inst, x.info);   // what it carries, from its composition
    });
    state.enhCount = {};
    state.units.forEach((x) => { if (x.inst.enh) state.enhCount[x.inst.enh] = (state.enhCount[x.inst.enh] || 0) + 1; });
    state.unitPts = state.units.reduce((sum, x) => sum + instPts(x.inst, x.info), 0);
    state.unitCount = {};
    state.catCount = {};
    state.groupCount = {};   // units that share one limit, like all [Crucible] units
    state.units.forEach((x) => {
      state.unitCount[x.inst.unit] = (state.unitCount[x.inst.unit] || 0) + 1;
      state.catCount[x.info.cat.id] = (state.catCount[x.info.cat.id] || 0) + 1;
      const group = x.info.unit.group;
      if (group) state.groupCount[group] = (state.groupCount[group] || 0) + 1;
    });
    // an Epic Hero is a CHARACTER too, so it counts towards the Character (0/1) requirement
    state.catCount.character = (state.catCount.character || 0) + (state.catCount['epic-hero'] || 0);
    state.characterOk = (state.catCount.character || 0) >= 1;
  }

  // draws the Configuration rows, one per entry, each with a line underneath for what was chosen
  const configRows = document.getElementById('ConfigRows');

  function renderConfig() {
    configRows.innerHTML = '';
    list.config.forEach((entry) => {
      let sub = '', filled = true, pillText = '';
      if (entry.type === 'battle') {
        const s = sizeOf(entry);
        sub = s ? s.name : '';
        filled = !!s;
      } else if (entry.type === 'detachment') {
        const picks = picksOf(entry);
        const pts = ptsOf(entry);
        sub = picks.map((d) => d.name).join(', ');
        filled = state.colloseum ? picks.length > 0 : pts > 0;
        if (filled && !state.colloseum) pillText = pts + ' Detachment Points';
      } else if (entry.type === 'dispo') {
        const d = entry.dispo ? state.allowed.find((x) => x.id === entry.dispo) : null;
        sub = d ? d.name : '';
        filled = !!d;
      } else {
        sub = SHOW_OPTIONS
          .map(([key, label]) => label + (entry.show[key] ? ' are visible' : ' are hidden'))
          .join(', ');
      }

      const el = make('div', 'cfg-item' + (entry.id === openId ? ' selected' : ''));
      el.dataset.id = entry.id;
      const row = make('div', 'cfg-row', icon('gear', 'gear') + '<span class="row-label"></span>');
      row.querySelector('.row-label').textContent = TYPE_LABEL[entry.type];
      row.tabIndex = 0;
      row.setAttribute('role', 'button');
      if (pillText) {
        const pill = make('span', 'pts-pill small');
        pill.textContent = pillText;
        row.appendChild(pill);
      }
      if (!filled) {   // the red error icon stays until this row has a value
        const alertBtn = make('button', 'pen-btn', icon('alert', 'alert'));
        alertBtn.type = 'button';
        alertBtn.dataset.errors = TYPE_ERROR[entry.type];
        alertBtn.setAttribute('aria-label', 'Show errors');
        row.appendChild(alertBtn);
      }
      row.appendChild(make('span', 'acts',
        '<button class="act-btn" type="button" data-act="view" data-tip="View Profile" aria-label="View Profile">' + icon('eye', '') + '</button>' +
        '<button class="act-btn" type="button" data-act="copy" data-tip="Duplicate Unit" aria-label="Duplicate Unit">' + icon('copy', '') + '</button>' +
        '<button class="act-btn act-delete" type="button" data-act="delete" aria-label="Delete">' + icon('trash', '') + '</button>'));

      const subLine = make('p', 'cfg-sub');
      subLine.textContent = sub;
      subLine.hidden = !sub;
      el.append(row, subLine);

      // copy makes another row just like this one; trash removes the row itself
      row.querySelector('[data-act="view"]').addEventListener('click', (e) => {
        e.stopPropagation();
        openConfigWindow(entry);
      });
      row.querySelector('[data-act="copy"]').addEventListener('click', (e) => {
        e.stopPropagation();
        duplicateEntry(entry);
      });
      row.querySelector('[data-act="delete"]').addEventListener('click', (e) => {
        e.stopPropagation();
        deleteEntry(entry);
      });
      el.addEventListener('click', () => openPanel(entry.id));
      row.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.target === row) openPanel(entry.id);
      });
      configRows.appendChild(el);
    });
  }

  // one card per category that has units (Character always shows, since one is required)
  const unitCards = document.getElementById('UnitCards');
  const closedCards = new Set();   // cards the user folded shut stay shut when redrawn

  // the unit an attached leader leads (null if it isn't attached, or that unit is gone)
  const leaderOf = (inst) => (inst.attachedTo ? list.units.find((u) => u.id === inst.attachedTo) || null : null);
  const isLeaderCat = (cat) => cat.id === 'character' || cat.id === 'epic-hero';
  let dragged = null;   // the leader being dragged onto a unit

  // one unit row: helmet icon, or a flag when leaders are attached to it; an attached
  // leader is indented and has an unlink button
  // Per-model wargear of a squad: how many models take each option ("15 gauss flayers, 5 gauss reapers",
  // "2 Plasmacytes"). The default option gets whatever is left over.
  const gnorm = (n) => n.split(' – ')[0].replace(/[‑‐‒]/g, '-').toLowerCase().trim();
  function manyLoadout(inst, info) {
    const p = info.unit.profile;
    if (!p) return [];
    const counts = modelCounts(inst, info);
    const modelN = (m) => {
      const c = counts.find((x) => x.name === m);
      return c ? c.n : (counts.length === 1 ? counts[0].n : 1);
    };
    const capOf = (sl, ch, N) => {
      const lim = (p.limits || []).find((l) => l.model === sl.model && l.items.length === ch.length && l.items.every((x, i) => gnorm(x) === gnorm(ch[i])));
      if (!lim) return N;
      let c = 0;
      lim.breakpoints.forEach((b) => { if (N >= b.models) c = b.choices; });
      return Math.min(N, c);
    };
    const saved = inst.loadout || {};
    return (p.slots || []).map((sl, k) => ({ sl, k })).filter(({ sl }) => sl.many && sl.choices.length > 1).map(({ sl, k }) => {
      const N = modelN(sl.model);
      const defs = new Set(((p.defaults && p.defaults[sl.model]) || []).map(gnorm));
      const dIdx = sl.choices.findIndex((ch) => ch.length && ch.every((x) => defs.has(gnorm(x))));
      let left = N;
      const caps = sl.choices.map((ch) => capOf(sl, ch, N));
      const n = sl.choices.map((ch, i) => {
        if (i === dIdx || !ch.length) return 0;
        const v = Math.max(0, Math.min(caps[i], left, saved[sl.model + '#' + k + '#' + i] || 0));
        left -= v;
        return v;
      });
      if (dIdx >= 0) n[dIdx] = left;
      return { sl, k, N, dIdx, n, caps, key: (i) => sl.model + '#' + k + '#' + i };
    });
  }


  // the Unit Composition box: every kind of model with its count, and under it (openable) the wargear only it can take
  function loCompositionBox(inst, info, done, eyeFor) {
    const lo = loOf(info);
    const st = loState(inst, info);
    const box = make('div', 'gear-box comp-box lo-box', '<div class="gear-head">Unit Composition <span class="opt-count"></span></div>');
    box.querySelector('.opt-count').textContent = '(' + st.total + ' model' + (st.total === 1 ? '' : 's') + ')';
    const tiers = loTiers(lo);
    const allFixed = tiers.length > 1 && tiers.every((t) => Object.values(t).every((r) => r[0] === r[1]));
    if (allFixed) {
      // unit sizes come in set combinations (6 = 1 Pack Leader, 4 Wolf Scouts, 1 Hunting Wolf)
      const row = make('div', 'comp-row lo-size');
      const lab = make('span', 'comp-name', 'Unit size');
      const sel = make('select', 'gear-select');
      tiers.forEach((t, ti) => {
        const o = document.createElement('option');
        const tot = lo.models.reduce((s2, m) => s2 + (t[mKey(m)] || [m.min])[0], 0);
        o.value = ti;
        o.textContent = tot + ' models (' + lo.models.map((m) => (t[mKey(m)] || [m.min])[0] + ' ' + m.name).join(', ') + ')';
        sel.appendChild(o);
      });
      sel.value = st.counts[0] ? st.counts[0].tier : 0;
      sel.addEventListener('change', () => {
        const t = tiers[+sel.value];
        inst.counts = {};
        lo.models.forEach((m) => { inst.counts[mKey(m)] = (t[mKey(m)] || [m.min])[0]; });
        done();
      });
      row.append(lab, sel);
      box.appendChild(row);
    }
    const label = (o) => (o.items.length ? o.items.map(([n, k]) => (k > 1 ? k + 'x ' : '') + n).join(' + ') : 'None');
    const costTag = (o) => (o.cost ? ' (+' + o.cost + ' pts' + ')' : '');
    const summaryOf = (s) => {
      const parts = [];
      s.groups.forEach((sg) => sg.g.options.forEach((o, oi) => {
        if (!sg.n[oi] || !o.items.length || sg.g.options.length === 1) return;
        parts.push((s.n > 1 ? sg.n[oi] + 'x ' : '') + label(o));
      }));
      s.extras.forEach((sx) => { if (sx.n) parts.push((s.n > 1 ? sx.n + 'x ' : '') + label(sx.x)); });
      return parts.join(', ');
    };
    st.secs.forEach((s) => {
      if (s.unit && !s.groups.length && !s.extras.length) return;
      const sec = make('details', 'lo-model');
      const key = inst.id + '|' + s.key;
      sec.open = loOpen.has(key);
      sec.addEventListener('toggle', () => { if (sec.open) loOpen.add(key); else loOpen.delete(key); });
      const sum = make('summary', 'comp-row lo-head');
      const c = s.count;
      if (s.unit) {
        sum.appendChild(make('span', 'comp-name', 'Unit options'));
      } else if (c && c.min !== c.max && !allFixed) {
        const minus = make('button', 'comp-step', '−');
        const plus = make('button', 'comp-step', '+');
        minus.type = plus.type = 'button';
        const input = document.createElement('input');
        input.type = 'number';
        input.className = 'comp-input';
        input.min = c.min; input.max = c.max; input.value = c.n;
        const set = (v) => { loSetCount(inst, info, s.key, Math.max(c.min, Math.min(c.max, parseInt(v, 10) || c.min))); done(); };
        [minus, plus, input].forEach((el) => el.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); }));
        minus.addEventListener('click', () => set(c.n - 1));
        plus.addEventListener('click', () => set(c.n + 1));
        input.addEventListener('change', () => set(input.value));
        input.addEventListener('keydown', (e) => e.stopPropagation());
        minus.disabled = c.n <= c.min;
        plus.disabled = c.n >= c.max;
        sum.append(minus, input, plus);
        const nm = make('span', 'comp-name');
        nm.textContent = s.name;
        const rng = make('span', 'comp-range');
        rng.textContent = c.min + '–' + c.max;
        sum.append(nm, rng);
      } else {
        const cnt = make('span', 'per-model-rest');
        cnt.textContent = s.n + 'x';
        const nm = make('span', 'comp-name');
        nm.textContent = s.name;
        sum.append(cnt, nm);
      }
      const choices = s.groups.filter((sg) => sg.g.options.length > 1).length + s.extras.length;
      if (choices) {
        const sm = make('span', 'lo-sum');
        sm.textContent = summaryOf(s);
        sum.appendChild(sm);
        sum.insertAdjacentHTML('beforeend', icon('tri-l', 'rule-tri'));
      } else {
        sec.classList.add('lo-plain');
      }
      sec.appendChild(sum);
      const body = make('div', 'lo-body');
      // what every model of this kind always has
      const always = [];
      (s.m.fixed || []).forEach(([n, k]) => always.push((k > 1 ? k + 'x ' : '') + n));
      s.groups.filter((sg) => sg.g.options.length === 1).forEach((sg) => { if (sg.g.options[0].items.length) always.push(label(sg.g.options[0])); });
      if (always.length) {
        const p2 = make('div', 'gear-row locked lo-always');
        p2.textContent = 'Equipped with: ' + always.join(', ');
        body.appendChild(p2);
      }
      s.groups.forEach((sg) => {
        const g = sg.g;
        if (g.options.length === 1) return;
        const grp = make('div', 'gear-choice');
        if (sg.T === 1) {
          // one model: pick one
          const radioName = 'lo-' + inst.id + '-' + sg.k;
          const opts = g.options.map((o, oi) => ({ o, oi }));
          if (g.def < 0 && !g.options.some((o) => !o.items.length)) opts.unshift({ o: { items: [] }, oi: -1 });
          const pickedI = sg.n.findIndex((v) => v > 0);
          if (opts.length > 7) {
            const row = make('div', 'gear-row gear-select-row');
            const sel = make('select', 'gear-select');
            opts.forEach(({ o, oi }) => {
              const op = document.createElement('option');
              op.value = oi; op.textContent = label(o) + costTag(o);
              op.disabled = oi >= 0 && sg.room[oi] <= 0 && pickedI !== oi;
              sel.appendChild(op);
            });
            sel.value = pickedI;
            sel.addEventListener('change', () => { loSetOption(inst, info, sg.k, +sel.value, 1); done(); });
            row.append(sel, eyeFor(pickedI >= 0 ? g.options[pickedI].items.map((x) => x[0]) : []));
            grp.appendChild(row);
          } else {
            opts.forEach(({ o, oi }) => {
              const row = make('label', 'check-row gear-row');
              const r = document.createElement('input');
              r.type = 'radio';
              r.name = radioName;
              r.checked = oi === pickedI;
              r.disabled = oi >= 0 && sg.room[oi] <= 0 && !r.checked;
              r.addEventListener('change', () => { if (r.checked) { loSetOption(inst, info, sg.k, oi, 1); done(); } });
              const span = document.createElement('span');
              span.textContent = label(o);
              row.append(r, span);
              if (o.cost) { const pill = make('span', 'pts-pill small'); pill.textContent = '+' + o.cost + ' pts'; row.appendChild(pill); }
              if (o.items.length) row.appendChild(eyeFor(o.items.map((x) => x[0])));
              if (r.disabled) row.title = 'Not allowed at this unit size';
              grp.appendChild(row);
            });
          }
        } else {
          // several models: how many take each option, the default option gets the rest
          g.options.forEach((o, oi) => {
            const row = make('div', 'gear-row comp-row');
            const nm = make('span', 'comp-name');
            nm.textContent = label(o);
            if (oi === g.def) {
              const cnt = make('span', 'per-model-rest');
              cnt.textContent = sg.n[oi] + 'x';
              row.append(cnt, nm);
            } else {
              const free = sg.g.def >= 0 ? sg.n[sg.g.def] : sg.none;
              const max = Math.min(sg.room[oi], sg.n[oi] + free);
              const minus = make('button', 'comp-step', '−');
              const plus = make('button', 'comp-step', '+');
              minus.type = plus.type = 'button';
              const input = document.createElement('input');
              input.type = 'number';
              input.className = 'comp-input';
              input.min = 0; input.max = max; input.value = sg.n[oi];
              const set = (v) => { loSetOption(inst, info, sg.k, oi, Math.max(0, Math.min(max, parseInt(v, 10) || 0))); done(); };
              minus.addEventListener('click', () => set(sg.n[oi] - 1));
              plus.addEventListener('click', () => set(sg.n[oi] + 1));
              input.addEventListener('change', () => set(input.value));
              minus.disabled = sg.n[oi] <= 0;
              plus.disabled = sg.n[oi] >= max;
              row.append(minus, input, plus, nm);
              if (sg.caps[oi] < sg.T) { const rng = make('span', 'comp-range'); rng.textContent = '≤ ' + sg.caps[oi]; row.appendChild(rng); }
            }
            if (o.cost) { const pill = make('span', 'pts-pill small'); pill.textContent = '+' + o.cost + ' pts each'; row.appendChild(pill); }
            if (o.items.length) row.appendChild(eyeFor(o.items.map((x) => x[0])));
            grp.appendChild(row);
          });
        }
        body.appendChild(grp);
      });
      // optional extras ("can be equipped with...")
      s.extras.forEach((sx) => {
        const o = sx.x;
        if (s.n === 1 && sx.cap <= 1) {
          const r = checkRow(label(o), sx.n > 0, (on) => { inst.wg = Object.assign({}, inst.wg, { [sx.k]: on ? 1 : 0 }); done(); });
          r.row.classList.add('gear-row');
          if (sx.cap <= 0) r.box.disabled = true;
          if (o.cost) { const pill = make('span', 'pts-pill small'); pill.textContent = '+' + o.cost + ' pts'; r.row.appendChild(pill); }
          r.row.appendChild(eyeFor(o.items.map((x) => x[0])));
          body.appendChild(r.row);
        } else {
          const row = make('div', 'gear-row comp-row');
          const minus = make('button', 'comp-step', '−');
          const plus = make('button', 'comp-step', '+');
          minus.type = plus.type = 'button';
          const input = document.createElement('input');
          input.type = 'number'; input.className = 'comp-input'; input.min = 0; input.max = sx.cap; input.value = sx.n;
          const set = (v) => { inst.wg = Object.assign({}, inst.wg, { [sx.k]: Math.max(0, Math.min(sx.cap, parseInt(v, 10) || 0)) }); done(); };
          minus.addEventListener('click', () => set(sx.n - 1));
          plus.addEventListener('click', () => set(sx.n + 1));
          input.addEventListener('change', () => set(input.value));
          minus.disabled = sx.n <= 0; plus.disabled = sx.n >= sx.cap;
          const nm = make('span', 'comp-name'); nm.textContent = label(o);
          row.append(minus, input, plus, nm);
          if (o.cost) { const pill = make('span', 'pts-pill small'); pill.textContent = '+' + o.cost + ' pts each'; row.appendChild(pill); }
          row.appendChild(eyeFor(o.items.map((x) => x[0])));
          body.appendChild(row);
        }
      });
      sec.appendChild(body);
      box.appendChild(sec);
    });
    return box;
  }
  const loOpen = new Set();   // model sections the user opened stay open when the panel is redrawn

  // Leaders and Supports: a unit that can join others (from the data), and which units it can join
  // a retinue (Cryptothralls) joins a unit that is led by a model with the given keywords (CRYPTEK INFANTRY)
  const retinueOf = (info) => ((factionRules && factionRules.retinues) || {})[info.unit.id] || null;
  // only units with a list of units they may join (Leader / Support) or a retinue rule can be attached;
  // old entries without a datasheet keep the plain "any character" behaviour
  // a datasheet with the Leader or Support rule but no list of units (Legends entries)
  const hasLeaderRule = (info) => ((info.unit.profile && info.unit.profile.core) || []).some((r) => /^(Leader|Support)\b/.test(r));
  const canLead = (info) => !!(info.unit.profile && info.unit.profile.leads && info.unit.profile.leads.length) ||
    !!retinueOf(info) || (!info.unit.profile && isLeaderCat(info.cat)) || hasLeaderRule(info);
  function mayAttach(fromInfo, targetInst, fromInst) {
    if (targetInst.attachedTo) return false;
    const ret = retinueOf(fromInfo);
    if (ret) {
      const t = unitIndex[targetInst.unit];
      if (!t || retinueOf(t)) return false;
      // the retinue joins the unit its character (e.g. a Cryptek) is already leading, never a lone character
      const hasKw = (info) => ret.ledBy.every((k) => (((info.unit.profile && info.unit.profile.keywords) || [])).includes(k));
      return state.units.some((y) => y.inst.attachedTo === targetInst.id && !retinueOf(y.info) && hasKw(y.info));
    }
    const leads = leadsOf(fromInfo, fromInst);
    const target = unitIndex[targetInst.unit];
    if (!target || target.unit.id === fromInfo.unit.id) return false;
    if (leads && leads.length) return leads.includes(target.unit.id);
    return (!fromInfo.unit.profile || hasLeaderRule(fromInfo)) && !isLeaderCat(target.cat);
  }
  // Leader or Support (from the datasheet data, else its core rules); a unit takes at most one of each
  const roleOf = (info) => (retinueOf(info) ? 'Retinue' : (loOf(info) && loOf(info).role) ||
    (((info.unit.profile && info.unit.profile.core) || []).includes('Support') ? 'Support' : 'Leader'));
  const maxJoin = (targetInfo, role) => {
    const lo = loOf(targetInfo) || {};
    if (role === 'Support') return lo.maxSupport !== undefined ? lo.maxSupport : 1;
    if (role === 'Leader') return lo.maxLeader !== undefined ? lo.maxLeader : 1;
    return 1;
  };
  // is there still room for one more of this role in that unit?
  const roomFor = (fromInfo, targetInst, fromInst) => {
    const target = unitIndex[targetInst.unit];
    if (!target) return false;
    const role = roleOf(fromInfo);
    const have = list.units.filter((u) => u !== fromInst && u.attachedTo === targetInst.id && unitIndex[u.unit] && roleOf(unitIndex[u.unit]) === role).length;
    return have < maxJoin(target, role);
  };

  // the "Attach to a unit" window: the units in the list this one can join
  function openAttachMenu(inst, info) {
    const targets = state.units.filter((x) => x.inst !== inst && mayAttach(info, x.inst, inst) && roomFor(info, x.inst, inst));
    closeRulesWindow();
    const items = targets.map((x) => ({ x }));
    openRulesWindow('Attach ' + info.unit.name + ' to…', 'Units it can join', [], null);
    const card = rulesWindow.querySelector('.gear-card');
    card.querySelectorAll('.term-pop-text').forEach((n) => n.remove());
    if (!items.length) {
      const note = make('p', 'term-pop-text');
      const names = ((info.unit.profile && info.unit.profile.leads) || []).map((id) => unitIndex[id] && unitIndex[id].unit.name).filter(Boolean);
      // units it could join that already have a Leader (or Support) of their own
      const full = state.units.filter((x) => x.inst !== inst && mayAttach(info, x.inst, inst) && !roomFor(info, x.inst, inst)).map((x) => x.info.unit.name);
      note.textContent = full.length
        ? [...new Set(full)].join(', ') + ' already ' + (full.length > 1 ? 'have' : 'has') + ' a ' + roleOf(info) + ' attached. A unit can take one Leader and one Support.'
        : 'There is no unit in your list it can join.' + (names.length ? ' It can join: ' + names.join(', ') + '.' : '');
      card.appendChild(note);
    }
    items.forEach(({ x }) => {
      const b = make('button', 'attach-target');
      b.type = 'button';
      const n = modelTotal(x.inst, x.info);
      b.textContent = (n > 1 ? n + ' ' : '') + x.info.unit.name;
      const taken = state.units.filter((y) => y.inst.attachedTo === x.inst.id);
      if (taken.length) {
        const t = make('span', 'attach-note');
        t.textContent = 'with ' + taken.map((y) => y.info.unit.name).join(', ');
        b.appendChild(t);
      }
      b.addEventListener('click', () => {
        inst.attachedTo = x.inst.id;
        closeRulesWindow();
        refresh();
      });
      card.appendChild(b);
    });
  }

  function unitEntry(inst, info, iconName, attached) {
    const el = make('div', 'cfg-item unit-entry' + (attached ? ' attached' : ''));
    el.dataset.id = inst.id;
    const row = make('div', 'cfg-row', icon(iconName, 'gear') + '<span class="row-label"></span>');
    const total = modelTotal(inst, info);
    row.querySelector('.row-label').textContent = (total > 1 ? total + ' ' : '') + info.unit.name;
    const pill = make('span', 'pts-pill small');
    pill.textContent = instPts(inst, info) + ' pts';
    row.appendChild(pill);
    row.appendChild(make('span', 'acts',
      '<button class="act-btn" type="button" data-act="view" data-tip="View Profile" aria-label="View Profile">' + icon('eye', '') + '</button>' +
      (attached ? '<button class="act-btn" type="button" data-act="unlink" data-tip="Detach" aria-label="Detach">' + icon('unlink', '') + '</button>' : '') +
      (!attached && canLead(info) ? '<button class="act-btn" type="button" data-act="attach" data-tip="Attach to a unit" aria-label="Attach to a unit">' + icon('link', '') + '</button>' : '') +
      '<button class="act-btn" type="button" data-act="copy" data-tip="Duplicate Unit" aria-label="Duplicate Unit">' + icon('copy', '') + '</button>' +
      '<button class="act-btn act-delete" type="button" data-act="delete" aria-label="Delete">' + icon('trash', '') + '</button>'));
    row.querySelector('[data-act="copy"]').addEventListener('click', (e) => {
      e.stopPropagation();
      // the copy has the same models and wargear; it is not attached, and the Warlord and Enhancement stay with the original
      const copy = JSON.parse(JSON.stringify(inst));
      copy.id = newId();
      delete copy.attachedTo; delete copy.warlord; delete copy.enh;
      list.units.splice(list.units.indexOf(inst) + 1, 0, copy);
      refresh();
    });
    row.querySelector('[data-act="delete"]').addEventListener('click', (e) => {
      e.stopPropagation();
      list.units.splice(list.units.indexOf(inst), 1);
      // leaders that were attached to it stay in the list, unattached
      list.units.forEach((u) => { if (u.attachedTo === inst.id) delete u.attachedTo; });
      refresh();
    });
    const attachBtn = row.querySelector('[data-act="attach"]');
    if (attachBtn) attachBtn.addEventListener('click', (e) => { e.stopPropagation(); openAttachMenu(inst, info); });
    if (attached) {
      row.querySelector('[data-act="unlink"]').addEventListener('click', (e) => {
      e.stopPropagation();
        delete inst.attachedTo;
        refresh();
      });
    }

    // drag a Character or Epic Hero onto another unit to attach it as that unit's leader
    if (canLead(info) && !attached) {
      row.draggable = true;
      row.title = 'Drag onto a unit to attach this leader';
      row.addEventListener('dragstart', (e) => {
        dragged = inst;
        e.dataTransfer.effectAllowed = 'link';
        e.dataTransfer.setData('text/plain', inst.id);
      });
      row.addEventListener('dragend', () => { dragged = null; });
    }
    if (!isLeaderCat(info.cat) && !attached) {
      row.addEventListener('dragover', (e) => {
        if (!dragged) return;
        e.preventDefault();
        row.classList.add('drop-target');
      });
      row.addEventListener('dragleave', () => row.classList.remove('drop-target'));
      row.addEventListener('drop', (e) => {
        e.preventDefault();
        row.classList.remove('drop-target');
        if (!dragged) return;
        const from = unitIndex[dragged.unit];
        if (from && (!mayAttach(from, inst, dragged) || !roomFor(from, inst, dragged))) { dragged = null; return; }   // not a unit it can join, or it already has one
        dragged.attachedTo = inst.id;
        dragged = null;
        refresh();
      });
    }
    row.querySelector('[data-act="view"]').addEventListener('click', (e) => {
      e.stopPropagation();
      openUnitPanel(inst.id);
    });
    if (inst.id === openUnitId) el.classList.add('selected');
    el.addEventListener('click', (e) => {
      if (e.target.closest('.act-btn')) return;   // copy / delete / unlink have their own job
      openUnitPanel(inst.id);
    });
    el.appendChild(row);
    // what the unit is made of: "• 20x Necron Warrior"
    const counts = modelCounts(inst, info);
    if (total > 1) {
      counts.filter((c) => c.n > 0).forEach((c) => {
        const line = make('p', 'cfg-sub model-line');
        line.textContent = '• ' + c.n + 'x ' + c.name;
        el.appendChild(line);
      });
      // how the models are armed, when they don't all carry the same: "15x Gauss flayer, 5x Gauss reaper"
      manyLoadout(inst, info).forEach((st) => {
        const parts = st.sl.choices.map((ch, i) => (ch.length && st.n[i] > 0 ? st.n[i] + 'x ' + ch.join(' + ') : '')).filter(Boolean);
        if (parts.length && !(parts.length === 1 && st.dIdx >= 0 && st.n[st.dIdx] === st.N)) {
          const line = make('p', 'cfg-sub model-line');
          line.textContent = '   ' + parts.join(', ');
          el.appendChild(line);
        }
      });
    }
    // the grey line under the unit, like "Strike Force (2000 Point limit)" under Battle Size
    const subs = [];
    if (inst.warlord) subs.push('Warlord');
    const enh = enhOf(inst);
    if (enh) subs.push(enh.name);
    if (!groupAttached() && leaderOf(inst)) {
      const host = unitIndex[leaderOf(inst).unit];
      if (host) subs.push('Attached to ' + host.unit.name);
    }
    if (subs.length) {
      const sub = make('p', 'cfg-sub');
      sub.textContent = subs.join(', ');
      el.appendChild(sub);
    }
    if (playOn()) playExtras(el, inst, info);
    return el;
  }

  function renderUnits() {
    unitCards.innerHTML = '';
    ((factionData && factionData.categories) || []).forEach((cat) => {
      const play = playOn();
      const grouped = groupAttached();
      const lead = (inst) => grouped && leaderOf(inst);
      const rows = state.units.filter((x) => x.info.cat.id === cat.id && !(play && list.play.hideDead && isDead(x.inst, x.info)));
      // an empty card only shows while it is still needed: an Epic Hero fills the Character slot, so
      // the empty Character card goes away once one is in the list (Play Mode shows no empty cards at all)
      if (!rows.length && (play || !cat.required || (state.catCount[cat.id] || 0) >= cat.required)) return;
      // all of its units are attached to units in other cards, so the card would be empty
      if (rows.length && rows.every(({ inst }) => lead(inst))) return;

      const card = make('details', 'card');
      card.open = !closedCards.has(cat.id);
      card.addEventListener('toggle', () => {
        if (card.open) closedCards.delete(cat.id); else closedCards.add(cat.id);
      });

      const summary = make('summary', '', '<span class="card-name"></span>');
      summary.querySelector('.card-name').textContent = cat.name;
      const total = rows.reduce((sum, x) => sum + instPts(x.inst, x.info), 0);
      if (rows.length) {
        const pill = make('span', 'pts-pill small');
        pill.textContent = total + ' pts';
        summary.appendChild(pill);
      }
      const have = state.catCount[cat.id] || 0;
      if (cat.required) {
        if (have < cat.required) {
          const alertBtn = make('button', 'pen-btn', icon('alert', 'alert'));
          alertBtn.type = 'button';
          alertBtn.dataset.errors = cat.id;
          alertBtn.setAttribute('aria-label', 'Show errors');
          summary.appendChild(alertBtn);
        }
        // the (0/1) counter only shows until the requirement is met
        if (have < cat.required) {
          const need = make('span', 'count');
          need.textContent = '(' + have + '/' + cat.required + ')';
          summary.appendChild(need);
        }
      }
      summary.insertAdjacentHTML('beforeend', icon('tri-d', 'tri-end'));
      summary.appendChild(catAddBtn(cat.name));
      card.appendChild(summary);

      // A leader attached to a unit is shown under that unit (in the unit's card), not in its own.
      rows.filter(({ inst }) => !lead(inst)).forEach(({ inst, info }) => {
        const leaders = grouped ? state.units.filter((x) => x.inst.attachedTo === inst.id && !(play && list.play.hideDead && isDead(x.inst, x.info))) : [];
        card.appendChild(unitEntry(inst, info, leaders.length ? 'banner' : 'helmet', false));
        // a retinue (Cryptothralls) shows under the leader it guards (the Cryptek), and that leader gets the banner
        const rets = leaders.filter((l) => retinueOf(l.info));
        const others = leaders.filter((l) => !retinueOf(l.info));
        const hostOf = (r) => others.find((l) => retinueOf(r.info).ledBy.every((k) => ((l.info.unit.profile && l.info.unit.profile.keywords) || []).includes(k)));
        others.forEach((l) => {
          const mine = rets.filter((r) => hostOf(r) === l);
          card.appendChild(unitEntry(l.inst, l.info, mine.length ? 'banner' : 'helmet', true));
          mine.forEach((r) => {
            const e = unitEntry(r.inst, r.info, 'helmet', true);
            e.classList.add('attached-deep');
            card.appendChild(e);
          });
        });
        rets.filter((r) => !hostOf(r)).forEach((r) => card.appendChild(unitEntry(r.inst, r.info, 'helmet', true)));
      });
      unitCards.appendChild(card);
    });
  }

  // "1995 / 2000 pts (-5)": total, limit, and how far under (-) or over the limit it is
  function updatePoints() {
    const total = state.unitPts;
    const over = !!state.limit && total > state.limit;
    const text = state.limit ? total + ' / ' + state.limit + ' pts' : total + ' pts';
    document.querySelectorAll('#ListPts, .force-pts').forEach((pill) => {
      pill.textContent = text;
      pill.classList.toggle('over', over);
    });
    document.querySelectorAll('.force-pts').forEach((pill) => { pill.hidden = !state.limit; });
    document.querySelectorAll('.pts-diff').forEach((span) => {
      span.textContent = '(' + (total - state.limit) + ')';
      span.hidden = !state.limit;
    });
  }

  function duplicateEntry(entry) {
    const copy = JSON.parse(JSON.stringify(entry));
    copy.id = newId();
    list.config.splice(list.config.indexOf(entry) + 1, 0, copy);
    refresh();
  }

  function deleteEntry(entry) {
    list.config.splice(list.config.indexOf(entry), 1);
    refresh();
  }

  function refresh() {
    compute();
    renderConfig();
    renderUnits();
    updatePoints();
    if (openId && !entryById(openId)) closePanel();   // the row that was open is gone
    if (openUnitId && !String(openUnitId).startsWith('preview:') && !list.units.some((u) => u.id === openUnitId)) closePanel();

    const text = state.pts + ' / ' + state.budget + ' Detachment Points';
    listEditor.querySelectorAll('.pts-pill:not(.small):not(.list-pts):not(.force-pts)').forEach((pill) => {
      pill.textContent = text;
      pill.hidden = !state.budget;   // shown as soon as a battle size sets the maximum, e.g. 0 / 2 (never in the Colloseum)
      pill.classList.toggle('over', state.pts > state.budget);
    });

    document.querySelector('[data-errors="config"]').hidden =
      state.done.battle && state.done.detachment && state.done.dispo;

    updateSidebarCounts();
    window.dispatchEvent(new Event('list-changed'));
    const sets = errorSets();   // the red alerts in the headers only show while there is something to report
    document.querySelectorAll('[data-errors="list"]').forEach((b) => { b.hidden = !sets.list.length; });
    document.querySelectorAll('[data-errors="force"]').forEach((b) => { b.hidden = !sets.force.length; });
    list.total = state.unitPts;   // the lists page shows this, so it matches the editor exactly
    try { sessionStorage.setItem('newList', JSON.stringify(list)); } catch (e) {}
  }

  // ----- Details panel on the right: opens when a Configuration row is clicked -----
  const editorBody = document.querySelector('.editor-body');
  const panel = document.getElementById('DetailsPanel');
  const panelTitle = document.getElementById('DetailsTitle');
  const panelPill = document.getElementById('DetailsPill');
  const panelBody = document.getElementById('DetailsBody');
  const icon = (name, cls) => '<svg class="i ' + cls + '" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  // phones: the + on a category card opens the unit picker with only that category
  function catAddBtn(name) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cat-add';
    b.setAttribute('aria-label', 'Add ' + name);
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v16M4 12h16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); document.dispatchEvent(new CustomEvent('m-add-cat', { detail: name })); });
    return b;
  }

  function make(tag, cls, html) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (html !== undefined) node.innerHTML = html;
    return node;
  }

  function checkRow(label, checked, onChange) {
    const row = make('label', 'check-row');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = checked;
    const name = document.createElement('span');
    name.textContent = label;
    row.append(box, name);
    box.addEventListener('change', () => onChange(box.checked));
    return { row, box };
  }

  function section(title, open, content) {
    const d = make('details', 'sec');
    d.open = open;
    const s = make('summary', '', icon('tri-r', 'sec-tri') + '<span></span>');
    s.querySelector('span').textContent = title;
    d.appendChild(s);
    d.appendChild(make('div', 'sec-body'));
    if (content) d.lastChild.appendChild(content);
    return d;
  }

  function profiles(open, name) {
    if (!name) return section('Profiles', open);
    const box = make('div');
    const head = make('div', 'prof-head', '<span></span>' + icon('camera', 'opt-eye'));
    head.querySelector('span').textContent = name;
    box.append(head, make('p', '', 'No profiles or rules'),
      make('p', '', '<strong>Keywords:</strong> <span class="kw">Configuration</span>'));
    return section('Profiles', open, box);
  }

  // a box with a title and "(1/1)" style count, as used by Battle Size and Force Disposition
  function optionBox(title, count) {
    const box = make('div', 'opt-box');
    const head = make('div', 'opt-title', '<span></span><span class="opt-count"></span>');
    head.firstChild.textContent = title;
    box.appendChild(head);
    const counter = head.lastChild;
    box.setCount = (n) => { counter.textContent = '(' + n + '/1)'; };
    box.setCount(count);
    return box;
  }

  function buildBattle(entry) {
    panelTitle.textContent = 'Battle Size';
    const box = optionBox('Battle Size', entry.size ? 1 : 0);
    const rows = [];
    const limit = make('input', 'pts-input limit-input');
    limit.type = 'number';
    limit.min = '1';
    limit.placeholder = 'pts';
    limit.value = entry.size === 'custom' ? entry.customPoints : '';
    const override = checkRow('Override points limit?', entry.size === 'custom', (on) => {
      limit.hidden = !on;
      if (on) {
        rows.forEach((r) => { r.box.checked = false; });
        limit.focus();
      } else if (entry.size === 'custom') {
        entry.size = null;
        delete entry.customPoints;
        box.setCount(0);
        refresh();
      }
    });
    limit.hidden = entry.size !== 'custom';

    if (!sizes) box.appendChild(make('p', 'data-note', DATA_ERROR));
    ((sizes && sizes.sizes) || []).forEach((size) => {
      const r = checkRow(size.name, entry.size === size.id, (on) => {
        rows.forEach((x) => { if (x !== r) x.box.checked = false; });
        override.box.checked = false;
        limit.hidden = true;
        entry.size = on ? size.id : null;
        delete entry.customPoints;
        box.setCount(on ? 1 : 0);
        refresh();
      });
      rows.push(r);
      box.appendChild(r.row);
    });

    limit.addEventListener('input', () => {
      const n = parseInt(limit.value, 10);
      if (n > 0) {
        entry.size = 'custom';
        entry.customPoints = n;
      } else if (entry.size === 'custom') {
        entry.size = null;
        delete entry.customPoints;
      }
      box.setCount(entry.size ? 1 : 0);
      refresh();
    });

    panelBody.append(box, override.row, limit,
      section('Stratagems', false, stratagemBox()), profiles(true, 'Battle Size'));
  }

  function updatePanelPill() {
    const entry = openId && entryById(openId);
    const isDet = !!entry && entry.type === 'detachment';
    const pts = isDet ? ptsOf(entry) : 0;
    panelPill.textContent = pts + ' Detachment Points';
    panelPill.hidden = !(isDet && pts > 0) || state.colloseum;
    panelPill.classList.toggle('over', state.pts > state.budget);
  }

  function buildDetachment(entry) {
    panelTitle.textContent = 'Detachment';
    const box = make('div', 'opt-box');
    box.appendChild(make('div', 'opt-title', '<span>Detachment</span>' + icon('list', 'opt-list')));
    if (!factionData) box.appendChild(make('p', 'data-note', 'No detachments have been added for this faction yet.'));
    // Same rule as the guided setup: detachments that cost more than the whole budget can
    // never be taken, so they're not listed (all are listed while no battle size is chosen).
    const limit = state.colloseum ? Infinity : (state.budget || Infinity);
    ((factionData && factionData.detachments) || [])
      .filter((det) => det.points <= limit || entry.picks.includes(det.id))
      .forEach((det) => {
      const r = checkRow(det.name, entry.picks.includes(det.id), (on) => {
        entry.picks = entry.picks.filter((id) => id !== det.id);
        if (on && state.colloseum) {
          // only one detachment in the Colloseum: picking one drops the others
          list.config.filter((e) => e.type === 'detachment').forEach((e) => { e.picks = []; });
          box.querySelectorAll('.check-row input').forEach((x) => { if (x !== r.box) x.checked = false; });
        }
        if (on) entry.picks.push(det.id);
        refresh();
        updatePanelPill();
        redrawStrats();
      });
      const pill = make('span', 'pts-pill small');
      pill.textContent = detCost(det) + ' Detachment Points';
      const eye = make('button', 'opt-eyewrap', icon('eye', 'opt-eye'));
      eye.type = 'button';
      eye.setAttribute('aria-label', 'Show rules');
      eye.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        openRulesWindow(det.name, 'Detachment Rule', await detachmentRules(faction && faction.file, factionData, det), gameTerms);
      });
      if (state.colloseum) r.row.append(eye);
      else r.row.append(pill, eye);
      box.appendChild(r.row);
    });
    const stratSec = section('Stratagems', false, stratagemBox());
    redrawStrats = () => { const b = stratSec.querySelector('.sec-body'); b.innerHTML = ''; b.appendChild(stratagemBox()); };
    panelBody.append(box, stratSec, profiles(false));
    updatePanelPill();
  }

  function buildDispo(entry) {
    panelTitle.textContent = 'Force Disposition';
    const box = optionBox('Force Disposition', entry.dispo ? 1 : 0);
    const rows = [];
    if (!factionData) box.appendChild(make('p', 'data-note', 'No force dispositions have been added for this faction yet.'));
    state.allowed.forEach((dispo) => {
      const r = checkRow(dispo.name, entry.dispo === dispo.id, (on) => {
        rows.forEach((x) => { if (x !== r) x.box.checked = false; });
        entry.dispo = on ? dispo.id : null;
        box.setCount(on ? 1 : 0);
        refresh();
        // the missions depend on the disposition: redraw them straight away
        const body = missionSec.querySelector('.sec-body');
        body.innerHTML = '';
        body.appendChild(missionsBox());
      });
      rows.push(r);
      box.appendChild(r.row);
    });
    const missionSec = section('Missions', false, missionsBox());
    panelBody.append(box, missionSec, section('Stratagems', false, stratagemBox()), profiles(false));
  }

  function buildShow(entry) {
    panelTitle.textContent = 'Show/Hide Options';
    const group = make('div', 'opt-plain');
    SHOW_OPTIONS.forEach(([key, label]) => {
      const r = checkRow(label + (entry.show[key] ? ' are visible' : ' are hidden'), entry.show[key], (on) => {
        entry.show[key] = on;
        r.row.querySelector('span').textContent = label + (on ? ' are visible' : ' are hidden');
        refresh();
      });
      group.appendChild(r.row);
    });
    panelBody.append(group, section('Stratagems', false, stratagemBox()), profiles(false));
  }


  let redrawStrats = () => {};
  // ----- Stratagems and missions (names, costs and timing from the data; rule texts stay ours) -----
  const PHASES = ['command', 'movement', 'shooting', 'charge', 'fight'];
  const PHASE_NAME = { command: 'Command phase', movement: 'Movement phase', shooting: 'Shooting phase', charge: 'Charge phase', fight: 'Fight phase' };
  const TURN_ORDER = { 'your-turn': 0, 'opponent-turn': 1, either: 2 };
  const TURN_NAME = { 'your-turn': 'your turn', 'opponent-turn': "your opponent's turn", either: 'either player\'s turn' };
  const svgIcon = (path, extra) => '<svg class="ph-i" viewBox="0 0 24 24" aria-hidden="true">' + path + '</svg>';
  const PHASE_SVG = {
    any: svgIcon('<path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9" stroke="currentColor" stroke-width="2.4" fill="none"/>'),
    command: svgIcon('<path d="M6 21V3" stroke="currentColor" stroke-width="2.4"/><path d="M7 4h12l-3 4.5 3 4.5H7z" fill="currentColor"/>'),
    movement: svgIcon('<ellipse cx="8" cy="15" rx="2.6" ry="3.6" fill="currentColor"/><circle cx="8" cy="20.6" r="1.4" fill="currentColor"/><ellipse cx="16" cy="7" rx="2.6" ry="3.6" fill="currentColor"/><circle cx="16" cy="12.6" r="1.4" fill="currentColor"/>'),
    shooting: svgIcon('<path d="M4 9a2 2 0 014 0v11H4zM10 9a2 2 0 014 0v11h-4zM16 9a2 2 0 014 0v11h-4z" fill="currentColor"/><path d="M3 21h18" stroke="currentColor" stroke-width="1.6"/>'),
    charge: svgIcon('<path d="M14 2L5 14h6l-2 8 9-12h-6z" fill="currentColor"/>'),
    fight: svgIcon('<path d="M4 3l13 13M20 3L7 16" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round"/><path d="M14 19l5-5M5 14l5 5M17 17l3 3M7 17l-3 3" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>'),
  };
  const DISPO_SVG = {
    'take-and-hold': svgIcon('<path fill-rule="evenodd" d="M4 2h4v3h2V2h4v3h2V2h4v6h-1v14h-4v-5a3 3 0 0 0-6 0v5H5V8H4z" fill="currentColor"/>'),
    'purge-the-foe': svgIcon('<path d="M12 2c1 4 6 6.5 6 12a6 6 0 01-12 0c0-3 1.5-4.5 3-6 0 2 1 3 2 3-1-3 0-6 1-9z" fill="currentColor"/>'),
    disruption: svgIcon('<path d="M2.5 13L6.5 6.5L11.5 17.5L16.5 6.5L21 14.5" stroke="currentColor" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>'),
    reconnaissance: svgIcon('<path d="M2 8.5A4.5 4.5 0 0 1 6.5 4H9l1 4h4l1-4h2.5A4.5 4.5 0 0 1 22 8.5V16a5 5 0 0 1-10 .5h0A5 5 0 0 1 2 16z" fill="currentColor"/><circle cx="7" cy="16.3" r="2.7" style="fill:var(--surface,#fff)"/><circle cx="17" cy="16.3" r="2.7" style="fill:var(--surface,#fff)"/>'),
    'priority-assets': svgIcon('<path d="M12 2l3 7 7 .6-5.4 4.6 1.7 7.3L12 17.6 5.7 21.5l1.7-7.3L2 9.6 9 9z" fill="currentColor"/>'),
  };
  const phasesOf = (st) => (PHASES.every((p) => st.phases.includes(p)) ? ['any'] : PHASES.filter((p) => st.phases.includes(p)));

  // what the list can use: the picked detachments' stratagems, then the core ones
  function stratagemsFor(unitInfo, inst) {
    const picked = (state.picked || []).map((d) => d.id);
    const det = ((factionData && factionData.stratagems) || []).filter((st) => picked.includes(st.detachment)).map((st) => Object.assign({ kind: 'det' }, st));
    const core = ((stratData && stratData.core) || []).map((st) => Object.assign({ kind: 'core' }, st));
    const sort = (a, b) => (TURN_ORDER[a.turn] - TURN_ORDER[b.turn]) ||
      (PHASES.indexOf(phasesOf(a)[0]) - PHASES.indexOf(phasesOf(b)[0]));
    let all = det.sort(sort).concat(core.sort(sort));
    if (unitInfo) {
      // on a unit: only the ones that can pick a unit like this one
      let kws = ((unitInfo.unit.profile && unitInfo.unit.profile.keywords) || []).concat((unitInfo.unit.profile && unitInfo.unit.profile.factionKeywords) || []);
      // keywords it has in the list right now (a unit led by a Leader is a CHARACTER unit)
      if (inst) modifiersFor(inst, unitInfo).forEach((m) => (m.addKeywords || []).forEach((k) => kws.push(k)));
      kws = kws.map((k) => String(k).replace(/[’‘]/g, "'"));
      all = all.filter((st) => !st.targets || st.targets.some((sp) => specOk(kws, sp)));
    }
    return all;
  }
  // which units a stratagem can pick: keywords it needs (all / one of / none of / alternatives)
  function specOk(kws, sp) {
    const has = (k) => kws.includes(String(k).replace(/[’‘]/g, "'"));
    return (sp.all || []).every(has) &&
      (sp.any || []).every((g) => g.some(has)) &&
      !(sp.none || []).some(has) &&
      (sp.or || []).every((alts) => alts.some((x) => specOk(kws, x)));
  }
  function specText(sp) {
    const words = (sp.all || []).concat((sp.any || []).map((g) => g.join(' or ')));
    let t = 'one ' + words.concat('unit').join(' ') + ' from your army';
    const notes = [];
    if ((sp.none || []).length) notes.push('excluding ' + sp.none.join(' and '));
    (sp.or || []).forEach((alts) => notes.push(alts.map((x) => (x.none ? 'not ' + x.none.join('/') : (x.all || []).concat((x.any || []).map((g) => g.join('/'))).join(' '))).join(', or ')));
    return t + (notes.length ? ' (' + notes.join('; ') + ')' : '');
  }
  function stratText(st) {
    const pick = (o) => o && (o[bareId(st.id)] || o[st.name] || o[titleCase(st.name.toLowerCase())]);
    return pick(factionRules && factionRules.stratagems) || pick(coreRules && coreRules.stratagems) || '';
  }
  function stratagemBox(unitInfo, inst) {
    const box = make('div', 'strat-box');
    const all = stratagemsFor(unitInfo, inst);
    const bar = make('div', 'strat-filter');
    const label = make('span', 'strat-filter-name', 'Any phase');
    const listEl = make('div', 'strat-list');
    let filter = 'any';
    ['any'].concat(PHASES).forEach((p) => {
      const b = make('button', 'strat-ph' + (p === 'any' ? ' on' : ''), PHASE_SVG[p]);
      b.type = 'button';
      b.title = p === 'any' ? 'Any phase' : PHASE_NAME[p];
      b.addEventListener('click', () => {
        filter = p;
        bar.querySelectorAll('.strat-ph').forEach((x) => x.classList.toggle('on', x === b));
        label.textContent = b.title;
        draw();
      });
      bar.appendChild(b);
    });
    bar.appendChild(label);
    function draw() {
      listEl.innerHTML = '';
      const shown = all.filter((st) => filter === 'any' || st.phases.includes(filter));
      if (!shown.length) listEl.appendChild(make('p', 'data-note', 'No stratagems for this phase.'));
      shown.forEach((st) => {
        const d = make('details', 'strat strat-' + st.kind);
        const sum = make('summary', '', '<span class="strat-cp"></span><span class="strat-name"></span><span class="strat-icons"></span>');
        sum.querySelector('.strat-cp').textContent = (st.cp != null ? st.cp : '?') + 'CP · ';
        sum.querySelector('.strat-name').textContent = st.name.toUpperCase();
        sum.querySelector('.strat-icons').innerHTML = phasesOf(st).map((p) => PHASE_SVG[p]).join('') +
          '<span class="turn-dot turn-' + st.turn + '" title="' + TURN_NAME[st.turn] + '"></span>';
        d.appendChild(sum);
        const body = make('div', 'strat-body');
        const line = (k, v) => { const p = make('p', '', '<strong></strong> <span></span>'); p.firstChild.textContent = k; p.lastChild.textContent = v; body.appendChild(p); };
        line('When:', st.phases.map((p) => PHASE_NAME[p]).join(', ') + ', ' + TURN_NAME[st.turn] + '.');
        if (st.targets) line('Target:', st.targets.map(specText).join(', and ') + '.');
        const text = stratText(st);
        const eff = make('p', 'rule-text' + (text ? '' : ' missing'));
        eff.innerHTML = '<strong>Effect:</strong> ' + gameTerms(text || 'No summary yet.', st.name);
        body.appendChild(eff);
        d.appendChild(body);
        listEl.appendChild(d);
      });
    }
    draw();
    box.append(bar, listEl);
    return box;
  }
  function missionsBox() {
    const box = make('div', 'mission-box');
    const dispo = (entriesOf('dispo')[0] || {}).dispo;
    const table = dispo && stratData && stratData.missions && stratData.missions[dispo];
    if (!table) {
      box.appendChild(make('p', 'data-note', 'Pick a Force Disposition to see your missions.'));
      return box;
    }
    const names = {};
    ((factionData && factionData.dispositions) || []).forEach((d) => { names[d.id] = d.name; });
    ['take-and-hold', 'purge-the-foe', 'disruption', 'reconnaissance', 'priority-assets'].concat(Object.keys(table))
      .filter((k, i, a) => table[k] && a.indexOf(k) === i).forEach((opp) => {
        const row = make('button', 'mission-row', (DISPO_SVG[opp] || '') + '<span class="mission-vs"></span><strong></strong>');
        row.type = 'button';
        row.querySelector('.mission-vs').textContent = 'Against ' + (names[opp] || titleCase(opp.replace(/-/g, ' '))) + ': ';
        row.querySelector('strong').textContent = (stratData.cards && stratData.cards[table[opp]] ? stratData.cards[table[opp]].name : table[opp]);
        row.addEventListener('click', () => openPrimaryWindow(dispo, opp));
        box.appendChild(row);
      });
    const sec = make('button', 'mission-sec-btn', 'Secondary Missions');
    sec.type = 'button';
    sec.addEventListener('click', () => openSecondaryWindow());
    box.appendChild(sec);
    return box;
  }

  // ----- Mission cards: drawn from the structure of each card (when it scores, what is needed, how many VP) -----
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const DISPO_NAME = { 'take-and-hold': 'Take and Hold', 'purge-the-foe': 'Purge the Foe', disruption: 'Disruption', reconnaissance: 'Reconnaissance', 'priority-assets': 'Priority Assets' };
  const ICON_SHIELD = '<svg class="mc-i" viewBox="0 0 24 24"><path d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
  const ICON_HOME = '<svg class="mc-i" viewBox="0 0 24 24"><path d="M3 11l9-8 9 8v10h-6v-6H9v6H3z" fill="currentColor"/></svg>';
  const ICON_OBJ = '<svg class="mc-i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="currentColor"/></svg>';
  const ICON_CARD = '<svg class="mc-i" viewBox="0 0 24 24"><rect x="5" y="3" width="14" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9 8h6M9 12h6" stroke="currentColor" stroke-width="2"/></svg>';
  const ICON_ACT = '<svg class="mc-i" viewBox="0 0 24 24"><path d="M12 2l3 7h7l-5.5 4.5 2 7.5-6.5-4.5L5.5 21l2-7.5L2 9h7z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
  const chipC = (html, cls) => '<span class="mc-chip ' + (cls || '') + '">' + html + '</span>';
  const held = '<span class="mc-held">held</span>';
  const enemy = (t) => '<span class="mc-enemy">' + t + '</span>';
  const TAG_NAME = { consecrated: 'consecrated', triangulated: 'triangulated', cleansed: 'cleansed', decoyed: 'decoyed', surveilled: 'surveilled', trapped: 'trapped', condemned: 'condemned', beacon: 'Beacon', plundered: 'plundered' };
  const pretty = (id) => String(id).replace(/-/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
  // which objectives a rule is about
  function objText(o) {
    if (!o) return '';
    if (o.home_of === 'friendly') return ICON_HOME + ' Your home objective';
    if (o.home_of === 'enemy') return ICON_HOME + ' ' + enemy('Enemy') + ' home objective';
    if (o.name) return 'The ' + pretty(o.name) + ' objective';
    const parts = [];
    if (o.role === 'central') parts.push('Central objectives');
    if (o.role === 'expansion') parts.push('Expansion objectives');
    if (o.territory === 'no-mans-land') parts.push('in No Man\'s Land');
    return parts.join(' ');
  }
  function countText(c) {
    if (!c) return '';
    if (c.min != null && c.max != null && c.min === c.max) return chipC(String(c.min));
    if (c.min != null && c.max != null) return chipC(c.min + '–' + c.max);
    if (c.min != null) return chipC('≥' + c.min);
    if (c.max != null) return chipC('≤' + c.max);
    return '';
  }
  const lineC = (label, html) => '<div class="mc-line"><span class="mc-lbl">' + label + '</span><span>' + html + '</span></div>';
  // a condition as a short line plus extra "only those / except / if" lines
  function condParts(w) {
    if (!w) return { main: '', extra: [] };
    if (w.operator === 'and' || w.operator === 'or') {
      const ps = w.operands.map(condParts);
      return { main: ps.map((p) => p.main).join(' <span class="mc-op">' + (w.operator === 'and' ? 'and' : 'or') + '</span> '), extra: [].concat(...ps.map((p) => p.extra)) };
    }
    if (w.operator === 'not') {
      const p = w.operands[0] || {};
      const pa = p.parameters || {};
      if (p.type === 'in-region') {
        const where = pa.region && pa.region.territory === 'your-deployment-zone' ? 'your deployment zone' : 'your territory';
        if (pa.subject && pa.subject.designated) return { main: 'Your ' + TAG_NAME[pa.subject.designated] + ' unit is ' + chipC('not') + ' in ' + where, extra: [] };
        return { main: chipC('No') + ' ' + enemy('enemy units') + (pa.wholly ? ' wholly' : '') + ' in ' + where, extra: [] };
      }
      const q = condParts(p);
      return { main: chipC('not') + ' ' + q.main, extra: q.extra };
    }
    const p = w.parameters || {};
    const extra = [];
    switch (w.type) {
      case 'controls': {
        let main = ICON_OBJ + ' <strong>Objectives</strong> ' + held;
        if (p.compare) main += ' ' + chipC(ICON_SHIELD + ' You') + ' <span class="mc-gt">' + (p.compare.comparison === 'gt' ? '&gt;' : '≥') + '</span> ' + chipC('Opponent', 'mc-chip-enemy');
        if (p.count) main += ' ' + countText(p.count);
        const o = p.objective || {};
        if (o.role === 'non-home') extra.push(lineC('EXCEPT', chipC(ICON_HOME + ' your home objective', 'mc-dash')));
        if (o.territory === 'no-mans-land') extra.push(lineC('ONLY THOSE', 'in No Man\'s Land'));
        if (o.home_of || o.name || o.role === 'central' || o.role === 'expansion') main = (o.home_of ? '' : ICON_OBJ + ' ') + '<strong>' + objText(o) + '</strong> ' + held;
        return { main, extra };
      }
      case 'happened': {
        if (p.event === 'destroyed') {
          if (p.object && p.object.designated) extra.push(lineC('ONLY THOSE', TAG_NAME[p.object.designated] + ' units'));
          return { main: chipC('this turn') + ' ' + enemy('Enemy units') + ' <strong>killed</strong>', extra };
        }
        if (p.event === 'objective-gained') return { main: chipC('this turn') + ' ' + ICON_OBJ + ' <strong>Objectives taken</strong>', extra };
        if (p.event === 'used' && p.filter) return { main: chipC('this turn') + ' ' + ICON_ACT + ' <strong>' + pretty(p.filter.id) + '</strong> action completed', extra };
        return { main: pretty(p.event || ''), extra };
      }
      case 'happened-compare':
        return { main: chipC('this turn') + ' ' + enemy('Enemy units') + ' killed <span class="mc-gt">&gt;</span> your units killed ' + chipC('previous turn'), extra };
      case 'destroyed-while-on-objective':
        if (p.destroyer_on_objective) extra.push(lineC('ONLY THOSE', 'killed by your unit that is within range of an objective'));
        if (p.victim_started_turn_on_objective) extra.push(lineC('ONLY THOSE', 'that started the turn within range of ' + (p.objective_role === 'central' ? 'a central objective' : 'an objective')));
        return { main: chipC('this turn') + ' ' + enemy('Enemy unit') + ' <strong>killed</strong> ' + countText(p.count), extra };
      case 'engagement-fronts':
        return { main: '<strong>Battlefield quarters</strong> with your units in them ' + countText(p.count), extra: [lineC('NOT', 'AIRCRAFT or Battle-shocked units')] };
      case 'designated': {
        const what = p.subject && p.subject.owner === 'enemy' ? enemy('Enemy units') : ICON_OBJ + ' <strong>' + (p.subject && p.subject.objective && p.subject.objective.home_of === 'enemy' ? 'Enemy home objective' : 'Objectives') + '</strong>';
        return { main: what + ' ' + chipC(TAG_NAME[p.tag] || p.tag) + ' ' + countText(p.count), extra };
      }
      case 'operation-markers': {
        const side = p.side === 'enemy' ? enemy('Enemy') + ' operation markers' : 'Your operation markers';
        if (p.friendly_unit_in_same_terrain_area) extra.push(lineC('IF', 'one of your units is in the same terrain area'));
        if (p.no_enemy_in_terrain_area) extra.push(lineC('IF', 'no enemy units are in that terrain area'));
        if (p.within) extra.push(lineC('ONLY THOSE', 'within range of the ' + enemy('enemy') + ' home objective'));
        return { main: '<strong>' + side + '</strong> ' + countText(p.count), extra };
      }
      case 'destroyed-in-tagged-terrain':
        if (p.at_start_of_turn) extra.push(lineC('ONLY THOSE', 'that were in that terrain area at the start of the turn'));
        return { main: chipC('this turn') + ' ' + enemy('Enemy unit') + ' killed in a ' + (p.tag ? chipC(TAG_NAME[p.tag] || p.tag) + ' ' : '') + 'terrain area ' + countText(p.count), extra };
      default:
        return { main: pretty(w.type || ''), extra };
    }
  }
  // what a "per" award counts
  const PER = {
    'controlled-objective': ['objective', ICON_OBJ + ' <strong>Objectives</strong> ' + held],
    'controlled-non-home-objective': ['objective', 'one counted above', 'except-home'],
    'objective-newly-controlled-this-turn': ['objective', ICON_OBJ + ' <strong>Objectives</strong> taken this turn'],
    'controlled-objective-in-enemy-territory': ['objective', ICON_OBJ + ' <strong>Objectives</strong> ' + held + ' in ' + enemy('enemy') + ' territory'],
    'enemy-unit-destroyed-this-turn': ['unit', chipC('this turn') + ' ' + enemy('Enemy units') + ' <strong>killed</strong>'],
    'enemy-model-with-wounds-10-or-more-destroyed-this-turn': ['model', chipC('this turn') + ' ' + enemy('Enemy models') + ' <strong>killed</strong>|Wounds characteristic ≥10'],
    'enemy-unit-of-13-or-more-starting-strength-destroyed-this-turn': ['unit', chipC('this turn') + ' ' + enemy('Enemy units') + ' <strong>killed</strong>|Starting Strength ≥13'],
    'terrain-area-trapped-this-turn': ['terrain area', 'Terrain areas ' + chipC('trapped') + ' this turn'],
    'terrain-area-trapped-this-turn-that-is-an-objective': ['terrain area', 'one counted above|that has an objective in it'],
    'decoyed-objective': ['objective', ICON_OBJ + ' <strong>Objectives</strong> ' + chipC('decoyed')],
    'decoyed-objective-in-enemy-territory': ['objective', 'one counted above|in ' + enemy('enemy') + ' territory'],
    'operation-marker-within-range-of-a-controlled-central-objective': ['marker', 'Your operation markers within range of a central objective you hold'],
    'friendly-unit-that-committed-sabotage-this-turn': ['unit', 'Your units that completed the Sabotage action this turn'],
    'sabotaging-unit-within-range-of-an-objective-in-enemy-territory': ['unit', 'one counted above|within range of an objective in ' + enemy('enemy') + ' territory'],
    'extract-intelligence-action-completed-this-turn': ['action', ICON_ACT + ' <strong>Extract Intelligence</strong> actions completed this turn'],
    'objective-guarded-by-your-army': ['objective', ICON_OBJ + ' <strong>Objectives</strong> ' + held + ' by your army (that the enemy is not on)'],
    'enemy-character-model-destroyed-this-turn': ['model', chipC('this turn') + ' ' + enemy('Enemy CHARACTER models') + ' <strong>killed</strong>'],
    'enemy-character-model-with-wounds-4-or-more-destroyed-this-turn': ['model', 'one counted above|Wounds characteristic ≥4'],
    'enemy-unit-destroyed-that-started-the-turn-within-range-of-an-objective': ['unit', chipC('this turn') + ' ' + enemy('Enemy units') + ' <strong>killed</strong>|that started the turn within range of an objective'],
    'friendly-unit-wholly-within-opponent-deployment-zone': ['unit', 'Your units wholly in the ' + enemy('enemy') + ' deployment zone'],
  };
  // conditions the data only describes in words (written here in our own words)
  const COND_TEXT = {
    'display-of-might': 'More of your units than ' + enemy('enemy units') + ' wholly in No Man\'s Land (not counting AIRCRAFT or Battle-shocked units)',
    'centre-ground': ['One of your units within 3" of the centre of the battlefield, and no ' + enemy('enemy units') + ' within 3" of it',
      'One of your units within 3" of the centre of the battlefield, and no ' + enemy('enemy units') + ' within 6" of it'],
    'outflank': ['One of your units within 6" of a battlefield edge and outside your territory',
      'Two of your units within 6" of opposite battlefield edges, one of them outside your territory'],
    'assassination': chipC('this turn') + ' ' + enemy('Enemy CHARACTER models') + ' killed ≥1, or every ' + enemy('enemy CHARACTER model') + ' has been killed',
  };
  function triggerHead(t) {
    const br = t.battle_round || {};
    const lo = br.min || 1, hi = br.max || 5;
    const turnCls = t.player_turn === 'opponent-turn' ? 'turn-opponent-turn' : t.player_turn === 'either' ? 'turn-either' : 'turn-your-turn';
    const whose = t.player_turn === 'opponent-turn' ? "opponent's turn" : t.player_turn === 'either' ? 'either turn' : 'your turn';
    const dot = '<span class="mc-dot ' + turnCls + '"></span>';
    let rounds = '';
    if (t.timing !== 'end-of-battle') {
      for (let r = 1; r <= 5; r++) rounds += '<span class="mc-rd' + (r >= lo && r <= hi ? ' on' : '') + (t.final_round_timing && r === 5 ? ' last' : '') + '">' + r + '</span>';
    }
    let chips = '';
    const tc = 'mc-turn mc-' + turnCls;
    if (t.timing === 'end-of-battle') chips = chipC(dot + ' End of the battle', tc);
    else if (t.timing === 'end-of-phase') chips = chipC(dot + ' ' + whose[0].toUpperCase() + whose.slice(1), tc) + ' ' + chipC(PHASE_SVG[t.phase] + ' ' + (PHASE_NAME[t.phase] || t.phase) + ' · End');
    else chips = chipC(dot + ' End of ' + whose, tc);
    const note = t.final_round_timing ? '<div class="mc-note">round 5 only: <span class="mc-dot ' + turnCls + '"></span> End of ' + whose + '</div>' : '';
    return '<div class="mc-head"><div class="mc-rounds">' + rounds + '</div>' + chips + '</div>' + note;
  }
  function vpHtml(n, sub) { return '<div class="mc-vp"><b>' + n + '</b><small>VP</small>' + (sub ? '<div class="mc-vp-sub">' + sub + '</div>' : '') + '</div>'; }
  function awardRow(card, a, idx, sameGroup) {
    const row = make('div', 'mc-award' + (a.cumulative ? ' mc-cum' : ''));
    let main = '', extra = [];
    const per = a.per && PER[a.per];
    if (a.when) { const c = condParts(a.when); main = c.main; extra = c.extra; }
    const manual = COND_TEXT[card.id];
    if (!a.when && !a.per && manual) main = Array.isArray(manual) ? manual[idx % manual.length] : manual;
    let perMain = '', perOnly = '';
    if (per) { const bits = per[1].split('|'); perMain = bits[0]; perOnly = bits[1] || ''; }
    if (per && per[2] === 'except-home') {
      extra.unshift(lineC('EXCEPT', chipC(ICON_HOME + ' except your home objective', 'mc-dash')));
      if (!a.cumulative) perMain = ICON_OBJ + ' <strong>Objectives</strong> ' + held;
    }
    if (a.cumulative) {
      row.innerHTML = '<div class="mc-row"><div><span class="mc-cum-lbl">+ CUMULATIVE</span> <i>adds to the line above</i></div>' + vpHtml('+' + (a.vp_per != null ? a.vp_per : a.vp), per ? 'per ' + per[0] : '') + '</div>' +
        (per ? lineC('FOR EACH', perMain) : '') + (perOnly ? lineC('ONLY THOSE', perOnly) : '') + extra.join('') + (main ? lineC('IF', main) : '');
      return row;
    }
    if (a.mode) {
      // secondary cards: what is counted once, then a FIXED / TACTICAL line with the VP
      const label = '<span class="mc-mode mc-' + a.mode + '">' + a.mode.toUpperCase() + '</span>';
      const how = a.vp_per != null ? (a.vp_max != null && a.vp_max <= a.vp_per ? '≥ 1 →' : 'each →') : (main && !sameGroup.counted ? '' : '');
      const cond = a.vp_per != null ? '' : '<div class="mc-cond">' + main + extra.join('') + '</div>';
      row.innerHTML = '<div class="mc-row mc-moderow">' + label + cond + '<span class="mc-how">' + how + '</span>' + vpHtml(a.vp_per != null ? a.vp_per : a.vp, a.vp_max != null && a.vp_max > (a.vp_per || 0) ? 'max ' + a.vp_max : '') + '</div>';
      return row;
    }
    const left = '<div class="mc-cond">' + (per ? perMain : main) + (per && main ? '<div class="mc-line"><span class="mc-lbl">IF</span><span>' + main + '</span></div>' : '') +
      (perOnly ? lineC('ONLY THOSE', perOnly) : '') + extra.join('') + '</div>';
    const vp = a.vp_per != null ? vpHtml(a.vp_per, 'per ' + per[0] + (a.vp_max != null ? ' · max ' + a.vp_max : '')) : vpHtml(a.vp);
    row.innerHTML = '<div class="mc-row">' + left + vp + '</div>';
    return row;
  }
  function actionBox(ac) {
    const bits = [];
    if (ac.timing === 'start-of-battle') bits.push('at the start of the battle');
    else if (ac.timing === 'start-of-turn') bits.push('at the start of your turn');
    else if (ac.timing === 'end-of-turn') bits.push('at the end of your turn');
    if (ac.starts) bits.push('starts in your ' + (PHASE_NAME[ac.starts] || ac.starts));
    if (ac.battle_round && ac.battle_round.min) bits.push('from battle round ' + ac.battle_round.min);
    if (ac.use_limit) bits.push(ac.use_limit === 1 ? (ac.use_limit_scope === 'per-game' ? 'once per battle' : 'once per turn') : 'up to ' + ac.use_limit + ' times per turn');
    const who = ac.units && ac.units.parameters && ac.units.parameters.filter && ac.units.parameters.filter.within ? 'a unit within range of ' + (ac.units.parameters.filter.within.of.objective.role === 'central' ? 'a central objective' : 'an objective') : '';
    let target = '';
    const o = ac.completes && ac.completes.parameters && ac.completes.parameters.object;
    if (o) {
      if (o.owner === 'enemy') target = 'an ' + enemy('enemy unit');
      else if (o.objective) target = o.objective.role === 'non-home' ? 'an objective (not your home objective)' : o.objective.role === 'central' ? 'a central objective' : 'an objective';
      else if (o.terrain_area) target = o.terrain_area.territory === 'enemy-territory' ? 'a terrain area in ' + enemy('enemy') + ' territory' : 'a terrain area';
    }
    let eff = '';
    if (ac.effect && ac.effect.modifier) {
      const m = ac.effect.modifier;
      eff = 'it becomes ' + chipC(TAG_NAME[m.tag] || m.tag) + (m.clears_on === 'turn' ? ' until the end of the turn' : '');
    }
    const el = make('div', 'mc-action');
    el.innerHTML = '<div class="mc-action-head">' + ICON_ACT + ' <span class="mc-lbl">ACTION</span> <strong>' + esc(pretty(ac.action_id)) + '</strong></div>' +
      (bits.length ? lineC('WHEN', bits.join(', ')) : '') + (who ? lineC('WHO', who) : '') + (target ? lineC('TARGET', target) : '') +
      (ac.restrictions ? lineC('NEEDS', 'one of your operation markers there') : '') + (eff ? lineC('THEN', eff) : '');
    return el;
  }
  function drawBox(wd) {
    const el = make('div', 'mc-draw');
    let how = '', cond = '';
    if (wd.operation === 'replace') how = 'May swap ' + chipC(ICON_CARD + ' discard this card, draw 1 new');
    else if (wd.card_ids) how = 'Redraw ' + chipC(ICON_CARD + ' discard this card, draw 1 new') + ' if you also have ' + wd.card_ids.map(pretty).join(', ');
    else how = 'Redraw ' + chipC(ICON_CARD + ' discard this card, draw 1 new');
    if (wd.condition) {
      const f = wd.condition.unit_filter || {};
      cond = 'no ' + enemy('enemy unit') + ' with ' + (f.model_count_min ? 'Starting Strength ≥' + f.model_count_min : 'a model with Wounds ≥' + f.wounds_min) + ' is on the battlefield';
    }
    if (wd.battle_round && wd.battle_round.max) cond = 'it is battle round ' + (wd.battle_round.max === 1 ? '1' : '1–' + wd.battle_round.max);
    el.innerHTML = chipC(ICON_CARD + ' <strong>On draw</strong>') + '<div class="mc-drawline"><strong>' + how + '</strong></div>' + (cond ? lineC('IF', cond) : '');
    return el;
  }

  // secondary mission cards laid out like the printed cards: when drawn, then each scoring window
  const md = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  function secondaryBody(sm) {
    const body = make('div', 'sm-body');
    let html = '<div class="sm-bar">SECONDARY MISSION</div>';
    if (sm.drawn) html += '<p class="sm-p"><strong>' + esc(sm.drawnLabel || 'WHEN DRAWN') + ':</strong> ' + md(sm.drawn) + '</p>';
    if (sm.pre) html += '<p class="sm-p">' + md(sm.pre) + '</p>';
    if (sm.action) {
      const a = sm.action;
      html += '<div class="sm-action"><div class="sm-action-head">' + ICON_ACT + ' OBJECTIVE ACTION: ' + esc(a.name.toUpperCase()) + '</div>' +
        [['STARTS', a.starts], ['UNITS', a.units], ['LIMIT', a.limit], ['COMPLETES', a.completes], ['EFFECT', a.effect]]
          .filter((x) => x[1]).map((x) => '<div class="sm-aline"><b>' + x[0] + ':</b> ' + md(x[1]) + '</div>').join('') + '</div>';
    }
    sm.sections.forEach((sec) => {
      const split = sec.rows.some((r) => r.fixed != null || r.tactical != null);
      const cap = sec.rows.find((r) => r.cap);
      html += '<div class="sm-sec"><div class="sm-round">' + esc(sec.round) + '</div><div class="sm-when"><b>WHEN:</b> ' + esc(sec.when) + '</div>';
      sec.rows.forEach((r) => {
        const vpCell = (v, label) => '<div class="sm-vp">' + (v != null ? '<b>' + v + 'VP</b>' : '<b class="sm-none">–</b>') + (label ? '<small>' + label + '</small>' : '') + '</div>';
        let vps;
        if (split) {
          const pl = (v) => (v != null && r.join === 'PLUS' ? '+' + v : v);
          vps = vpCell(pl(r.fixed), 'FIXED') + vpCell(pl(r.tactical), 'TACTICAL' + (r.cap ? '<br>(UP TO ' + r.cap + 'VP)' : ''));
        } else {
          vps = vpCell((r.join === 'PLUS' ? '+' : '') + r.vp, r.cap ? '(UP TO ' + r.cap + 'VP)' : '');
        }
        html += '<div class="sm-row' + (r.join ? ' sm-join' : '') + '">' + (r.join ? '<div class="sm-joinlbl">' + r.join + '</div>' : '') +
          '<div class="sm-text">' + md(r.text) + '</div>' + vps + '</div>';
      });
      html += '</div>';
    });
    body.innerHTML = html;
    return body;
  }
  // one mission card (a primary mission or a secondary one)
  function missionCardEl(id, opts) {
    const card = stratData && stratData.cards && stratData.cards[id] && Object.assign({ id }, stratData.cards[id]);
    const d = make('details', 'mcard');
    d.open = !!opts.open;
    const sum = make('summary', 'mcard-sum');
    sum.innerHTML = (opts.icon || '') + '<div class="mcard-titles">' + (opts.kicker ? '<div class="mcard-kicker">' + esc(opts.kicker) + '</div>' : '') +
      '<div class="mcard-name">' + esc((card ? card.name : pretty(id)).toUpperCase()) + '</div></div><svg class="mc-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
    d.appendChild(sum);
    const sm = card && card.card_type === 'secondary' && coreRules && coreRules.secondaryMissions && coreRules.secondaryMissions[id];
    if (sm) {
      d.classList.add('smcard');
      d.appendChild(secondaryBody(sm));
      return d;
    }
    const body = make('div', 'mcard-body');
    if (!card) { body.appendChild(make('p', 'rule-text missing', 'No summary yet.')); d.appendChild(body); return d; }
    if (card.when_drawn) body.appendChild(drawBox(card.when_drawn));
    (card.actions || []).forEach((ac) => body.appendChild(actionBox(ac)));
    // awards that score at the same moment share one box
    const groups = [];
    card.awards.forEach((a, i) => {
      const k = JSON.stringify(a.trigger);
      let g = groups.find((x) => x.k === k);
      if (!g) { g = { k, t: a.trigger, list: [] }; groups.push(g); }
      g.list.push([a, i]);
    });
    groups.forEach((g) => {
      const box = make('div', 'mc-box');
      box.innerHTML = triggerHead(g.t);
      const rows = make('div', 'mc-rows');
      // secondary cards: say once what is counted, then the FIXED / TACTICAL lines
      const modeRows = g.list.filter(([a]) => a.mode && a.vp_per != null);
      if (modeRows.length) {
        const per = PER[modeRows[0][0].per];
        if (per) {
          const bits = per[1].split('|');
          rows.appendChild(make('div', 'mc-award mc-counted', '<div class="mc-cond">' + bits[0] + (bits[1] ? lineC('ONLY THOSE', bits[1]) : '') + '</div>'));
        }
      }
      let lastGroup = null, tierN = 0;
      g.list.forEach(([a, i]) => {
        if (a.exclusive_group && a.exclusive_group !== lastGroup && !a.mode) {
          rows.appendChild(make('div', 'mc-best', 'only the best of these scores'));
          tierN = 0;
        }
        const idxInCard = card.awards.filter((x, j) => j < i && !x.when && !x.per).length;
        rows.appendChild(awardRow(card, a, idxInCard, {}));
        lastGroup = a.exclusive_group || null;
        tierN++;
      });
      box.appendChild(rows);
      body.appendChild(box);
    });
    d.appendChild(body);
    return d;
  }
  // a window on top of the open one (the Force Disposition window stays open below it)
  let subWindow = null;
  function closeSubWindow() { if (subWindow) { subWindow.remove(); subWindow = null; } }
  function openSubWindow(title, wide) {
    closeSubWindow();
    subWindow = make('div', 'term-overlay sub-overlay');
    const box = make('div', 'term-pop mission-pop' + (wide ? ' mission-wide' : ''));
    box.setAttribute('role', 'dialog');
    const head = make('div', 'term-pop-head' + (title ? '' : ' mission-bare-head'), '<div class="term-pop-title"></div>');
    head.firstChild.textContent = title || '';
    const x = make('button', 'term-pop-close', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4l16 16M20 4L4 20" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="square"/></svg>');
    x.type = 'button';
    x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', closeSubWindow);
    head.appendChild(x);
    box.appendChild(head);
    const listEl = make('div', 'mission-cards');
    box.appendChild(listEl);
    subWindow.appendChild(box);
    subWindow.addEventListener('click', (e) => { if (e.target === subWindow) closeSubWindow(); });
    document.body.appendChild(subWindow);
    x.focus();
    return listEl;
  }
  // your primary mission against that opponent, next to the one your opponent plays against you
  function openPrimaryWindow(mine, opp) {
    const m = stratData.missions || {};
    const listEl = openSubWindow('', true);
    listEl.classList.add('mission-pair');
    const name = (d) => ((factionData && factionData.dispositions) || []).find((x) => x.id === d)?.name || DISPO_NAME[d] || pretty(d);
    listEl.appendChild(missionCardEl(m[mine] && m[mine][opp], { open: true, icon: DISPO_SVG[mine], kicker: 'YOUR MISSION · ' + name(mine).toUpperCase() }));
    listEl.appendChild(missionCardEl(m[opp] && m[opp][mine], { open: true, icon: DISPO_SVG[opp], kicker: "OPPONENT'S MISSION · " + name(opp).toUpperCase() }));
  }
  function openSecondaryWindow() {
    const listEl = openSubWindow('Secondary Missions');
    (stratData.secondary || []).forEach((id) => listEl.appendChild(missionCardEl(id, { open: false })));
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && subWindow) { e.preventDefault(); e.stopImmediatePropagation(); closeSubWindow(); }
  }, true);
  // the eye on a Configuration row: its rules, missions and stratagems in a window
  async function openConfigWindow(entry) {
    openRulesWindow(TYPE_LABEL[entry.type], '', [], null);
    const box = rulesWindow.querySelector('.term-pop');
    box.classList.add('config-pop');
    box.querySelector('.gear-card').remove();
    box.querySelector('.term-pop-title').insertAdjacentHTML('beforeend', ' ' + icon('camera', 'opt-eye'));
    if (entry.type === 'detachment' && (state.picked || []).length) {
      for (const det of state.picked) {
        const items = await detachmentRules(faction && faction.file, factionData, det);
        const card = make('div', 'gear-card');
        card.appendChild(make('div', 'gear-card-head')).textContent = (state.picked.length > 1 ? det.name + ' – ' : '') + 'Rules';
        items.forEach((it) => {
          const item = make('div', 'rule-item');
          item.appendChild(make('div', 'rule-title')).textContent = it.name + ':';
          const p = make('p', 'rule-text' + (it.text ? '' : ' missing'));
          p.innerHTML = gameTerms(it.text || 'No summary yet.', it.name);
          item.appendChild(p);
          card.appendChild(item);
        });
        box.appendChild(card);
      }
    } else box.appendChild(make('p', '', 'No profiles or rules'));
    const kws = ['Configuration'];
    if (entry.type === 'detachment') {
      const d = (entriesOf('dispo')[0] || {}).dispo;
      const dn = ((factionData && factionData.dispositions) || []).find((x) => x.id === d);
      if (dn) kws.push(dn.name);
      (state.picked || []).forEach((x) => kws.push(x.name));
    }
    const kw = make('p', 'kw-line', '<strong>Keywords:</strong> ');
    kws.forEach((k) => kw.appendChild(chip(k)));
    box.appendChild(kw);
    if (entry.type === 'dispo') box.appendChild(section('Missions', false, missionsBox()));
    box.appendChild(section('Stratagems', false, stratagemBox()));
  }

  const builders = { battle: buildBattle, detachment: buildDetachment, dispo: buildDispo, show: buildShow };

  function openPanel(id) {
    const entry = entryById(id);
    if (!entry) return;
    openId = id;
    openUnitId = null;
    panel.classList.remove('unit-mode');
    unitCards.querySelectorAll('.unit-entry').forEach((el) => el.classList.remove('selected'));
    panelBody.innerHTML = '';
    panelPill.hidden = true;
    panelEye.hidden = true;
    builders[entry.type](entry);
    panelBody.scrollTop = 0;
    panel.hidden = false;
    editorBody.classList.add('has-details');
    configRows.querySelectorAll('.cfg-item').forEach((el) => {
      el.classList.toggle('selected', el.dataset.id === id);
    });
  }

  function closePanel() {
    openId = null;
    openUnitId = null;
    panel.classList.remove('unit-mode');
    unitCards.querySelectorAll('.unit-entry').forEach((el) => el.classList.remove('selected'));
    panel.hidden = true;
    editorBody.classList.remove('has-details');
    configRows.querySelectorAll('.cfg-item').forEach((el) => el.classList.remove('selected'));
  }

  document.getElementById('CloseDetails').addEventListener('click', closePanel);

  // ----- Unit details panel (opens when a unit in the main panel is clicked) -----
  // Stats, weapons and keywords come from the unit's "profile" in the faction file.
  const WEAPON_KEYWORDS = /^(assault|blast|heavy|hazardous|ignores cover|indirect fire|lance|lethal hits|one shot|pistol|precision|psychic|torrent|twin-linked|extra attacks|devastating wounds|c'tan power|rapid fire|sustained hits|melta|anti-)/;

  // "C'TAN SHARD OF THE NIGHTBRINGER" -> "C'tan Shard of the Nightbringer"
  function titleCase(text) {
    const small = ['of', 'the', 'and', 'with', 'a'];
    return text.toLowerCase().split(' ').map((w, i) =>
      (i > 0 && small.includes(w)) ? w : w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  }

  function chip(text, cls) {
    const c = make('span', 'kw-chip' + (cls ? ' ' + cls : ''));
    c.setAttribute('role', 'button');
    c.tabIndex = 0;
    c.textContent = text;
    return c;
  }

  // what a model is equipped with by default, read from the composition lines
  function defaultGear(profile) {
    const gear = [];
    (profile.composition || []).forEach((line) => {
      const m = line.match(/equipped with:\s*(.*)$/i);
      if (!m) return;
      m[1].replace(/\.$/, '').split(';').forEach((g) => {
        const name = g.trim().replace(/^\d+\s+/, '');
        if (name && name.toLowerCase() !== 'nothing') gear.push(name.toLowerCase());
      });
    });
    return gear;
  }

  const baseName = (w) => w.name.split(' – ')[0].toLowerCase();
  const sameGear = (a, b) => a === b || a === b + 's' || a + 's' === b;

  function statTable(cols, rows) {
    const t = make('table', 'stat-table');
    const head = document.createElement('tr');
    cols.forEach((c) => { const th = document.createElement('th'); th.textContent = c; head.appendChild(th); });
    t.appendChild(head);
    rows.forEach((r) => t.appendChild(r));
    return t;
  }

  // ----- Stats changed by rules (leaders, detachments): worked out here, shown in blue -----
  // A modifier in data/rules/<faction>.json "modifiers" says who it affects and what it changes:
  //   leader: unit id (affects the unit it is attached to), ledBy: keywords of an attached leader,
  //   detachment: only with that detachment picked, keywords / anyKeywords / notKeywords: the unit's own keywords
  //   set: {"InvSv": "4+"}, models / ranged / melee: {"BS": 1} (improve by 1), rangedKeyword / meleeKeyword: add a weapon ability
  const ROLL_STATS = ['Sv', 'InvSv', 'Ld', 'BS', 'WS'];
  function improve(value, stat, by) {
    const v = String(value);
    if (ROLL_STATS.includes(stat)) {
      const n = parseInt(v, 10);
      return isNaN(n) ? v : Math.max(2, n - by) + '+';
    }
    if (stat === 'AP') {
      const n = parseInt(v, 10) || 0;
      return String(n - by);
    }
    const m = v.match(/^(\d+)(.*)$/);
    return m ? (parseInt(m[1], 10) + by) + m[2] : v;
  }
  // the unit and everything attached to it count as one unit
  function groupOf(inst) {
    const root = inst.attachedTo ? (list.units.find((u) => u.id === inst.attachedTo) || inst) : inst;
    return [root].concat(list.units.filter((u) => u.attachedTo === root.id));
  }
  // ids without the faction prefix, so Space Marine rules also match a chapter's copy of the unit
  const bareId = (id) => String(id || '').replace(/^[^.]*\./, '');
  function modifiersFor(inst, info) {
    const baseMods = (factionRules && factionRules.modifiers) || [];
    const kwOf = (i) => (i && i.unit.profile ? (i.unit.profile.keywords || []).concat(i.unit.profile.factionKeywords || []) : []);
    const kwInst = (u) => kwOf(unitIndex[u.unit]);
    let kws = kwOf(info);
    const group = list.units.includes(inst) ? groupOf(inst) : [inst];
    const mods = baseMods.concat(...group.map(crucibleMods));
    // core rule: while a Leader is attached, the whole unit is a CHARACTER unit
    if (group.slice(1).some((u) => unitIndex[u.unit] && !retinueOf(unitIndex[u.unit]) && roleOf(unitIndex[u.unit]) === 'Leader')) {
      mods.push({ rule: 'Leader (attached)', addKeywords: ['CHARACTER'] });
    }
    if (!mods.length) return [];
    const attached = group.slice(1);
    const hasAll = (u, ks) => ks.every((k) => kwInst(u).includes(k));
    const ok = (m) => {
      if (m.detachment && !(state.picked || []).some((d) => bareId(d.id) === bareId(m.detachment))) return false;
      if (m.keywords && !m.keywords.every((k) => kws.includes(k))) return false;
      if (m.anyKeywords && !m.anyKeywords.some((g) => g.every((k) => kws.includes(k)))) return false;
      if (m.notKeywords && m.notKeywords.some((k) => kws.includes(k))) return false;
      if (m.leader && !attached.some((u) => bareId(u.unit) === bareId(m.leader))) return false;
      if (m.withUnit && !group.some((u) => u !== inst && bareId(u.unit) === bareId(m.withUnit))) return false;
      if (m.ledBy && !attached.some((u) => hasAll(u, m.ledBy))) return false;
      // a wargear ability only counts while the item is ticked
      if (m.gear && !(inst.gear || []).some((g) => g.toLowerCase() === m.gear.toLowerCase())) return false;
      // where the rule comes from: a unit in this group, or the model with the enhancement
      let src = null;
      if (m.from) src = group.filter((u) => m.from.includes(bareId(u.unit)));
      else if (m.enhancement) src = group.filter((u) => u.enh && bareId(u.enh) === bareId(m.enhancement));
      const others = (s) => group.filter((u) => !(s || []).includes(u));
      const withOk = (pool) => (!m.withKw || pool.some((u) => hasAll(u, m.withKw)))
        && (!m.withAny || pool.some((u) => m.withAny.some((g) => hasAll(u, g))));
      if (src) {
        if (m.when === 'leading') src = src.filter((u) => u.attachedTo);
        if (m.when === 'attached') src = group.length > 1 ? src : [];
        if (!src.length) return false;
        if (m.target === 'self' && !src.includes(inst)) return false;
        if (m.when === 'led' && !attached.some((u) => !src.includes(u) && (!m.withKw || hasAll(u, m.withKw)))) return false;
        if (m.when && m.when !== 'led' && !withOk(others(src))) return false;
      } else {
        if (m.when === 'led' && !attached.some((u) => hasAll(u, m.withKw || ['CHARACTER']))) return false;
        if ((m.when === 'leading' || m.when === 'attached') && group.length < 2) return false;
      }
      return true;
    };
    // keywords an enhancement gives (Destroyer Ankh -> DESTROYER CULT) count for the other rules
    const extra = [];
    mods.filter((m) => m.addKeywords && ok(m)).forEach((m) => m.addKeywords.forEach((k) => { if (!kws.includes(k)) extra.push(k); }));
    if (extra.length) kws = kws.concat(extra);
    return mods.filter(ok);
  }
  // lower is better for rolls and saves, higher for everything else
  const better = (stat, a, b) => {
    const x = parseInt(a, 10), y = parseInt(b, 10);
    if (isNaN(x)) return true;
    return ROLL_STATS.includes(stat) || stat === 'InvSv' ? y < x : y > x;
  };
  // copies of the models and weapons with the changes made; _mods says which stat came from which rule
  function applyModifiers(inst, info, models, ranged, melee) {
    const mods = modifiersFor(inst, info);
    const mark = (o, k, rule) => { o._mods = Object.assign({}, o._mods, { [k]: rule }); };
    const copy = (arr) => arr.map((o) => Object.assign({}, o, { kw: o.kw ? o.kw.slice() : o.kw }));
    models = copy(models); ranged = copy(ranged); melee = copy(melee);
    const fits = (m, w) => {
      const n = (w.name || '').toLowerCase();
      if (m.weaponName && !n.includes(m.weaponName)) return false;
      if (m.weaponExclude && n.includes(m.weaponExclude)) return false;
      if (m.weaponKw && !(w.kw || []).some((x) => x.toLowerCase().startsWith(m.weaponKw))) return false;
      return true;
    };
    mods.forEach((m) => {
      // in a unit of several models a wargear item may only be on some of them
      const rule = m.gear && modelTotal(inst, info) > 1 ? m.rule + ' (models carrying it)' : m.rule;
      models.forEach((o) => {
        Object.keys(m.set || {}).forEach((k) => {
          // invulnerable saves don't add up, so only a better one counts; other set values replace the old one
          if (k === 'InvSv' ? (!o[k] || better(k, o[k], m.set[k])) : o[k] !== m.set[k]) { o[k] = m.set[k]; mark(o, k, rule); }
        });
        Object.keys(m.models || {}).forEach((k) => { o[k] = improve(o[k], k, m.models[k]); mark(o, k, rule); });
      });
      [[ranged, m.ranged, [].concat(m.rangedKeyword || [], m.rangedKeywords || [])],
        [melee, m.melee, [].concat(m.meleeKeyword || [], m.meleeKeywords || [])]].forEach(([arr, ch, kws]) => arr.forEach((w) => {
        if (!fits(m, w)) return;
        Object.keys(ch || {}).forEach((k) => {
          const f = k === 'range' ? 'range' : k;
          if (w[f] === undefined || w[f] === 'N/A' || w[f] === 'Melee') return;
          w[f] = improve(w[f], k, ch[k]);
          mark(w, k === 'range' ? 'Range' : k, rule);
        });
        kws.forEach((kw) => {
          const base = kw.replace(/ [\dD+]+$/i, '').toLowerCase();
          if ((w.kw || []).some((x) => x.toLowerCase().startsWith(base))) return;
          w.kw = (w.kw || []).concat(kw);
          w._addedKw = (w._addedKw || []).concat(kw);
          mark(w, 'Keywords', rule);
        });
      }));
    });
    return { models, ranged, melee, mods };
  }

  // how many of each weapon the unit carries in total (name -> count), like NewRecruit's "Gauss flayer (x20)"
  function weaponCounts(inst, info) {
    const p = info.unit.profile;
    const out = {};
    if (!p) return out;
    if (loOf(info)) {
      loItems(inst, info).forEach((m) => m.items.forEach((it) => { const k = gnorm(it.name); out[k] = (out[k] || 0) + it.count; }));
      return out;
    }
    const counts = modelCounts(inst, info);
    const nOf = (m) => { const c = counts.find((y) => y.name === m); return c ? c.n : (counts.length === 1 ? counts[0].n : 1); };
    const key = (n) => gnorm(n.split(' – ')[0]);
    const add = (raw, n) => { if (n > 0) out[key(raw)] = (out[key(raw)] || 0) + n * gearPer(p, raw); };
    const slots = p.slots || [];
    if (!slots.length) {
      const total = modelTotal(inst, info);
      [...new Set(inst.gear || Object.values(p.defaults || {}).flat())].forEach((it) => add(it, total));
      return out;
    }
    manyLoadout(inst, info).forEach((st) => st.sl.choices.forEach((ch, i) => { if (st.n[i] > 0) ch.forEach((it) => add(it, st.n[i])); }));
    const seen = new Set();
    slots.forEach((sl) => {
      if (sl.many) { if (sl.choices.length === 1) sl.choices[0].forEach((it) => add(it, nOf(sl.model))); return; }
      const have = new Set((inst.gear || (p.defaults && p.defaults[sl.model]) || []).map(gnorm));
      sl.choices.forEach((ch) => ch.forEach((it) => {
        const k = sl.model + '|' + gnorm(it);
        if (have.has(gnorm(it)) && !seen.has(k)) { seen.add(k); add(it, nOf(sl.model)); }
      }));
    });
    return out;
  }

  function weaponRows(weapons, cols, wcount) {
    const rows = [];
    const split = {};   // weapons with several profiles ("strike" / "sweep") get an arrow
    weapons.forEach((w) => { split[baseName(w)] = (split[baseName(w)] || 0) + 1; });
    weapons.forEach((w) => {
      const nameRow = document.createElement('tr');
      const nameCell = make('td', 'w-name');
      nameCell.colSpan = cols.length;
      const cnt = wcount ? wcount[gnorm(w.name.split(' – ')[0])] : 0;
      nameCell.textContent = (split[baseName(w)] > 1 || w.name.includes(' – ') ? '➤ ' : '') + w.name + (cnt > 1 ? ' (x' + cnt + ')' : '');
      nameRow.appendChild(nameCell);
      const statRow = make('tr', 'w-stats');
      cols.forEach((c) => {
        const td = document.createElement('td');
        if (c === 'Keywords') {
          (w.kw || []).forEach((k) => {
            const ch = chip(titleCase(k), 'small');
            if ((w._addedKw || []).includes(k)) { ch.classList.add('kw-mod'); ch.title = 'From ' + w._mods.Keywords; }
            td.appendChild(ch);
          });
        } else {
          td.textContent = c === 'Range' ? w.range : (w[c] !== undefined ? w[c] : '');
          if (w._mods && w._mods[c]) { td.classList.add('stat-mod'); td.title = 'Changed by ' + w._mods[c]; }
        }
        statRow.appendChild(td);
      });
      rows.push(nameRow, statRow);
      // keywords on their own line when the table has no Keywords column (melee)
      if (!cols.includes('Keywords') && (w.kw || []).length) {
        const kwRow = make('tr', 'w-kw');
        const td = document.createElement('td');
        td.colSpan = cols.length;
        w.kw.forEach((k) => {
          const ch = chip(titleCase(k), 'small');
          if ((w._addedKw || []).includes(k)) { ch.classList.add('kw-mod'); ch.title = 'From ' + w._mods.Keywords; }
          td.appendChild(ch);
        });
        kwRow.appendChild(td);
        rows.push(kwRow);
      }
    });
    return rows;
  }

  // a grey bar ("Abilities  Drain Life, Necrodermis  ◀") that opens into a list
  // the summary of a rule: this unit's own version first, then the faction's, then core rules.
  // "Feel No Pain 5+", "Deadly Demise D6" and "Scouts 8\"" use the base name.
  // "Infectious Murder-Madness (Aura)" finds "Infectious Murder-madness": case, curly quotes and (Aura) don't matter
  const normName = (n) => n.replace(/ \(Aura\)$/i, '').replace(/[’‘]/g, "'").toLowerCase().trim();
  function pick(obj, name) {
    if (!obj) return '';
    if (obj[name]) return obj[name];
    const k = Object.keys(obj).find((x) => normName(x) === normName(name));
    return k ? obj[k] : '';
  }
  function ruleText(unitId, name) {
    const fr = factionRules || {};
    const slug = String(unitId).split('.').slice(1).join('.');   // shared rules files use the bare unit name
    const own = pick(fr.units && fr.units[unitId], name) || pick(fr.units && fr.units[slug], name) ||
      pick(fr.abilities, name) || pick(fr.army, name);
    if (own) return own;
    for (const d of Object.values(fr.detachments || {})) { const t = pick(d, name); if (t) return t; }
    const core = coreRules && coreRules.abilities;
    if (!core) return '';
    const base = ruleBase(name);
    const key = Object.keys(core).find((k) => k.toLowerCase() === base.toLowerCase());
    return key ? core[key] : '';
  }

  // where a rule comes from, for the tag in the rule window
  function ruleSource(unitId, name) {
    const fr = factionRules || {};
    name = name.replace(/ \(Aura\)$/, '');
    const slug = String(unitId).split('.').slice(1).join('.');
    if (pick(fr.units && fr.units[unitId], name) || pick(fr.units && fr.units[slug], name) || pick(fr.abilities, name)) return 'Datasheet';
    if (pick(fr.army, name)) return 'Army Rule';
    if (Object.values(fr.detachments || {}).some((d) => pick(d, name))) return 'Detachment Rule';
    return 'Core Rules';
  }


  // what a blue word means: a rule, a game term from core.json "terms", or a keyword
  function termInfo(word, unitId) {
    const bare = word.replace(/^\[|\]$/g, '').replace(/^Faction: /, '').trim();
    const rule = ruleText(unitId, bare) || ruleText(unitId, bare.replace(/\b\w+/g, (x) => x[0] + x.slice(1).toLowerCase()));
    if (rule) {
      const n = ruleText(unitId, bare) ? bare : bare.replace(/\b\w+/g, (x) => x[0] + x.slice(1).toLowerCase());
      return { title: bare, text: rule, source: ruleSource(unitId, n) };
    }
    const terms = (coreRules && coreRules.terms) || {};
    const keys = Object.keys(terms);
    const low = bare.toLowerCase();
    const tries = [low, low.replace(/s$/, ''), low.replace(/s(?= \w+$)/, ''), low.replace(/(s|es)$/, ''), low.replace(/ tests?$/, ' test')];
    if (/^advances?$/.test(low)) tries.push('advanced');
    if (/^battle-shocked$/.test(low)) tries.push('battle-shocked');
    for (const t of tries) {
      const k = keys.find((x) => x.toLowerCase() === t);
      if (k) return { title: k, text: terms[k], source: 'Core Rules' };
    }
    const kw = bare.toUpperCase();
    return { title: kw, source: 'Keyword', text: 'A keyword. Rules that mention ' + kw + ' apply to models and units that have the ' + kw + ' keyword.' };
  }

  // "NECRONS CHARACTER" is two keywords, "DESTROYER CULT" is one
  let knownKw = null;
  function splitKeywords(phrase, at) {
    if (!knownKw) {
      knownKw = new Set(factionData && factionData.name ? [factionData.name.toUpperCase()] : []);
      ((factionData && factionData.categories) || []).forEach((c) => c.units.forEach((u) => {
        ((u.profile && u.profile.keywords) || []).forEach((k) => knownKw.add(k.toUpperCase()));
      }));
    }
    const words = [];
    phrase.replace(/\S+/g, (w, i) => { words.push([w, i]); return w; });
    const out = [];
    for (let i = 0; i < words.length;) {
      let j = words.length;
      while (j > i + 1 && !knownKw.has(words.slice(i, j).map((x) => x[0]).join(' '))) j--;
      const from = at + words[i][1];
      const to = at + words[j - 1][1] + words[j - 1][0].length;
      out.push([from, to]);
      i = j;
    }
    return out;
  }

  // the window that opens from the eye next to a piece of wargear: its profile, its ability and its rules
  function openGearPop(names, p, unitId) {
    const gn = (n) => n.split(' – ')[0].replace(/[‑‐‒]/g, '-').toLowerCase().trim();
    const gnA = (n) => gn(n.replace(/ \(Aura\)$/i, ''));
    const want = new Set(names.map(gnA));
    const ranged = (p.ranged || []).filter((w) => want.has(gn(w.name)));
    const melee = (p.melee || []).filter((w) => want.has(gn(w.name)));
    const abil = (p.wargearAb || []).concat(p.datasheet || []).filter((a) => want.has(gnA(a)));
    // anything else with a rule of that name (so the window never comes up empty)
    names.forEach((n) => { if (!abil.some((a) => gnA(a) === gnA(n)) && ruleText(unitId, n)) abil.push(n); });
    closeTermPop();
    termPop = make('div', 'term-overlay');
    const box = make('div', 'term-pop gear-pop');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    const head = make('div', 'term-pop-head');
    const h = make('div', 'term-pop-title gear-pop-title');
    h.textContent = names.join(' + ');
    const x = make('button', 'term-pop-close', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4l16 16M20 4L4 20" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="square"/></svg>');
    x.type = 'button';
    x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', closeTermPop);
    head.append(h, x);
    box.appendChild(head);
    const card = (title) => {
      const c = make('div', 'gear-card');
      const t = make('div', 'gear-card-head');
      t.textContent = title;
      c.appendChild(t);
      box.appendChild(c);
      return c;
    };
    if (ranged.length) {
      const rc = ['Range', 'A', 'BS', 'S', 'AP', 'D', 'Keywords'];
      card('Ranged Weapons').appendChild(statTable(rc, weaponRows(ranged, rc)));
    }
    if (melee.length) {
      const mc = ['Range', 'A', 'WS', 'S', 'AP', 'D'];
      card('Melee Weapons').appendChild(statTable(mc, weaponRows(melee, mc)));
    }
    const ruleList = (c, list) => list.forEach((n) => {
      const item = make('div', 'rule-item');
      const t = make('div', 'rule-title');
      t.textContent = n + ':';
      const text = ruleText(unitId, n);
      const body = make('p', 'rule-text' + (text ? '' : ' missing'));
      body.innerHTML = gameTerms(text || 'No summary yet: add one to data/rules/.', n);
      body.dataset.unit = unitId;
      item.append(t, body);
      c.appendChild(item);
    });
    if (abil.length) ruleList(card('Abilities'), abil);
    // the weapon abilities of these profiles ([SUSTAINED HITS 1] -> Sustained Hits)
    const kws = [];
    ranged.concat(melee).forEach((w) => (w.kw || []).forEach((k) => {
      const b = ruleBase(k);
      const label = b === 'Anti' || b === 'Hunter' ? b : b.replace(/\b\w/g, (ch) => ch.toUpperCase()).replace('Twin-Linked', 'Twin-linked');
      if (!kws.some((y) => y.toLowerCase() === label.toLowerCase())) kws.push(label);
    }));
    if (kws.length) ruleList(card('Rules'), kws);
    if (!ranged.length && !melee.length && !abil.length) {
      const n = make('p', 'term-pop-text');
      n.textContent = 'No rules have been added for this item yet.';
      box.appendChild(n);
    }
    termPop.appendChild(box);
    termPop.addEventListener('click', (e) => { if (e.target === termPop) closeTermPop(); });
    document.body.appendChild(termPop);
    x.focus();
  }

  // the rule window that opens in the middle of the screen when a bordered word is clicked
  let termPop = null;
  function closeTermPop() { if (termPop) { termPop.remove(); termPop = null; } }
  function openTermPop(el) {
    const holder = el.closest('[data-unit]');
    const unitId = holder ? holder.dataset.unit : '';
    const info = termInfo(el.textContent, unitId);
    closeTermPop();
    termPop = make('div', 'term-overlay');
    const box = make('div', 'term-pop');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    const head = make('div', 'term-pop-head');
    const h = make('div', 'term-pop-title');
    h.textContent = info.title;
    const tag = make('span', 'term-pop-source');
    tag.textContent = info.source;
    const x = make('button', 'term-pop-close', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4l16 16M20 4L4 20" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="square"/></svg>');
    x.type = 'button';
    x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', closeTermPop);
    head.append(h, tag, x);
    const p = make('p', 'term-pop-text', gameTerms(info.text, info.title));
    p.dataset.unit = unitId;
    box.append(head, p);
    termPop.appendChild(box);
    termPop.addEventListener('click', (e) => { if (e.target === termPop) closeTermPop(); });
    document.body.appendChild(termPop);
    x.focus();
  }
  document.addEventListener('click', (e) => {
    const link = e.target.closest('.r-link');
    if (link) { e.preventDefault(); openTermPop(link); return; }
    // keyword chips (Infantry, Fly, Sustained Hits 1...) open their rule too
    const kc = e.target.closest('.kw-chip');
    if (kc) { e.preventDefault(); e.stopPropagation(); openTermPop(kc); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeTermPop();
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && (e.target.classList.contains('r-link') || e.target.classList.contains('kw-chip'))) { e.preventDefault(); openTermPop(e.target); }
  });

  // also blue: core rule names (Sustained Hits 1, Lethal Hits...) and keywords written
  // normally (Necrons, Destroyer Cult, Monster), taken from the data files
  let extraRe;
  function extraTerms() {
    if (extraRe !== undefined) return extraRe;
    const rx = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const words = new Set();
    Object.keys((coreRules && coreRules.abilities) || {}).forEach((k) => words.add(rx(k) + '(?: \\d+"| X"| D?\\d+\\+?| X\\+?)?'));
    const tc = (k) => k.toLowerCase().replace(/(^|[ -])(\w)/g, (m, a, b) => a + b.toUpperCase());
    ((factionData && factionData.categories) || []).forEach((c) => c.units.forEach((u) => {
      ((u.profile && u.profile.keywords) || []).forEach((k) => { if (k.length > 3) words.add(rx(tc(k)) + 's?'); });
    }));
    if (factionData && factionData.name) words.add(rx(factionData.name));
    const list = [...words].sort((x, y) => y.length - x.length);
    extraRe = list.length ? new RegExp('\\b(?:' + list.join('|') + ')(?![\\w-])', 'g') : null;
    return extraRe;
  }

  function gameTerms(text, self) {
    const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const hits = [];
    [TERM_RE, CAPS_RE, extraTerms()].forEach((re) => {
      if (!re) return;
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text))) {
        if (re === CAPS_RE && m[0].length < 3 && m[0] !== 'CP') continue;
        if (re === CAPS_RE && m[0].includes(' ')) { splitKeywords(m[0], m.index).forEach((h) => hits.push(h)); continue; }
        hits.push([m.index, m.index + m[0].length]);
      }
    });
    hits.sort((x, y) => x[0] - y[0] || y[1] - x[1]);
    let out = '';
    let last = 0;
    hits.forEach(([from, to]) => {
      if (from < last) return;   // overlaps a term already coloured
      const word = text.slice(from, to);
      // the rule's own name stays plain blue; every other term opens its explanation
      const own = self && sameRule(word, self);
      out += esc(text.slice(last, from)) + (own ? '<span class="r-term">' : '<span class="r-term r-link" role="button" tabindex="0">') + esc(word) + '</span>';
      last = to;
    });
    return out + esc(text.slice(last));
  }

  // a grey bar ("Abilities  Drain Life, Necrodermis  ◀") that opens into the rule summaries
  // extra: { ability name: ready HTML } for abilities made here (the Leader / Support list)
  function ruleBar(title, names, source, unitId, extra) {
    const d = make('details', 'rule-bar');
    const s = make('summary', '', '<strong></strong> <span class="rule-names"></span>' + icon('tri-l', 'rule-tri'));
    s.querySelector('strong').textContent = title;
    s.querySelector('.rule-names').textContent = names.join(', ');
    d.appendChild(s);
    const body = make('div', 'rule-body');
    names.forEach((n) => {
      const item = make('div', 'rule-item');
      const h = make('div', 'rule-title');
      h.textContent = n + ':';
      item.appendChild(h);
      const text = make('p', 'rule-text');
      if (extra && extra[n]) text.innerHTML = extra[n];
      else {
        text.innerHTML = gameTerms(ruleText(unitId, n) || 'No summary yet: add one to data/rules/.', n);
        if (!ruleText(unitId, n)) text.classList.add('missing');
      }
      text.dataset.unit = unitId;
      item.appendChild(text);
      body.appendChild(item);
    });
    d.appendChild(body);
    return d;
  }

  // the eye in the panel header opens the unit's whole profile in the middle of the screen
  const panelEye = document.getElementById('PanelEye');
  let shownProfile = null;
  panelEye.addEventListener('click', () => {
    if (!shownProfile) return;
    closeTermPop();
    termPop = make('div', 'term-overlay');
    const box = make('div', 'term-pop unit-pop');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    const copy = shownProfile.el.cloneNode(true);
    copy.querySelectorAll('[data-unit]').forEach((x) => { x.dataset.unit = shownProfile.unitId; });
    const x = make('button', 'term-pop-close', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4l16 16M20 4L4 20" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="square"/></svg>');
    x.type = 'button';
    x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', closeTermPop);
    const head = copy.querySelector('.prof-head');
    if (head) head.appendChild(x); else box.appendChild(x);
    box.appendChild(copy);
    termPop.appendChild(box);
    termPop.addEventListener('click', (e) => { if (e.target === termPop) closeTermPop(); });
    document.body.appendChild(termPop);
    x.focus();
  });


  // the Crucible builder in the unit panel: Specialism, Ability and weapons
  function crucibleBuilder(inst, info, box, save) {
    const c = cruOf(info), p = info.unit.profile, st = cruState(inst);
    const inList = list.units.includes(inst);
    const redo = () => { inst.gear = st.weapons.slice(); save(); refresh(); showUnit(shownUnit, true); };
    inst.gear = st.weapons.slice();
    const kwsBase = p.keywords || [];
    const group = (title, count) => {
      const g = make('div', 'cru-group', '<div class="cru-head"><span></span> <span class="opt-count"></span></div>');
      g.querySelector('span').textContent = title;
      g.querySelector('.opt-count').textContent = count;
      box.appendChild(g);
      return g;
    };
    const eye = (name, sub) => {
      const e = make('button', 'opt-eyewrap gear-eye', icon('eye', 'opt-eye'));
      e.type = 'button';
      e.setAttribute('aria-label', 'Show rules');
      e.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); openRulesWindow(name, sub, [{ name, text: ruleText(info.unit.id, name) }], gameTerms); });
      return e;
    };
    const radio = (g, name, label, on, cost, onPick, rule) => {
      const row = make('label', 'cru-radio');
      const r = document.createElement('input');
      r.type = 'radio'; r.name = name + inst.id; r.checked = on; r.disabled = !inList;
      r.addEventListener('change', () => onPick());
      row.appendChild(r);
      row.appendChild(make('span', 'cru-name')).textContent = label;
      if (cost) row.appendChild(make('span', 'pts-pill small')).textContent = '+' + cost + ' pts';
      if (rule) row.appendChild(eye(rule, name));
      g.appendChild(row);
    };
    // 1. Specialism (optional, one)
    const specs = c.specialisms.filter((x) => (x.needs || []).every((k) => kwsBase.includes(k)));
    if (specs.length) {
      const g = group('Specialism', '(' + (st.spec ? 1 : 0) + '/1)');
      radio(g, 'Specialism', 'None', !st.spec, 0, () => { st.spec = null; redo(); });
      specs.forEach((x) => radio(g, 'Specialism', x.name, st.spec === x.name, x.cost, () => { st.spec = x.name; redo(); }, x.name));
    }
    // 2. Ability (one)
    const abs = c.abilities.filter((x) => (x.needs || []).every((k) => cruKeywords(inst, info).includes(k)) && (!x.units || x.units.includes(info.unit.id)));
    const ga = group('Ability', '(' + (st.ability ? 1 : 0) + '/1)');
    abs.forEach((x) => radio(ga, 'Ability', x.name, st.ability === x.name, x.cost, () => { st.ability = x.name; redo(); }, x.name));
    // 3. Weapons: first two free, then +5 pts each
    const ok = cruWeapons(inst, info);
    st.weapons = st.weapons.filter((w) => ok.melee.includes(w) || ok.ranged.includes(w));
    inst.gear = st.weapons.slice();
    [['Ranged Weapons', ok.ranged.filter((w) => !ok.melee.includes(w)).concat(ok.ranged.filter((w) => ok.melee.includes(w))), '0-' + c.limits.ranged],
      ['Melee Weapons', ok.melee.filter((w) => !ok.ranged.includes(w)), c.limits.melee.join('-')]].forEach(([title, names, lim]) => {
      if (!names.length) return;
      const n = st.weapons.filter((w) => (title[0] === 'R' ? ok.ranged : ok.melee).includes(w)).length;
      const g = group(title, '(' + n + ' / ' + lim + ')');
      names.forEach((w) => {
        const r = checkRow(w, st.weapons.includes(w), (on) => {
          st.weapons = st.weapons.filter((x) => x !== w);
          if (on) st.weapons.push(w);
          redo();
        });
        if (!inList) r.box.disabled = true;
        r.row.classList.add('gear-row');
        if (ok.melee.includes(w) && ok.ranged.includes(w)) r.row.appendChild(make('span', 'cru-note', 'ranged + melee'));
        const e = make('button', 'opt-eyewrap gear-eye', icon('eye', 'opt-eye'));
        e.type = 'button';
        e.setAttribute('aria-label', 'Show profile');
        e.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); openGearPop([w], p, info.unit.id); });
        r.row.appendChild(e);
        g.appendChild(r.row);
      });
    });
    const extra = Math.max(0, st.weapons.length - (c.freeWeapons || 2));
    box.appendChild(make('p', 'cru-foot', 'The first ' + (c.freeWeapons || 2) + ' weapons are free, each extra one costs ' + (c.extraWeapon || 5) + ' pts' +
      (extra ? ' (now +' + extra * (c.extraWeapon || 5) + ' pts).' : '.')));
  }

  function buildUnitPanel(inst, info) {
    panelEye.hidden = true;
    shownProfile = null;
    const unit = info.unit;
    const p = unit.profile;
    panelTitle.textContent = unit.name;
    panelPill.textContent = instPts(inst, info) + ' pts';
    panelPill.hidden = false;
    panelPill.classList.remove('over');

    if (!p) {
      panelBody.append(make('p', 'data-note',
        'No profile has been added for this unit yet.'));
      return;
    }

    // wargear: what is ticked is what shows in the weapon tables below
    const def = defaultGear(p);
    const allWeapons = p.ranged.concat(p.melee);
    const gearNames = [];
    allWeapons.forEach((w) => { const n = w.name.split(' – ')[0]; if (!gearNames.some((g) => g.toLowerCase() === n.toLowerCase())) gearNames.push(n); });
    (p.wargearAb || []).forEach((n) => { if (!gearNames.some((g) => g.toLowerCase() === n.toLowerCase())) gearNames.push(n); });
    const gn = (n) => n.split(' – ')[0].replace(/[‑‐‒]/g, '-').toLowerCase().trim();
    const nameOf = (n) => gearNames.find((g) => gn(g) === gn(n)) || n;
    const save = () => { try { sessionStorage.setItem('newList', JSON.stringify(list)); } catch (e) {} };
    const gearBox = make('div', 'gear-list');
    // a squad's rank-and-file can each take a different option, so those options are extra ticks, not a choice
    const manyDefaults = new Set();
    (p.slots || []).filter((sl) => sl.many).forEach((sl) => (p.defaults && p.defaults[sl.model] || []).forEach((i) => manyDefaults.add(gn(i))));
    // options a number of the models can take are counted per model, not ticked
    const manyState = manyLoadout(inst, info);
    const manyItems = new Set();
    const manyCarried = new Set();
    manyState.forEach((st) => st.sl.choices.forEach((ch, i) => ch.forEach((x) => {
      manyItems.add(gn(x));
      if (st.n[i] > 0) manyCarried.add(gn(x));
    })));
    manyItems.forEach((x) => manyDefaults.delete(x));
    // "nothing or X" is just an optional extra (Resurrection Orb), so it becomes a tick box
    const optional = new Set();
    const slots = (p.slots || []).filter((sl) => sl.choices.length && !sl.many).filter((sl) => {
      const real = sl.choices.filter((ch) => ch.length);
      if (real.length === 1 && real.length < sl.choices.length) { real[0].forEach((i) => optional.add(gn(i))); return false; }
      return true;
    });
    if ((p.slots || []).some((sl) => sl.many) && !slots.length) slots.push({ model: '', choices: [[...manyDefaults]] });
    const lo = loOf(info);
    if (lo) {
      // models and wargear come from the Unit Composition box below
      loSyncGear(inst, info);
    } else if (slots.length) {
      // weapons are picked per slot: one choice of each slot (Bjorn: assault cannon OR helfrost cannon OR multi-melta)
      const slotModels = new Set(slots.map((sl) => sl.model));
      (p.slots || []).filter((sl) => sl.many).forEach((sl) => slotModels.add(sl.model));
      const fixed = new Set(manyDefaults);
      Object.keys(p.defaults || {}).forEach((m) => { if (!slotModels.has(m)) p.defaults[m].forEach((i) => fixed.add(gn(i))); });
      slots.filter((sl) => sl.choices.length === 1).forEach((sl) => sl.choices[0].forEach((i) => fixed.add(gn(i))));
      const inSlots = new Set(manyItems);
      slots.forEach((sl) => sl.choices.forEach((ch) => ch.forEach((i) => inSlots.add(gn(i)))));
      const multi = slots.filter((sl) => sl.choices.length > 1);
      const had = new Set((inst.gear || []).map(gn));
      const defaults = new Set(Object.values(p.defaults || {}).flat().map(gn));
      // which choice is picked: one whose items are all carried (a real one before "nothing"),
      // else the default one, else "nothing" if there is such a choice
      const findChoice = (sl, test) => {
        const i = sl.choices.findIndex((ch) => ch.length && test(ch));
        return i >= 0 ? i : sl.choices.findIndex((ch) => !ch.length);
      };
      const picked = multi.map((sl) => {
        let i = inst.gear ? findChoice(sl, (ch) => ch.every((x) => had.has(gn(x)))) : -1;
        if (i < 0 || (!inst.gear && !sl.choices[i].length)) {
          const d = findChoice(sl, (ch) => ch.every((x) => defaults.has(gn(x))));
          if (d >= 0) i = d;
        }
        return Math.max(0, i);
      });
      const rebuild = () => {
        const g = new Set([...fixed, ...manyCarried]);
        multi.forEach((sl, k) => sl.choices[picked[k]].forEach((i) => g.add(gn(i))));
        had.forEach((x) => { if (!inSlots.has(x) && !fixed.has(x)) g.add(x); });   // ticked extras
        inst.gear = gearNames.filter((n) => g.has(gn(n)));
      };
      if (!inst.gear) def.forEach((d) => gearNames.forEach((n) => { if (sameGear(d, n.toLowerCase()) && !inSlots.has(gn(n))) had.add(gn(n)); }));
      rebuild();
      const showModel = slotModels.size > 1;
      let lastModel = null;
      const eyeFor = (names) => {
        const e = make('button', 'opt-eyewrap gear-eye', icon('eye', 'opt-eye'));
        e.type = 'button';
        e.setAttribute('aria-label', 'Show profile');
        e.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); openGearPop(names.map(nameOf), p, unit.id); });
        return e;
      };
      // per-model options: "− [5] +  Gauss reaper", the default option takes the rest
      manyState.forEach((st) => {
        const grp = make('div', 'gear-choice per-model');
        const h = make('div', 'gear-model');
        h.textContent = st.N + 'x ' + st.sl.model;
        grp.appendChild(h);
        const label = (ch) => ch.map(nameOf).join(' + ');
        st.sl.choices.forEach((ch, i) => {
          if (!ch.length) return;
          const row = make('div', 'gear-row comp-row');
          if (i === st.dIdx) {
            const cnt = make('span', 'per-model-rest');
            cnt.textContent = st.n[i] + 'x';
            const nm = make('span', 'comp-name');
            nm.textContent = label(ch);
            row.append(cnt, nm, eyeFor(ch));
          } else {
            const max = Math.min(st.caps[i], st.n[i] + (st.dIdx >= 0 ? st.n[st.dIdx] : st.N - st.n.reduce((a, b) => a + b, 0)));
            const minus = make('button', 'comp-step', '−');
            const plus = make('button', 'comp-step', '+');
            minus.type = plus.type = 'button';
            const input = document.createElement('input');
            input.type = 'number';
            input.className = 'comp-input';
            input.min = 0;
            input.max = max;
            input.value = st.n[i];
            const set = (v) => {
              inst.loadout = Object.assign({}, inst.loadout, { [st.key(i)]: Math.max(0, Math.min(max, parseInt(v, 10) || 0)) });
              save();
              if (list.units.includes(inst)) refresh();
              showUnit(shownUnit, true);
            };
            minus.addEventListener('click', () => set(st.n[i] - 1));
            plus.addEventListener('click', () => set(st.n[i] + 1));
            input.addEventListener('change', () => set(input.value));
            minus.disabled = st.n[i] <= 0;
            plus.disabled = st.n[i] >= max;
            const nm = make('span', 'comp-name');
            nm.textContent = label(ch);
            const rng = make('span', 'comp-range');
            rng.textContent = '≤ ' + st.caps[i];
            row.append(minus, input, plus, nm, rng, eyeFor(ch));
          }
          grp.appendChild(row);
        });
        gearBox.appendChild(grp);
      });
      // fixed items: ticked and greyed out
      gearNames.filter((n) => fixed.has(gn(n))).forEach((n) => {
        const r = checkRow(n, true, () => {});
        r.box.disabled = true;
        r.row.classList.add('gear-row', 'locked');
        r.row.appendChild(eyeFor([n]));
        gearBox.appendChild(r.row);
      });
      multi.forEach((sl, k) => {
        if (showModel && sl.model !== lastModel) {
          const h = make('div', 'gear-model');
          h.textContent = sl.model;
          gearBox.appendChild(h);
          lastModel = sl.model;
        }
        const group = make('div', 'gear-choice');
        const label = (ch) => (ch.length ? ch.map(nameOf).join(' + ') : 'None');
        if (sl.choices.length > 6) {
          // a long list of combinations becomes a dropdown
          const row = make('div', 'gear-row gear-select-row');
          const sel = make('select', 'gear-select');
          sl.choices.forEach((ch, i) => { const o = document.createElement('option'); o.value = i; o.textContent = label(ch); sel.appendChild(o); });
          sel.value = picked[k];
          sel.addEventListener('change', () => { picked[k] = +sel.value; rebuild(); save(); showUnit(shownUnit, true); });
          row.append(sel, eyeFor(sl.choices[picked[k]]));
          group.appendChild(row);
        } else {
          const radioName = 'slot-' + inst.id + '-' + k;
          sl.choices.forEach((ch, i) => {
            const row = make('label', 'check-row gear-row');
            const box = document.createElement('input');
            box.type = 'radio';
            box.name = radioName;
            box.checked = i === picked[k];
            box.addEventListener('change', () => { if (box.checked) { picked[k] = i; rebuild(); save(); showUnit(shownUnit, true); } });
            const span = document.createElement('span');
            span.textContent = label(ch);
            row.append(box, span);
            if (ch.length) row.appendChild(eyeFor(ch));
            group.appendChild(row);
          });
        }
        gearBox.appendChild(group);
      });
      // optional extras that are not part of any choice (a grenade launcher...)
      gearNames.filter((n) => !fixed.has(gn(n)) && !inSlots.has(gn(n))).forEach((n) => {
        const r = checkRow(n, inst.gear.includes(n), (on) => {
          if (on) had.add(gn(n)); else had.delete(gn(n));
          rebuild(); save(); showUnit(shownUnit, true);
        });
        r.row.classList.add('gear-row');
        r.row.appendChild(eyeFor([n]));
        gearBox.appendChild(r.row);
      });
      save();
    } else {
      if (cruOf(info)) {
        crucibleBuilder(inst, info, gearBox, save);
      } else {
      if (!inst.gear) {
        inst.gear = gearNames.filter((g) => def.some((d) => sameGear(d, g.toLowerCase())));
        if (!inst.gear.length) inst.gear = gearNames.slice();
      }
      // a unit without wargear options always carries everything it has
      if (!(p.wargear || []).length) inst.gear = gearNames.slice();
      gearNames.forEach((g) => {
        const r = checkRow(g, inst.gear.includes(g), (on) => {
          inst.gear = inst.gear.filter((x) => x !== g);
          if (on) inst.gear.push(g);
          save();
          showUnit(shownUnit, true);
        });
        r.row.classList.add('gear-row');
        if (!(p.wargear || []).length) { r.box.checked = true; r.box.disabled = true; r.row.classList.add('locked'); }
        const e = make('button', 'opt-eyewrap gear-eye', icon('eye', 'opt-eye'));
        e.type = 'button';
        e.setAttribute('aria-label', 'Show profile');
        e.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); openGearPop([g], p, unit.id); });
        r.row.appendChild(e);
        gearBox.appendChild(r.row);
      });
      }
    }

    const prof = make('div');
    const head = make('div', 'prof-head', '<span></span>' + icon('camera', 'opt-eye'));
    head.querySelector('span').textContent = unit.name;
    prof.appendChild(head);
    shownProfile = { el: prof, unitId: unit.id };
    panelEye.hidden = false;

    // Models (n): the unit composition
    const models = make('details', 'rule-bar models-bar');
    const ms = make('summary', '', '<strong>Models</strong> <span class="opt-count"></span>' + icon('tri-l', 'rule-tri'));
    ms.querySelector('.opt-count').textContent = '(' + modelTotal(inst, info) + ')';   // models in the unit, like NewRecruit
    models.appendChild(ms);
    const mb = make('div', 'rule-body');
    p.composition.forEach((line) => { const li = make('p', 'rule-note'); li.textContent = line; mb.appendChild(li); });
    models.appendChild(mb);
    prof.appendChild(models);

    // Unit stats
    const uCard = make('div', 'stat-card', '<div class="stat-title">Unit</div>');
    const cols = ['M', 'T', 'Sv', 'W', 'LD', 'OC', 'InSv', 'Base'];
    const rows = [];
    const modded = applyModifiers(inst, info, p.models, p.ranged, p.melee);
    modded.models.forEach((m) => {
      const n = document.createElement('tr');
      const td = make('td', 'w-name'); td.colSpan = cols.length; td.textContent = m.name;
      n.appendChild(td);
      const s = make('tr', 'w-stats');
      [['M', m.M], ['T', m.T], ['Sv', m.Sv], ['W', m.W], ['Ld', m.Ld], ['OC', m.OC], ['InvSv', m.InvSv || '-'], ['base', (m.base || '').replace('⌀', '')]].forEach(([k, v]) => {
        const c = document.createElement('td');
        c.textContent = v;
        if (m._mods && m._mods[k]) { c.classList.add('stat-mod'); c.title = 'Changed by ' + m._mods[k]; }
        s.appendChild(c);
      });
      rows.push(n, s);
    });
    uCard.appendChild(statTable(cols, rows));
    prof.appendChild(uCard);

    const chosen = (w) => inst.gear.some((g) => gn(g) === gn(w.name));
    const ranged = modded.ranged.filter(chosen);
    const melee = modded.melee.filter(chosen);
    const wcount = weaponCounts(inst, info);
    if (ranged.length) {
      const c = make('div', 'stat-card', '<div class="stat-title">Ranged Weapons</div>');
      const rc = ['Range', 'A', 'BS', 'S', 'AP', 'D', 'Keywords'];
      c.appendChild(statTable(rc, weaponRows(ranged, rc, wcount)));
      prof.appendChild(c);
    }
    if (melee.length) {
      const c = make('div', 'stat-card', '<div class="stat-title">Melee Weapons</div>');
      const mc = ['Range', 'A', 'WS', 'S', 'AP', 'D'];
      c.appendChild(statTable(mc, weaponRows(melee, mc, wcount)));
      prof.appendChild(c);
    }

    const fr = factionRules || {};
    const auras = (fr.auras && fr.auras[unit.id]) || [];
    // wargear abilities only while it carries that wargear (a storm shield)
    const carries = (a) => !lo || (inst.gear || []).some((g) => { const x = gn(g), y = gn(a); return x === y || x.startsWith(y + ' (') || y.startsWith(x + ' ('); });
    const abilities = (p.datasheet || []).concat((p.wargearAb || []).filter(carries),
      cruOf(info) && inst.crucible ? [inst.crucible.spec, inst.crucible.ability].filter(Boolean) : []);
    const labelled = abilities.map((a) => (!/\(Aura\)$/i.test(a) && auras.some((x) => normName(x) === normName(a)) ? a + ' (Aura)' : a));
    // Leader / Support: which units this model can be attached to (worded like the datasheets)
    const extra = {};
    const joinable = (leadsOf(info, inst) || p.leads || []).map((id) => unitIndex[id] && unitIndex[id].unit.name).filter(Boolean);
    const role = (p.core || []).find((r) => /^(Leader|Support)$/.test(r));
    if (role && joinable.length) {
      const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
      const names = [...new Set(joinable)].sort((a, b) => a.localeCompare(b));
      extra[role] = 'This model can be attached to the following unit' + (names.length > 1 ? 's' : '') + ':<br>' +
        names.map((n) => '■ ' + esc(n)).join('<br>');
      labelled.push(role);
    }
    if (labelled.length) prof.appendChild(ruleBar('Abilities', labelled, p.source, unit.id, extra));
    // Rules: army rule, the rules of the chosen detachments, core abilities
    const rules = (p.faction || []).slice();
    if ((p.faction || []).length) {
      (state.picked || []).forEach((d) => Object.keys((fr.detachments || {})[d.id] || {}).concat(d.rules || []).forEach((r) => {
        if (!rules.some((x) => normName(x) === normName(r))) rules.push(r);
      }));
    }
    (p.core || []).forEach((r) => rules.push(r));
    // weapon rules of the weapons it carries (Sustained Hits, Pistol...)
    ranged.concat(melee).forEach((w) => (w.kw || []).forEach((k) => {
      const base = ruleBase(k);
      const label = base === 'Anti' ? 'Anti' : base.replace(/\b\w/g, (x) => x.toUpperCase()).replace('Twin-Linked', 'Twin-linked');
      if (!rules.some((r) => ruleBase(r).toLowerCase() === label.toLowerCase())) rules.push(label);
    }));
    // core rules its abilities give it, like Feel No Pain 5+ from a Nullstone Field Generator
    // (* = only in some situations); wargear only counts while it is ticked
    const grantMap = Object.assign({}, (fr.grants || {})['*'], (fr.grants || {})[unit.id]);
    const owned = (p.datasheet || []).concat((p.wargearAb || []).filter((a) => inst.gear.some((g) => g.toLowerCase() === a.toLowerCase())));
    owned.forEach((a) => {
      const g = pick(grantMap, a);
      if (g && !rules.some((r) => ruleBase(r).toLowerCase() === ruleBase(g).toLowerCase())) rules.push(g);
    });
    // rules another unit gives it while they are together (Cryptothralls give their Cryptek Feel No Pain 4+)
    modifiersFor(inst, info).forEach((m) => [].concat(m.addRule || []).forEach((a) => {
      if (!rules.some((r) => ruleBase(r).toLowerCase() === ruleBase(a).toLowerCase())) rules.push(a);
    }));
    if (rules.length) prof.appendChild(ruleBar('Rules', rules, p.source, unit.id));

    const kw = make('div', 'kw-line', '<strong>Keywords:</strong> ');
    kw.dataset.unit = unit.id;
    const kwMods = modifiersFor(inst, info).filter((m) => m.addKeywords);
    p.keywords.concat((p.faction || []).length ? ['Faction: ' + ((factionData && factionData.name) || '')] : []).forEach((k) => {
      kw.appendChild(chip(titleCase(k)));
    });
    kwMods.forEach((m) => m.addKeywords.filter((k) => !p.keywords.includes(k)).forEach((k) => {
      const c = chip(titleCase(k));
      c.classList.add('kw-mod');
      c.title = 'From ' + m.rule;
      kw.appendChild(c);
    }));
    prof.appendChild(kw);

    const top = [];
    // Unit Composition: how many models of each kind ("10 ≤ [20] ≤ 20 Necron Warrior")
    const counts = modelCounts(inst, info);
    if (lo) {
      const eyeFor = (names) => {
        const e = make('button', 'opt-eyewrap gear-eye', icon('eye', 'opt-eye'));
        e.type = 'button';
        e.setAttribute('aria-label', 'Show profile');
        e.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); openGearPop(names.map(nameOf), p, unit.id); });
        return e;
      };
      top.push(loCompositionBox(inst, info, () => {
        loSyncGear(inst, info);
        save();
        if (list.units.includes(inst)) refresh();
        showUnit(shownUnit, true);
      }, eyeFor));
    } else if (counts.some((c) => c.min !== c.max)) {
      const box = make('div', 'gear-box comp-box', '<div class="gear-head">Unit Composition <span class="opt-count"></span></div>');
      const tot = counts.reduce((a, c) => a + c.n, 0);
      box.querySelector('.opt-count').textContent = '(' + tot + '/' + counts.reduce((a, c) => a + c.max, 0) + ')';
      counts.forEach((c) => {
        const row = make('div', 'comp-row');
        const minus = make('button', 'comp-step', '−');
        const plus = make('button', 'comp-step', '+');
        minus.type = plus.type = 'button';
        const input = document.createElement('input');
        input.type = 'number';
        input.className = 'comp-input';
        input.min = c.min;
        input.max = c.max;
        input.value = c.n;
        const set = (v) => {
          const n = Math.min(c.max, Math.max(c.min, parseInt(v, 10) || c.min));
          inst.counts = Object.assign({}, inst.counts, { [c.name]: n });
          if (list.units.includes(inst)) refresh();
          showUnit(shownUnit, true);
        };
        minus.addEventListener('click', () => set(c.n - 1));
        plus.addEventListener('click', () => set(c.n + 1));
        input.addEventListener('change', () => set(input.value));
        minus.disabled = c.n <= c.min;
        plus.disabled = c.n >= c.max;
        const range = make('span', 'comp-range');
        range.textContent = c.min + ' ≤ … ≤ ' + c.max;
        const name = make('span', 'comp-name');
        name.textContent = c.name;
        row.append(minus, input, plus, name, range);
        box.appendChild(row);
      });
      top.push(box);
    }
    // Warlord: any CHARACTER in the list can be it, one per army
    const inList = list.units.includes(inst);
    if (p.keywords.includes('CHARACTER')) {
      const wl = checkRow('Warlord', !!inst.warlord, (on) => {
        if (!inList) return;
        list.units.forEach((u) => { delete u.warlord; });
        if (on) inst.warlord = true;
        refresh();
        showUnit(shownUnit, true);
      });
      wl.row.classList.add('warlord-row');
      const cnt = make('span', 'opt-count');
      cnt.textContent = '(' + (list.units.some((u) => u.warlord) ? 1 : 0) + '/1)';
      wl.row.appendChild(cnt);
      if (!inList) { wl.box.disabled = true; wl.row.title = 'Add the unit to the list to pick it as your Warlord'; }
      top.push(wl.row);
    }
    // Enhancements of the picked detachments that this unit can take (one per unit, each once per army)
    // its keywords plus its faction keywords (NECRONS, ADEPTUS ASTARTES...)
    const kws = (p.keywords || []).concat(p.factionKeywords || [], factionData && factionData.name ? [factionData.name.toUpperCase()] : []);
    const canTake = (e) => {
      if (cruOf(info)) return false;   // Crucible units cannot be given Enhancements
      if (!(state.picked || []).some((d) => d.id === e.detachment)) return false;
      if (e.units && !e.units.includes(unit.id)) return false;
      if (e.keywords && !e.keywords.every((k) => kws.includes(k))) return false;
      if (e.keywordGroups && !e.keywordGroups.some((g) => g.every((k) => kws.includes(k)))) return false;
      if (e.exclude && e.exclude.some((k) => kws.includes(k))) return false;
      if (!e.nonCharacter && !kws.includes('CHARACTER')) return false;
      if (kws.includes('EPIC HERO') && !e.epicHero) return false;
      return true;
    };
    const enhs = ((factionData && factionData.enhancements) || []).filter(canTake);
    if (enhs.length) {
      const box = make('details', 'gear-box enh-box');
      box.open = true;
      const sm = make('summary', 'gear-head', '<span>Enhancements</span> <span class="opt-count"></span>' + icon('list', 'opt-list'));
      sm.querySelector('.opt-count').textContent = '(' + (inst.enh ? 1 : 0) + '/1)';
      box.appendChild(sm);
      enhs.forEach((e) => {
        const r = checkRow(e.name, inst.enh === e.id, (on) => {
          if (!inList) return;
          if (on) inst.enh = e.id; else delete inst.enh;
          refresh();
          showUnit(shownUnit, true);
        });
        if (!inList) r.box.disabled = true;
        const pill = make('span', 'pts-pill small');
        pill.textContent = e.points + ' pts';
        const used = state.enhCount[e.id] || 0;
        const cnt = make('span', 'opt-count' + (used > 1 ? ' over' : ''));
        cnt.textContent = '(' + used + '/1)';
        const eye = make('button', 'opt-eyewrap', icon('eye', 'opt-eye'));
        eye.type = 'button';
        eye.setAttribute('aria-label', 'Show rules');
        eye.addEventListener('click', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          openRulesWindow(e.name, 'Enhancement', [{ name: e.name, text: ruleText(unit.id, e.name) }], gameTerms);
        });
        r.row.append(pill, cnt, eye);
        box.appendChild(r.row);
      });
      top.push(box);
    }
    const gearWrap = make('div', 'gear-box', '<div class="gear-head">Wargear</div>');
    gearWrap.appendChild(gearBox);
    panelBody.append(...top, ...(lo ? [] : [gearWrap]), section('Stratagems', false, stratagemBox(info, inst)), section('Profiles', true, prof));
  }

  let shownUnit = null;   // { inst, info } of the unit in the panel (may be a preview)

  // id: a unit in the list, or { preview: unitId } for a unit straight from the sidebar
  function openUnitPanel(id, keepScroll) {
    let x;
    if (id && id.preview) {
      const info = unitIndex[id.preview];
      if (!info) return;
      x = { inst: { id: 'preview:' + id.preview, unit: id.preview }, info: info };
    } else {
      x = state.units.find((u) => u.inst.id === id);
    }
    if (!x) return;
    showUnit(x, keepScroll);
  }

  function showUnit(x, keepScroll) {
    const scroll = panelBody.scrollTop;
    shownUnit = x;
    openId = null;
    openUnitId = x.inst.id;
    panelBody.innerHTML = '';
    panel.classList.add('unit-mode');
    buildUnitPanel(x.inst, x.info);
    panelBody.scrollTop = keepScroll ? scroll : 0;
    panel.hidden = false;
    editorBody.classList.add('has-details');
    configRows.querySelectorAll('.cfg-item').forEach((el) => el.classList.remove('selected'));
    unitCards.querySelectorAll('.unit-entry').forEach((el) => el.classList.toggle('selected', el.dataset.id === x.inst.id));
  }

  // ----- Left sidebar: categories with the faction's units (from the faction file) -----
  const catList = document.getElementById('CategoryList');
  const sideCounts = {};   // the "(1/1)" counters of the Configuration rows
  const unitCounts = {};  // the "(0/2)" counters of the units
  const catNeeds = [];     // category headers that show a required count, like Character (0/1)

  function unitRow(opts) {
    const row = make('li', 'unit-row');
    const main = make('span', 'unit-main');
    if (opts.points !== undefined) {
      const pts = make('span', 'unit-pts');
      pts.textContent = opts.points + ' pts';
      main.appendChild(pts);
    }
    const name = document.createElement('span');
    name.textContent = opts.name;
    main.append(name, ' ');
    const count = make('span', 'unit-count');
    count.textContent = opts.count || '';
    main.appendChild(count);
    const eye = make('button', 'eye-btn', icon('eye', 'side-icon'));
    eye.type = 'button';
    eye.dataset.tip = 'View Profile';
    eye.setAttribute('aria-label', 'View Profile');
    row.append(main, eye);
    const plus = make('button', 'plus-btn', icon('plus', 'side-icon'));
    plus.type = 'button';
    plus.setAttribute('aria-label', 'Add');
    row.appendChild(plus);
    row.dataset.search = (opts.name + ' ' + (opts.points !== undefined ? opts.points + ' pts' : '')).toLowerCase();
    return { row, count, plus, eye };
  }

  function categoryItem(name, required) {
    const li = make('li', 'cat-item');   // open by default, like NewRecruit
    li.dataset.name = name;
    const head = make('button', 'cat', icon('tri-r', 'tri') + '<span></span>');
    head.type = 'button';
    head.querySelector('span').innerHTML = '';
    head.querySelector('span').append(name);
    let need = null;
    if (required) {
      need = make('span', 'count');
      need.textContent = ' (0/' + required + ')';
      head.querySelector('span').appendChild(need);
    }
    head.addEventListener('click', () => li.classList.toggle('collapsed'));
    const body = make('ul', 'cat-body');
    li.append(head, body);
    return { li, body, need };
  }

  function buildSidebar() {
    catList.innerHTML = '';

    // Configuration: one row per kind. Clicking opens the first matching row's panel;
    // the plus button adds another row of that kind without opening it (this is how a deleted row comes back).
    const config = categoryItem('Configuration');
    TYPE_ORDER.forEach((type) => {
      const r = unitRow({ name: TYPE_LABEL[type] });
      r.row.classList.add('side-config');
      r.eye.addEventListener('click', (e) => {
        e.stopPropagation();
        const first = entriesOf(type)[0];
        if (first) openPanel(first.id);
      });
      r.row.addEventListener('click', () => {
        const first = entriesOf(type)[0];
        if (first) openPanel(first.id);
      });
      r.plus.addEventListener('click', (e) => {
        e.stopPropagation();
        addEntry(type);
        refresh();   // the new row appears; its panel stays closed until it is clicked
      });
      sideCounts[type] = r.count;
      config.body.appendChild(r.row);
    });
    catList.appendChild(config.li);

    // the faction's categories and units (nothing is added to the list yet)
    ((factionData && factionData.categories) || []).forEach((cat) => {
      const c = categoryItem(cat.name, cat.required);
      cat.units.forEach((unit) => {
        const r = unitRow({
          name: unit.name,
          points: unit.points,
          count: unit.limits.map((max) => '(0/' + max + ')').join(' ')
        });
        r.row.dataset.search += ' ' + cat.name.toLowerCase();
        r.eye.addEventListener('click', () => openUnitPanel({ preview: unit.id }));
        unitCounts[unit.id] = { el: r.count, limits: unit.limits, group: unit.group, row: r.row, li: c.li };
        // the plus button adds the unit to the list
        r.plus.addEventListener('click', () => {
          list.units.push({ id: newId(), unit: unit.id });
          refresh();
        });
        c.body.appendChild(r.row);
      });
      if (c.need) catNeeds.push({ cat: cat, el: c.need });
      catList.appendChild(c.li);
    });
  }

  // Colloseum: every datasheet only once, apart from Battleline and Dedicated Transports
  function colloseumOnce(id) {
    const info = unitIndex[id];
    return state.colloseum && !!info && !['battleline', 'dedicated-transport'].includes(info.cat.id);
  }

  // units that can never be taken in the Colloseum (Epic Heroes, Toughness 10 or more) are not listed at all
  function colloseumBanned(unit) {
    const models = (unit.profile && unit.profile.models) || [];
    const epic = ((unit.profile && unit.profile.keywords) || []).includes('EPIC HERO') || (unitIndex[unit.id] && unitIndex[unit.id].cat.id === 'epic-hero');
    return epic || models.some((m) => (parseInt(m.T, 10) || 0) >= 10);
  }

  // Show/Hide Options: which kinds of datasheets are listed in the sidebar
  function showFlags() {
    const e = entriesOf('show')[0];
    return Object.assign(showDefaults(), e && e.show);
  }
  function hiddenByShow(info) {
    const f = showFlags();
    const u = info.unit, name = u.name || '';
    const fk = (u.profile && u.profile.factionKeywords) || [];
    const crucible = u.group === 'crucible' || /\[Crucible\]/i.test(name);
    const legends = /\[Legends\]/i.test(name);
    const unaligned = info.cat.id === 'allies-unaligned-forces';
    const unalignedFort = info.cat.id === 'fortification' && fk.includes('UNALIGNED FORCES');
    return (!f.crucible && crucible) || (!f.legends && legends) || (!f.unaligned && unaligned) || (!f.fortifications && unalignedFort);
  }
  function updateSidebarCounts() {
    const lis = new Set();
    Object.keys(unitCounts).forEach((id) => {
      const u = unitCounts[id];
      // a class rather than "hidden", so the search box (which uses "hidden") can't bring them back
      u.row.classList.toggle('banned', !!unitIndex[id] && ((state.colloseum && colloseumBanned(unitIndex[id].unit)) || hiddenByShow(unitIndex[id])));
      lis.add(u.li);
    });
    // a category whose units are all hidden goes away too
    lis.forEach((li) => { li.classList.toggle('all-banned', ![...li.querySelectorAll('.cat-body > *')].some((r) => !r.classList.contains('banned'))); });
    // counts the rows (blocks) that are in the Configuration card, filled in or not
    ['battle', 'detachment', 'dispo'].forEach((type) => {
      sideCounts[type].textContent = '(' + entriesOf(type).length + '/1)';
    });
    sideCounts.show.textContent = '(' + entriesOf('show').length + ')';

    // units: (how many added / most allowed), each counter red once its limit is passed.
    // A unit with two limits that belongs to a group, like [Crucible], shows the group's
    // shared count first and its own count second.
    Object.keys(unitCounts).forEach((id) => {
      const { el, group } = unitCounts[id];
      let { limits } = unitCounts[id];
      const own = state.unitCount[id] || 0;
      const counters = [];
      if (colloseumOnce(id)) limits = [1];
      if (!limits.length) {
        if (own) counters.push([own, null]);
      } else if (group && limits.length > 1) {
        counters.push([state.groupCount[group] || 0, scaleLimit(limits[0])], [own, scaleLimit(limits[1])]);
      } else {
        limits.forEach((max) => counters.push([own, scaleLimit(max)]));
      }
      el.innerHTML = '';
      counters.forEach(([n, max], i) => {
        const span = document.createElement('span');
        span.className = 'ctr' + (max !== null && n > max ? ' over' : '');
        span.textContent = (i ? ' ' : '') + '(' + n + (max !== null ? '/' + max : '') + ')';
        el.appendChild(span);
      });
    });
    catNeeds.forEach(({ cat, el }) => {
      const n = state.catCount[cat.id] || 0;
      el.textContent = n < cat.required ? ' (' + n + '/' + cat.required + ')' : '';
      el.className = 'count';
    });
  }

  // search box: filters units by name, points or category
  const unitSearch = document.querySelector('.search-row input');
  unitSearch.addEventListener('input', () => {
    const q = unitSearch.value.trim().toLowerCase();
    catList.querySelectorAll('.cat-item').forEach((item) => {
      const nameHit = !q || item.dataset.name.toLowerCase().includes(q);
      let any = nameHit;
      item.querySelectorAll('.unit-row').forEach((row) => {
        const hit = nameHit || row.dataset.search.includes(q);
        row.hidden = !hit;
        any = any || hit;
      });
      item.hidden = !any;
      if (q && any) item.classList.remove('collapsed');
    });
  });

  buildSidebar();

  refresh();

  // ----- Save List: lists are kept in this browser (localStorage, key "lists") -----
  // The list saves itself after every change (units added or removed, wargear, warlord, enhancements,
  // name...). The text next to the button is green while the saved copy matches, red when it does not.
  const saveBtn = document.getElementById('SaveListBtn');
  const saveState = document.createElement('span');
  saveState.className = 'save-state';
  saveBtn.after(saveState);
  const snap = () => JSON.stringify(Object.assign({}, list, { updatedAt: null }));
  const storedCopy = () => {
    try {
      const l = JSON.parse(localStorage.getItem('lists') || '[]').find((x) => x.id === list.id);
      return l ? JSON.stringify(Object.assign({}, l, { updatedAt: null })) : null;
    } catch (e) { return null; }
  };
  let loadedSnap = snap();
  let saveFailed = false;

  function showSaveState() {
    const ok = !saveFailed && list.id && storedCopy() === snap();
    saveState.textContent = ok ? 'Saved' : (saveFailed ? 'Not saved (storage error)' : 'Not saved');
    saveState.classList.toggle('ok', !!ok);
  }

  function saveList() {
    if (!list.id) list.id = 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    list.updatedAt = new Date().toISOString();
    try {
      let lists = JSON.parse(localStorage.getItem('lists') || '[]');
      const at = lists.findIndex((l) => l.id === list.id);
      if (at >= 0) lists[at] = list; else lists.push(list);
      localStorage.setItem('lists', JSON.stringify(lists));
      sessionStorage.setItem('newList', JSON.stringify(list)); // keeps the id if the page reloads
      saveFailed = false;
    } catch (e) {
      saveFailed = true;
    }
    loadedSnap = snap();
    showSaveState();
  }

  // saves when something changed since the page opened or since the last save
  function autoSave() {
    const now = snap();
    const stored = list.id ? storedCopy() : null;
    if ((stored !== null && stored !== now) || (stored === null && now !== loadedSnap)) saveList();
    else showSaveState();
  }
  window.addEventListener('list-changed', autoSave);
  setInterval(autoSave, 1000);   // catches changes that do not redraw the list (a wargear tick)
  autoSave();

  saveBtn.addEventListener('click', saveList);

  // ----- Export: the Export List window, and the Text Export window with several text formats -----
  const exportBtn = document.getElementById('ExportBtn');

  // the army as text lines; fmt: gw | tournament | short | nr | simple
  // ----- Text export -----
  // the text carries markers for the preview:  bold,  weapon (blue),  enhancement (red),  ends one
  const MK = { b: '', w: '', e: '', end: '' };
  const mk = (kind, t) => MK[kind] + t + MK.end;
  const plainText = (t) => t.replace(/[-]/g, '');
  const markedHtml = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(//g, '<span class="tb">').replace(//g, '<span class="tw">').replace(//g, '<span class="tn">').replace(//g, '</span>');

  // Tournament, SHORT, NR and Simple follow NewRecruit's text templates; GW is exportGW below.
  // constant: also list gear the model always has (choices that can't be changed)
  // how many of an item each model carries, from the unit composition ("equipped with: 2 Atomiser beam; ...")
  function gearPer(p, raw) {
    if (!p || !p.composition) return 1;
    if (!p._per) {
      p._per = {};
      p.composition.forEach((line) => {
        const m = /equipped with:?(.*)/i.exec(line);
        if (!m) return;
        m[1].split(/;|,(?![^()]*\))/).forEach((it) => {
          const mm = /^\s*(\d+)\s+(.+?)\.?\s*$/.exec(it);
          if (mm && +mm[1] > 1) p._per[gnorm(mm[2])] = +mm[1];
        });
      });
    }
    return p._per[gnorm(raw)] || p._per[gnorm(raw.split(' – ')[0])] || 1;
  }

  // o: the ticked Content options of the chosen format (header, constant, categories, forces, nomodels)
  function exportText(fmt, o) {
    o = o || {};
    if (fmt === 'gw') return exportGW('gw', o.header !== false);
    const constant = fmt === 'tournament' || fmt === 'nr' ? !!o.constant : true;
    const noModels = fmt !== 'nr' || o.nomodels !== false;   // NR: gear and Configuration rows
    const unitsNow = list.units.map((inst) => ({ inst, info: unitIndex[inst.unit] })).filter((x) => x.info);
    const kwOf = (x) => (x.info.unit.profile && x.info.unit.profile.keywords) || [];
    const kw = (x) => kwOf(x).map((k) => k.toUpperCase());
    const isChar = (x) => kw(x).includes('CHARACTER') || ['character', 'epic-hero'].includes(x.info.cat.id);
    const isLine = (x) => kw(x).includes('BATTLELINE') || x.info.cat.id === 'battleline';
    const nm = (x) => x.info.unit.name;
    const byName = (a, b) => nm(a).localeCompare(nm(b));
    const N = (x) => modelTotal(x.inst, x.info);
    const pts = (x) => instPts(x.inst, x.info);
    const retName = (x) => {
      const ab = ((x.info.unit.profile && x.info.unit.profile.datasheet) || []).find((a) => /Retinue/.test(a));
      return ab ? ab.replace(/\s*\(.*\)$/, '') : 'Retinue';
    };
    const hasOptions = (x) => {
      const p = x.info.unit.profile;
      return !!p && ((p.slots || []).some((sl) => sl.choices.length > 1) || (p.counts || []).some((c) => c.min < c.max));
    };

    // who is attached to whom. A retinue (Cryptothralls) joins the unit its character leads,
    // but in the text it belongs to that character.
    const rels = [];
    unitsNow.forEach((x) => {
      const t = x.inst.attachedTo && unitsNow.find((y) => y.inst.id === x.inst.attachedTo);
      if (!t) return;
      const role = roleOf(x.info);
      let to = t;
      if (role === 'Retinue') {
        const ledBy = (retinueOf(x.info) || {}).ledBy || [];
        to = unitsNow.find((y) => y !== x && y.inst.attachedTo === t.inst.id && !retinueOf(y.info) && ledBy.every((k) => kwOf(y).includes(k))) || t;
      }
      rels.push({ from: x, to, role });
    });
    const inOf = (x) => rels.filter((r) => r.to === x).sort((a, b) => byName(a.from, b.from));
    const outOf = (x) => rels.filter((r) => r.from === x);

    // what a unit carries: { single, unit: items not every model has (or all items of a one-model unit),
    // models: [{ name, n, items every model of that kind has }] }; item = { n, name, weapon, fixed }
    function loadout(x) {
      const p = x.info.unit.profile;
      const counts = modelCounts(x.inst, x.info);
      const weapons = p ? p.ranged.concat(p.melee).map((w) => w.name.split(' – ')[0]) : [];
      const nice = (n) => {
        const base = n.split(' – ')[0];
        const w = weapons.find((y) => y.toLowerCase() === base.toLowerCase());
        if (w) return w;
        const t = base.replace(/\s*\(.*?\)\s*/g, ' ').trim();
        return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
      };
      if (p && loOf(x.info)) {
        // from the Unit Composition: per kind of model, what every model has, and the extras only some have
        const isW = (name) => weapons.some((w) => w.toLowerCase() === name.toLowerCase());
        const conv = (it) => { const name = nice(it.name); return { n: it.models, per: Math.max(1, Math.round(it.count / it.models)), name, weapon: isW(name), fixed: it.fixed }; };
        const keepIt = (i) => constant || !i.fixed;
        const sortIt = (a, b) => a.name.localeCompare(b.name);
        const all = loItems(x.inst, x.info);
        const live = all.filter((m) => !m.unit && m.n > 0);
        const unitWide = all.filter((m) => m.unit).flatMap((m) => m.items.map(conv)).filter(keepIt);
        if (N(x) <= 1 && live.length <= 1) return { single: true, unit: (live[0] ? live[0].items.map(conv) : []).concat(unitWide).filter(keepIt).sort(sortIt), models: [] };
        const unitItems = unitWide.slice();
        const models = live.map((m) => {
          const its = m.items.map(conv).filter(keepIt);
          its.filter((i) => i.n < m.n).forEach((i) => unitItems.push(i));
          return { name: m.name, n: m.n, items: its.filter((i) => i.n >= m.n).sort(sortIt) };
        });
        return { single: false, unit: unitItems.sort(sortIt), models };
      }
      const groups = [];
      const grp = (m) => {
        let g = groups.find((y) => y.name === m);
        if (!g) {
          const c = counts.find((y) => y.name === m);
          g = { name: m, n: c ? c.n : (counts.length === 1 ? counts[0].n : 1), items: [], seen: new Set() };
          groups.push(g);
        }
        return g;
      };
      const add = (m, n, raw, fixed, once) => {
        if (!n) return;
        const g = grp(m);
        const name = nice(raw);
        if (once) { if (g.seen.has(name)) return; g.seen.add(name); }
        const ex = g.items.find((i) => i.name === name);
        if (ex) { ex.n += n; ex.fixed = ex.fixed && fixed; } else g.items.push({ n, per: gearPer(p, raw), name, weapon: weapons.some((w) => w.toLowerCase() === name.toLowerCase()), fixed });
      };
      const slots = (p && p.slots) || [];
      if (slots.length) {
        manyLoadout(x.inst, x.info).forEach((st) => st.sl.choices.forEach((ch, i) => {
          if (st.n[i] > 0) ch.forEach((it) => add(st.sl.model, st.n[i], it, false));
        }));
        slots.forEach((sl) => {
          if (sl.many) {
            if (sl.choices.length === 1) sl.choices[0].forEach((it) => add(sl.model, grp(sl.model).n, it, true));
            return;
          }
          const have = new Set((x.inst.gear || (p.defaults && p.defaults[sl.model]) || []).map(gnorm));
          sl.choices.forEach((ch) => ch.forEach((it) => { if (have.has(gnorm(it))) add(sl.model, grp(sl.model).n, it, sl.choices.length === 1, true); }));
        });
      } else {
        const m = counts.length ? counts[0].name : nm(x);
        (x.inst.gear || Object.values((p && p.defaults) || {}).flat()).forEach((it) => add(m, grp(m).n, it, true, true));
      }
      const keep = (i) => constant || !i.fixed;
      const order = (a, b) => a.name.localeCompare(b.name);
      const live = groups.filter((g) => g.n > 0);
      if (N(x) <= 1 && live.length <= 1) return { single: true, unit: (live[0] ? live[0].items : []).filter(keep).sort(order), models: [] };
      const unit = [];
      const models = live.map((g) => {
        g.items.filter((i) => keep(i) && i.n < g.n).forEach((i) => unit.push(i));
        return { name: g.name, n: g.n, items: g.items.filter((i) => keep(i) && i.n >= g.n).sort(order) };
      });
      return { single: false, unit: unit.sort(order), models };
    }
    // cnt: how many in the unit (n models x per model); otherwise how many each model has
    const item = (i, cnt) => { const k = cnt ? i.n * i.per : i.per; return (k > 1 ? k + 'x ' : '') + (i.weapon ? mk('w', i.name) : i.name); };
    const gearFirst = (items) => items.filter((i) => !i.weapon).concat(items.filter((i) => i.weapon));

    const detNames = [];
    let detPts = 0;
    entriesOf('detachment').forEach((e) => picksOf(e).forEach((d) => { detNames.push(d.name); detPts += detCost(d); }));
    const dispoName = () => {
      const e = entriesOf('dispo').find((y) => y.dispo);
      const d = e && (state.allowed || []).concat((factionData && factionData.dispositions) || []).find((y) => y.id === e.dispo);
      return d ? d.name : '';
    };
    const L = [];
    // only Tournament keeps the bold / blue / red styling; SHORT, NR and Simple are plain text like NewRecruit's
    const done = () => (fmt === 'tournament' ? plainLines(L) : plainText(plainLines(L)));
    const plainLines = (lines) => lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';

    if (fmt === 'tournament') {
      const chars = unitsNow.filter(isChar).sort(byName);
      const no = new Map(chars.map((x, i) => [x, i + 1]));
      const rel = (x) => inOf(x).map((r) => 'Attached to ' + nm(r.from)).concat(outOf(x).map((r) =>
        (r.role === 'Leader' ? 'Leading ' : r.role === 'Support' ? 'Supporting ' : retName(r.from) + ' ') + nm(r.to)));
      const bitsOf = (x, lo) => (x.inst.warlord ? ['Warlord'] : []).concat(gearFirst(lo.unit).map((i) => item(i, true)),
        lo.models.filter((m) => m.items.length).map((m) => m.n + ' with ' + m.items.map((i) => item(i, false)).join(', ')));
      if (o.header) {
        // list name, faction, detachments, disposition and battle size, numbers with thousands separators
        const n = (v) => Number(v).toLocaleString('en-US');
        L.push(list.name + ' (' + n(state.unitPts) + ' Points)', '', (factionData && factionData.name) || '');
        entriesOf('detachment').forEach((e) => picksOf(e).forEach((d) => L.push(d.name + ' (' + detCost(d) + ' Detachment Points)')));
        if (dispoName()) L.push(dispoName());
        const size = entriesOf('battle').map(sizeOf).filter(Boolean)[0];
        if (size) L.push(size.name.replace(/\s*\(.*\)$/, '') + ' (' + n(size.points) + ' Points)');
        L.push('');
      }
      chars.forEach((x) => {
        const lo = loadout(x);
        const e = enhOf(x.inst);
        const bits = bitsOf(x, lo);
        L.push(mk('b', 'Char' + no.get(x) + ': ' + N(x) + 'x ' + nm(x)) + ' (' + pts(x) + ' pts)' + (bits.length ? ': ' + bits.join(', ') : ''));
        if (e) L.push('Enhancement: ' + mk('e', e.name) + ' (+' + e.points + ' pts)');
        rel(x).forEach((l) => L.push(l));
      });
      const other = unitsNow.filter((x) => !isChar(x));
      [other.filter(isLine).sort(byName), other.filter((x) => !isLine(x)).sort(byName)].forEach((block) => {
        if (!block.length) return;
        L.push('');
        block.forEach((x) => {
          const bits = bitsOf(x, loadout(x));
          L.push(mk('b', N(x) + 'x ' + nm(x)) + ' (' + pts(x) + ' pts)' + (bits.length ? ': ' + bits.join(', ') : ''));
          rel(x).forEach((l) => L.push('  ' + l));
        });
      });
      return done();
    }

    if (fmt === 'short') {
      const line = (x) => {
        const e = enhOf(x.inst);
        const extra = (x.inst.warlord ? ['Warlord'] : []).concat(e ? [mk('e', e.name)] : []);
        return (N(x) > 1 ? N(x) + 'x ' : '') + mk('b', nm(x)) + ' (' + pts(x) + 'pts)' + (extra.length ? ': ' + extra.join(', ') : '');
      };
      L.push([factionLabel].concat(detNames).join(' - '));
      if (dispoName()) L.push(dispoName());
      L.push('');
      const used = new Set();
      const groups = [];
      rels.slice().sort((a, b) => byName(a.from, b.from)).forEach((r) => {
        if (used.has(r.from)) return;
        const g = groups.find((y) => y.includes(r.to));
        if (g) g.push(r.from);
        else if (!used.has(r.to)) groups.push([r.from, r.to]);
        else return;
        used.add(r.from); used.add(r.to);
      });
      groups.forEach((g) => { L.push(line(g[0])); g.slice(1).forEach((x) => L.push('+ ' + line(x))); L.push(''); });
      const rest = unitsNow.filter((x) => !used.has(x));
      rest.filter(isChar).sort(byName).concat(rest.filter((x) => !isChar(x)).sort(byName)).forEach((x) => L.push(line(x)));
      return done();
    }

    // NR and Simple: by category, like the list itself
    const nr = fmt === 'nr';
    // NR's options: Forces (the "# ++ Army Roster ++" line), Categories ("## ..." lines, a blank line
    // when off), Units without models (the Configuration rows and every gear / enhancement / Warlord entry)
    const cats = !nr || o.categories !== false;
    const catLine = (t) => (nr && cats ? mk('b', t) : '');
    L.push(mk('b', factionLabel + ' - ' + list.name + ' - [' + state.unitPts + ' pts]'));
    if (nr && o.forces !== false) L.push('', mk('b', '# ++ ' + list.mode + ' ++ [' + state.unitPts + ' pts, ' + detPts + ' Detachment Points]'));
    else if (!nr) L.push('');
    if (nr && noModels) {
      L.push(catLine('## Configuration'));
      entriesOf('battle').forEach((e) => { const s = sizeOf(e); if (s) L.push('Battle Size: ' + s.name); });
      entriesOf('detachment').forEach((e) => {
        const ps = picksOf(e);
        if (ps.length) L.push('Detachment [' + ptsOf(e) + ' Detachment Points]: ' + ps.map((d) => d.name + ' [' + detCost(d) + ' Detachment Points]').join(', '));
      });
      if (dispoName()) L.push('Force Disposition: ' + dispoName());
      entriesOf('show').forEach((e) => {
        const f = Object.assign(showDefaults(), e.show);
        L.push('Show/Hide Options: ' + SHOW_OPTIONS.map(([k, l]) => l + (f[k] ? ' are visible' : ' are hidden')).join(', '));
      });
      L.push('');
    }
    const unitLines = (x) => {
      const lo = loadout(x);
      const e = enhOf(x.inst);
      let bits = [];
      if (nr && noModels) {
        const sorted = lo.unit.map((i) => [i.name, item(i, true)]);
        if (e) sorted.push([e.name, mk('e', e.name) + ' [' + e.points + ' pts]']);
        bits = sorted.sort((a, b) => a[0].localeCompare(b[0])).map((y) => y[1]);
        if (x.inst.warlord) bits.unshift('Warlord');
      }
      const models = lo.single || !(nr || hasOptions(x)) ? [] : lo.models.map((m) =>
        '• ' + m.n + 'x ' + m.name + (nr && noModels && m.items.length ? ': ' + m.items.map((i) => item(i, false)).join(', ') : ''));
      const rl = inOf(x).map((r) => '  • ' + { Leader: 'Leader', Support: 'Supported by', Retinue: 'Retainers' }[r.role] + ': ' + nm(r.from))
        .concat(outOf(x).map((r) => '  • ' + (r.role === 'Retinue' ? retName(r.from) : r.role === 'Support' ? 'Supporting' : 'Leading') + ': ' + nm(r.to)));
      const head = mk('b', nm(x)) + ' [' + pts(x) + ' pts]' + (bits.length ? ': ' + bits.join(', ') : (models.length || rl.length ? ':' : ''));
      return [head].concat(models.length ? [models[0]].concat(rl, models.slice(1)) : rl);
    };
    ((factionData && factionData.categories) || []).forEach((cat) => {
      const xs = unitsNow.filter((x) => x.info.cat === cat).sort(byName);
      if (!xs.length) return;
      if (nr) L.push(catLine('## ' + cat.name + ' [' + xs.reduce((s, x) => s + pts(x), 0) + ' pts]'));
      xs.forEach((x) => L.push(...unitLines(x)));
      L.push('');
    });
    return done();
  }

  // GW format (also the old fallback for the others)
  // the gear of a unit per model type: [{ model, n, gear: [[count, name]] }] (model is null for a single model)
  const unitGear = (x) => {
    // per model type: [{ model, n, gear: [[count, name]] }]
    const p = x.info.unit.profile;
    const counts = modelCounts(x.inst, x.info);
    const total = modelTotal(x.inst, x.info);
    const groups = [];
    if (p && loOf(x.info)) {
      const wn = p.ranged.concat(p.melee).map((w) => w.name.split(' – ')[0]);
      const niceW = (n) => { const b = n.split(' – ')[0]; return wn.find((y) => y.toLowerCase() === b.toLowerCase()) || b; };
      const ms = loItems(x.inst, x.info).filter((m) => m.n > 0 && m.items.length);
      ms.forEach((m) => groups.push({ model: total > 1 && !m.unit ? m.name : null, n: m.unit ? 1 : m.n, gear: m.items.map((it) => [it.count, niceW(it.name)]).sort((a, b) => a[1].localeCompare(b[1])) }));
      return groups;
    }
    const many = manyLoadout(x.inst, x.info);
    const weaponNames = p ? p.ranged.concat(p.melee).map((w) => w.name.split(' – ')[0]) : [];
    const nice = (n) => {
      const base = n.split(' – ')[0];
      const w = weaponNames.find((x) => x.toLowerCase() === base.toLowerCase());
      if (w) return w;
      const t = base.replace(/\s*\(.*?\)\s*/g, ' ').trim();
      return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
    };
    if (p && many.length) {
      const byModel = {};
      many.forEach((st) => {
        const g = byModel[st.sl.model] || (byModel[st.sl.model] = { model: st.sl.model, n: st.N, gear: [] });
        st.sl.choices.forEach((ch, i) => { if (st.n[i] > 0) ch.forEach((it) => g.gear.push([st.n[i] * gearPer(p, it), nice(it)])); });
      });
      // fixed weapons every model carries (from "many" slots with one choice)
      (p.slots || []).filter((sl) => sl.many && sl.choices.length === 1).forEach((sl) => {
        const g = byModel[sl.model] || (byModel[sl.model] = { model: sl.model, n: (counts.find((c) => c.name === sl.model) || {}).n || total, gear: [] });
        sl.choices[0].forEach((it) => g.gear.push([g.n * gearPer(p, it), nice(it)]));
      });
      Object.values(byModel).forEach((g) => groups.push(g));
    } else {
      let gear = x.inst.gear;
      if (!gear && p) gear = Object.values(p.defaults || {}).flat();
      const per = {};
      (gear || []).forEach((g) => { per[nice(g)] = gearPer(p, g); });
      gear = Object.keys(per);
      if (total > 1 && counts.length === 1) groups.push({ model: counts[0].name, n: total, gear: gear.map((g) => [total * per[g], g]) });
      else groups.push({ model: null, n: 1, gear: gear.map((g) => [per[g], g]) });
    }
    groups.forEach((g) => g.gear.sort((a, b) => a[1].localeCompare(b[1])));
    return groups;
  };

  function exportGW(fmt, withHeader) {
    const unitsNow = list.units.map((inst) => ({ inst, info: unitIndex[inst.unit] })).filter((x) => x.info);
    const kw = (x) => ((x.info.unit.profile && x.info.unit.profile.keywords) || []).map((k) => k.toUpperCase());
    const isChar = (x) => kw(x).includes('CHARACTER') || ['character', 'epic-hero'].includes(x.info.cat.id);
    const gearOf = unitGear;
    const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
    // the lines for one unit
    function unitBlock(x, role) {
      const out = [];
      out.push(x.info.unit.name + ' (' + instPts(x.inst, x.info) + ' points)');
      if (fmt === 'simple') return out;
      if (role) out.push('• Attached as: ' + role);
      if (x.inst.warlord) out.push('  • Warlord');
      gearOf(x).forEach((g) => {
        if (g.model) {
          out.push('  • ' + g.n + 'x ' + g.model);
          g.gear.forEach((it, i) => out.push((i ? '      ' : '    • ') + it[0] + 'x ' + cap(it[1])));
        } else {
          g.gear.forEach((it, i) => out.push((i ? '    ' : '  • ') + it[0] + 'x ' + cap(it[1])));
        }
      });
      const e = enhOf(x.inst);
      if (e) out.push('  • Enhancement: ' + e.name);
      if (fmt === 'short') return [out[0] + (x.inst.warlord ? ' – Warlord' : '') + (e ? ' – ' + e.name : '')];
      return out;
    }
    const lines = [];
    if (withHeader) {
      const size = entriesOf('battle').map(sizeOf).filter(Boolean)[0];
      const limit = size ? size.points : state.budget;
      if (fmt === 'tournament') lines.push('+++++++++++++++++++++++++++++++++++++++++++++++');
      lines.push(list.name + ' (' + state.unitPts + ' points)');
      lines.push('');
      lines.push((factionData && factionData.name) || '');
      entriesOf('detachment').forEach((e) => picksOf(e).forEach((d) => lines.push(d.name + ' (' + detCost(d) + ' Detachment Points)')));
      entriesOf('dispo').forEach((e) => {
        const d = e.dispo ? (state.allowed || []).concat((factionData && factionData.dispositions) || []).find((y) => y.id === e.dispo) : null;
        if (d) lines.push(d.name);
      });
      if (size) lines.push(size.name.replace(/\s*\(.*\)$/, '') + ' (' + size.points + ' points)');
      if (fmt === 'tournament') lines.push('+++++++++++++++++++++++++++++++++++++++++++++++');
      lines.push('');
    }
    // attached groups first: the unit that is joined plus everything attached to it
    const done = new Set();
    const groups = [];
    unitsNow.forEach((x) => {
      if (x.inst.attachedTo) return;
      const joined = unitsNow.filter((y) => y.inst.attachedTo === x.inst.id);
      if (joined.length) groups.push([x, joined]);
    });
    if (groups.length && fmt !== 'simple') {
      lines.push('Attached Units');
      groups.forEach(([body, joined], gi) => {
        lines.push('Attached Unit ' + (gi + 1), '');
        joined.concat([body]).forEach((x) => {
          let role;
          if (x === body) role = 'Bodyguard' + (isChar(x) ? ' (Character)' : (kw(x).includes('BATTLELINE') || x.info.cat.id === 'battleline') ? ' (Battleline)' : '');
          else {
            const r = roleOf(x.info);
            const ab = ((x.info.unit.profile && x.info.unit.profile.datasheet) || []).find((a) => /Retinue/.test(a));
            role = r === 'Retinue' ? (ab || 'Retinue') : r + (isChar(x) ? ' (Character)' : '');
          }
          lines.push(...unitBlock(x, role), '');
          done.add(x.inst.id);
        });
      });
      lines.push('');
    }
    const rest = unitsNow.filter((x) => !done.has(x.inst.id));
    const sections = [
      ['CHARACTERS', (x) => isChar(x)],
      ['BATTLELINE', (x) => kw(x).includes('BATTLELINE') || x.info.cat.id === 'battleline'],
      ['DEDICATED TRANSPORTS', (x) => kw(x).includes('DEDICATED TRANSPORT') || /transport/.test(x.info.cat.id)],
      ['OTHER DATASHEETS', () => true]
    ];
    const used = new Set();
    sections.forEach(([title, test]) => {
      const xs = rest.filter((x) => !used.has(x) && test(x));
      if (!xs.length) return;
      xs.forEach((x) => used.add(x));
      if (fmt !== 'simple' && fmt !== 'short') lines.push(title, '');
      xs.forEach((x) => { lines.push(...unitBlock(x, null)); if (fmt !== 'simple' && fmt !== 'short') lines.push(''); });
      lines.push('');
    });
    let text = lines.join('\n').replace(/\n{3,}/g, '\n\n\n').trim() + '\n';
    if (fmt === 'nr') text = text.replace(/ points\)/g, ' pts)');
    return text;
  }

  // splits the text into parts of up to 2000 characters (Discord's message limit), at blank lines
  function splitDiscord(text, max) {
    max = max || 2000;
    const len = (t) => plainText(t).length;
    const parts = [];
    let cur = '';
    const push = (t) => { while (len(t) > max) { const cut = t.lastIndexOf('\n', max) > 0 ? t.lastIndexOf('\n', max) : max; parts.push(t.slice(0, cut)); t = t.slice(cut).replace(/^\n/, ''); } return t; };
    text.trim().split(/\n\n/).forEach((block) => {
      const add = (cur ? '\n\n' : '') + block;
      if (len(cur + add) > max && cur) { parts.push(cur); cur = push(block); } else cur = push(cur + add);
    });
    if (cur) parts.push(cur);
    return parts;
  }

  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type || 'text/plain' }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  const fileName = (ext) => (list.name || 'list').replace(/[\\/:*?"<>|]+/g, '_') + ext;

  // copying without the clipboard API: through a hidden text box
  function copyFallback(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    ta.remove();
  }

  function openTextExport() {
    const dlg = document.createElement('dialog');
    dlg.className = 'modal text-export';
    dlg.innerHTML = '<header class="modal-header"><h2>Text Export</h2><button class="modal-close" type="button" aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4l16 16M20 4L4 20" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="square"/></svg></button></header>' +
      '<div class="te-body"><aside class="te-side"><p class="te-label">Export format</p><div class="te-formats"></div>' +
      '<div class="te-content"><p class="te-label">Content</p><div class="te-opts"></div></div>' +
      '<p class="te-label">Sharing</p><label class="check-row"><input type="checkbox" data-opt="discord"><span>Split for Discord</span></label></aside>' +
      '<div class="te-main"><div class="te-boxes"></div>' +
      '<div class="te-foot"><span class="te-count"></span><button type="button" class="te-btn" data-act="dl">' + icon('download', 'i') + 'Download .txt</button>' +
      '<button type="button" class="te-btn primary" data-act="copy">' + icon('copy', 'i') + 'Copy to Clipboard</button></div></div></div>';
    const formats = [['gw', 'GW'], ['tournament', 'Tournament'], ['short', 'SHORT'], ['nr', 'NR'], ['simple', 'Simple']];
    let fmt = 'gw';
    try { fmt = localStorage.getItem('exportFormat') || 'gw'; } catch (e) {}
    const box = dlg.querySelector('.te-formats');
    const boxes = dlg.querySelector('.te-boxes');
    const count = dlg.querySelector('.te-count');
    const opt = (k) => { const c = dlg.querySelector('[data-opt="' + k + '"]'); return !!(c && c.checked); };
    // which Content options each format has, and their defaults (SHORT and Simple have none)
    const FORMAT_OPTS = {
      gw: [['header', 'Header', true]],
      tournament: [['constant', 'Constant selections', false], ['header', 'Header', true]],
      short: [],
      nr: [['constant', 'Constant selections', true], ['categories', 'Categories', true], ['forces', 'Forces', true], ['nomodels', 'Units without models', true]],
      simple: []
    };
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem('exportOpts3') || '{}') || {}; } catch (e) {}
    const content = dlg.querySelector('.te-content');
    const optBox = dlg.querySelector('.te-opts');
    const buildOpts = () => {
      const list = FORMAT_OPTS[fmt] || [];
      content.hidden = !list.length;
      optBox.innerHTML = '';
      list.forEach(([k, label, def]) => {
        const row = document.createElement('label');
        row.className = 'check-row';
        row.innerHTML = '<input type="checkbox" data-opt="' + k + '"><span></span>';
        row.querySelector('span').textContent = label;
        const c = row.querySelector('input');
        c.checked = saved[fmt] && saved[fmt][k] !== undefined ? saved[fmt][k] : def;
        c.addEventListener('change', () => {
          saved[fmt] = Object.assign({}, saved[fmt], { [k]: c.checked });
          try { localStorage.setItem('exportOpts3', JSON.stringify(saved)); } catch (e) {}
          update();
        });
        optBox.appendChild(row);
      });
    };
    let fullText = '';
    // with Split for Discord each part gets its own box (each fits in one Discord message) and its own copy button
    const update = () => {
      const o = {};
      (FORMAT_OPTS[fmt] || []).forEach(([k]) => { o[k] = opt(k); });
      const marked = exportText(fmt, o);
      fullText = plainText(marked);
      const parts = opt('discord') ? splitDiscord(marked) : [marked];
      boxes.innerHTML = '';
      boxes.classList.toggle('split', parts.length > 1);
      parts.forEach((t, i) => {
        const wrap = document.createElement('div');
        wrap.className = 'te-part';
        const ta = document.createElement('div');
        ta.className = 'te-text';
        ta.innerHTML = markedHtml(t);
        t = plainText(t);
        wrap.appendChild(ta);
        if (parts.length > 1) {
          const cp = document.createElement('button');
          cp.type = 'button';
          cp.className = 'te-part-copy';
          cp.textContent = 'Copy part ' + (i + 1) + ' (' + t.length + ')';
          cp.addEventListener('click', async () => {
            try { await navigator.clipboard.writeText(t); } catch (e) { copyFallback(t); }
            cp.textContent = 'Copied!';
            setTimeout(() => { cp.textContent = 'Copy part ' + (i + 1) + ' (' + t.length + ')'; }, 1200);
          });
          wrap.appendChild(cp);
        }
        boxes.appendChild(wrap);
      });
      count.textContent = fullText.length + ' characters' + (parts.length > 1 ? ' · ' + parts.length + ' messages' : '');
      box.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.fmt === fmt));
    };
    formats.forEach(([id, label]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'te-format';
      b.dataset.fmt = id;
      b.textContent = label;
      b.addEventListener('click', () => { fmt = id; try { localStorage.setItem('exportFormat', id); } catch (e) {} buildOpts(); update(); });
      box.appendChild(b);
    });
    if (!FORMAT_OPTS[fmt]) fmt = 'gw';
    buildOpts();
    dlg.querySelector('[data-opt="discord"]').addEventListener('change', update);
    dlg.querySelector('[data-act="dl"]').addEventListener('click', () => download(fileName('.txt'), fullText));
    const copyBtn = dlg.querySelector('[data-act="copy"]');
    copyBtn.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(fullText); } catch (e) { copyFallback(fullText); }
      const old = copyBtn.lastChild.textContent;
      copyBtn.lastChild.textContent = 'Copied!';
      setTimeout(() => { copyBtn.lastChild.textContent = old; }, 1200);
    });
    const close = () => { dlg.close(); dlg.remove(); };
    dlg.querySelector('.modal-close').addEventListener('click', close);
    dlg.addEventListener('close', () => dlg.remove());
    document.body.appendChild(dlg);
    update();
    dlg.showModal();
  }

  // ----- More exports: roster files (.ros / .rosz / json), a share link, print views and templates -----
  const escH = (t) => String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const rid = () => Math.random().toString(36).slice(2, 9);
  const kwCase = (k) => String(k).replace(/\b([a-z])/g, (m) => m.toUpperCase());

  // everything the exports show about the list, worked out once
  function rosterModel() {
    const unitsNow = list.units.map((inst) => ({ inst, info: unitIndex[inst.unit] })).filter((x) => x.info);
    const size = entriesOf('battle').map(sizeOf).filter(Boolean)[0];
    const dets = entriesOf('detachment').flatMap(picksOf);
    const dispos = entriesOf('dispo').map((e) => (e.dispo ? (state.allowed || []).concat((factionData && factionData.dispositions) || []).find((y) => y.id === e.dispo) : null)).filter(Boolean);
    const units = unitsNow.map((x) => {
      const p = x.info.unit.profile || {};
      const wcount = weaponCounts(x.inst, x.info);
      const has = (w) => wcount[gnorm(w.name.split(' – ')[0])] > 0;
      const anyW = Object.keys(wcount).length > 0;
      const ranged = (p.ranged || []).filter((w) => !anyW || has(w));
      const melee = (p.melee || []).filter((w) => !anyW || has(w));
      const gearNames = Object.keys(wcount);
      const gnA = (a) => gnorm(a);
      const carries = (a) => !loOf(x.info) || gearNames.some((g) => g === gnA(a) || g.startsWith(gnA(a) + ' (') || gnA(a).startsWith(g + ' (')) ||
        (x.inst.gear || []).some((g) => gnorm(g) === gnA(a));
      const abil = (p.datasheet || []).concat((p.wargearAb || []).filter(carries));
      const enh = enhOf(x.inst);
      const leader = x.inst.attachedTo ? unitsNow.find((y) => y.inst.id === x.inst.attachedTo) : null;
      return {
        x, id: x.inst.id, name: x.info.unit.name, unitId: x.info.unit.id, pts: instPts(x.inst, x.info), cat: x.info.cat, p,
        gear: unitGear(x), wcount, ranged, melee, models: modelTotal(x.inst, x.info),
        abilities: abil.map((a) => ({ name: a, text: ruleText(x.info.unit.id, a) })),
        rules: (p.core || []).concat(p.faction || []),
        keywords: (p.keywords || []).map(kwCase), factionKw: (p.factionKeywords || []).map(kwCase),
        warlord: !!x.inst.warlord, enh, enhText: enh ? ruleText(x.info.unit.id, enh.name) : '',
        joins: leader ? leader.inst.id : null, role: leader ? roleOf(x.info) : null
      };
    });
    // a Leader's card goes just before the unit it leads
    const order = [];
    units.forEach((u) => { if (!u.joins) { units.filter((y) => y.joins === u.id).forEach((y) => order.push(y)); order.push(u); } });
    units.forEach((u) => { if (!order.includes(u)) order.push(u); });
    const glossary = {};
    order.forEach((u) => u.rules.forEach((r) => { if (!glossary[r]) glossary[r] = ruleText(u.unitId, r); }));
    return {
      name: list.name, faction: (factionData && factionData.name) || '', total: state.unitPts,
      limit: size ? size.points : state.budget, size, dets, dispos, units: order, glossary,
      strats: stratagemsFor().map((st) => ({ st, text: stratText(st) }))
    };
  }
  const gearLine = (u) => u.gear.map((g) => (g.model ? g.n + 'x ' + g.model + (g.gear.length ? ': ' : '') : '') + g.gear.map((it) => it[0] + 'x ' + it[1]).join(', ')).filter(Boolean).join('; ');

  // ----- BattleScribe roster (what NewRecruit's .ros, .rosz and json exports hold) -----
  const BS = {
    sys: 'sys-352e-adc2-7639-d610', pts: '51b2-306e-1021-d207',
    unit: ['c547-1836-d8a-ff4f', [['M', 'e703-ecb6-5ce7-aec1', 'M'], ['T', 'd29d-cf75-fc2d-34a4', 'T'], ['Sv', '450-a17e-9d5e-29da', 'Sv'], ['W', '750a-a2ec-90d3-21fe', 'W'], ['LD', '58d2-b879-49c7-43bc', 'Ld'], ['OC', 'bef7-942a-1a23-59f8', 'OC'], ['InSv', '55a7-5b54-c60d-11dc', 'InvSv']]],
    ranged: ['f77d-b953-8fa4-b762', [['Range', '9896-9419-16a1-92fc', 'range'], ['A', '3bb-c35f-f54-fb08', 'A'], ['BS', '94d-8a98-cf90-183e', 'BS'], ['S', '2229-f494-25db-c5d3', 'S'], ['AP', '9ead-8a10-520-de15', 'AP'], ['D', 'a354-c1c8-a745-f9e3', 'D'], ['Keywords', '7f1b-8591-2fcf-d01c', 'kw']]],
    melee: ['8a40-4aaa-c780-9046', [['Range', '914c-b413-91e3-a132', 'range'], ['A', '2337-daa1-6682-b110', 'A'], ['WS', '95d1-95f-45b4-11d6', 'WS'], ['S', 'ab33-d393-96ce-ccba', 'S'], ['AP', '41a0-1301-112a-e2f2', 'AP'], ['D', '3254-9fe6-d824-513e', 'D'], ['Keywords', '893f-9000-ccf7-648e', 'kw']]],
    abil: '9cc3-6d83-4dd3-9b64', desc: '9b8f-694b-e5e-b573', config: '4ac9-fd30-1e3d-b249'
  };
  const stripHtml = (t) => String(t || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  function bsProfile(kind, name, src) {
    const [typeId, cols] = BS[kind];
    return {
      characteristics: cols.map(([n, t, k]) => {
        let v = src[k];
        if (k === 'kw') v = (v || []).map(kwCase).join(', ');
        return v === undefined || v === null || v === '' || v === '-' && k === 'InvSv' ? { name: n, typeId: t } : { $text: String(v), name: n, typeId: t };
      }),
      id: rid(), name, hidden: false, typeId, typeName: kind === 'unit' ? 'Unit' : kind === 'ranged' ? 'Ranged Weapons' : 'Melee Weapons', from: 'entry'
    };
  }
  const bsAbility = (name, text) => ({ characteristics: [{ $text: stripHtml(text), name: 'Description', typeId: BS.desc }], id: rid(), name, hidden: false, typeId: BS.abil, typeName: 'Abilities', from: 'entry' });
  const bsCost = (v) => [{ name: 'pts', typeId: BS.pts, value: v }];
  const bsUpgrade = (name, n, extra) => Object.assign({ id: rid(), name, entryId: 'lb-' + gnorm(name).replace(/[^a-z0-9]+/g, '-'), number: n, type: 'upgrade', from: 'entry' }, extra || {});

  function bsRoster() {
    const m = rosterModel();
    const bs = (factionData && factionData.bs) || {};
    const config = (name, children) => ({
      selections: children, categories: [{ id: BS.config, entryId: BS.config, name: 'Configuration', primary: true }],
      id: rid(), name, entryId: 'lb-' + name.toLowerCase().replace(/[^a-z]+/g, '-'), number: 1, type: 'upgrade', from: 'entry'
    });
    const sels = [];
    if (m.size) sels.push(config('Battle Size', [bsUpgrade(m.size.name, 1)]));
    if (m.dets.length) sels.push(config('Detachment', m.dets.map((d) => bsUpgrade(d.name, 1, { costs: [{ name: 'Detachment Points', typeId: 'lb-dp', value: detCost(d) }] }))));
    if (m.dispos.length) sels.push(config('Force Disposition', m.dispos.map((d) => bsUpgrade(d.name, 1))));
    const allCats = {};
    m.units.forEach((u) => {
      const p = u.p;
      const w = {};   // weapon name -> its profiles
      u.ranged.forEach((x) => { const k = gnorm(x.name.split(' – ')[0]); (w[k] = w[k] || []).push(bsProfile('ranged', x.name.replace(' – ', ' - '), x)); });
      u.melee.forEach((x) => { const k = gnorm(x.name.split(' – ')[0]); (w[k] = w[k] || []).push(bsProfile('melee', x.name.replace(' – ', ' - '), x)); });
      const used = new Set();
      // BattleScribe ids of its models and their wargear, so NewRecruit and BattleScribe recognise them
      const bsm = (p.bs && p.bs.m) || [];
      const nk = (t) => gnorm(t).replace(/s$/, '');
      const modelOf = (g) => bsm.find((x) => nk(x[0]) === nk(g.model || u.name)) ||
        bsm.slice().sort((a, b) => g.gear.filter((it) => b[2][gnorm(it[1])]).length - g.gear.filter((it) => a[2][gnorm(it[1])]).length)[0];
      let gearIds = {};
      const gearSel = (it) => {
        const k = gnorm(it[1]);
        const s = bsUpgrade(it[1], it[0]);
        if (gearIds[k]) s.entryId = gearIds[k];
        if (w[k] && !used.has(k)) { s.profiles = w[k]; used.add(k); }
        return s;
      };
      const children = [];
      const single = u.models <= 1;
      u.gear.forEach((g) => {
        const bm = modelOf(g);
        gearIds = bm ? bm[2] : {};
        if (g.model && !single) children.push({ selections: g.gear.map(gearSel), id: rid(), name: bm && nk(bm[0]) === nk(g.model) ? bm[0] : g.model, entryId: bm ? bm[1] : 'lb-' + gnorm(g.model).replace(/[^a-z0-9]+/g, '-'), number: g.n, type: 'model', from: 'entry' });
        else g.gear.forEach((it) => children.push(gearSel(it)));
      });
      const ups = (p.bs && p.bs.u) || {};
      if (u.warlord) children.push(bsUpgrade('Warlord', 1, { entryId: ups.warlord || 'lb-warlord', categories: [{ id: 'lb-warlord', entryId: 'lb-warlord', name: 'Warlord', primary: false }] }));
      if (u.enh) children.push(bsUpgrade(u.enh.name, 1, { entryId: ups[gnorm(u.enh.name)] || 'lb-' + gnorm(u.enh.name).replace(/[^a-z0-9]+/g, '-'), profiles: [bsAbility(u.enh.name, u.enhText)], costs: bsCost(u.enh.points || 0), group: 'Enhancements' }));
      const cats = p.bs && p.bs.cats && p.bs.cats.length
        ? p.bs.cats.map(([id, name, primary]) => ({ id, entryId: id, name, primary }))
        : [{ id: 'lb-' + u.cat.id, entryId: 'lb-' + u.cat.id, name: u.cat.name, primary: true }].concat(u.keywords.map((k) => ({ id: 'lb-kw-' + gnorm(k), entryId: 'lb-kw-' + gnorm(k), name: k, primary: false })));
      cats.forEach((c) => { allCats[c.entryId] = c.name; });
      const rules = u.rules.map((r) => ({ description: stripHtml(m.glossary[r] || ''), id: 'lb-r-' + gnorm(r).replace(/[^a-z0-9]+/g, '-'), name: r, hidden: false }));
      sels.push({
        rules,
        profiles: (p.models || []).map((x) => bsProfile('unit', x.name || u.name, x)).concat(u.abilities.map((a) => bsAbility(a.name, a.text))),
        selections: children, costs: bsCost(u.pts), categories: cats,
        id: u.id || rid(), name: u.name, entryId: (p.bs && p.bs.id) || 'lb-' + u.unitId, number: 1, type: single ? 'model' : 'unit', from: 'entry'
      });
    });
    const cats = [{ name: 'Configuration', id: rid(), primary: false, entryId: BS.config }].concat(Object.entries(allCats).map(([entryId, name]) => ({ name, id: rid(), primary: false, entryId })));
    return {
      roster: {
        costs: bsCost(m.total), costLimits: bsCost(m.limit || 2000),
        forces: [{ selections: sels, categories: cats, id: rid(), name: 'Army Roster', entryId: 'bb9d-299a-ed60-2d8a', catalogueId: bs.catalogueId || 'lb-' + list.factionId, catalogueRevision: bs.catalogueRevision || 1, catalogueName: bs.catalogueName || m.faction }],
        id: rid(), name: m.name, battleScribeVersion: 2.03, generatedBy: 'List Builder', gameSystemId: BS.sys,
        gameSystemName: 'Warhammer 40,000 11th Edition', gameSystemRevision: 25, xmlns: 'http://www.battlescribe.net/schema/rosterSchema'
      }
    };
  }

  // the same roster as BattleScribe XML (.ros)
  const ONE = { costs: 'cost', costLimits: 'costLimit', forces: 'force', selections: 'selection', categories: 'category', rules: 'rule', profiles: 'profile', characteristics: 'characteristic' };
  function bsXml(obj) {
    const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const el = (tag, o, pad) => {
      const attrs = []; const kids = []; let text = null;
      Object.entries(o).forEach(([k, v]) => {
        if (v === undefined || v === null) return;
        if (k === '$text') text = v;
        else if (k === 'xmlns' && tag !== 'roster') return;
        else if (Array.isArray(v)) { if (v.length) kids.push(pad + '  <' + k + '>\n' + v.map((c) => el(ONE[k] || k.replace(/s$/, ''), c, pad + '    ')).join('\n') + '\n' + pad + '  </' + k + '>'); }
        else if (k === 'description') kids.unshift(pad + '  <description>' + esc(v) + '</description>');
        else if (typeof v !== 'object') attrs.push(k + '="' + esc(v) + '"');
      });
      const open = pad + '<' + tag + (attrs.length ? ' ' + attrs.join(' ') : '');
      if (text !== null) return open + '>' + esc(text) + '</' + tag + '>';
      return kids.length ? open + '>\n' + kids.join('\n') + '\n' + pad + '</' + tag + '>' : open + '/>';
    };
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + el('roster', obj.roster, '');
  }

  // a .zip with one file (a .rosz is a zipped .ros)
  const CRC = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (b) => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  async function streamBytes(bytes, stream) {
    const out = new Response(new Blob([bytes]).stream().pipeThrough(stream));
    return new Uint8Array(await out.arrayBuffer());
  }
  async function zipOne(name, text) {
    const data = new TextEncoder().encode(text);
    const nameB = new TextEncoder().encode(name);
    let packed = data, method = 0;
    if (window.CompressionStream) { try { packed = await streamBytes(data, new CompressionStream('deflate-raw')); method = 8; } catch (e) { packed = data; method = 0; } }
    const crc = crc32(data);
    const head = (sig, central) => {
      const b = new DataView(new ArrayBuffer(central ? 46 : 30));
      let o = 0;
      const u32 = (v) => { b.setUint32(o, v, true); o += 4; };
      const u16 = (v) => { b.setUint16(o, v, true); o += 2; };
      u32(sig); if (central) u16(20); u16(20); u16(0x0800); u16(method); u16(0); u16(0x21);
      u32(crc); u32(packed.length); u32(data.length); u16(nameB.length); u16(0);
      if (central) { u16(0); u16(0); u16(0); u32(0); u32(0); }
      return new Uint8Array(b.buffer);
    };
    const local = head(0x04034b50, false);
    const central = head(0x02014b50, true);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, 1, true); end.setUint16(10, 1, true);
    end.setUint32(12, central.length + nameB.length, true); end.setUint32(16, local.length + nameB.length + packed.length, true);
    return new Blob([local, nameB, packed, central, nameB, new Uint8Array(end.buffer)], { type: 'application/zip' });
  }
  async function downloadRosz() { download(fileName('.rosz'), await zipOne(fileName('.ros'), bsXml(bsRoster())), 'application/zip'); }

  // ----- Link: the whole list packed into the address, so anyone who opens it gets a copy -----
  async function listLink() {
    const keep = Object.assign({}, list);
    delete keep.id; delete keep.updatedAt;
    const bytes = new TextEncoder().encode(JSON.stringify(keep));
    let packed = bytes, mode = 'j';
    if (window.CompressionStream) { try { packed = await streamBytes(bytes, new CompressionStream('deflate-raw')); mode = 'z'; } catch (e) {} }
    let bin = '';
    for (let i = 0; i < packed.length; i += 0x8000) bin += String.fromCharCode.apply(null, packed.subarray(i, i + 0x8000));
    const b64 = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return new URL('index.html', location.href).href.split('#')[0] + '#list=' + mode + b64;
  }
  function smallDialog(title, html) {
    const dlg = document.createElement('dialog');
    dlg.className = 'modal small lb-dlg';
    dlg.innerHTML = '<header class="modal-header"><h2></h2><button class="modal-close" type="button" aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4l16 16M20 4L4 20" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="square"/></svg></button></header><div class="lb-body">' + html + '</div>';
    dlg.querySelector('h2').textContent = title;
    const close = () => { dlg.close(); dlg.remove(); };
    dlg.querySelector('.modal-close').addEventListener('click', close);
    dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
    dlg.addEventListener('close', () => dlg.remove());
    document.body.appendChild(dlg);
    dlg.showModal();
    return dlg;
  }
  async function openLink() {
    const url = await listLink();
    const dlg = smallDialog('Share Link', '<p class="lb-note">Anyone who opens this link gets their own copy of the list.</p><input class="lb-url" type="text" readonly>' +
      '<div class="lb-actions"><button type="button" class="te-btn" data-act="share" hidden>Share…</button><button type="button" class="te-btn primary" data-act="copy">Copy link</button></div>');
    const inp = dlg.querySelector('.lb-url');
    inp.value = url;
    inp.addEventListener('focus', () => inp.select());
    const copyBtn = dlg.querySelector('[data-act="copy"]');
    copyBtn.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(url); } catch (e) { copyFallback(url); }
      copyBtn.textContent = 'Copied!';
      setTimeout(() => { copyBtn.textContent = 'Copy link'; }, 1500);
    });
    if (navigator.share) {
      const sb = dlg.querySelector('[data-act="share"]');
      sb.hidden = false;
      sb.addEventListener('click', () => navigator.share({ title: list.name, url }).catch(() => {}));
    }
  }

  // ----- Yellowscribe (Tabletop Simulator): it reads a .rosz file uploaded on its site -----
  async function openYellowscribe() {
    await downloadRosz();
    const dlg = smallDialog('Yellowscribe', '<p class="lb-note">Your list was saved as <b></b>.</p><ol class="lb-steps"><li>Open Yellowscribe and choose <b>Upload</b>.</li><li>Pick the downloaded .rosz file and check the units.</li><li>Press <b>Submit</b> at the bottom and copy the code into the Tabletop Simulator mod.</li></ol>' +
      '<div class="lb-actions"><button type="button" class="te-btn" data-act="again">Download again</button><button type="button" class="te-btn primary" data-act="open">Open Yellowscribe</button></div>');
    dlg.querySelector('.lb-note b').textContent = fileName('.rosz');
    dlg.querySelector('[data-act="again"]').addEventListener('click', downloadRosz);
    dlg.querySelector('[data-act="open"]').addEventListener('click', () => window.open('https://yellowscribe.xyz/', '_blank', 'noopener'));
  }

  // ----- Print views: Pretty and the templates, shown in a frame that prints on its own -----
  const PRETTY_OPTS = [
    ['rosterName', 'Roster name', true], ['config', 'Configuration', true], ['summary', 'Unit summary', true], ['role', 'Role', true], ['points', 'Points', true],
    ['cards', 'Unit cards', true], ['models', 'Models and options', true], ['keywords', 'Keywords', true], ['onePerPage', 'One card per page', false],
    ['combine', 'Leaders on their unit\'s card', false], ['rules', 'Rules glossary', true], ['strats', 'Stratagems', false]
  ];
  const TEMPLATES = [
    ['datasheet', 'Datasheet Cards', 'Big cards with stat boxes, like a datasheet'],
    ['profiles', 'Profile Tables', 'Every unit, weapon and ability in plain tables'],
    ['light', 'Compact Cards', 'Two small cards per row'],
    ['dark', 'Compact Cards (Dark)', 'The compact cards on a dark background'],
    ['strats', 'Stratagems', 'The stratagems this list can use'],
    ['classic', 'Classic', 'A plain roster with the rules written out underneath']
  ];
  const PRINT_CSS = `
*{box-sizing:border-box}body{margin:0;padding:14px;font:13px/1.35 Arial,Helvetica,sans-serif;color:#1d232b;background:#fff}
h1{font-size:20px;margin:0 0 6px;text-align:center}h2{font-size:16px;margin:16px 0 6px}
.meta{margin:0 0 10px;color:#4a5361}.meta div{margin:1px 0}
table{border-collapse:collapse;width:100%}th,td{padding:3px 6px;text-align:left;vertical-align:top}
.sum{width:auto;margin:6px 0 14px}.sum th{border-bottom:2px solid #1d232b}.sum td{border-bottom:1px solid #d5dae1}
.ctl{display:flex;justify-content:flex-end;gap:14px;margin:12px 0 3px;font-size:12px;color:#4a5361}.ctl button{border:0;background:none;color:inherit;font:inherit;cursor:pointer;padding:0}
.ctl label{display:flex;align-items:center;gap:4px;cursor:pointer}
.card{break-inside:avoid;page-break-inside:avoid}.skip{opacity:.35}
.pc{border:1px solid #9aa6b5;border-radius:4px;overflow:hidden}
.pc .bar{display:flex;justify-content:space-between;background:#5d6f84;color:#fff;font-weight:bold;padding:3px 10px;text-transform:uppercase}
.pc table{border-top:1px solid #c7ced7}.pc th{background:#eef1f5;font-weight:normal;color:#4a5361}.pc td,.pc th{border-bottom:1px solid #e1e5ea}
.pc .ab td:first-child{width:28%;font-weight:bold}
.pc .row{padding:3px 6px;border-top:1px solid #c7ced7}.pc .row b{color:#4a5361;font-weight:normal;margin-right:6px}
.gl dt{font-weight:bold;margin-top:6px}.gl dd{margin:0 0 4px 0}
.page{break-after:page;page-break-after:always}
@media print{body{padding:0}.ctl{display:none}.skip{display:none}}
`;
  const THEME_CSS = {
    datasheet: `.ds{border:2px solid #24413a;border-radius:6px;overflow:hidden;margin-top:4px}
.ds .top{background:linear-gradient(90deg,#1f3a33,#2c5248);color:#fff;padding:10px 14px}
.ds .nm{display:flex;justify-content:space-between;align-items:baseline}.ds .nm b{font-size:22px;letter-spacing:.03em;text-transform:uppercase}
.ds .stats{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}.ds .st{text-align:center}.ds .st i{display:block;font-style:normal;font-size:11px;opacity:.85}
.ds .st span{display:inline-block;min-width:42px;padding:4px 6px;background:#f3f5f2;color:#1f3a33;border:2px solid #9fc1b5;border-radius:4px;font-weight:bold;font-size:17px}
.ds .mdl{color:#dfe9e5;font-size:12px;margin-top:6px}
.ds .body{display:grid;grid-template-columns:1.6fr 1fr}.ds .wp th{background:#2c5248;color:#fff;text-transform:uppercase;font-size:12px}
.ds .wp td{border-bottom:1px dotted #b9c7c2}.ds .wp .kw{color:#2c5248;font-size:11px;font-weight:bold;text-transform:uppercase}
.ds .side{border-left:2px solid #2c5248;background:#f4f6f5}.ds .side h4{margin:0;padding:4px 8px;background:#2c5248;color:#fff;font-size:13px;text-transform:uppercase}
.ds .side p{margin:4px 8px}.ds .kwb{display:flex;border-top:2px solid #2c5248}.ds .kwb div{padding:6px 10px}.ds .kwb div+div{margin-left:auto;background:#1f3a33;color:#fff}`,
    light: `.grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}.cc{border:1px solid #b8c0cb;border-radius:8px;padding:8px 10px;break-inside:avoid}
.cc .h{display:flex;justify-content:space-between;font-weight:bold;font-size:15px;border-bottom:2px solid #3a6ea5;margin-bottom:4px}
.cc table{font-size:12px}.cc th{color:#3a6ea5;font-weight:bold;border-bottom:1px solid #d5dae1}.cc td{border-bottom:1px solid #eef0f3}
.cc .sm{font-size:11.5px;margin:4px 0}.cc .sm b{color:#3a6ea5}.ctl{grid-column:1/-1}`,
    dark: `body{background:#15191f;color:#e5e9ef}.meta{color:#9aa5b4}.grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.cc{border:1px solid #39424f;background:#1e242c;border-radius:8px;padding:8px 10px;break-inside:avoid}
.cc .h{display:flex;justify-content:space-between;font-weight:bold;font-size:15px;border-bottom:2px solid #c9a227;margin-bottom:4px}
.cc table{font-size:12px}.cc th{color:#c9a227;border-bottom:1px solid #39424f}.cc td{border-bottom:1px solid #2a313b}
.cc .sm{font-size:11.5px;margin:4px 0}.cc .sm b{color:#c9a227}.ctl{grid-column:1/-1;color:#9aa5b4}
@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}`,
    strats: `.sg{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.sc{border:1px solid #9aa6b5;border-radius:6px;overflow:hidden;break-inside:avoid}
.sc .h{display:flex;justify-content:space-between;background:#36475c;color:#fff;padding:4px 8px;font-weight:bold}.sc .t{padding:3px 8px;font-size:11px;color:#4a5361;background:#eef1f5}
.sc p{margin:6px 8px;font-size:12px}`,
    classic: `.cl h3{margin:14px 0 2px;font-size:15px;border-bottom:1px solid #1d232b}.cl p{margin:2px 0}.cl b{font-weight:bold}
.cl table{margin:4px 0;font-size:12px}.cl th{border-bottom:1px solid #1d232b}.cl td{border-bottom:1px solid #e1e5ea}`
  };

  // pieces shared by the views
  const statRow = (x) => ['M', 'T', 'Sv', 'W', 'Ld', 'OC', 'InvSv'].map((k) => x[k] || '');
  const tbl = (head, rows, cls) => '<table' + (cls ? ' class="' + cls + '"' : '') + '><tr>' + head.map((h) => '<th>' + escH(h) + '</th>').join('') + '</tr>' +
    rows.map((r) => '<tr>' + r.map((c) => '<td>' + c + '</td>').join('') + '</tr>').join('') + '</table>';
  const wName = (u, w) => { const n = u.wcount[gnorm(w.name.split(' – ')[0])]; return escH(w.name) + (n > 1 ? ' (x' + n + ')' : ''); };
  const wRows = (u, ws, bs) => ws.map((w) => [wName(u, w), escH(w.range), escH(w.A), escH(w[bs]), escH(w.S), escH(w.AP), escH(w.D), escH((w.kw || []).map(kwCase).join(', '))]);
  const abText = (t) => escH(stripHtml(t)).replace(/\n/g, '<br>');

  function renderView(tpl, m, o, st) {
    const ctl = (i) => (st.controls ? '<div class="ctl"><button type="button" data-up="' + i + '">Move up ↑</button><button type="button" data-down="' + i + '">Move down ↓</button><label><input type="checkbox" data-skip="' + i + '"' + (st.skip.has(st.order[i]) ? ' checked' : '') + '>Don\'t print this card</label></div>' : '');
    const units = st.order.map((id) => m.units.find((u) => u.id === id)).filter(Boolean);
    const cardWrap = (i, html, extraCls) => (st.skip.has(st.order[i]) && !st.controls ? '' : '<div class="card' + (st.skip.has(st.order[i]) ? ' skip' : '') + (extraCls ? ' ' + extraCls : '') + '">' + ctl(i) + html + '</div>');
    const head = () => {
      let h = '';
      if (o.rosterName !== false) h += '<h1>' + escH(m.name) + ' [' + m.total + ' pts]</h1>';
      if (o.config !== false) {
        h += '<div class="meta"><div><b>' + escH(m.faction) + '</b>' + (m.limit ? ' – ' + m.total + ' / ' + m.limit + ' pts' : '') + '</div>';
        if (m.size) h += '<div>Battle Size: ' + escH(m.size.name) + '</div>';
        m.dets.forEach((d) => { h += '<div>Detachment: ' + escH(d.name) + '</div>'; });
        m.dispos.forEach((d) => { h += '<div>Force Disposition: ' + escH(d.name) + '</div>'; });
        h += '</div>';
      }
      return h;
    };
    const opts = (u) => [gearLine(u), u.warlord ? 'Warlord' : '', u.enh ? 'Enhancement: ' + u.enh.name : ''].filter(Boolean).join('; ');
    const summary = () => tbl(['Name'].concat(o.role !== false ? ['Role'] : [], o.points !== false ? ['Pts'] : [], ['Options']),
      units.filter((u) => !st.skip.has(u.id)).map((u) => [escH((u.models > 1 ? '(' + u.models + ') ' : '') + u.name)].concat(o.role !== false ? [escH(u.joins ? u.role : u.cat.name)] : [], o.points !== false ? [u.pts] : [], [escH(opts(u))])), 'sum');
    const glossary = () => {
      const e = Object.entries(m.glossary).filter(([, t]) => t).sort((a, b) => a[0].localeCompare(b[0]));
      return e.length ? '<h2>Rules</h2><dl class="gl">' + e.map(([n, t]) => '<dt>' + escH(n) + '</dt><dd>' + abText(t) + '</dd>').join('') + '</dl>' : '';
    };
    const stratCards = () => '<div class="sg">' + m.strats.map(({ st: s, text }) => '<div class="sc"><div class="h"><span>' + escH(s.name) + '</span><span>' + s.cp + ' CP</span></div><div class="t">' +
      escH((s.kind === 'core' ? 'Core' : ((factionData.detachments || []).find((d) => d.id === s.detachment) || {}).name || 'Detachment') + ' – ' + (s.phases || []).map(titleCase).join(', ') + ' – ' + String(s.turn || '').replace(/-/g, ' ')) + '</div><p>' + abText(text) + '</p></div>').join('') + '</div>';

    // Pretty: NewRecruit-like summary, then a table card per unit
    const prettyCard = (u) => {
      let h = '<div class="pc"><div class="bar"><span>' + (o.points !== false ? u.pts + ' pts' : '') + '</span><span>' + escH(u.name) + '</span><span>' + escH(u.joins ? u.role : '') + '</span></div>';
      if (o.models !== false) h += tbl(['Models', 'Options'], [[escH(u.models > 1 ? u.models + ' models' : '1 model'), escH(opts(u))]]);
      h += tbl(['Unit', 'M', 'T', 'Sv', 'W', 'Ld', 'OC', 'InSv'], (u.p.models || []).map((x) => [escH(x.name || u.name)].concat(statRow(x).map(escH))));
      if (u.ranged.length) h += tbl(['Ranged Weapons', 'Range', 'A', 'BS', 'S', 'AP', 'D', 'Keywords'], wRows(u, u.ranged, 'BS'));
      if (u.melee.length) h += tbl(['Melee Weapons', 'Range', 'A', 'WS', 'S', 'AP', 'D', 'Keywords'], wRows(u, u.melee, 'WS'));
      const ab = u.abilities.concat(u.enh ? [{ name: u.enh.name + ' (Enhancement)', text: u.enhText }] : []);
      if (ab.length) h += tbl(['Abilities', 'Description'], ab.map((a) => [escH(a.name), abText(a.text)]), 'ab');
      if (u.rules.length) h += '<div class="row"><b>Rules</b>' + escH(u.rules.join(', ')) + '</div>';
      if (o.keywords !== false) h += '<div class="row"><b>Keywords</b>' + escH(u.keywords.concat(u.factionKw.map((k) => 'Faction: ' + k)).join(', ')) + '</div>';
      return h + '</div>';
    };
    // the datasheet-like card
    const dsCard = (u) => {
      const sx = (u.p.models || [])[0] || {};
      const stats = ['M', 'T', 'Sv', 'W', 'Ld', 'OC'].map((k) => '<div class="st"><i>' + k + '</i><span>' + escH(sx[k] || '-') + '</span></div>').join('') + (sx.InvSv ? '<div class="st"><i>InSv</i><span>' + escH(sx.InvSv) + '</span></div>' : '');
      const wt = (title, ws, bs) => (ws.length ? tbl([title, 'Range', 'A', bs, 'S', 'AP', 'D'], ws.map((w) => [wName(u, w) + ((w.kw || []).length ? ' <span class="kw">[' + escH(w.kw.map(kwCase).join(', ')) + ']</span>' : ''), escH(w.range), escH(w.A), escH(w[bs]), escH(w.S), escH(w.AP), escH(w.D)]), 'wp') : '');
      const ab = u.abilities.concat(u.enh ? [{ name: u.enh.name + ' (Enhancement)', text: u.enhText }] : []);
      return '<div class="ds"><div class="top"><div class="nm"><b>' + escH(u.name) + '</b><span>' + u.pts + ' pts</span></div><div class="stats">' + stats + '</div><div class="mdl">' + escH(opts(u)) + '</div></div>' +
        '<div class="body"><div>' + wt('Ranged Weapons', u.ranged, 'BS') + wt('Melee Weapons', u.melee, 'WS') + '</div><div class="side"><h4>Abilities</h4>' +
        (u.rules.length ? '<p><b>Rules:</b> ' + escH(u.rules.join(', ')) + '</p>' : '') + ab.map((a) => '<p><b>' + escH(a.name) + ':</b> ' + abText(a.text) + '</p>').join('') + '</div></div>' +
        '<div class="kwb"><div><b>Keywords:</b> ' + escH(u.keywords.join(', ')) + '</div><div><b>Faction:</b> ' + escH(u.factionKw.join(', ')) + '</div></div></div>';
    };
    // the compact card (light / dark)
    const ccCard = (u) => '<div class="cc"><div class="h"><span>' + escH(u.name) + '</span><span>' + u.pts + ' pts</span></div>' +
      tbl(['', 'M', 'T', 'Sv', 'W', 'Ld', 'OC', 'Inv'], (u.p.models || []).map((x) => [escH(x.name || u.name)].concat(statRow(x).map(escH)))) +
      (u.ranged.length || u.melee.length ? tbl(['Weapon', 'Rng', 'A', 'Hit', 'S', 'AP', 'D'], u.ranged.map((w) => [wName(u, w), escH(w.range), escH(w.A), escH(w.BS), escH(w.S), escH(w.AP), escH(w.D)]).concat(u.melee.map((w) => [wName(u, w), 'Melee', escH(w.A), escH(w.WS), escH(w.S), escH(w.AP), escH(w.D)]))) : '') +
      '<div class="sm"><b>Gear:</b> ' + escH(opts(u)) + '</div>' + (u.abilities.length ? '<div class="sm"><b>Abilities:</b> ' + escH(u.abilities.map((a) => a.name).join(', ')) + '</div>' : '') +
      (u.rules.length ? '<div class="sm"><b>Rules:</b> ' + escH(u.rules.join(', ')) + '</div>' : '') + '<div class="sm"><b>Keywords:</b> ' + escH(u.keywords.join(', ')) + '</div></div>';

    let body = head();
    if (tpl === 'pretty') {
      if (o.summary !== false) body += summary();
      if (o.cards !== false) {
        let i = 0;
        while (i < units.length) {
          // with "Leaders on their unit's card" a Leader and its unit share one block
          const grp = [units[i]];
          if (o.combine && units[i].joins) {
            const to = units[i].joins;
            while (i + grp.length < units.length && units[i + grp.length].joins === to) grp.push(units[i + grp.length]);
            if (i + grp.length < units.length && units[i + grp.length].id === to) grp.push(units[i + grp.length]);
          }
          body += cardWrap(i, grp.map(prettyCard).join('<div style="height:6px"></div>'), o.onePerPage ? 'page' : '');
          i += grp.length;
        }
      }
      if (o.rules !== false) body += glossary();
      if (o.strats) body += '<h2>Stratagems</h2>' + stratCards();
    } else if (tpl === 'datasheet') {
      units.forEach((u, i) => { body += cardWrap(i, dsCard(u)); });
      body += glossary();
    } else if (tpl === 'light' || tpl === 'dark') {
      body += '<div class="grid">' + units.map((u, i) => cardWrap(i, ccCard(u))).join('') + '</div>';
    } else if (tpl === 'profiles') {
      const seen = new Set();
      const once = (k) => (seen.has(k) ? false : (seen.add(k), true));
      const live = units.filter((u) => !st.skip.has(u.id));
      body += summary();
      body += '<h2>Units</h2>' + tbl(['Unit', 'M', 'T', 'Sv', 'W', 'Ld', 'OC', 'InSv'], live.flatMap((u) => (u.p.models || []).filter((x) => once('u' + (x.name || u.name))).map((x) => [escH(x.name || u.name)].concat(statRow(x).map(escH)))));
      const rw = live.flatMap((u) => u.ranged.filter((w) => once('r' + w.name)).map((w) => [escH(w.name), escH(w.range), escH(w.A), escH(w.BS), escH(w.S), escH(w.AP), escH(w.D), escH((w.kw || []).map(kwCase).join(', '))]));
      if (rw.length) body += '<h2>Ranged Weapons</h2>' + tbl(['Weapon', 'Range', 'A', 'BS', 'S', 'AP', 'D', 'Keywords'], rw);
      const mw = live.flatMap((u) => u.melee.filter((w) => once('m' + w.name)).map((w) => [escH(w.name), escH(w.range), escH(w.A), escH(w.WS), escH(w.S), escH(w.AP), escH(w.D), escH((w.kw || []).map(kwCase).join(', '))]));
      if (mw.length) body += '<h2>Melee Weapons</h2>' + tbl(['Weapon', 'Range', 'A', 'WS', 'S', 'AP', 'D', 'Keywords'], mw);
      const ab = live.flatMap((u) => u.abilities.filter((a) => once('a' + a.name)).map((a) => [escH(a.name), escH(u.name), abText(a.text)]));
      if (ab.length) body += '<h2>Abilities</h2>' + tbl(['Ability', 'Unit', 'Description'], ab);
      body += glossary();
    } else if (tpl === 'strats') {
      body += '<h2>Stratagems</h2>' + stratCards();
    } else if (tpl === 'classic') {
      body += '<div class="cl">';
      units.forEach((u, i) => {
        body += cardWrap(i, '<h3>' + escH(u.name) + ' [' + u.pts + ' pts]</h3><p><b>Selections:</b> ' + escH(opts(u) || '-') + '</p>' +
          '<p><b>Categories:</b> ' + escH([u.cat.name].concat(u.keywords).join(', ')) + '</p>' + (u.rules.length ? '<p><b>Rules:</b> ' + escH(u.rules.join(', ')) + '</p>' : '') +
          tbl(['Unit', 'M', 'T', 'Sv', 'W', 'Ld', 'OC', 'InSv'], (u.p.models || []).map((x) => [escH(x.name || u.name)].concat(statRow(x).map(escH)))) +
          (u.ranged.length ? tbl(['Ranged Weapons', 'Range', 'A', 'BS', 'S', 'AP', 'D', 'Keywords'], wRows(u, u.ranged, 'BS')) : '') +
          (u.melee.length ? tbl(['Melee Weapons', 'Range', 'A', 'WS', 'S', 'AP', 'D', 'Keywords'], wRows(u, u.melee, 'WS')) : '') +
          (u.abilities.length ? tbl(['Abilities', 'Description'], u.abilities.map((a) => [escH(a.name), abText(a.text)])) : ''));
      });
      body += '</div>' + glossary();
    }
    const css = PRINT_CSS + (THEME_CSS[tpl] || '') + (tpl === 'pretty' ? THEME_CSS.strats : '') + (tpl === 'profiles' || tpl === 'datasheet' || tpl === 'classic' ? '' : '');
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + escH(m.name) + '</title><style>' + css + '</style></head><body>' + body + '</body></html>';
  }

  function openPrintView(tpl, title) {
    const m = rosterModel();
    const st = { order: m.units.map((u) => u.id), skip: new Set(), controls: true };
    const o = {};
    PRETTY_OPTS.forEach(([k, , def]) => { o[k] = def; });
    const dlg = document.createElement('dialog');
    dlg.className = 'modal pv-dlg';
    dlg.innerHTML = '<header class="modal-header"><h2></h2>' + (tpl === 'pretty' ? '<button type="button" class="te-btn pv-opt-btn">Options</button>' : '') +
      '<button class="modal-close" type="button" aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4l16 16M20 4L4 20" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="square"/></svg></button></header>' +
      '<div class="pv-body"><iframe class="pv-frame" title="Print preview"></iframe><aside class="pv-opts" hidden></aside></div>' +
      '<div class="pv-foot"><button type="button" class="te-btn" data-act="html">Save as HTML</button><button type="button" class="te-btn primary" data-act="print">Print</button><button type="button" class="te-btn" data-act="close">Close</button></div>';
    dlg.querySelector('h2').textContent = title;
    const frame = dlg.querySelector('.pv-frame');
    const draw = () => {
      const y = frame.contentWindow ? frame.contentWindow.scrollY : 0;
      frame.onload = () => {
        const d = frame.contentDocument;
        if (!d) return;
        frame.contentWindow.scrollTo(0, y);
        d.addEventListener('click', (e) => {
          const up = e.target.closest('[data-up]'), down = e.target.closest('[data-down]');
          const move = (i, by) => { const j = i + by; if (j < 0 || j >= st.order.length) return; [st.order[i], st.order[j]] = [st.order[j], st.order[i]]; draw(); };
          if (up) move(+up.dataset.up, -1);
          if (down) move(+down.dataset.down, 1);
        });
        d.addEventListener('change', (e) => {
          const sk = e.target.closest('[data-skip]');
          if (!sk) return;
          const id = st.order[+sk.dataset.skip];
          if (sk.checked) st.skip.add(id); else st.skip.delete(id);
          draw();
        });
      };
      frame.srcdoc = renderView(tpl, m, o, st);
    };
    if (tpl === 'pretty') {
      const box = dlg.querySelector('.pv-opts');
      box.innerHTML = PRETTY_OPTS.map(([k, label]) => '<label class="check-row"><input type="checkbox" data-o="' + k + '"' + (o[k] ? ' checked' : '') + '><span>' + escH(label) + '</span></label>').join('');
      box.addEventListener('change', (e) => { const k = e.target.dataset.o; if (k) { o[k] = e.target.checked; draw(); } });
      dlg.querySelector('.pv-opt-btn').addEventListener('click', () => { box.hidden = !box.hidden; });
    }
    const close = () => { dlg.close(); dlg.remove(); };
    dlg.querySelector('.modal-close').addEventListener('click', close);
    dlg.querySelector('[data-act="close"]').addEventListener('click', close);
    dlg.querySelector('[data-act="print"]').addEventListener('click', () => { frame.contentWindow.focus(); frame.contentWindow.print(); });
    dlg.querySelector('[data-act="html"]').addEventListener('click', () => download(fileName('.html'), renderView(tpl, m, o, Object.assign({}, st, { controls: false })), 'text/html'));
    dlg.addEventListener('close', () => dlg.remove());
    document.body.appendChild(dlg);
    dlg.showModal();
    draw();
  }

  function openTemplates() {
    const dlg = smallDialog('Templates', '<div class="tpl-list"></div>');
    const box = dlg.querySelector('.tpl-list');
    TEMPLATES.forEach(([id, name, sub]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tpl-item';
      b.innerHTML = '<strong></strong><span></span>';
      b.querySelector('strong').textContent = name;
      b.querySelector('span').textContent = sub;
      b.addEventListener('click', () => { dlg.close(); openPrintView(id, name); });
      box.appendChild(b);
    });
  }

  function openExportMenu() {
    const dlg = document.createElement('dialog');
    dlg.className = 'modal export-menu';
    dlg.innerHTML = '<header class="modal-header"><h2>Export List</h2><button class="modal-close" type="button" aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4l16 16M20 4L4 20" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="square"/></svg></button></header><div class="em-list"></div>';
    const ICONS = {
      text: '<path d="M6 3h9l4 4v14H6zM9 11h7M9 15h7M9 7h3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
      print: '<path d="M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
      tpl: '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
      share: '<path d="M12 15V3m0 0L8 7m4-4 4 4M5 12v9h14v-9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
      json: '<path d="M6 3h9l4 4v14H6zM11 11c-1 0-1 1-1 2s-1 1-1 1c0 0 1 0 1 1s0 2 1 2M14 11c1 0 1 1 1 2s1 1 1 1c0 0-1 0-1 1s0 2-1 2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>',
      dice: '<rect x="4" y="4" width="16" height="16" rx="3" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="9" cy="9" r="1.4" fill="currentColor"/><circle cx="15" cy="15" r="1.4" fill="currentColor"/><circle cx="15" cy="9" r="1.4" fill="currentColor"/><circle cx="9" cy="15" r="1.4" fill="currentColor"/>',
      link: '<circle cx="6" cy="12" r="2.5" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="18" cy="6" r="2.5" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="18" cy="18" r="2.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8.2 10.8l7.6-3.6M8.2 13.2l7.6 3.6" stroke="currentColor" stroke-width="1.6"/>'
    };
    const sections = [
      ['Share', [
        ['Text', 'Copy or share the list as text', 'text', openTextExport],
        ['Link', 'A link that opens a copy of this list', 'link', openLink]
      ]],
      ['Print', [
        ['Pretty', 'A tidy sheet to preview and print', 'print', () => openPrintView('pretty', 'Pretty')],
        ['Templates', 'Print with a card or table template', 'tpl', openTemplates]
      ]],
      ['Files', [
        ['.rosz', 'Zipped roster for BattleScribe and other tools', 'share', downloadRosz],
        ['.ros', 'Roster file, not zipped', 'share', () => download(fileName('.ros'), bsXml(bsRoster()), 'application/xml')],
        ['json', 'The roster as data for other tools', 'json', () => download(fileName('.json'), JSON.stringify(bsRoster(), null, 2), 'application/json')],
        ['Yellowscribe', 'Get your army into Tabletop Simulator', 'dice', openYellowscribe]
      ]]
    ];
    const box = dlg.querySelector('.em-list');
    const close = () => { dlg.close(); dlg.remove(); };
    sections.forEach(([head, items]) => {
      const h = document.createElement('p');
      h.className = 'em-head';
      h.textContent = head;
      box.appendChild(h);
      items.forEach(([label, sub, ico, act]) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'em-item';
        b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICONS[ico] + '</svg><span class="em-txt"><strong></strong><small></small></span>';
        b.querySelector('strong').textContent = label;
        b.querySelector('small').textContent = sub;
        b.addEventListener('click', () => { close(); Promise.resolve().then(act).catch(() => alert('This export did not work in this browser.')); });
        box.appendChild(b);
      });
    });
    dlg.querySelector('.modal-close').addEventListener('click', close);
    dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
    dlg.addEventListener('close', () => dlg.remove());
    document.body.appendChild(dlg);
    dlg.showModal();
  }

  // ----- List Options and Force Options (the ⋮ menus), like NewRecruit's -----
  // (a function, so Play Mode can draw icons even before this part of the page has run)
  function menuIcons() { return {
    export: '<path d="M12 15V3m0 0L8 7m4-4 4 4M5 12v9h14v-9" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
    link: '<circle cx="6" cy="12" r="2.4" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="18" cy="6" r="2.4" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="18" cy="18" r="2.4" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8.2 10.8l7.6-3.6M8.2 13.2l7.6 3.6" stroke="currentColor" stroke-width="1.6"/>',
    settings: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="16" cy="6" r="2" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="10" cy="12" r="2" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="18" cy="18" r="2" fill="none" stroke="currentColor" stroke-width="1.6"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" fill="none" stroke="currentColor" stroke-width="1.6"/>',
    play: '<path d="M5 4h14v16H5z" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10 8.5v7l6-3.5z" fill="currentColor"/>',
    layers: '<path d="M12 3l9 5-9 5-9-5zM3 13l9 5 9-5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
    skull: '<path d="M12 3a7 7 0 0 0-7 7c0 2.6 1.4 4 2 4.6V18h10v-3.4c.6-.6 2-2 2-4.6a7 7 0 0 0-7-7z" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="9.3" cy="10.5" r="1.4" fill="currentColor"/><circle cx="14.7" cy="10.5" r="1.4" fill="currentColor"/><path d="M10 18v3M14 18v3" stroke="currentColor" stroke-width="1.6"/>',
    reset: '<path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
    swap: '<path d="M4 8h14l-3-3M20 16H6l3 3" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
    pen: '<path d="M4 20l4-1 11-11-3-3L5 16z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>'
  }; }
  let openMenuEl = null;
  function closeOptMenu() { if (openMenuEl) { openMenuEl.remove(); openMenuEl = null; } }
  // sections: [[heading or '', [{ label, ico, act, on (tick), danger }]]]
  function openOptMenu(btn, sections) {
    const again = openMenuEl && openMenuEl.dataset.for === btn.dataset.menu;
    closeOptMenu();
    if (again) return;
    const m = make('div', 'opt-menu');
    m.dataset.for = btn.dataset.menu;
    m.setAttribute('role', 'menu');
    sections.forEach(([head, items], si) => {
      if (si) m.appendChild(make('div', 'opt-sep'));
      if (head) m.appendChild(make('div', 'opt-head', head));
      items.forEach((it) => {
        const b = make('button', 'opt-item' + (it.danger ? ' danger' : '') + (it.on ? ' on' : ''), (it.on !== undefined ? '<span class="opt-tick">' + (it.on ? '✓' : '') + '</span>' : '') +
          '<svg viewBox="0 0 24 24" aria-hidden="true">' + (menuIcons()[it.ico] || '') + '</svg><span></span>');
        b.type = 'button';
        b.setAttribute('role', it.on !== undefined ? 'menuitemcheckbox' : 'menuitem');
        if (it.on !== undefined) b.setAttribute('aria-checked', it.on ? 'true' : 'false');
        b.querySelector('span:last-child').textContent = it.label;
        b.addEventListener('click', (e) => { e.stopPropagation(); closeOptMenu(); it.act(); });
        m.appendChild(b);
      });
    });
    document.body.appendChild(m);
    openMenuEl = m;
    const r = btn.getBoundingClientRect();
    const w = m.offsetWidth, h = m.offsetHeight;
    let top = r.bottom + 6;
    if (top + h > innerHeight - 8) top = Math.max(8, r.top - h - 6);
    m.style.top = top + 'px';
    m.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + 'px';
    const first = m.querySelector('.opt-item');
    if (first) first.focus({ preventScroll: true });
  }
  document.addEventListener('click', (e) => { if (openMenuEl && !e.target.closest('.opt-menu') && !e.target.closest('[data-menu]')) closeOptMenu(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeOptMenu(); });
  window.addEventListener('resize', closeOptMenu);

  // ----- Play Mode: the list to play with: no editing buttons, stat lines, and dead models counted -----
  list.play = list.play || {};
  function playOn() { return !!(list.play && list.play.on); }
  function groupAttached() { try { return localStorage.getItem('groupAttached') !== '0'; } catch (e) { return true; } }
  function deadOf(inst) { return ((list.play && list.play.dead) || {})[inst.id] || {}; }
  function isDead(inst, info) {
    const d = deadOf(inst);
    const total = modelTotal(inst, info);
    return Object.values(d).reduce((a, b) => a + b, 0) >= total;
  }
  function playExtras(el, inst, info) {
    const p = info.unit.profile || {};
    const mdl = (p.models || [])[0];
    if (mdl) {
      const line = make('div', 'play-stats');
      [['M', mdl.M], ['T', mdl.T], ['Sv', mdl.Sv], ['W', mdl.W], ['LD', mdl.Ld], ['OC', mdl.OC]].concat(mdl.InvSv ? [['InSv', mdl.InvSv]] : []).forEach(([k, v]) => {
        line.insertAdjacentHTML('beforeend', '<span class="play-stat"><i>' + k + '</i><b></b></span>');
        line.lastChild.querySelector('b').textContent = v || '-';
      });
      el.appendChild(line);
    }
    const counts = modelCounts(inst, info).filter((c) => c.n > 0);
    const kinds = counts.length ? counts : [{ name: info.unit.name, n: 1 }];
    const dead = deadOf(inst);
    kinds.forEach((c) => {
      const row = make('div', 'play-dead', '<span class="play-dead-name"></span><button type="button" class="play-btn" data-d="-1" aria-label="One fewer destroyed">−</button><span class="play-skull">' +
        '<svg viewBox="0 0 24 24" aria-hidden="true">' + menuIcons().skull + '</svg><b></b></span><button type="button" class="play-btn" data-d="1" aria-label="One more destroyed">+</button>');
      row.querySelector('.play-dead-name').textContent = c.n + 'x ' + c.name;
      const n = Math.min(c.n, dead[c.name] || 0);
      row.querySelector('.play-skull b').textContent = n;
      row.classList.toggle('some', n > 0);
      row.addEventListener('click', (e) => e.stopPropagation());
      row.querySelectorAll('.play-btn').forEach((b) => b.addEventListener('click', () => {
        const all = (list.play.dead = list.play.dead || {});
        const mine = (all[inst.id] = all[inst.id] || {});
        mine[c.name] = Math.max(0, Math.min(c.n, (mine[c.name] || 0) + +b.dataset.d));
        if (!mine[c.name]) delete mine[c.name];
        if (!Object.keys(mine).length) delete all[inst.id];
        refresh();
      }));
      el.appendChild(row);
    });
    if (isDead(inst, info)) el.classList.add('play-gone');
  }
  const playBadge = make('button', 'play-badge', '<svg viewBox="0 0 24 24" aria-hidden="true">' + menuIcons().play + '</svg><span>Play Mode</span><span class="play-x">✕</span>');
  playBadge.type = 'button';
  playBadge.title = 'Leave Play Mode';
  playBadge.addEventListener('click', () => setPlay(false));
  document.getElementById('SaveListBtn').before(playBadge);
  function setPlay(on) {
    list.play.on = on;
    document.body.classList.toggle('play-mode', on);
    playBadge.hidden = !on;
    if (on) document.body.classList.remove('m-add');
    refresh();
  }
  document.body.classList.toggle('play-mode', playOn());
  playBadge.hidden = !playOn();

  // ----- dialogs -----
  function confirmBox(title, text, yesLabel, onYes) {
    const dlg = smallDialog(title, '<p class="lb-note"></p><div class="lb-actions"><button type="button" class="te-btn" data-act="no">Cancel</button><button type="button" class="te-btn primary danger-btn" data-act="yes"></button></div>');
    dlg.querySelector('.lb-note').textContent = text;
    dlg.querySelector('[data-act="yes"]').textContent = yesLabel;
    dlg.querySelector('[data-act="no"]').addEventListener('click', () => dlg.close());
    dlg.querySelector('[data-act="yes"]').addEventListener('click', () => { dlg.close(); onYes(); });
  }
  function openListSettings() {
    const battle = list.config.find((e) => e.type === 'battle');
    const lim = state.limit || '';
    const dlg = smallDialog('List settings', '<label class="ls-label">Name<input class="lb-url ls-name" type="text" maxlength="80"></label>' +
      '<label class="ls-label">Note<textarea class="lb-url ls-note" rows="3" placeholder="Add a note"></textarea></label>' +
      '<div class="ls-label">Points limit<div class="ls-row"><input class="lb-url ls-pts" type="number" min="1" step="5"><span>pts</span></div><small class="ls-hint">Sets the Battle Size. A number that is not a standard battle size becomes a custom limit.</small></div>' +
      '<div class="lb-actions"><button type="button" class="te-btn primary" data-act="done">Done</button></div>');
    const nm = dlg.querySelector('.ls-name'), note = dlg.querySelector('.ls-note'), pts = dlg.querySelector('.ls-pts');
    nm.value = list.name || '';
    note.value = list.note || '';
    pts.value = lim;
    dlg.querySelector('[data-act="done"]').addEventListener('click', () => {
      list.name = nm.value.trim() || 'Unnamed list';
      document.getElementById('EditorListName').textContent = list.name;
      const t = note.value.trim();
      if (t) list.note = t; else delete list.note;
      const n = parseInt(pts.value, 10);
      if (n > 0 && n !== state.limit && battle) {
        const std = ((sizes && sizes.sizes) || []).find((x) => x.points === n);
        if (std) { battle.size = std.id; delete battle.customPoints; } else { battle.size = 'custom'; battle.customPoints = n; }
      }
      dlg.close();
      refresh();
      if (openId && entryById(openId)) openPanel(openId);
    });
    nm.focus();
  }
  function duplicateWholeList() {
    if (list.id) saveList();
    const copy = JSON.parse(JSON.stringify(list));
    copy.id = 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    copy.name = (list.name || 'Unnamed list') + ' (copy)';
    copy.updatedAt = new Date().toISOString();
    try {
      const lists = JSON.parse(localStorage.getItem('lists') || '[]');
      lists.push(copy);
      localStorage.setItem('lists', JSON.stringify(lists));
      sessionStorage.setItem('newList', JSON.stringify(copy));
    } catch (e) { return; }
    window.location.href = 'listeditor.html';
  }
  function deleteWholeList() {
    confirmBox('Delete List: ' + (list.name || 'Unnamed list') + '?', 'The list will be deleted from this device. This cannot be undone.', 'Delete', () => {
      try {
        const lists = JSON.parse(localStorage.getItem('lists') || '[]').filter((l) => l.id !== list.id);
        localStorage.setItem('lists', JSON.stringify(lists));
        sessionStorage.removeItem('newList');
      } catch (e) {}
      list.id = null;
      window.location.href = 'index.html';
    });
  }
  const MODES = ['Army Roster', 'Crusade Force'];
  const forceLabel = () => list.forceName || list.mode || 'Army Roster';
  const showForceLabel = () => listEditor.querySelectorAll('.mode-name').forEach((el) => { el.textContent = forceLabel(); });
  showForceLabel();
  function changeForce() {
    const others = MODES.filter((x) => x !== list.mode);
    const dlg = smallDialog('Change Force', '<p class="lb-note"></p><div class="tpl-list"></div><div class="lb-actions"><button type="button" class="te-btn" data-act="no">Cancel</button></div>');
    dlg.querySelector('.lb-note').textContent = 'Select a force to replace ' + (list.mode || 'Army Roster') + '. The units and configuration stay.';
    others.forEach((x) => {
      const b = make('button', 'tpl-item', '<strong></strong>');
      b.type = 'button';
      b.querySelector('strong').textContent = x;
      b.addEventListener('click', () => { list.mode = x; dlg.close(); showForceLabel(); refresh(); });
      dlg.querySelector('.tpl-list').appendChild(b);
    });
    dlg.querySelector('[data-act="no"]').addEventListener('click', () => dlg.close());
  }
  function renameForce() {
    const dlg = smallDialog('Rename Force', '<input class="lb-url rf-name" type="text" maxlength="60"><div class="lb-actions"><button type="button" class="te-btn" data-act="reset">Use "' + (list.mode || 'Army Roster') + '"</button><button type="button" class="te-btn primary" data-act="ok">Rename</button></div>');
    const inp = dlg.querySelector('.rf-name');
    inp.value = forceLabel();
    const done = (v) => { if (v && v !== list.mode) list.forceName = v; else delete list.forceName; dlg.close(); showForceLabel(); refresh(); };
    dlg.querySelector('[data-act="ok"]').addEventListener('click', () => done(inp.value.trim()));
    dlg.querySelector('[data-act="reset"]').addEventListener('click', () => done(''));
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done(inp.value.trim()); } });
    inp.focus(); inp.select();
  }
  function deleteForce() {
    confirmBox('Delete Force: ' + forceLabel() + '?', 'Every unit and the whole Configuration (battle size, detachments, disposition) will be removed. The list itself stays.', 'Delete', () => {
      list.units = [];
      list.config = TYPE_ORDER.map((type) => Object.assign({ id: newId(), type }, blankEntry(type)));
      list.play = { on: playOn() };
      closePanel();
      refresh();
    });
  }

  const listOptBtn = listEditor.querySelector('.bar-actions .text-btn:not(#ExportBtn)');
  const forceOptBtn = listEditor.querySelector('.force-head > .text-btn');
  if (listOptBtn) {
    listOptBtn.dataset.menu = 'list';
    listOptBtn.setAttribute('aria-haspopup', 'menu');
    listOptBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const play = playOn();
      const actions = [
        { label: 'Export', ico: 'export', act: openExportMenu },
        { label: 'Share Link to List', ico: 'link', act: openLink },
        { label: 'List settings', ico: 'settings', act: openListSettings },
        { label: 'Duplicate List', ico: 'copy', act: duplicateWholeList }
      ];
      if (play) actions.splice(2, 0, { label: 'Reset Wounds', ico: 'reset', act: () => { list.play.dead = {}; refresh(); } });
      const display = [
        { label: 'Play Mode', ico: 'play', on: play, act: () => setPlay(!play) },
        { label: 'Group Attached Units', ico: 'layers', on: groupAttached(), act: () => { try { localStorage.setItem('groupAttached', groupAttached() ? '0' : '1'); } catch (e2) {} refresh(); } }
      ];
      if (play) display.push({ label: 'Hide Dead Units', ico: 'skull', on: !!list.play.hideDead, act: () => { list.play.hideDead = !list.play.hideDead; refresh(); } });
      openOptMenu(listOptBtn, [['Actions', actions], ['Display', display], ['', [{ label: 'Delete List', ico: 'trash', danger: true, act: deleteWholeList }]]]);
    });
  }
  if (forceOptBtn) {
    forceOptBtn.dataset.menu = 'force';
    forceOptBtn.setAttribute('aria-haspopup', 'menu');
    forceOptBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      openOptMenu(forceOptBtn, [['', [
        { label: 'Change Force', ico: 'swap', act: changeForce },
        { label: 'Rename Force', ico: 'pen', act: renameForce },
        { label: 'Delete Force', ico: 'trash', act: deleteForce },
        { label: 'Export', ico: 'export', act: openExportMenu }
      ]]]);
    });
  }

  if (exportBtn) exportBtn.addEventListener('click', openExportMenu);

  // ----- Edit name (pen next to the list name) -----
  const editDialog = document.getElementById('EditNameDialog');
  const nameInput = document.getElementById('EditName');

  function saveEdit() {
    list.name = nameInput.value.trim() || 'Unnamed list';
    document.getElementById('EditorListName').textContent = list.name;
    try { sessionStorage.setItem('newList', JSON.stringify(list)); } catch (e) {}
    editDialog.close();
    window.dispatchEvent(new Event('list-changed'));
  }

  document.getElementById('EditNameBtn').addEventListener('click', () => {
    nameInput.value = list.name;
    editDialog.showModal();
    nameInput.focus();
    nameInput.select();
  });
  document.getElementById('SaveEditName').addEventListener('click', saveEdit);
  document.getElementById('CloseEditName').addEventListener('click', () => editDialog.close());
  nameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      // preventDefault stops the same Enter press from "clicking" the pen button
      // that regains focus when the dialog closes (which was reopening it).
      e.preventDefault();
      saveEdit();
    }
  });
  editDialog.addEventListener('click', (e) => { if (e.target === editDialog) editDialog.close(); });

  // ----- Errors popup: every red icon opens it with its own list -----
  // Only the things that haven't been filled in yet still count as errors.
  // the Colloseum's own list rules
  function colloseumErrors() {
    if (!state.colloseum) return [];
    const out = [];
    const toughness = (x) => Math.max(0, ...((x.info.unit.profile && x.info.unit.profile.models) || []).map((m) => parseInt(m.T, 10) || 0));
    const kw = (x) => (x.info.unit.profile && x.info.unit.profile.keywords) || [];
    // 2 INFANTRY units besides the Warlord (other CHARACTERS count)
    const infantry = state.units.filter((x) => !x.inst.warlord && kw(x).includes('INFANTRY')).length;
    if (infantry < 2) out.push({ lead: 'Roster', text: ' needs ' + (2 - infantry) + ' more INFANTRY unit' + (infantry === 1 ? '' : 's') + ' (not counting the Warlord)' });
    // the Warlord has to be a CHARACTER
    const wl = state.units.find((x) => x.inst.warlord);
    if (wl && !kw(wl).includes('CHARACTER')) out.push({ lead: wl.info.unit.name, text: ' cannot be the Warlord: the Warlord has to be a CHARACTER' });
    // each datasheet only once, apart from Battleline and Dedicated Transports
    Object.keys(state.unitCount).forEach((id) => {
      if (state.unitCount[id] > 1 && colloseumOnce(id)) out.push({ lead: unitIndex[id].unit.name, text: ' can only be included once in the Colloseum' });
    });
    // no Toughness 10+, and only one Toughness 9 unit
    state.units.forEach((x) => { if (toughness(x) >= 10) out.push({ lead: x.info.unit.name, text: ' has Toughness ' + toughness(x) + ': no Toughness 10+ units in the Colloseum' }); });
    const t9 = state.units.filter((x) => toughness(x) === 9).length;
    if (t9 > 1) out.push({ lead: 'Roster', text: ' has ' + t9 + ' Toughness 9 units: only one is allowed in the Colloseum' });
    // no Epic Heroes at all
    state.units.forEach((x) => {
      if (kw(x).includes('EPIC HERO') || x.info.cat.id === 'epic-hero') out.push({ lead: x.info.unit.name, text: ' is an Epic Hero: Epic Heroes cannot be taken in the Colloseum' });
    });
    // one detachment
    if (state.picked.length > 1) out.push({ lead: 'Roster', text: ' can only have one Detachment in the Colloseum' });
    return out;
  }

  function errorSets() {
    const missing = [];
    if (!state.done.battle) missing.push(BATTLE);
    if (!state.done.detachment) missing.push(DETACH);
    if (!state.done.dispo) missing.push(DISPO);
    const tooMany = state.limit && state.unitPts > state.limit
      ? [{ lead: 'Roster', text: ' is ' + (state.unitPts - state.limit) + ' points over the points limit' }]
      : [];
    const noWarlord = !state.units.some((x) => x.inst.warlord);   // one unit has to be ticked as Warlord
    const colloseum = colloseumErrors();
    const enhErrors = [];
    state.units.forEach((x) => {
      const joined = state.units.filter((y) => y.inst.attachedTo === x.inst.id);
      ['Leader', 'Support', 'Retinue'].forEach((role) => {
        const most = maxJoin(x.info, role);
        if (joined.filter((y) => roleOf(y.info) === role).length > most) enhErrors.push({ lead: x.info.unit.name, text: most ? ' can only have ' + (most === 1 ? 'one ' : most + ' ') + (role === 'Retinue' ? 'retinue (like Cryptothralls)' : role) + ' attached' : ' cannot have a ' + role + ' attached' });
      });
      const from = joined.find((y) => !retinueOf(y.info) && !mayAttach(y.info, Object.assign({}, x.inst, { attachedTo: undefined }), y.inst)) ||
        joined.find((y) => retinueOf(y.info) && !mayAttach(y.info, Object.assign({}, x.inst, { attachedTo: undefined }), y.inst));
      if (from) enhErrors.push({ lead: from.info.unit.name, text: ' cannot join ' + x.info.unit.name });
    });
    Object.keys(state.enhCount || {}).forEach((id) => {
      const e = (factionData.enhancements || []).find((x) => x.id === id);
      if (e && state.enhCount[id] > 1) enhErrors.push({ lead: e.name, text: ' can only be taken once' });
    });
    // Crucible champions: at least one melee weapon, the weapon limits, one Ability, at most three in the army
    const crus = state.units.filter((x) => cruOf(x.info));
    if (crus.length > 3) enhErrors.push({ lead: 'Roster', text: ' can only include up to 3 Crucible units' });
    crus.forEach((x) => {
      const c = cruOf(x.info), st = x.inst.crucible || {}, ws = st.weapons || [], ok = cruWeapons(x.inst, x.info);
      const nm = ws.filter((w) => ok.melee.includes(w)).length, nr = ws.filter((w) => ok.ranged.includes(w)).length;
      if (!nm) enhErrors.push({ lead: x.info.unit.name, text: ' needs at least one melee weapon' });
      if (nm > c.limits.melee[1]) enhErrors.push({ lead: x.info.unit.name, text: ' can only have up to ' + c.limits.melee[1] + ' melee weapons' });
      if (nr > c.limits.ranged) enhErrors.push({ lead: x.info.unit.name, text: ' can only have up to ' + c.limits.ranged + ' ranged weapon' });
      if (ws.some((w) => !ok.melee.includes(w) && !ok.ranged.includes(w))) enhErrors.push({ lead: x.info.unit.name, text: ' has a weapon it cannot take' });
      if (!st.ability) enhErrors.push({ lead: x.info.unit.name, text: ' needs an Ability' });
    });
    state.units.forEach((x) => {
      const e = enhOf(x.inst);
      if (e && e.notWarlord && x.inst.warlord) enhErrors.push({ lead: x.info.unit.name, text: ' cannot be the Warlord while it has ' + e.name });
    });
    return {
      'list': [...(noWarlord ? [['Roster', 'Warlord']] : []), ...missing, ...(state.characterOk ? [] : [CHARACTER]), ...tooMany, ...colloseum, ...enhErrors],   // next to the list name
      'force': [...missing, ...(state.characterOk ? [] : [CHARACTER]), ...tooMany, ...colloseum, ...enhErrors],                         // next to the flag
      'config': missing,                                        // next to Configuration
      'battle-size': [BATTLE],
      'detachment': [DETACH],
      'force-disposition': [DISPO],
      'character': [CHARACTER]                                  // next to Character
    };
  }

  const errorsDialog = document.getElementById('ErrorsDialog');
  const errorList = document.getElementById('ErrorList');
  const alertSvg = '<svg class="i alert" aria-hidden="true"><use href="#i-alert"/></svg>';

  function showErrors(key) {
    const errors = errorSets()[key] || [];
    errorList.innerHTML = '';
    errors.forEach((item) => {
      const li = document.createElement('li');
      if (Array.isArray(item)) {          // "X requires 1 selections more of Y"
        li.innerHTML = alertSvg +
          '<span><span class="err-link"></span> requires 1 selections more of <span class="err-link"></span></span>';
        const names = li.querySelectorAll('.err-link');
        names[0].textContent = item[0];
        names[1].textContent = item[1];
      } else {                            // a sentence such as "Roster is 65 points over ..."
        li.innerHTML = alertSvg + '<span><span class="err-link"></span><span class="err-rest"></span></span>';
        li.querySelector('.err-link').textContent = item.lead;
        li.querySelector('.err-rest').textContent = item.text;
      }
      errorList.appendChild(li);
    });
    document.getElementById('ErrorsCount').textContent = '(' + errors.length + ')';
    errorsDialog.showModal();
  }

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-errors]');
    if (!btn) return;
    e.preventDefault();   // the icon inside the Configuration / Character header
    e.stopPropagation();  // must not also collapse that card or open the row
    showErrors(btn.dataset.errors);
  }, true);
  document.getElementById('CloseErrors').addEventListener('click', () => errorsDialog.close());
  errorsDialog.addEventListener('click', (e) => { if (e.target === errorsDialog) errorsDialog.close(); });

  // ----- Hide / show the left sidebar -----
  const sidebar = document.querySelector('.roster-panel');
  const strip = document.getElementById('ExpandSidebar');

  function setSidebar(open) {
    sidebar.hidden = !open;
    strip.hidden = open;
    editorBody.classList.toggle('collapsed', !open);
  }

  document.getElementById('CollapseSidebar').addEventListener('click', () => setSidebar(false));
  strip.addEventListener('click', () => setSidebar(true));

  // ----- Phones: the list and the unit picker are two screens, switched with a round button -----
  const PLUS_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v16M4 12h16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>';
  const BACK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12H5M11 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const fab = document.createElement('button');
  fab.type = 'button';
  fab.className = 'm-fab';
  document.body.appendChild(fab);
  const phone = window.matchMedia('(max-width: 800px), (max-width: 1100px) and (orientation: portrait)');
  const listScroll = { y: 0 };
  function setAddScreen(on, fromHistory) {
    if (on === document.body.classList.contains('m-add')) return;
    if (on) { listScroll.y = window.scrollY; setSidebar(true); }
    document.body.classList.toggle('m-add', on);
    fab.innerHTML = on ? BACK_SVG : PLUS_SVG;
    fab.setAttribute('aria-label', on ? 'Back to the list' : 'Add units');
    window.scrollTo(0, on ? 0 : listScroll.y);
    // the phone's back button closes the unit picker
    if (!fromHistory) { try { if (on) history.pushState({ mAdd: true }, ''); else if (history.state && history.state.mAdd) history.back(); } catch (e) {} }
  }
  fab.innerHTML = PLUS_SVG;
  fab.setAttribute('aria-label', 'Add units');
  // only one category in the picker (from a category's +), or all of them (from the round button)
  const onlyCat = document.createElement('style');
  document.head.appendChild(onlyCat);
  const showCat = (name) => { onlyCat.textContent = name ? 'body.m-add .cat-item:not([data-name="' + CSS.escape(name) + '"]) { display: none; }' : ''; };
  fab.addEventListener('click', () => { const on = !document.body.classList.contains('m-add'); if (on) showCat(null); setAddScreen(on); });
  document.addEventListener('m-add-cat', (e) => { showCat(e.detail); setAddScreen(true); });
  const cfgSummary = document.querySelector('.force-panel details.card > summary');
  if (cfgSummary) cfgSummary.appendChild(catAddBtn('Configuration'));
  window.addEventListener('popstate', () => { if (document.body.classList.contains('m-add')) setAddScreen(false, true); });
  // back on a wide screen: one page again
  phone.addEventListener('change', () => { if (!phone.matches) document.body.classList.remove('m-add'); });
}

// ---------- Text Import (home page) ----------
// Reads a list pasted as text (our own export formats and NewRecruit's: GW, Tournament, SHORT, NR, Simple)
// and turns it into a list: detachments, disposition, units with model counts, enhancements, Warlord,
// wargear choices and who is attached to whom.
if (document.getElementById('TextImportButton')) {
  const dlg = document.createElement('dialog');
  dlg.className = 'modal ti-dlg';
  dlg.innerHTML = '<header class="ti-head"><h2>Text Import</h2><span class="ti-sub">Warhammer 40,000 11th Edition</span>' +
    '<button class="modal-close" type="button" aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4l16 16M20 4L4 20" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="square"/></svg></button></header>' +
    '<div class="ti-body"><div class="ti-row"><select class="ti-army" aria-label="Army"><option value="">Select Army</option></select>' +
    '<input class="ti-name" type="text" value="Imported List" aria-label="List name"><input class="ti-pts" type="number" min="1" value="2000" aria-label="Points limit"></div>' +
    '<label class="ti-label" for="TiText">Paste your list here</label><textarea id="TiText" class="ti-text" placeholder="Paste your list here" spellcheck="false"></textarea>' +
    '<p class="ti-msg" hidden></p>' +
    '<div class="ti-actions"><button type="button" class="ti-btn" data-act="import">Import Now!</button><button type="button" class="ti-btn strong" data-act="cancel">Cancel</button></div></div>';
  document.body.appendChild(dlg);
  const sel = dlg.querySelector('.ti-army');
  const syncSel = () => sel.classList.toggle('empty', !sel.value);   // blank until an army is picked, like NewRecruit
  sel.addEventListener('change', syncSel);
  syncSel();
  const msg = dlg.querySelector('.ti-msg');
  const say = (t) => { msg.textContent = t; msg.hidden = !t; };
  let idx = null;
  loadJson('index.json').then((index) => {
    idx = index;
    index.groups.forEach((g) => {
      const og = document.createElement('optgroup');
      og.label = g.name;
      g.factions.forEach((f) => { const o = document.createElement('option'); o.value = f.id; o.textContent = f.name; og.appendChild(o); });
      sel.appendChild(og);
    });
  }).catch(() => say(DATA_ERROR));
  const close = () => dlg.close();
  dlg.querySelector('.modal-close').addEventListener('click', close);
  dlg.querySelector('[data-act="cancel"]').addEventListener('click', close);
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  document.getElementById('TextImportButton').addEventListener('click', () => { say(''); dlg.showModal(); });

  const norm = (s) => String(s || '').toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9]/g, '');

  dlg.querySelector('[data-act="import"]').addEventListener('click', async () => {
    say('');
    const text = dlg.querySelector('.ti-text').value;
    if (!text.trim()) { say('Paste a list first.'); return; }
    let fid = sel.value;
    // no army picked: try to recognise it from the text
    if (!fid && idx) {
      const t = norm(text);
      const all = idx.groups.flatMap((g) => g.factions);
      const hit = all.filter((f) => t.includes(norm(f.name))).sort((a, b) => b.name.length - a.name.length)[0];
      if (hit) { fid = hit.id; sel.value = fid; syncSel(); }
    }
    if (!fid) { say('Select your army first.'); sel.focus(); return; }
    const err = await importText(text, fid, dlg.querySelector('.ti-name').value.trim() || 'Imported List', +dlg.querySelector('.ti-pts').value || 2000);
    if (err) say(err);
  });

  // makes a list from text and opens it; returns what went wrong, if anything
  async function importText(text, fid, name, pts) {
    const group = idx.groups.find((g) => g.factions.some((f) => f.id === fid));
    const fac = group.factions.find((f) => f.id === fid);
    try {
      const slug = fac.file.replace(/^factions\//, '').replace(/\.json$/, '');
      const [data, sizes] = await Promise.all([loadJson(fac.file), loadJson('battle-sizes.json')]);
      const rules = {};
      for (const r of [slug === 'space-marines' || !/astartes/i.test(fac.id + (fac.prefix || '') + group.name) ? null : 'space-marines', slug]) {
        if (!r) continue;
        try { const x = await loadJson('rules/' + r + '.json'); Object.assign(rules, x.retinues || {}); } catch (e) {}
      }
      const list = parseList(text, data, rules, sizes, pts);
      if (!list.units.length) return 'No units from ' + fac.name + ' were recognised.';
      list.name = name;
      list.factionId = fid;
      list.mode = 'Army Roster';
      openNewList(list);
      return '';
    } catch (e) {
      return DATA_ERROR;
    }
  }
  function openNewList(list) {
    list.id = 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    list.updatedAt = new Date().toISOString();
    let lists = [];
    try { lists = JSON.parse(localStorage.getItem('lists') || '[]'); } catch (e) {}
    lists.push(list);
    try { localStorage.setItem('lists', JSON.stringify(lists)); sessionStorage.setItem('newList', JSON.stringify(list)); } catch (e) {}
    window.location.href = 'listeditor.html';
  }
  const idxReady = loadJson('index.json');
  const factionByCatalogue = async (catName) => {
    const index = await idxReady;
    const all = index.groups.flatMap((g) => g.factions);
    const n = norm(String(catName || '').replace(/^.*\s-\s/, ''));
    return all.find((f) => norm(f.name) === n) || all.filter((f) => norm(catName).endsWith(norm(f.name))).sort((a, b) => b.name.length - a.name.length)[0] || null;
  };

  // ----- Import file: our own lists, and BattleScribe / NewRecruit rosters (.json, .ros, .rosz) -----
  // a roster is turned into text in the NR format and read by the same code as Text Import
  function rosterToText(r) {
    const out = [];
    const force = (r.forces || [])[0] || {};
    const sels = force.selections || [];
    const isConfig = (s) => (s.categories || []).some((c) => /configuration/i.test(c.name || ''));
    sels.filter(isConfig).forEach((s) => (s.selections || []).forEach((c) => out.push(c.name)));
    out.push('');
    const ptsOf = (s) => ((s.costs || []).find((c) => /pts/i.test(c.name || '')) || {}).value;
    const items = (s) => (s.selections || []).filter((c) => c.type !== 'model').map((c) => (c.number > 1 ? c.number + 'x ' : '') + c.name);
    sels.filter((s) => !isConfig(s)).forEach((s) => {
      out.push(s.name + ' [' + (ptsOf(s) || 0) + ' pts]:' + (items(s).length ? ' ' + items(s).join(', ') : ''));
      (s.selections || []).filter((c) => c.type === 'model').forEach((c) => {
        const it = (c.selections || []).map((g) => (g.number ? g.number + 'x ' : '') + g.name);
        out.push('• ' + (c.number || 1) + 'x ' + c.name + (it.length ? ': ' + it.join(', ') : ''));
      });
      out.push('');
    });
    return out.join('\n');
  }
  // .ros XML -> the same shape as the json roster
  function xmlToRoster(xml) {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const kids = (el, tag) => [...el.children].filter((c) => c.tagName === tag);
    const list1 = (el, wrap, tag) => kids(el, wrap).flatMap((w) => kids(w, tag));
    const sel = (el) => ({
      name: el.getAttribute('name'), number: +el.getAttribute('number') || 1, type: el.getAttribute('type'),
      costs: list1(el, 'costs', 'cost').map((c) => ({ name: c.getAttribute('name'), value: +c.getAttribute('value') })),
      categories: list1(el, 'categories', 'category').map((c) => ({ name: c.getAttribute('name') })),
      selections: list1(el, 'selections', 'selection').map(sel)
    });
    const root = doc.documentElement;
    return {
      name: root.getAttribute('name'),
      costLimits: list1(root, 'costLimits', 'costLimit').map((c) => ({ name: c.getAttribute('name'), value: +c.getAttribute('value') })),
      forces: list1(root, 'forces', 'force').map((f) => ({ catalogueName: f.getAttribute('catalogueName'), selections: list1(f, 'selections', 'selection').map(sel) }))
    };
  }
  async function unzipFirst(buf) {
    const dv = new DataView(buf);
    let e = buf.byteLength - 22;
    while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('not a zip');
    let o = dv.getUint32(e + 16, true);
    const method = dv.getUint16(o + 10, true), size = dv.getUint32(o + 20, true), nl = dv.getUint16(o + 28, true);
    const off = dv.getUint32(o + 42, true);
    const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
    const data = new Uint8Array(buf, start, size);
    if (method === 0) return new TextDecoder().decode(data);
    const out = new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')));
    return new TextDecoder().decode(await out.arrayBuffer());
  }
  async function importRoster(r) {
    const force = (r.forces || [])[0];
    if (!force) return 'This file has no army in it.';
    const fac = await factionByCatalogue(force.catalogueName);
    if (!fac) return 'The army "' + (force.catalogueName || '?') + '" is not in the builder.';
    const limit = ((r.costLimits || []).find((c) => /pts/i.test(c.name || '')) || {}).value;
    return importText(rosterToText(r), fac.id, r.name || 'Imported List', limit > 0 ? limit : 2000);
  }
  async function importFile(file) {
    const name = file.name.toLowerCase();
    if (name.endsWith('.rosz')) return importRoster(xmlToRoster(await unzipFirst(await file.arrayBuffer())));
    const text = await file.text();
    if (name.endsWith('.ros') || /^\s*</.test(text)) return importRoster(xmlToRoster(text));
    let j;
    try { j = JSON.parse(text); } catch (e) { return 'This file could not be read.'; }
    if (j.roster) return importRoster(j.roster);
    if (j.units && j.factionId) { openNewList(Object.assign({}, j, { name: j.name || 'Imported List' })); return ''; }
    return 'This file is not a list or roster.';
  }
  const fileBtn = document.getElementById('ImportFileButton');
  if (fileBtn) {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.rosz,.ros,.json,application/json';
    inp.hidden = true;
    document.body.appendChild(inp);
    fileBtn.addEventListener('click', () => { inp.value = ''; inp.click(); });
    inp.addEventListener('change', async () => {
      const f = inp.files && inp.files[0];
      if (!f) return;
      if (!idx) idx = await idxReady.catch(() => null);
      let err;
      try { err = await importFile(f); } catch (e) { err = 'This file could not be read.'; }
      if (err) alert(err);
    });
  }

  // ----- a shared link (index.html#list=...) opens a copy of that list -----
  (async () => {
    const m = /#list=([jz])([A-Za-z0-9_-]+)/.exec(location.hash);
    if (!m) return;
    history.replaceState(null, '', location.pathname + location.search);
    try {
      const b64 = m[2].replace(/-/g, '+').replace(/_/g, '/');
      const bin = atob(b64 + '==='.slice((b64.length + 3) % 4));
      let bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      if (m[1] === 'z') bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
      const l = JSON.parse(new TextDecoder().decode(bytes));
      if (!l.units || !l.factionId) throw new Error('bad');
      openNewList(l);
    } catch (e) {
      alert('This link does not hold a list that can be opened.');
    }
  })();

  function parseList(text, data, retinues, sizes, pts) {
    const lines = text.replace(/\r/g, '').split('\n');
    const units = [];
    (data.categories || []).forEach((c) => c.units.forEach((u) => units.push(u)));
    const byName = new Map(units.map((u) => [norm(u.name), u]));
    const enhs = data.enhancements || [];
    const dets = data.detachments || [];
    const T = norm(text);
    // detachments and disposition: their names appear somewhere in the text
    const picks = dets.filter((d) => T.includes(norm(d.name))).sort((a, b) => b.name.length - a.name.length);
    const detIds = [];
    picks.forEach((d) => { if (!detIds.some((id) => norm(dets.find((x) => x.id === id).name).includes(norm(d.name)))) detIds.push(d.id); });
    const dispo = (data.dispositions || []).filter((d) => T.includes(norm(d.name))).sort((a, b) => b.name.length - a.name.length)[0];

    // a unit line: [bullet / CharN: / +] [count] Name (N pts|points) or [N pts] [: gear...]
    const ptsRe = /[([]\s*[\d,.]+\s*(pts|points|pt)\s*[)\]]/i;
    const found = [];   // { inst, u, block: [lines] }
    let cur = null;
    let gwBlock = null;
    const gwBlocks = [];
    lines.forEach((raw) => {
      const line = raw.trim();
      if (!line) return;
      if (/^Attached Unit\s*\d*$/i.test(line)) { gwBlock = []; gwBlocks.push(gwBlock); return; }
      if (/^(CHARACTERS|BATTLELINE|DEDICATED TRANSPORTS|OTHER DATASHEETS|ALLIED UNITS)$/.test(line)) gwBlock = null;
      if (ptsRe.test(line)) {
        let head = line.replace(/^[•*\-+]\s*/, '').replace(/^Char\d+:\s*/i, '');
        let n = 0;
        const m = /^(\d+)\s*x?\s+(.*)$/i.exec(head);
        if (m && !byName.has(norm(head.split(/\s*[([]/)[0]))) { n = +m[1]; head = m[2]; }
        const name = head.split(/\s*[([]\s*[\d,.]+\s*(?:pts|points|pt)/i)[0].trim();
        const u = byName.get(norm(name)) || byName.get(norm(name.replace(/\s*\[.*?\]\s*/g, '')));
        if (u) {
          const inst = { id: 'u' + Date.now().toString(36) + found.length + Math.random().toString(36).slice(2, 5), unit: u.id };
          cur = { inst, u, n, head: line, block: [], plus: /^\+/.test(line) };
          found.push(cur);
          if (gwBlock) gwBlock.push(cur);
          return;
        }
      }
      if (cur) cur.block.push(line);
    });

    const insts = [];
    const pairs = [];
    let shortGroup = null;
    found.forEach((f) => {
      const { inst, u } = f;
      const p = u.profile || {};
      const all = [f.head].concat(f.block);
      const blob = norm(all.join(' '));
      if (/\bwarlord\b/i.test(all.join(' '))) inst.warlord = true;
      // an Enhancement named in its lines (weapon names are taken out first: "Storm of Whispers" is not an Enhancement)
      // words kept apart, so "Logis" is not found inside "Technoarcheologist"
      const wnorm = (t) => ' ' + String(t || '').toLowerCase().replace(/[’‘]/g, "'").replace(/\s*\[[^\]]*\]/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
      let blobE = wnorm(all.join(' '));
      [].concat(p.ranged || [], p.melee || []).map((w) => wnorm(w.name.split(' – ')[0])).concat((p.wargearAb || []).map(wnorm)).sort((a, b) => b.length - a.length).forEach((wn) => { if (wn.trim()) blobE = blobE.split(wn).join('  '); });
      const e = enhs.filter((x) => wnorm(x.name).trim() && blobE.includes(wnorm(x.name))).sort((a, b) => b.name.length - a.name.length)[0];
      if (e) { inst.enh = e.id; if (!detIds.includes(e.detachment)) detIds.push(e.detachment); }
      // model count. Model lines ("• 6x Skorpekh Destroyer", NR's "• 20x Warrior w/ gauss flayer") are told
      // apart from gear lines ("• 2x Plasmacyte") by matching the datasheet's model names.
      const counts = p.counts || [];
      const bullets = f.block.map((l) => /^[•*\-]\s*(\d+)\s*x\s+(.+?)(?:\s+w\/.*)?(?::.*)?$/i.exec(l)).filter(Boolean)
        .map((m) => ({ n: +m[1], name: norm(m[2]) }));
      const isModel = (b, c) => { const cn = norm(c.name); return b.name === cn || cn.includes(b.name) || b.name.includes(cn) || cn.replace(/s$/, '') === b.name.replace(/s$/, ''); };
      // each model line counts for one kind of model: the one with exactly that name, else the closest
      const perModel = {};
      const sing = (x) => x.replace(/s$/, '');
      bullets.forEach((bl) => {
        const c = counts.find((c2) => norm(c2.name) === bl.name) || counts.find((c2) => sing(norm(c2.name)) === sing(bl.name)) ||
          counts.slice().sort((x, y) => norm(y.name).length - norm(x.name).length).find((c2) => isModel(bl, c2));
        if (c) perModel[c.name] = (perModel[c.name] || 0) + bl.n;
      });
      let n = f.n;
      if (!n && !Object.keys(perModel).length && bullets.length) n = Math.max(...bullets.map((b) => b.n));
      if (counts.length && (n || Object.keys(perModel).length)) {
        inst.counts = {};
        counts.forEach((c) => { inst.counts[c.name] = c.min; });
        if (Object.keys(perModel).length) {
          counts.forEach((c) => { if (perModel[c.name] !== undefined) inst.counts[c.name] = Math.max(c.min, Math.min(c.max, perModel[c.name])); });
        } else {
          const fixed = counts.slice(1).reduce((s, c) => s + c.min, 0);
          const main = counts.length === 1 ? counts[0] : counts.slice().sort((a, b) => b.max - a.max)[0];
          inst.counts[main.name] = Math.max(main.min, Math.min(main.max, n - (counts.length > 1 ? fixed : 0)));
        }
        if (counts.every((c) => inst.counts[c.name] === c.min)) delete inst.counts;   // nothing changed
      }
      // wargear: items named in the unit's lines, with how many
      const gear = new Map();
      const addGear = (name, k) => { const g = norm(name.replace(/\s*\[.*?\]/g, '')); if (g) gear.set(g, (gear.get(g) || 0) + k); };
      all.forEach((l, i) => {
        let t = l.replace(/^[•*\-+]\s*/, '');
        if (i === 0) { const c = t.indexOf(':', t.search(/[)\]]/)); t = c >= 0 ? t.slice(c + 1) : ''; }
        // NR model line: "6x Canoptek Wraith: Particle caster, Vicious claws" (every model carries them)
        const ml = i > 0 && /^(\d+)\s*x\s+[^:]+:\s*(.*)$/i.exec(t);
        if (ml) { ml[2].split(/,\s*/).forEach((x) => addGear(x.replace(/^\d+\s*x\s+/i, ''), +ml[1])); return; }
        t.split(/,\s*/).forEach((part) => {
          let m = /^\s*(\d+)\s+with\s+(.*)$/i.exec(part);
          if (m) { m[2].split(/,\s*/).forEach((x) => addGear(x, +m[1])); return; }
          m = /^\s*(\d+)\s*x\s+(.*)$/i.exec(part);
          if (m) addGear(m[2].replace(/:.*$/, ''), +m[1]); else addGear(part.replace(/^.*?:\s*/, ''), 1);
        });
      });
      if (p.lo) {
        // Unit Composition: each kind of model takes the options its own lines name ("• 1x Paragon Superior" and the
        // lines under it, or "• 1x Pack Leader: Storm shield"); lines that name no model count for the whole unit
        const info2 = { unit: u };
        const lo = p.lo;
        const mNames = lo.models.map((m) => ({ key: m.key || m.name, nm: norm(m.name) }));
        const per = {};   // model key -> Map(item -> count)
        const unitGear = new Map();
        let curM = null, curIndent = -1;
        const addTo = (map, name, k) => { const g = norm(name.replace(/\s*\[.*?\]/g, '')); if (g) map.set(g, (map.get(g) || 0) + k); };
        f.block.forEach((l) => {
          const indent = l.search(/\S/);
          const t = l.replace(/^\s*[•*\-+]\s*/, '');
          const mm = /^(\d+)\s*x\s+([^:]+?)(?:\s+w\/.*)?(?::\s*(.*))?$/i.exec(t);
          const mk2 = mm && mNames.find((x) => x.nm === norm(mm[2])) || (mm && mNames.find((x) => x.nm.replace(/s$/, '') === norm(mm[2]).replace(/s$/, '')));
          if (mk2) {
            curM = mk2.key; curIndent = indent; per[curM] = per[curM] || new Map();
            if (mm[3]) mm[3].split(/,\s*/).forEach((x) => { const q = /^(\d+)\s*x\s+(.*)$/i.exec(x); if (q) addTo(per[curM], q[2], +q[1]); else addTo(per[curM], x, +mm[1]); });
            return;
          }
          const target = curM ? per[curM] : unitGear;
          t.split(/,\s*/).forEach((part) => {
            const q = /^\s*(\d+)\s*x\s+(.*)$/i.exec(part) || /^\s*(\d+)\s+with\s+(.*)$/i.exec(part);
            if (q) addTo(target, q[2].replace(/:.*$/, ''), +q[1]); else if (part.trim()) addTo(target, part.replace(/^.*?:\s*/, ''), 1);
          });
        });
        // the first line ("Unit [95 pts]: 2x Plasma gun, ...") lists what only some models carry
        { const h = f.head; const c = h.indexOf(':', h.search(/[)\]]/)); if (c >= 0) h.slice(c + 1).split(/,\s*/).forEach((part) => { const q = /^\s*(\d+)\s*x\s+(.*)$/i.exec(part); if (q) addTo(unitGear, q[2], +q[1]); else if (part.trim()) addTo(unitGear, part, 1); }); }
        if (!Object.keys(per).length) gear.forEach((v, k) => unitGear.set(k, v));
        const wg = {};
        const st = loState(inst, info2);
        st.secs.forEach((sec) => {
          // its own lines first, then what the unit lines list
          const own = per[sec.key] || new Map();
          const has = (nm) => (own.get(norm(nm)) || 0) + (unitGear.get(norm(nm)) || 0);
          const left = { set: (g, v) => { const o = own.get(g) || 0; const used = has(g) - v; const fromOwn = Math.min(o, used); own.set(g, o - fromOwn); unitGear.set(g, (unitGear.get(g) || 0) - (used - fromOwn)); } };
          sec.groups.forEach((sg) => {
            if (sg.g.options.length < 2) return;
            const arr = sg.g.options.map(() => 0);
            // options with more items first, so "Heavy bolter" does not take the place of "2x Heavy bolter + Lascannon"
            const order = sg.g.options.map((o, oi) => oi).filter((oi) => oi !== sg.g.def && sg.g.options[oi].items.length)
              .sort((x, y) => sg.g.options[y].items.reduce((a2, it) => a2 + it[1], 0) - sg.g.options[x].items.reduce((a2, it) => a2 + it[1], 0));
            let room = sg.T;
            for (const oi of order) {
              if (room <= 0) break;
              const o = sg.g.options[oi];
              if (!o.items.every(([nm, k]) => has(nm) >= k)) continue;
              const n = Math.min(room, ...o.items.map(([nm, k]) => Math.floor(has(nm) / k)));
              if (n <= 0) continue;
              arr[oi] = n; room -= n;
              o.items.forEach(([nm, k]) => left.set(norm(nm), has(nm) - n * k));
            }
            if (arr.some((v) => v)) wg[sg.k] = arr;
          });
          sec.extras.forEach((sx) => {
            if (sx.x.items.length && sx.x.items.every(([nm, k]) => has(nm) >= k)) wg[sx.k] = Math.min(sx.cap, ...sx.x.items.map(([nm, k]) => Math.floor(has(nm) / k)));
          });
        });
        if (Object.keys(wg).length) inst.wg = wg;
        loSyncGear(inst, info2);
      }
      const slots = p.lo ? [] : (p.slots || []);
      const loadout = {};
      const chosen = [];
      slots.forEach((sl, k) => {
        if (sl.choices.length < 2) return;
        const defs = new Set(((p.defaults && p.defaults[sl.model]) || []).map(norm));
        if (sl.many) {
          sl.choices.forEach((ch, i) => {
            if (!ch.length || ch.every((x) => defs.has(norm(x)))) return;
            if (ch.every((x) => gear.has(norm(x)))) loadout[sl.model + '#' + k + '#' + i] = Math.min(...ch.map((x) => gear.get(norm(x))));
          });
        } else {
          const ch = sl.choices.find((c) => c.length && c.every((x) => gear.has(norm(x)))) || sl.choices.find((c) => c.every((x) => defs.has(norm(x))));
          if (ch) chosen.push(...ch);
        }
      });
      if (Object.keys(loadout).length) inst.loadout = loadout;
      if (chosen.length && slots.some((sl) => !sl.many && sl.choices.length > 1)) {
        const keep = new Set();
        slots.forEach((sl) => { if (!sl.many && sl.choices.length === 1) sl.choices[0].forEach((x) => keep.add(x)); });
        inst.gear = [...keep, ...chosen];
      }
      insts.push(f);
      // relations named in the unit's lines
      f.block.forEach((l) => {
        const m = /^(?:[•*\-]\s*)?(?:Attached to|Leading:?|Supporting:?|Leader:|Supported by:|Retainers:|[\w' -]*Retinue:?)\s+(.+)$/i.exec(l);
        if (m) pairs.push([f, m[1].trim()]);
      });
      // SHORT: "+ unit" lines join the group above
      if (f.plus && shortGroup) pairs.push([f, shortGroup]); else if (!f.plus) shortGroup = f;
    });
    gwBlocks.forEach((b) => b.forEach((x, i) => b.slice(i + 1).forEach((y) => pairs.push([x, y]))));

    // resolve names to units in the list and decide who joins whom
    const findInst = (name, not) => (typeof name === 'object' ? name : insts.find((x) => x !== not && norm(x.u.name) === norm(name)));
    const kw = (x) => (((x.u.profile && x.u.profile.keywords) || []).map((k) => k.toUpperCase()));
    const leads = (a, b) => ((a.u.profile && a.u.profile.leads) || []).includes(b.u.id);
    const retPairs = [];
    pairs.forEach(([a, name]) => {
      const b = findInst(name, a);
      if (!b || b === a) return;
      if (retinues[a.u.id] && !retinues[b.u.id]) { retPairs.push([a, b]); return; }
      if (retinues[b.u.id] && !retinues[a.u.id]) { retPairs.push([b, a]); return; }
      if (leads(a, b) && !a.inst.attachedTo) a.inst.attachedTo = b.inst.id;
      else if (leads(b, a) && !b.inst.attachedTo) b.inst.attachedTo = a.inst.id;
    });
    // a retinue joins the unit its character is attached to
    // if that character leads nothing, the retinue is left unattached
    retPairs.forEach(([r, ch]) => { if (ch.inst.attachedTo && !r.inst.attachedTo && kw(ch).length) r.inst.attachedTo = ch.inst.attachedTo; });

    const size = (sizes.sizes || []).find((s) => s.points === pts);
    return {
      battleSize: size ? size.id : 'custom',
      customPoints: size ? undefined : pts,
      detachments: detIds,
      dispo: dispo ? dispo.id : null,
      show: {},
      units: insts.map((f) => f.inst)
    };
  }
}

// ---------- Combat Simulation ----------
// Left: the attacker, right: the defender. Each side picks a faction, detachment, unit, model count,
// attached characters (with enhancements) and whether its once-per-battle abilities are still available.
// The attacker also sets the situation (shooting range, charge distance, already in Engagement Range),
// and the result shows the average outcome of the shooting, the charge and the fight.
if (document.getElementById('SimRoot')) {
  const root = document.getElementById('SimRoot');
  const esc = (t) => String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const mk = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
  const gnorm = (s) => String(s || '').toLowerCase().replace(/[’‘]/g, "'").replace(/[‑‐‒]/g, '-').replace(/\s+/g, ' ').trim();
  const bareId = (id) => String(id || '').replace(/^[^.]*\./, '');
  const eyeSvg = '<svg class="sim-eye" viewBox="0 0 24 24" aria-hidden="true"><path d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12z" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="3.3" fill="currentColor"/></svg>';
  const chevSvg = '<svg class="sim-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const title = (k) => String(k).replace(/\b\w/g, (c) => c.toUpperCase());
  let index = null;
  const cache = {};
  let S = null;   // { att, def, st } once both sides exist
  let coreRules = {};
  loadJson('rules/core.json').then((c) => { coreRules = c || {}; document.dispatchEvent(new Event('sim-change')); }).catch(() => {});

  // ----- stratagems a unit can use in this fight -----
  const tgtFits = (t, kws) => {
    const has = (k) => kws.includes(String(k).replace(/[’‘]/g, "'"));
    if (t.or) return t.or.some((alts) => [].concat(alts).some((x) => tgtFits(x, kws)));
    if (t.all && !t.all.every(has)) return false;
    if (t.any && !t.any.every((grp) => [].concat(grp).some(has))) return false;
    if (t.none && t.none.some(has)) return false;
    return true;
  };
  // keywords a stratagem's target needs, read from its text ("friendly MONSTER or VEHICLE unit", "Target: a MOUNTED or SPEEDER unit")
  function textTargetOk(text, group) {
    let seg = '';
    const m1 = /^\s*target:\s*([^.:]*)/i.exec(text);
    const m2 = /\b(?:pick|select) one friendly ([^.:]*?\bunit\b(?:\s*\([^)]*\))?)/i.exec(text) || /\bjust (?:after|before) an? friendly ([^.:]*?\bunit\b)/i.exec(text);
    if (m1) seg = m1[1];
    else if (m2) seg = m2[1];
    seg = seg.replace(/\b(?:enemy|within|that|which|when|selected|picked|just)\b[\s\S]*$/i, (x) => (/^\(/.test(x) ? x : ''));
    // "(a VEHICLE unit only if it is a CHARACTER or WALKER)"
    const only = /\(an? ([A-Z ]+?) unit only if it is an? ([A-Z ]+?)(?: or (?:an? )?([A-Z ]+?))?\)/.exec(seg);
    seg = seg.replace(/\([^)]*only if[^)]*\)/, '');
    const arr = capsPhrases(seg);
    const f = { any: arr.filter((x) => !x.not).map((x) => x.ph), not: arr.filter((x) => x.not).map((x) => x.ph) };
    return group.some((g) => {
      const kws = kwsOf(g.u);
      if (only && phraseFits(only[1], kws) && !(phraseFits(only[2], kws) || (only[3] && phraseFits(only[3], kws)))) return false;
      return kwFilterOk(f, kws.concat(kws.map((k) => k + 'S')));
    });
  }
  function stratsFor(side) {
    const group = side.group();
    if (!group.length) return [];
    const role = side.role;
    const det = side.detachment();
    const wantTurn = role === 'att' ? ['your-turn', 'either'] : ['opponent-turn', 'either'];
    const out = [];
    (side.fac.data.stratagems || []).forEach((st) => {
      if (st.detachment && !det.some((d) => bareId(d) === bareId(st.detachment))) return;
      if (!wantTurn.includes(st.turn || 'either')) return;
      if (!(st.phases || []).some((ph) => ['shooting', 'fight', 'charge', 'command'].includes(ph))) return;
      const text = side.fac.rules.stratagems[bareId(st.id)] || side.fac.rules.stratagems[st.id] || '';
      if ((st.targets || []).length) { if (!group.some((g) => st.targets.some((t) => tgtFits(t, kwsOf(g.u))))) return; }
      else if (!textTargetOk(text, group)) return;   // no target data: read it from the text
      out.push({ id: st.id, name: String(st.name).toUpperCase(), cp: st.cp, phases: st.phases || [], text, core: false });
    });
    // core stratagems that are used in the Shooting or Fight phase
    Object.keys(coreRules.stratagems || {}).forEach((n) => {
      const text = coreRules.stratagems[n];
      const lo = text.toLowerCase();
      const mine = role === 'att' ? /\byour (shooting|fight|charge|command) phase|\bany phase|(?<!opponent'?s )\bfight phase/ : /opponent'?s (shooting|fight|charge) phase|\bany phase|(?<!your )\bfight phase/;
      if (!mine.test(lo)) return;
      const phases = [];
      if (/shooting phase|any phase/.test(lo)) phases.push('shooting');
      if (/fight phase|any phase/.test(lo)) phases.push('fight');
      if (/charge phase/.test(lo)) phases.push('charge');
      const cp = parseInt(text, 10) || 1;
      if (!phases.length) return;
      if (!textTargetOk(text.replace(/^\d+CP,\s*/, ''), group)) return;
      out.push({ id: 'core|' + n, name: n.toUpperCase(), cp, phases, text: text.replace(/^\d+CP,\s*/, ''), core: true });
    });
    return out;
  }

  // closed cards and profiles are remembered in this browser
  const SHUT_KEY = 'simClosed';
  let shut = {};
  try { shut = JSON.parse(localStorage.getItem(SHUT_KEY) || '{}') || {}; } catch (e) { shut = {}; }
  const saveShut = () => { try { localStorage.setItem(SHUT_KEY, JSON.stringify(shut)); } catch (e) {} };

  async function loadFaction(f) {
    if (cache[f.id]) return cache[f.id];
    const data = await loadJson(f.file);
    const rules = { units: {}, abilities: {}, retinues: {}, army: {}, detachments: {}, stratagems: {}, modifiers: [] };
    for (const file of data.rules || [f.file.replace(/^factions\//, 'rules/')]) {
      try {
        const r = await loadJson(file);
        ['units', 'abilities', 'retinues', 'army', 'detachments', 'stratagems'].forEach((k) => {
          Object.keys(r[k] || {}).forEach((kk) => { rules[k][kk] = typeof r[k][kk] === 'object' ? Object.assign({}, rules[k][kk], r[k][kk]) : r[k][kk]; });
        });
        rules.modifiers = rules.modifiers.concat(r.modifiers || []);
      } catch (e) {}
    }
    const units = [];
    (data.categories || []).forEach((c) => c.units.forEach((u) => { if (u.profile) units.push(Object.assign({ cat: c.name }, u)); }));
    cache[f.id] = { f, data, rules, units };
    return cache[f.id];
  }
  const pickName = (o, name) => o && (o[name] || o[Object.keys(o).find((k) => gnorm(k.replace(/ \(Aura\)$/i, '')) === gnorm(String(name).replace(/ \(Aura\)$/i, '')))]);
  const ruleOf = (fac, unit, name) => {
    const slug = unit.id.split('.').slice(1).join('.');
    return pickName(fac.rules.units[unit.id], name) || pickName(fac.rules.units[slug], name) || pickName(fac.rules.abilities, name) || '';
  };
  const kwsOf = (u) => (u.profile.keywords || []).concat(u.profile.factionKeywords || []).map((k) => String(k).toUpperCase().replace(/[’‘]/g, "'"));

  // ----- rule texts and the rule window, as in the list builder (abilities, rules and keywords can be clicked) -----
  const nn = (n) => String(n).replace(/ \(Aura\)$/i, '').replace(/[’‘]/g, "'").toLowerCase().trim();
  const pickR = (o, name) => { if (!o) return ''; if (o[name]) return o[name]; const k = Object.keys(o).find((x) => nn(x) === nn(name)); return k ? o[k] : ''; };
  function simRuleText(fac, unitId, name) {
    const fr = (fac && fac.rules) || {};
    const slug = String(unitId || '').split('.').slice(1).join('.');
    const own = pickR(fr.units && fr.units[unitId], name) || pickR(fr.units && fr.units[slug], name) || pickR(fr.abilities, name) || pickR(fr.army, name);
    if (own) return own;
    for (const d of Object.values(fr.detachments || {})) { const t = pickR(d, name); if (t) return t; }
    const core = coreRules && coreRules.abilities;
    if (!core) return '';
    const base = ruleBase(name);
    const key = Object.keys(core).find((k) => k.toLowerCase() === base.toLowerCase());
    return key ? core[key] : '';
  }
  function simRuleSource(fac, unitId, name) {
    const fr = (fac && fac.rules) || {};
    const slug = String(unitId || '').split('.').slice(1).join('.');
    if (pickR(fr.units && fr.units[unitId], name) || pickR(fr.units && fr.units[slug], name) || pickR(fr.abilities, name)) return 'Datasheet';
    if (pickR(fr.army, name)) return 'Army Rule';
    if (Object.values(fr.detachments || {}).some((d) => pickR(d, name))) return 'Detachment Rule';
    return 'Core Rules';
  }
  function simTermInfo(word, fac, unitId) {
    const bare = word.replace(/^\[|\]$/g, '').replace(/^Faction: /, '');
    const cap = bare.replace(/\b\w+/g, (x) => x[0] + x.slice(1).toLowerCase());
    for (const n of [bare, cap]) { const t = simRuleText(fac, unitId, n); if (t) return { title: bare, text: t, source: simRuleSource(fac, unitId, n) }; }
    const terms = (coreRules && coreRules.terms) || {};
    const keys = Object.keys(terms);
    const low = bare.toLowerCase();
    const tries = [low, low.replace(/s$/, ''), low.replace(/s(?= \w+$)/, ''), low.replace(/(s|es)$/, ''), low.replace(/ tests?$/, ' test')];
    for (const t of tries) { const k = keys.find((x) => x.toLowerCase() === t); if (k) return { title: k, text: terms[k], source: 'Core Rules' }; }
    const kw = bare.toUpperCase();
    return { title: kw, source: 'Keyword', text: 'A keyword. Rules that mention ' + kw + ' apply to models and units that have the ' + kw + ' keyword.' };
  }
  const extraReOf = {};
  function simExtraRe(fac) {
    const id = fac && fac.f ? fac.f.id : '';
    if (extraReOf[id] !== undefined) return extraReOf[id];
    const rx = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const words = new Set();
    Object.keys((coreRules && coreRules.abilities) || {}).forEach((k) => words.add(rx(k) + '(?: \\d+"| X"| D?\\d+\\+?| X\\+?)?'));
    const tc = (k) => k.toLowerCase().replace(/(^|[ -])(\w)/g, (m, a, b) => a + b.toUpperCase());
    ((fac && fac.units) || []).forEach((u) => (u.profile.keywords || []).forEach((k) => { if (k.length > 3) words.add(rx(tc(k)) + 's?'); }));
    if (fac && fac.f && fac.f.name) words.add(rx(fac.f.name));
    const list = [...words].sort((x, y) => y.length - x.length);
    extraReOf[id] = list.length && Object.keys((coreRules && coreRules.abilities) || {}).length ? new RegExp('\\b(?:' + list.join('|') + ')(?![\\w-])', 'g') : null;
    return extraReOf[id];
  }
  function simGameTerms(text, self, fac) {
    const hits = [];
    [TERM_RE, CAPS_RE, simExtraRe(fac)].forEach((re) => {
      if (!re) return;
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text))) {
        if (re === CAPS_RE && m[0].length < 3 && m[0] !== 'CP') continue;
        hits.push([m.index, m.index + m[0].length]);
      }
    });
    hits.sort((x, y) => x[0] - y[0] || y[1] - x[1]);
    let out = '', last = 0;
    hits.forEach(([from, to]) => {
      if (from < last) return;
      const word = text.slice(from, to);
      const own = self && sameRule(word, self);
      out += esc(text.slice(last, from)) + (own ? '<span class="r-term">' : '<span class="r-term r-link" role="button" tabindex="0">') + esc(word) + '</span>';
      last = to;
    });
    return out + esc(text.slice(last));
  }
  // a grey bar ("Abilities  Destroyer Cult, Driven by Hatred  ◀") that opens into the rule texts
  const triSvg = '<svg class="rule-tri" viewBox="0 0 24 24" aria-hidden="true"><path d="M16 5v14L5 12z" fill="currentColor"/></svg>';
  function simRuleBar(titleText, names, fac, unitId, extra) {
    const d = mk('details', 'rule-bar');
    const sm = mk('summary', '', '<strong></strong> <span class="rule-names"></span>' + triSvg);
    sm.querySelector('strong').textContent = titleText;
    sm.querySelector('.rule-names').textContent = names.join(', ');
    d.appendChild(sm);
    const body = mk('div', 'rule-body');
    names.forEach((n) => {
      const item = mk('div', 'rule-item');
      const h = mk('div', 'rule-title');
      h.textContent = n + ':';
      const t = mk('p', 'rule-text');
      const txt = (extra && extra[n]) || simRuleText(fac, unitId, n);
      t.innerHTML = simGameTerms(txt || 'No summary yet.', n, fac);
      if (!txt) t.classList.add('missing');
      item.append(h, t);
      body.appendChild(item);
    });
    d.appendChild(body);
    return d;
  }
  let simPop = null;
  const closeSimPop = () => { if (simPop) { simPop.remove(); simPop = null; } };
  function openSimTerm(el) {
    const holder = el.closest('[data-fac]');
    const fac = holder ? cache[holder.dataset.fac] : null;
    const info = simTermInfo(el.dataset.term || el.textContent.trim(), fac, holder ? holder.dataset.unit : '');
    closeSimPop();
    simPop = mk('div', 'term-overlay');
    const box = mk('div', 'term-pop');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    const head = mk('div', 'term-pop-head');
    const h = mk('div', 'term-pop-title'); h.textContent = info.title;
    const tag = mk('span', 'term-pop-source'); tag.textContent = info.source;
    const x = mk('button', 'term-pop-close', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4l16 16M20 4L4 20" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="square"/></svg>');
    x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.addEventListener('click', closeSimPop);
    head.append(h, tag, x);
    const pp = mk('p', 'term-pop-text', simGameTerms(info.text, info.title, fac));
    const hold = mk('div', '');
    if (holder) { hold.dataset.fac = holder.dataset.fac; hold.dataset.unit = holder.dataset.unit || ''; }
    hold.appendChild(pp);
    box.append(head, hold);
    simPop.appendChild(box);
    simPop.addEventListener('click', (e) => { if (e.target === simPop) closeSimPop(); });
    document.body.appendChild(simPop);
    x.focus();
  }
  document.addEventListener('click', (e) => {
    const link = e.target.closest('.r-link, .sim-kw, .sim-kwc');
    if (link && (root.contains(link) || (simPop && simPop.contains(link)))) { e.preventDefault(); e.stopPropagation(); openSimTerm(link); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeSimPop();
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && (e.target.classList.contains('r-link') || e.target.classList.contains('sim-kw') || e.target.classList.contains('sim-kwc'))) { e.preventDefault(); openSimTerm(e.target); }
  });

  // =====================================================================
  //  Rules -> effects.  Each rule text is read sentence by sentence and the
  //  parts that change an attack (hit, wound, re-rolls, weapon abilities,
  //  characteristics) or protect a unit (Feel No Pain, -1 Damage...) are
  //  turned into effects with the conditions they need.
  // =====================================================================
  const NOT_KW = new Set(['YP', 'VP', 'CP', 'AP', 'BS', 'WS', 'OC', 'D3', 'D6', 'II', 'III', 'I', 'A', 'S', 'T', 'W', 'M', 'LD', 'SV']);
  function capsPhrases(text) {
    const out = [];
    text = String(text).replace(/\[[^\]]*\]/g, ' ');
    const re = /(?<![A-Za-zÀ-ÿ])(excluding |other than |non-|except |does not have the |do not have the |does not have |do not have |without the |without |that are not |are not |is not )?((?:[A-ZÀ-Þ][A-ZÀ-Þ'’\-]*[A-ZÀ-Þ](?:\s+|$|(?=[,.;:)!])))+)/g;
    let m, lastEnd = -1, lastNot = false;
    while ((m = re.exec(text))) {
      const ph = m[2].trim();
      if (!ph || NOT_KW.has(ph)) continue;
      // "excluding MONSTERS and VEHICLES": the second one is excluded too
      const between = lastEnd >= 0 ? text.slice(lastEnd, m.index) : '';
      const not = !!m[1] || (lastNot && /^\s*(?:,|and|or|,\s*and|,\s*or)\s*$/i.test(between));
      out.push({ ph, not });
      lastEnd = m.index + m[0].length; lastNot = not;
    }
    return out;
  }
  // does a keyword phrase ("NECRONS BATTLELINE", "DESTROYER CULT") fit a set of keywords?
  function phraseFits(ph, kws) {
    let rest = ' ' + String(ph).replace(/[’‘]/g, "'") + ' ';
    const sorted = kws.slice().sort((a, b) => b.length - a.length);
    sorted.forEach((k) => { rest = rest.split(' ' + k + ' ').join(' '); rest = rest.split(' ' + k + 'S ').join(' '); });
    return !rest.trim();
  }
  function kwFilterOk(f, kws) {
    if (!f || (!f.any.length && !f.not.length)) return true;
    if (f.not.some((p) => phraseFits(p, kws))) return false;
    return !f.any.length || f.any.some((p) => phraseFits(p, kws));
  }
  const SITUATIONAL = /(?:pick|choose|select|use) one (?!enemy|friendly|unit|model|objective|other|of your|target)|can use one\b|wounds? remaining|^damaged|doctrine|(?:pick|choose|select) one of|select one:|in your opponent'?s turn|overwatch|afflicted|objective marker|disembark|ingress|this turn, it (?:arrived|was set up)|set up (?:on the battlefield )?this turn|advanced this turn|if it advanced|fell back|\bmarked\b|within range of an objective/i;

  function parseRule(name, text) {
    const effs = [];
    if (!text) return { effs, situational: false };
    let situational = SITUATIONAL.test(name + ' ' + text);
    // "after an enemy unit selects this unit as a target", "your opponent's Shooting phase": its subtract/worsen sentences protect this unit
    const oppCtx = /enemy unit (?:selects|has selected|targets)[^.]*as (?:a |its )?targets?|after an enemy unit selects|your opponent'?s (?:shooting|fight|shooting or fight) phase/i.test(text);
    const aura = /^aura\b|\(aura\)/i.test(name) || /^aura:/i.test(text);
    const body = text.replace(/^[A-Z][A-Z' \-,]+ model only(?: \([^)]*\))?\.\s*/, '');
    // "Friendly KELERMORPH, LOCUS and SANCTUS models gain KILLER": KILLER stands for those units
    const gained = {};
    { const gm = /([A-Z][A-Z'’-]*(?:(?:,\s*(?:and\s+|or\s+)?|\s+and\s+|\s+or\s+|\s)[A-Z][A-Z'’-]*)*)\s+(?:units?|models?)\s+gains?\s+(?:the\s+)?([A-Z][A-Z'’-]+(?: [A-Z][A-Z'’-]+)*)/g; let m1;
      while ((m1 = gm.exec(String(text)))) { const kw = m1[2], list = m1[1].replace(/^(?:[A-Z]{1,2}\b[ ,]*)+/, '').trim(); if (list && !/^(?:CHARACTER|INFANTRY|BATTLELINE|DAEMON)$/.test(kw)) gained[kw] = list.replace(/,\s*(?:and\s+|or\s+)?|\s+and\s+/g, ' or '); } }
    const sentences = body.split(/(?<=[.;])\s+|:\s+(?=[A-Z])/).filter((x) => x.trim());
    // "its lightning claws have ... , and its thunder hammers have ...": each part on its own, the conditions shared
    // a later part keeps the opening condition ("If this unit made a Charge move, ...") but adds its own ("against targets within half range also ...")
    sentences.forEach((fullRaw0) => { const parts = fullRaw0.split(/,\s*and (?=(?:its|their|this unit'?s|the bearer'?s|that unit'?s|against|if|while|within) )/i); const lead = parts[0].split(',')[0]; parts.forEach((sRaw, pi) => {
      const fullRaw = parts.length > 1 ? (pi === 0 ? sRaw : lead + ', ' + sRaw) : fullRaw0;
      // "STEALTH BATTLESUITS" is a unit, not the Stealth ability
      const s = sRaw.toLowerCase().replace(/stealth battlesuits?/g, 'battlesuits');
      const sf = fullRaw.toLowerCase();
      const add = (t, v, extra) => effs.push(Object.assign({ t, v }, extra || {}));
      let m0;
      const phase = /ranged attack|shooting phase|\bshoots?\b|ranged weapon|ranged hit/.test(sf) && !/melee attack|fight phase|\bfights?\b|selected to fight|melee weapon|in melee/.test(sf) ? 'ranged'
        : /melee attack|fight phase|\bfights?\b|selected to fight|melee weapon|melee hit|in melee\b/.test(sf) && !/ranged attack|shooting phase|\bshoots?\b/.test(sf) ? 'melee' : null;
      const cond = {};
      if (/(?:made|makes|making) a charge move|\bcharged\b|in a turn in which it (?:made a charge|charged)|turn it charged|if it charged/.test(sf)) cond.charged = true;
      if (/half range/.test(sf)) cond.half = true;
      if (/remained stationary|did not move/.test(sf)) cond.stationary = true;
      if (/closest eligible/.test(sf)) cond.closest = true;
      if (/below (?:its |their )?starting strength/.test(sf)) { if (/(?:against|(?:that |attacks? |which )targets?|targeting)[^.]*below (?:its |their )?starting strength/.test(sf)) cond.belowStart = true; else if (!/return|heal|regain/.test(sf)) situational = true; }
      if (/half-strength or below|at or below half-strength/.test(sf)) cond.belowHalf = true;
      if (/(?:against|targets?)[^.]*\bat (?:its|their) starting strength/.test(sf)) cond.atStart = true;
      if (/below half-strength/.test(sf)) { if (/(?:against|(?:that |attacks? |which )targets?|targeting)[^.]*below half-strength/.test(sf)) cond.belowHalf = true; else if (!/return|heal|regain/.test(sf)) situational = true; }
      if (/battle-shocked/.test(sf)) cond.shocked = true;
      const within = /(?:against|targets?|targeting) (?:an? )?(?:enemy )?units? within (\d+)"/.exec(sf);
      if (within) cond.within = +within[1];
      if (/while (?:this|the bearer'?s?|that) model is leading|while leading/.test(sf)) cond.leading = true;
      // "while a NECRONS CHARACTER model is leading a unit": the phrase names the leader, not the unit
      let sClean = sRaw;
      const ledM = /(?:[Ww]hile|[Ii]f|[Ee]ach time) (?:an? |the |one )?((?:[A-Z][A-Z'\-]*[A-Z]\s+)+)(?:model |unit )?(?:from your army )?is leading/.exec(fullRaw);
      if (ledM) { cond.ledBy = ledM[1].trim(); sClean = sRaw.replace(ledM[1], ''); }
      // who is attacked: a sentence about attacks against this unit protects it
      const defSentence = /attacks? (?:made )?(?:that )?(?:targets?|against|allocated to|targeting) (?:this|the bearer|its|that unit|his|her|it\b|them\b|models in)|(?:an?|each) attack (?:is )?allocated to|allocated to (?:this|the bearer|a model in)|each time (?:an attack|a ranged attack|a melee attack) targets (?:this|the bearer|its)|(?:this|the bearer'?s?|that) (?:unit|model) is (?:selected as the )?target|is targeted|has feel no pain|have feel no pain|gains? feel no pain|feel no pain \d\+|invulnerable save|\bstealth\b|benefit of cover|allocated to (?:your|non-|models in|it\b)|save (?:characteristic )?of \d\+/.test(s) ||
        /attacks? (?:made )?(?:that )?(?:targets?|against|targeting) (?:friendly )?(?!enemy\b)[a-z' -]{2,40}units?\b[^.]{0,40}(?:whose|with) strength|attacks? with strength (?:above|greater than|higher than|exceeding|that exceeds) (?:its|their|the target'?s) toughness|change the damage of (?:attacks|an attack|that attack)[^.]{0,30}allocated|allocated to (?:the|this) model|is allocated to an? [a-z]|attack'?s strength exceeds (?:this|its|the) (?:model'?s |unit'?s )?toughness|the attacker subtracts 1 from/.test(s);
      // a sentence about attacks against a unit only protects it when it takes something away (subtract, worsen, reduce...)
      const protects = /subtract|worsen|reduc|halve|feel no pain|invulnerable|stealth|save (?:characteristic )?of \d\+|cannot be re-rolled|damage [^.]{0,40}to 1\b|add 1 to the armour saving throw/.test(s) || (/benefit of cover/.test(s) && !/cannot have the benefit of cover/.test(s));
      const defHere = (defSentence && protects) || (oppCtx && /subtract 1 from|worsen|reduce|halve/.test(s) && !/add \d to/.test(s));
      const enemyAura = /enemy units? within (\d+)"/.exec(s);
      // keyword filters: the attacker part before "against/targets", the target part after it
      // "Target one HERETIC ASTARTES unit ...:" names the stratagem's own unit, not the enemy: leave it out of the keyword filters
      sClean = sClean.replace(/^\s*target(?::\s*|\s+)(?:one|a|an|up to \w+)?[^:]*?(?::|$)/i, ' ');
      // "While a MINISTORUM PRIEST is in this unit", "while this unit contains a TEMPESTOR PRIME": the unit's own make-up, not who is buffed
      sClean = sClean.replace(/\b(?:[Ww]hile|[Ii]f) (?:a|an|one or more|this unit contains (?:a|an|one or more)?)\s*[A-Z][A-Z'’ -]*?(?: models?)? (?:is in|are in|is part of)? ?(?:this|that|the bearer'?s) unit,?|\b(?:[Ww]hile|[Ii]f) this unit contains (?:a|an|one or more)?\s*[A-Z][A-Z'’ -]*?(?: models?)?,/g, ' ');
      // "PSYCHIC attacks" is the kind of attack, "(4+ for HYBRID METAMORPHS)" a side note, "attached to FLAYED ONES" / "if leading KASTELAN ROBOTS" who it joins
      sClean = sClean.replace(/\bPSYCHIC (?=attacks?|weapons?)/g, 'psychic ').replace(/\((?!\s*(?:excluding|except|other than|non-))[^()]*\b[A-Z]{3,}[^()]*\)/g, ' ')
        .replace(/\b(?:is |are )?led by (?:an? )?[A-Z][A-Z'’ -]*[A-Z]\b/g, ' ')
        .replace(/\b\d+" of (?:an? |one or more )?(?:friendly |enemy )?[A-Z][A-Z'’ -]*[A-Z]\b/g, ' ')
        .replace(/\b(?:disembark|embark)(?:s|ed)? (?:from|into|on|within) (?:an? |its )?[A-Z][A-Z'’ -]*[A-Z]\b/g, ' ').replace(/\b(?:attached to|can lead) (?:an? )?[A-Z][A-Z'’ -]*[A-Z]\b/g, ' ');
      // "while this model is leading a BLOOD CLAWS unit", "if leading KASTELAN ROBOTS": only when the unit it leads is one of those
      { const lk = /\b(?:is leading|if leading|while leading) (?:an? )?([A-Z][A-Z'’ -]*[A-Z])\b/.exec(sClean); if (lk) { cond.leading = true; cond.leads = lk[1].trim(); sClean = sClean.replace(lk[0], ' '); } }
      // "while a friendly ADEPTUS MECHANICUS unit is within 6\"": a condition on the table, ticked by hand
      if (/\b[Ww]hile (?:a|an|one or more) friendly [A-Z][A-Z'’ -]*? (?:unit|model)s? (?:is|are) within/.test(sClean) && /\b(?:the bearer|this model)(?:'s)? (?:melee |ranged )?(?:attacks|weapons|has|gets?|can)\b/.test(s)) { situational = true; sClean = sClean.replace(/\b[Ww]hile (?:a|an|one or more) friendly [A-Z][A-Z'’ -]*? (?:unit|model)s? (?:is|are) within \d+"( of [a-z' ]+)?,?/g, ' '); }
      // "attacks allocated to a MONSTER or VEHICLE": the target
      sClean = sClean.replace(/\ballocated to (?=an? [A-Z])/g, 'against ');
      // keywords a rule hands out ("... models gain KILLER"): attacks by KILLER models mean those units
      Object.keys(gained).forEach((k) => { if (sClean.includes(k)) sClean = sClean.split(k).join(gained[k]); });
      const cut = sClean.search(/\b(?:against|targets?|targeting)\b/i);
      const before = cut >= 0 ? sClean.slice(0, cut) : sClean;
      const after = cut >= 0 ? sClean.slice(cut) : '';
      const toFilter = (arr) => ({ any: arr.filter((x) => !x.not).map((x) => x.ph), not: arr.filter((x) => x.not).map((x) => x.ph) });
      let subj = toFilter(capsPhrases(before));
      let tgt = toFilter(capsPhrases(after));
      if (/units other than (?:monsters?|vehicles?)/.test(s)) { tgt.not.push('MONSTER', 'VEHICLE'); tgt.any = tgt.any.filter((x) => !/MONSTER|VEHICLE/.test(x)); }
      // "[PSYCHIC] weapons", "[TORRENT] attacks": only weapons with that ability are changed
      const wk = /\[([a-z][a-z -]*?)(?: \d\+?)?\] (?:ranged |melee )?(?:weapons?|attacks?)/.exec(s);
      const base = { phase, cond, subj, tgt, wkw: wk ? wk[1] : null, sent: s };
      // enemy units near this one fight worse: that protects this unit
      if (/enemy units?\b/.test(s) && /subtract 1 from (?:the |their |its )?hit roll/.test(s) && !/attacks? (?:against|that target)/.test(s)) {
        const c2 = Object.assign({}, cond);
        if (enemyAura) c2.enemyRange = +enemyAura[1];
        add('defHit', 1, Object.assign({}, base, { def: true, phase: /engagement range/.test(s) ? 'melee' : phase, cond: c2, subj: { any: [], not: [] }, tgt: { any: [], not: [] } }));
        return;
      }
      // "Add 1 to the Toughness of models in this unit", "add 1 to the bearer's Toughness": a sturdier unit
      if (!/enemy/.test(s) && (m0 = /(?:add|and) (\d) to (?:the )?(?:bearer'?s |its |their |this model'?s )?toughness(?: characteristic)?(?: of (?:the )?(?:models? in )?(?:this|the bearer'?s|its|that|friendly)?)?|\+(\d) toughness/.exec(s))) {
        add('tUp', +(m0[1] || m0[2]), Object.assign({}, base, { def: true, phase: null, subj: subj, tgt: { any: [], not: [] } }));
      }
      // an enemy unit picked by this one gets worse: "its attacks subtract 1 from the Wound roll", "subtract 1 from its Toughness"
      if (/pick (?:one|an?) (?:visible )?enemy unit|one enemy unit within \d+"[^.]* is (?:rotted|suppressed|cursed)/.test(text.toLowerCase())) {
        const d2 = Object.assign({}, base, { def: true, phase: null, subj: { any: [], not: [] }, tgt: { any: [], not: [] } });
        let hitAny = false;
        if (/(?:its|their|that unit'?s) attacks subtract 1 from (?:the |their )?wound roll|subtract(?:ing)? 1 from (?:its|their) wound rolls?/.test(s)) { add('defWound', 1, d2); hitAny = true; }
        if (/(?:its|their|that unit'?s) attacks subtract 1 from (?:the |their )?hit roll|subtract(?:ing)? 1 from (?:its|their) hit rolls?/.test(s)) { add('defHit', 1, d2); hitAny = true; }
        if ((m0 = /subtract(?:ing)? (\d) from (?:the toughness of its models|its toughness|the toughness of (?:that|the) unit'?s? models)/.exec(s))) { add('tMinus', +m0[1], Object.assign({}, base, { def: false, subj: { any: [], not: [] }, tgt: { any: [], not: [] } })); hitAny = true; }
        if (hitAny) return;
      }
      // Fights First for this unit (Counter-offensive, abilities); not a rule that takes it from the enemy
      if (/\bfights? first\b/.test(s) && !/enemy|cannot|can't|\blos(?:e|es)\b|does not have|do not have|give up/.test(s)) add('ff', 1, Object.assign({}, base, { def: false }));
      if (defHere && !/(?:against|targets?) (?:it|them)\b[^.]*add 1/.test(s)) {
        // the protected unit's keywords: after "against/targets", or before it when nothing follows
        // a save or protection works against every attack unless it says which ones ("its ranged attacks have [ASSAULT]" is not about the save)
        const dph = /against (?:ranged|shooting)|ranged attacks? (?:that )?(?:targets?|against)|shooting attacks? targets?/.test(s) ? 'ranged' : /against melee|melee attacks? (?:that )?(?:targets?|against)/.test(s) ? 'melee' : null;
        const d = Object.assign({}, base, { def: true, phase: dph, subj: tgt.any.length || tgt.not.length ? tgt : subj, tgt: { any: [], not: [] } });
        if (/subtracts? 1 from (?:the |its |that attack'?s? )?hit roll/.test(s)) add('defHit', 1, d);
        if (/subtracts? 1 from (?:the |its |that attack'?s? )?wound roll/.test(s)) add('defWound', 1, Object.assign({}, d, { cond: Object.assign({}, cond, /strength[^.]{0,30}(?:(?:greater|higher) than|exceeds?|exceeding|above)[^.]{0,30}toughness/.test(s) ? { sGtT: true } : {}) }));
        if (/(?:reduce|subtract 1 from)[^.]{0,25}damage|damage (?:characteristic )?(?:is |has its )?reduced by 1|its damage reduced by 1|-1 damage/.test(s)) add('dmgMinus', 1, d);
        if (/halve (?:the |that attack'?s? )?damage/.test(s)) add('halve', 1, d);
        if (/worsen[^.]{0,20}armour penetration[^.]{0,80}by 1|subtract 1 from[^.]{0,15}armour penetration|-1 ap\b|armour penetration[^.]{0,30}worsened by 1/.test(s)) add('apWorse', 1, d);
        const fnp = /feel no pain (\d)\+/.exec(s);
        const fnpVs = /feel no pain (\d)\+\*? (?:against|vs\.?) ([^.;]*)/.exec(s);
        if (fnp && !fnpVs) add('fnp', +fnp[1], d);
        else if (fnpVs) {
          // only against psychic attacks and/or mortal wounds (Devastating Wounds count as mortal wounds)
          if (/psychic/.test(fnpVs[2])) add('fnpPsy', +fnpVs[1], d);
          if (/mortal/.test(fnpVs[2])) add('fnpMW', +fnpVs[1], d);
          if (!/psychic|mortal/.test(fnpVs[2])) add('fnp', +fnpVs[1], d);   // against some other attacks (Damage 1...): counted as always on
        }
        if (/change the damage of (?:attacks|an attack|that attack)[^.]{0,40}to 1\b/.test(s) && !/once per/.test(sf)) add('dmgOne', 1, d);
        if (/unmodified damage of 1[^.]*add 1 to the armour saving throw|add 1 to (?:its |the )?armour sav(?:es|ing throws?) against damage 1/.test(s)) add('svD1', 1, d);
        const svm = /(?:a |have a |has a )?save (?:characteristic )?of (\d)\+/.exec(s);
        if (svm) add('sv', +svm[1], d);
        const inv = /(\d)\+ invulnerable save/.exec(s);
        if (inv) add('inv', +inv[1], d);
        if (/\bstealth\b/.test(s)) add('stealth', 1, d);
        if (/benefit of cover/.test(s) && !/(?:cannot|can't|does not|do not) (?:have|get|receive) the benefit of cover|ignores? (?:the )?benefit of cover/.test(s)) add('cover', 1, d);
        return;
      }
      // healing and returning destroyed models (Reanimation Protocols, Narthecium...)
      if (!/each time [^.]*destroys|when it destroys|after (?:its|the) attacks destroy|destroys an enemy/.test(s)) {
        const num = (t) => (t === 'one' || t === 'a' ? '1' : t === 'two' ? '2' : t);
        let hm = /(?:heals?|regains?|reanimates?) (?:up to )?(an additional |additional )?(\d*d\d(?:\+\d)?|\d+|one|two) (?:lost )?wounds?/.exec(s);
        // "heals" (Reanimation Protocols) can bring models back; "regains lost wounds" only mends a damaged model
        if (hm && !hm[1]) add('heal', num(hm[2]), Object.assign({}, base, { def: false, full: /\bheals?\b|reanimat|can be returned/.test(s) }));
        hm = /returns? (?:up to )?(\d*d\d(?:\+\d)?|\d+|one|two|a) destroyed/.exec(s);
        if (hm) add('revive', num(hm[1]), Object.assign({}, base, { def: false }));
        if (/(?:heal|regain|return)/.test(s) && effs.some((e) => e.t === 'heal' || e.t === 'revive')) return;
      }
      // the attacker's own attacks
      const a = Object.assign({}, base, { def: false });
      const hit = /add (\d) to (?:the |its |their |that attack'?s? )?(?:[a-z' -]{1,25}'s )?(?:melee |ranged )?hit (?:rolls?|and wound rolls)/.exec(s);
      if (hit) add('hit', +hit[1], a);
      let m;
      if (/add \d to (?:the |its |their |that attack'?s? )?(?:[a-z' -]{1,25}'s )?(?:melee |ranged )?(?:hit roll and (?:the )?)?wound rolls?|(?:and|also add) \d to the wound roll|add \d to (?:the |its |their )?hit and wound rolls|(?:and )?(?:also )?\d to the wound roll/.test(s)) add('wound', 1, a);
      if ((m = /improve (?:their|its|the) (?:bs|ballistic skill)(?: characteristic)? by (\d)/.exec(s))) add('BS', +m[1], a);
      if ((m = /improve (?:their|its|the) (?:ws|weapon skill)(?: characteristic)? by (\d)/.exec(s))) add('WS', +m[1], a);
      if (/ignores? (?:any or all )?modifiers to (?:its |their )?(?:[a-z, ]*)(?:bs|ws|the hit roll|hit rolls?)/.test(s)) add('ignoreMods', /wound/.test(s.slice(s.search(/ignores? (?:any or all )?modifiers/))) ? 2 : 1, a);
      if (/cannot have the benefit of cover/.test(s)) add('kw', 'ignores cover', a);
      if (/re-?roll (?:the )?damage rolls?|re-?roll damage/.test(s) && !/one damage roll/.test(s)) add('rrDmg', 1, a);
      if (/re-?roll (?:the )?rolls? to determine (?:a weapon'?s |the )?number of attacks/.test(s)) add('rrA', 1, a);
      if (!hit && /subtract 1 from (?:the |its |their )?hit roll/.test(s)) add('hit', -1, a);
      // "re-roll Hit, Wound and Damage rolls"
      const rrList = /re-?roll (?:the |its |their )?hit,? wound(?:,? and damage)? rolls|re-?roll (?:the |its |their )?hit, wound and damage rolls/.test(s);
      if (rrList) { add('rrHit', 6, a); add('rrWound', 6, a); if (/damage/.test(s)) add('rrDmg', 1, a); }
      // "re-roll one Hit roll and one Wound roll" (a single die each time the unit attacks)
      else if (/re-?roll one hit roll/.test(s)) { add('rrOneHit', 1, a); if (/one wound roll/.test(s) && !/one hit roll,? or one wound roll/.test(s)) add('rrOneWound', 1, a); }
      else if (/re-?roll one wound roll/.test(s)) add('rrOneWound', 1, a);
      if (/successful hit rolls?[^.]{0,60}(?:are|count as|scores?) (?:a )?critical hits?/.test(s)) add('critHit', 0, a);
      if (rrList || /re-?roll one (?:hit|wound) roll/.test(s)) {} else
      if (/re-?roll[^.]{0,40}hit (?:and wound )?rolls? of 1|re-?roll hit rolls of 1/.test(s)) add('rrHit', 1, a);
      else if (/re-?roll[^.]{0,30}\bhit (?:rolls?|and wound rolls)/.test(s) && !/re-?roll one hit roll/.test(s)) add('rrHit', 6, a);
      if (rrList || /re-?roll one wound roll/.test(s)) {} else
      if (/re-?roll[^.]{0,40}wound rolls? of 1|hit and wound rolls of 1|\balso (?:re-?roll )?(?:the )?wound rolls? of 1/.test(s)) add('rrWound', 1, a);
      else if (/re-?rolls? (?:the |a |its |their |that attack'?s? )?(?:melee |ranged )?(?:hit and )?wound rolls?|re-?roll the hit roll and the wound roll|re-?roll (?:the |their )?(?:melee |ranged )?hit and wound rolls/.test(s)) add('rrWound', 6, a);
      // "add 1 to the Attacks, Strength and Damage of ..." changes each characteristic in the list
      const got = {};
      const statRe = /add (\d) to (?:the |their |its |that attack'?s? |that weapon'?s? |the bearer'?s? )?((?:(?:attacks|strength|damage|armour penetration)(?: characteristics?)?(?:,? and |, | or )?)+)/g;
      while ((m = statRe.exec(s))) {
        const v = +m[1];
        if (/\battacks\b/.test(m[2]) && !got.A) { got.A = 1; add('A', v, a); }
        if (/strength/.test(m[2]) && !got.S) { got.S = 1; add('S', v, a); }
        if (/damage/.test(m[2]) && !got.D) { got.D = 1; add('D', v, a); }
        if (/armour penetration/.test(m[2]) && !got.AP) { got.AP = 1; add('AP', v, a); }
      }
      // "add 3 to the Strength and 1 to the Attacks"
      const more = /(?:,|and) (\d) to (?:the |their |its )?(attacks|strength|damage|armour penetration)/g;
      while ((m = more.exec(s))) {
        const k = { attacks: 'A', strength: 'S', damage: 'D', 'armour penetration': 'AP' }[m[2]];
        if (!got[k]) { got[k] = 1; add(k, +m[1], a); }
      }
      if ((m = /add (\d) to [^.;]*?\band to (?:the |its )?((?:attacks|strength|damage)(?:,? and (?:the )?(?:attacks|strength|damage))*)/.exec(s))) {
        const k2 = { attacks: 'A', strength: 'S', damage: 'D' };
        m[2].split(/,? and (?:the )?/).forEach((w2) => { const k = k2[w2.trim()]; if (k && !got[k]) { got[k] = 1; add(k, +m[1], a); } });
      }
      if (!hit && (m = /add (\d) to [^.;]*?\b(?:and )?the hit roll of (?:its|their) attacks/.exec(s))) add('hit', +m[1], a);
      // "+1 melee Attacks", "+2 ranged Attacks", "+1 melee WS", "+1 ranged BS" (short option texts)
      if ((m = /\+(\d) (melee|ranged) (attacks|strength|damage|ws|bs)\b/.exec(s))) {
        const k = { attacks: 'A', strength: 'S', damage: 'D', ws: 'WS', bs: 'BS' }[m[3]];
        if (!got[k]) { got[k] = 1; add(k, +m[1], Object.assign({}, a, { phase: m[2] })); }
      }
      if (!got.S && (m = /\+(\d) strength|strength (?:characteristic )?(?:is )?(?:increased|improved) by (\d)/.exec(s))) add('S', +(m[1] || m[2]), a);
      if (!got.A && (m = /\+(\d) attacks?\b|attacks (?:characteristic )?(?:is )?(?:increased|improved) by (\d)/.exec(s))) add('A', +(m[1] || m[2]), a);
      if (!got.D && (m = /\+(\d) damage/.exec(s))) add('D', +m[1], a);
      if (!got.AP && (m = /improve[^.]{0,25}armour penetration[^.]{0,90}by (\d)|\+(\d) ap\b/.exec(s))) add('AP', +(m[1] || m[2]), a);
      if ((m = /critical hits? on (?:a |an )?(?:unmodified )?(?:hit rolls? of )?(\d)\+|hit rolls? of (\d)\+ (?:scores?|is|are) (?:a )?critical hits?|(\d)\+ (?:scores?|is) a critical hit/.exec(s))) add('critHit', +(m[1] || m[2] || m[3]), a);
      // "triple its Staff of Tomorrow's Attacks and Strength"
      if ((m = /\b(double|triple)[^.;]*?\b(attacks|strength|damage)(?:,? and (?:the )?(attacks|strength|damage))?/.exec(s))) {
        const f = m[1] === 'double' ? 2 : 3;
        [m[2], m[3]].filter(Boolean).forEach((st2) => add('mul', f, Object.assign({}, a, { stat: { attacks: 'A', strength: 'S', damage: 'D' }[st2] })));
      }
      // "its wound rolls score Critical Wounds": every wound roll counts as a Critical Wound
      if (/(?<!\d\+? )(?:its |their |the )?wound rolls? (?:score|scores|are|count as) critical wounds?/.test(s) && !/of \d\+? (?:score|scores)/.test(s)) add('critWound', 1, a);
      if (/(?<!\d\+? )(?:its |their |the )?hit rolls? (?:score|scores|are|count as) critical hits?/.test(s) && !/of \d\+? (?:score|scores)/.test(s)) add('critHit', 1, a);
      if ((m = /critical wounds? on (?:a |an )?(?:unmodified )?(?:wound rolls? of )?(\d)\+|wound rolls? of (\d)\+ (?:scores?|is|are) (?:a )?critical wounds?/.exec(s))) add('critWound', +(m[1] || m[2]), a);
      if ((m = /add (\d) to (?:the |their |its )?(?:advance and )?charge rolls?/.exec(s))) add('charge', +m[1], Object.assign({}, a, { cond: {} }));
      if (/re-?roll (?:the |their |its )?charge roll/.test(s)) add('rrCharge', 1, Object.assign({}, a, { cond: {} }));
      // abilities with common words (Heavy, Lance) only count when written as [HEAVY]
      const kwRe = /\[?(lethal hits|sustained hits (?:\d|d3)|devastating wounds|ignores cover|anti-[a-z]+ \d\+)\]?|\[(lance|twin-linked|heavy|precision|rapid fire \d|pistol)\]/g;
      // "[SUSTAINED HITS 1] or [LETHAL HITS] (your choice)": only the first one counts
      const choice = /your choice|choice of|\],? or \[|pick one of/.test(s);
      if (!/if (?:it|the weapon|that weapon) (?:already )?has/.test(s)) while ((m = kwRe.exec(s))) { add('kw', m[1] || m[2], a); if (choice) break; }
      if (/(?:scores?|score) one extra hit (?:on|for each|with each) (?:a )?critical hit/.test(s)) add('kw', 'sustained hits 1', a);
    }); });
    // mortal wounds when the unit ends a Charge move (Crushing Impact, Hammer of Wrath...)
    // "roll six D6" -> "roll 6 D6"
    const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
    const tl = text.toLowerCase().replace(/\broll (one|two|three|four|five|six|seven|eight|nine|ten|twelve) d6/g, (x, w) => 'roll ' + WORDS[w] + ' d6');
    if (/charge move/.test(tl) && /mortal wound/.test(tl) && !/enemy units? that ends?|each enemy unit that ends/.test(tl)) {
      let need = null, per = '1', dice = null;
      let m = /each (\d)\+ inflicts? 1 mortal wound/.exec(tl);
      if (m) need = +m[1];
      else if ((m = /on a (\d)\+[^.]*?(\d*d\d(?:\+\d)?|\d+) mortal wounds?/.exec(tl))) { need = +m[1]; per = m[2]; }
      if (/roll as many d6 as (?:that model'?s |its |the model'?s )?toughness/.test(tl)) dice = 'T';
      else if (/roll (?:one )?d6 (?:per|for each) model/.test(tl)) dice = 'models';
      else if ((m = /roll (\d+) ?d6/.exec(tl))) dice = +m[1];
      else if (/roll (?:one|a) d6/.test(tl)) dice = 1;
      const cap = /(?:max|at most) (\d+)/.exec(tl);
      if (need && dice) effs.push({ t: 'chargeMW', v: need, per, dice, cap: cap ? +cap[1] : 0, self: /each 1 inflicts 1 mortal wound on your unit/.test(tl), phase: null, cond: {}, subj: { any: [], not: [] }, tgt: { any: [], not: [] }, def: false });
    }
    // mortal wounds rolled when the unit shoots or fights (not when something is destroyed, not on your own unit)
    else if (/mortal wound/.test(tl) && !/(?:is|was|just) destroyed|when [^.]*destroyed|suffers? [^.]*mortal wounds? (?:and|,)? ?(?:it|the unit)? is no longer|that ends|objective marker|per mortal wound|feel no pain|your unit suffers|on your unit|attacking unit|(?:is|test) failed,? it suffers|if (?:that|the test|it) is failed|for each model destroyed|command phase|destroys an?\b/.test(tl)) {
      const when = /shooting phase|selected to shoot|has shot|\bshoots?\b/.test(tl) ? 'shooting' : /fight phase|selected to fight|has fought|\bfights?\b/.test(tl) ? 'fight' : null;
      let need = null, per = '1', dice = null;
      let m = /each (\d)\+ inflicts? 1 mortal wound/.exec(tl);
      if (m) need = +m[1];
      else if ((m = /on a (\d)\+[^.]*?(\d*d\d(?:\+\d)?|\d+) mortal wounds?/.exec(tl))) { need = +m[1]; per = m[2]; }
      else if (!/\broll\b/.test(tl) && (m = /suffers? (\d*d\d(?:\+\d)?|\d+) mortal wounds?/.exec(tl))) { need = 1; per = m[1]; dice = 1; }
      if (/roll (?:one )?d6 (?:per|for each) model/.test(tl)) dice = 'models';
      else if ((m = /roll (\d+) ?d6/.exec(tl))) dice = +m[1];
      else if (/roll (?:one|a) d6/.test(tl)) dice = 1;
      const cap = /(?:max|at most) (\d+)/.exec(tl);
      if (when && need && dice) effs.push({ t: 'mw', when, v: need, per, dice, cap: cap ? +cap[1] : 0, phase: null, cond: {}, subj: { any: [], not: [] }, tgt: { any: [], not: [] }, def: false });
    }
    return { effs, situational, aura };
  }

  // rules that offer a choice (Martial Ka'tah stances, Doctrines, "[LETHAL HITS] or [SUSTAINED HITS 1]"): the options and their own text
  const CHOICE = /one ka'?tah|can use one\b|pick one|choose one|select one|one of the following|\bdoctrine\b|your choice|choice of|\],? or \[|pick up to|pick the [A-Z][\w'’-]+ or [A-Z][\w'’-]+|activate up to|up to (?:one|two|three) of|^pick [A-Z]{3,}|switch it to|pick one [a-z ]+ (?:not yet used|or roll)/i;
  // how many options can be used at once ("activate up to two Blessings")
  const pickMaxOf = (text) => { const m = /(?:activate|pick|choose|select|use) up to (one|two|three|\d)/i.exec(text || ''); return m ? ({ one: 1, two: 2, three: 3 }[m[1].toLowerCase()] || +m[1] || 1) : 1; };
  function optionsOf(text) {
    if (!text || !CHOICE.test(text)) return [];
    const out = [];
    let m;
    // "Salvus: when it shoots, ..." items
    const re = /(?:^|[.;]\s+)([A-Z][A-Za-z'’ -]{2,40}?(?: \([a-z ]+\))?):\s+/g;
    const heads = [];
    while ((m = re.exec(text))) { const nm = m[1].trim(); if (!/^(target|aura|note|applies to|deeds|qualities)$/i.test(nm)) heads.push({ name: nm, start: m.index, from: re.lastIndex }); }
    heads.forEach((h, i) => out.push({ name: h.name, text: text.slice(h.from, i + 1 < heads.length ? heads[i + 1].start : text.length).replace(/^[.;\s]+|[.;\s]+$/g, '') }));
    // "while the Devastator Doctrine is active, ..."
    const rd = /while the (\w+) doctrine is active,? ([^.;]+)/gi;
    while ((m = rd.exec(text))) out.push({ name: m[1] + ' Doctrine', text: m[2] });
    // "Path of the Penitent (add 3" ...); Absolution in Battle (units that charged ...)"
    if (out.length < 2) {
      out.length = 0;
      const rp = /([A-Z][A-Za-z'’ -]{3,40}?) \(([^()]{4,})\)/g;
      while ((m = rp.exec(text))) {
        const nm = m[1].trim().replace(/^(?:pick|or|and|to|back to)\s+/i, '');
        if (/\bunits?$|^(?:Incursion|Strike Force|Onslaught)$/i.test(nm) || /^including\b/i.test(m[2])) continue;
        out.push({ name: nm, text: m[2] });
      }
    }
    // "[IGNORES COVER], [LETHAL HITS] or [SUSTAINED HITS 1]": one option per ability, the sentence kept around it
    if (out.length < 2) {
      const lm = /((?:\[[A-Z0-9 +'-]+\],?\s*)+(?:or|and)\s+\[[A-Z0-9 +'-]+\])/.exec(text);
      if (lm && /or/.test(lm[1])) {
        const sentence = (text.split(/(?<=[.;])\s+/).find((x) => x.includes(lm[1])) || text);
        (lm[1].match(/\[[^\]]+\]/g) || []).forEach((k) => out.push({ name: title(k.slice(1, -1).toLowerCase()), text: sentence.replace(lm[1], k) }));
      }
    }
    // "While an enemy unit is Afflicted ... it suffers the chosen Plague's effect": "its" is the enemy unit, so each
    // option is put the other way round (what that does for this army), and what does not touch a fight is left out
    if (/enemy unit[^.]*\b(?:is|are) afflicted|while an enemy unit is afflicted/i.test(text)) {
      out.forEach((o) => {
        const t = o.text.toLowerCase(); const parts = [];
        if (/targets of its ranged attacks have the benefit of cover/.test(t)) parts.push('This unit has the Benefit of Cover against ranged attacks.');
        if (/its melee attacks subtract 1 from the hit roll/.test(t)) parts.push('Each time an enemy unit within Engagement Range makes a melee attack, subtract 1 from the Hit roll.');
        if (/worsen the save (?:characteristic )?of its models by 1/.test(t)) parts.push('Each time this unit makes an attack, improve the Armour Penetration characteristic of that attack by 1.');
        o.text = parts.join(' ');
      });
    }
    return out.length >= 2 ? out : [];
  }

  // what a parsed effect looks like on the page
  const NAMES = { hit: 'Hit', wound: 'Wound', S: 'S', A: 'A', D: 'D', AP: 'AP' };
  function effLabel(e) {
    let t;
    if (NAMES[e.t] && ['hit', 'wound'].includes(e.t)) t = (e.v > 0 ? '+' : '') + e.v + ' to ' + NAMES[e.t];
    else if (['S', 'A', 'D', 'AP'].includes(e.t)) t = '+' + e.v + ' ' + e.t;
    else if (e.t === 'rrHit') t = e.v === 1 ? 'Re-roll Hit 1s' : 'Re-roll Hits';
    else if (e.t === 'rrWound') t = e.v === 1 ? 'Re-roll Wound 1s' : 'Re-roll Wounds';
    else if (e.t === 'kw') t = title(e.v);
    else if (e.t === 'critHit') t = e.v === 0 ? 'Successful Hit rolls are Critical Hits' : e.v <= 1 ? 'Every Hit roll is a Critical Hit' : 'Critical Hit on ' + e.v + '+';
    else if (e.t === 'critWound') t = e.v <= 1 ? 'Every Wound roll is a Critical Wound' : 'Critical Wound on ' + e.v + '+';
    else if (e.t === 'mul') t = (e.v === 2 ? 'Double ' : 'Triple ') + e.stat;
    else if (e.t === 'charge') t = '+' + e.v + ' to Charge';
    else if (e.t === 'rrCharge') t = 'Re-roll Charge';
    else if (e.t === 'chargeMW') t = 'Mortal wounds after the charge (' + (e.dice === 'T' ? 'D6 per point of Toughness' : e.dice === 'models' ? 'D6 per model' : e.dice + 'D6') + ', ' + (e.v <= 1 ? 'automatic' : e.v + '+') + (e.per !== '1' ? ' → ' + String(e.per).toUpperCase() : '') + (e.cap ? ', max ' + e.cap : '') + (e.self ? ', each 1 hurts your unit' : '') + ')';
    else if (e.t === 'BS' || e.t === 'WS') t = 'Improve ' + e.t + ' by ' + e.v;
    else if (e.t === 'ignoreMods') t = 'Ignore modifiers to the Hit roll' + (e.v === 2 ? ' and Wound roll' : '');
    else if (e.t === 'rrDmg') t = 'Re-roll Damage';
    else if (e.t === 'rrA') t = 'Re-roll the number of Attacks';
    else if (e.t === 'sv') t = 'Save ' + e.v + '+';
    else if (e.t === 'mw') t = 'Mortal wounds when it ' + (e.when === 'shooting' ? 'shoots' : 'fights') + ' (' + (e.dice === 'models' ? 'D6 per model' : e.dice + 'D6') + ', ' + (e.v <= 1 ? 'automatic' : e.v + '+') + (e.per !== '1' ? ' → ' + String(e.per).toUpperCase() : '') + (e.cap ? ', max ' + e.cap : '') + ')';
    else if (e.t === 'heal') t = 'Heals ' + String(e.v).toUpperCase() + (e.v === '1' ? ' wound' : ' wounds');
    else if (e.t === 'revive') t = 'Returns ' + String(e.v).toUpperCase() + ' destroyed model' + (e.v === '1' ? '' : 's');
    else if (e.t === 'defHit') t = '-1 to be hit';
    else if (e.t === 'defWound') t = '-1 to be wounded' + (e.cond.sGtT ? ' (S > T)' : '');
    else if (e.t === 'dmgMinus') t = '-1 Damage taken';
    else if (e.t === 'halve') t = 'Halve Damage taken';
    else if (e.t === 'apWorse') t = '-1 AP against it';
    else if (e.t === 'fnp') t = 'Feel No Pain ' + e.v + '+';
    else if (e.t === 'fnpPsy') t = 'Feel No Pain ' + e.v + '+ vs psychic attacks';
    else if (e.t === 'fnpMW') t = 'Feel No Pain ' + e.v + '+ vs mortal wounds';
    else if (e.t === 'dmgOne') t = 'Damage taken is 1';
    else if (e.t === 'svD1') t = '+1 armour save vs Damage 1';
    else if (e.t === 'tUp') t = '+' + e.v + ' Toughness';
    else if (e.t === 'tMinus') t = '-' + e.v + ' Toughness (target)';
    else if (e.t === 'rrOneHit') t = 'Re-roll one Hit roll';
    else if (e.t === 'rrOneWound') t = 'Re-roll one Wound roll';
    else if (e.t === 'inv') t = e.v + '+ invulnerable';
    else if (e.t === 'stealth') t = 'Stealth';
    else if (e.t === 'cover') t = 'Benefit of Cover';
    else if (e.t === 'ff') t = 'Fights First';
    else t = e.t;
    const c = [];
    if (e.wkw) c.push('[' + e.wkw.toUpperCase() + '] weapons');
    if (e.phase) c.push(e.phase);
    if (e.cond.charged) c.push('after charging');
    if (e.cond.half) c.push('half range');
    if (e.cond.stationary) c.push('stationary');
    if (e.cond.closest) c.push('closest target');
    if (e.cond.belowStart) c.push('target below Starting Strength');
    if (e.cond.atStart) c.push('target at Starting Strength');
    if (e.cond.belowHalf) c.push('target below Half-strength');
    if (e.cond.shocked) c.push('Battle-shocked target');
    if (e.cond.enemyRange) c.push('enemy within ' + e.cond.enemyRange + '"');
    if (e.cond.within) c.push('target within ' + e.cond.within + '"');
    if (e.cond.ledBy) c.push('if a ' + e.cond.ledBy + ' leads it');
    // MONSTERS and MONSTER are the same keyword
    const uniqKw = (arr) => [...new Set(arr.map((k) => (arr.includes(k.replace(/S$/, '')) ? k.replace(/S$/, '') : k)))];
    if (e.tgt && e.tgt.any.length) c.push('vs ' + uniqKw(e.tgt.any).join('/'));
    if (e.tgt && e.tgt.not.length) c.push('not vs ' + uniqKw(e.tgt.not).join('/'));
    return t + (c.length ? ' (' + c.join(', ') + ')' : '');
  }
  // structured modifiers (shared with the list builder) as readable labels
  function modLabels(m) {
    const out = [];
    Object.keys(m.set || {}).forEach((k) => out.push(k + ' ' + m.set[k]));
    Object.keys(m.models || {}).forEach((k) => out.push('+' + m.models[k] + ' ' + k));
    Object.keys(m.ranged || {}).forEach((k) => out.push('Ranged ' + (k === 'BS' ? 'BS +' + m.ranged[k] : '+' + m.ranged[k] + ' ' + k)));
    Object.keys(m.melee || {}).forEach((k) => out.push('Melee ' + (k === 'WS' ? 'WS +' + m.melee[k] : '+' + m.melee[k] + ' ' + k)));
    [].concat(m.rangedKeyword || [], m.rangedKeywords || []).forEach((k) => out.push(title(k) + ' (ranged)'));
    [].concat(m.meleeKeyword || [], m.meleeKeywords || []).forEach((k) => out.push(title(k) + ' (melee)'));
    [].concat(m.addRule || []).forEach((k) => out.push(k));
    return out;
  }
  // effects that the structured data already covers are not counted twice
  function coveredBy(mods) {
    const c = new Set();
    mods.forEach(({ m }) => {
      ['ranged', 'melee'].forEach((t) => Object.keys(m[t] || {}).forEach((k) => c.add(k === 'BS' || k === 'WS' ? 'hit' : k)));
      if ([].concat(m.rangedKeyword || [], m.rangedKeywords || [], m.meleeKeyword || [], m.meleeKeywords || []).length) c.add('kw');
      if ([].concat(m.addRule || []).length || (m.set && m.set.InvSv)) { c.add('fnp'); c.add('fnpPsy'); c.add('fnpMW'); c.add('stealth'); c.add('inv'); c.add('cover'); }
    });
    return c;
  }

  // ----- carried wargear (item -> how many) of one member of the group -----
  // alive(model) gives how much of that kind of model is still standing (1 = all), for the fight back
  function carriedOf({ u, counts, lo }, alive) {
    lo = lo || { many: {}, single: {} };
    const p = u.profile;
    const per = {};
    // with p.lo the options already repeat items a model has twice (2x chainsword)
    if (!p.lo) (p.composition || []).forEach((line) => {
      const m = /equipped with:?(.*)/i.exec(line);
      if (m) m[1].split(/;|,(?![^()]*\))/).forEach((it) => { const mm = /^\s*(\d+)\s+(.+?)\.?\s*$/.exec(it); if (mm && +mm[1] > 1) per[gnorm(mm[2])] = +mm[1]; });
    });
    const total = Object.values(counts).reduce((a, b) => a + b, 0) || 1;
    const models = Object.keys(p.defaults || {});
    const nOf = (m) => (counts[m] !== undefined ? counts[m] : (models.length <= 1 ? total : 1));
    const carried = {};
    const by = {};   // the same per kind of model
    Object.defineProperty(carried, '__by', { value: by, enumerable: false });
    const give = (it, n, model) => {
      if (alive) n *= alive(model);
      if (n <= 0) return;
      const c = n * (per[gnorm(it)] || 1);
      carried[gnorm(it)] = (carried[gnorm(it)] || 0) + c;
      const mk2 = model || '';
      (by[mk2] = by[mk2] || {})[gnorm(it)] = (by[mk2][gnorm(it)] || 0) + c;
    };
    const slots = p.slots || [];
    if (!slots.length) models.forEach((m) => p.defaults[m].forEach((it) => give(it, nOf(m), m)));
    slots.forEach((sl, k) => {
      const defs = (p.defaults && p.defaults[sl.model]) || [];
      const defIdx = Math.max(0, sl.choices.findIndex((ch) => ch.every((x) => defs.some((d) => gnorm(d) === gnorm(x)))));
      const n = nOf(sl.model);
      if (sl.many && n > 1) {
        let rest = n;
        sl.choices.forEach((ch, i) => { if (i === defIdx) return; const c = Math.min(rest, lo.many[k + '#' + i] || 0); rest -= c; ch.forEach((it) => give(it, c, sl.model)); });
        sl.choices[defIdx].forEach((it) => give(it, rest, sl.model));
      } else {
        const i = lo.single[k] !== undefined ? lo.single[k] : defIdx;
        (sl.choices[i] || []).forEach((it) => give(it, n, sl.model));
      }
    });
    return carried;
  }
  function weaponsOf(group, alive) {
    const out = [];
    group.forEach((g) => {
      const carried = carriedOf(g, alive ? (model) => alive(g, model) : null);
      const p = g.u.profile;
      Object.keys(carried).forEach((base) => {
        [...p.ranged.map((w) => [w, 'ranged']), ...p.melee.map((w) => [w, 'melee'])].forEach(([w, type]) => {
          if (gnorm(w.name.split(' – ')[0]) !== base) return;
          out.push({ unit: g.u, g, w, type, n: carried[base], base: g.u.id + '|' + type + '|' + base });
        });
      });
    });
    return out;
  }

  // ----- melee weapons that really fight: each model attacks with ONE of its melee weapons (the best one here),
  //       plus any [EXTRA ATTACKS] weapons -----
  function meleeOf(side, group, alive, ctx, D, kws, use) {
    const out = {};
    group.forEach((g) => {
      const carried = carriedOf(g, alive ? (model) => alive(g, model) : null);
      const p = g.u.profile;
      const profilesOf = (base) => p.melee.filter((w) => gnorm(w.name.split(' – ')[0]) === base);
      const by = carried.__by || { '': carried };
      Object.keys(by).forEach((model) => {
        const items = Object.keys(by[model]).filter((base) => profilesOf(base).length);
        const mkX = (base, w, n) => ({ unit: g.u, g, w, type: 'melee', n, base: g.u.id + '|melee|' + base });
        const usable = items.filter((base) => use(mkX(base, profilesOf(base)[0], 1)));
        const extra = usable.filter((base) => profilesOf(base).some((w) => (w.kw || []).some((k) => /extra attacks/i.test(k))));
        let normal = usable.filter((base) => !extra.includes(base));
        if (normal.length > 1) {
          // pick the weapon that does the most damage to this target
          let bestB = normal[0], bestD = -1;
          normal.forEach((base) => profilesOf(base).forEach((w) => {
            const x = mkX(base, w, 100);   // compared on many attacks so rounding does not hide the difference
            const d0 = attack(x, buffWeapon(side, x, ctx, kws), D, ctx).damage / x.n;
            if (d0 > bestD) { bestD = d0; bestB = base; }
          }));
          normal = [bestB];
        }
        normal.concat(extra).forEach((base) => profilesOf(base).forEach((w) => {
          const key = g.u.id + '|melee|' + base + '|' + w.name;
          if (!out[key]) out[key] = mkX(base, w, 0);
          out[key].n += by[model][base];
        }));
      });
    });
    return Object.values(out).filter((x) => x.n > 1e-9);
  }

  // ----- the structured modifiers that apply to one member (same meaning as in the list builder) -----
  function modOk(m, g, group, detId) {
    const kws = kwsOf(g.u);
    const kwInst = (x) => kwsOf(x.u);
    const attached = group.slice(1);
    const hasAll = (x, ks) => ks.every((k) => kwInst(x).includes(k));
    if (m.detachment && ![].concat(detId || []).some((d) => bareId(d) === bareId(m.detachment))) return false;
    if (m.keywords && !m.keywords.every((k) => kws.includes(k))) return false;
    if (m.anyKeywords && !m.anyKeywords.some((gg) => gg.every((k) => kws.includes(k)))) return false;
    if (m.notKeywords && m.notKeywords.some((k) => kws.includes(k))) return false;
    if (m.leader && !attached.some((x) => bareId(x.u.id) === bareId(m.leader))) return false;
    if (m.withUnit && !group.some((x) => x !== g && bareId(x.u.id) === bareId(m.withUnit))) return false;
    if (m.ledBy && !attached.some((x) => hasAll(x, m.ledBy))) return false;
    if (m.gear && !carriedOf(g)[gnorm(m.gear)]) return false;
    let src = null;
    if (m.from) src = group.filter((x) => m.from.includes(bareId(x.u.id)));
    else if (m.enhancement) src = group.filter((x) => x.enh && bareId(x.enh) === bareId(m.enhancement));
    const others = (s) => group.filter((x) => !(s || []).includes(x));
    const withOk = (pool) => (!m.withKw || pool.some((x) => hasAll(x, m.withKw))) && (!m.withAny || pool.some((x) => m.withAny.some((gg) => hasAll(x, gg))));
    if (src) {
      if (m.when === 'leading') src = src.filter((x) => group.indexOf(x) > 0);
      if (m.when === 'attached') src = group.length > 1 ? src : [];
      if (!src.length) return false;
      if (m.target === 'self' && !src.includes(g)) return false;
      if (m.when === 'led' && !attached.some((x) => !src.includes(x) && (!m.withKw || hasAll(x, m.withKw)))) return false;
      if (m.when && m.when !== 'led' && !withOk(others(src))) return false;
    } else {
      if (m.when === 'led' && !attached.some((x) => hasAll(x, m.withKw || ['CHARACTER']))) return false;
      if ((m.when === 'leading' || m.when === 'attached') && group.length < 2) return false;
    }
    return true;
  }

  // ----- every rule a side has that changes the fight -----
  function rulesOf(side) {
    const group = side.group();
    if (!group.length) return [];
    const ck = JSON.stringify([side.unit.id, side.attached, side.enh, side.detachment(), side.loadouts, side.counts, side.attCounts, Object.keys(side.strats), side.ruleOpt]);
    if (side._rk === ck) return side._rules;
    side._rk = ck;
    side._rules = rulesOf2(side, group);
    return side._rules;
  }
  function rulesOf2(side, group) {
    const fac = side.fac;
    const det = side.detachment();
    const out = [];
    // "for Aberrants, Biophagus and Purestrain Genestealers units": unit names written in lower case pick the units too
    const unitNames = new Map();
    ((fac && fac.data && fac.data.categories) || []).forEach((c) => (c.units || []).forEach((u) => { const k = gnorm(u.name).replace(/s$/, ''); if (k.length >= 4) unitNames.set(k, u.name.toUpperCase().replace(/[’‘]/g, "'")); }));
    const lowerUnits = (effs) => { let last = null; effs.forEach((e) => {
      if (!e.sent || e.subj.any.length) return;
      if (last && /\bsuch (?:a )?units?\b|\b(?:those|these) units\b/.test(e.sent)) { e.subj = { any: last.slice(), not: [] }; return; }
      const re = /(?:^|[;:,.]\s*|\b(?:for|by|of|friendly|add 1 to [a-z ]+ for)\s+)((?:[a-z][a-z' -]*?(?:,\s*(?:and\s+|or\s+)?|\s+and\s+|\s+or\s+))*[a-z][a-z' -]*?)\s+(?:units?|models?)\b/g;
      let m;
      while ((m = re.exec(e.sent))) {
        const parts = m[1].split(/,\s*(?:and\s+|or\s+)?|\s+and\s+|\s+or\s+/).map((x) => gnorm(x.replace(/^(?:friendly|for|by|of|the|all|your)\s+/g, '')).replace(/s$/, ''));
        if (parts.length && parts.every((x) => unitNames.has(x))) { e.subj = { any: parts.map((x) => unitNames.get(x)), not: [] }; last = e.subj.any; return; }
      }
    }); };
    const push = (r) => {
      const p = parseRule(r.name, r.text);
      r.effs = p.effs; r.situational = p.situational; r.aura = p.aura; r.mods = [];
      lowerUnits(r.effs);
      // a rule with options counts only the option the player picks
      const opts = optionsOf(r.text).map((o) => ({ name: o.name, effs: parseRule(r.name, o.text).effs })).filter((o) => o.effs.length);
      if (opts.length) {
        r.options = opts;
        r.pickMax = Math.min(pickMaxOf(r.text), opts.length);
        const pickName = side.ruleOpt[r.key] !== undefined ? side.ruleOpt[r.key] : (r.strat ? opts[0].name : '');
        const names = String(pickName || '').split('|').filter(Boolean).slice(0, r.pickMax);
        const chosen = names.map((nm) => opts.find((o) => o.name === nm)).filter(Boolean);
        r.picked = chosen.map((o) => o.name).join('|');
        r.effs = chosen.flatMap((o) => o.effs);
        r.situational = false;
      }
      out.push(r);
    };
    Object.keys(fac.rules.army || {}).forEach((n) => push({ key: 'army|' + n, name: n, src: 'Army rule', text: fac.rules.army[n], owner: null }));
    // every chosen detachment brings its rules
    det.forEach((d) => {
      const detRules = fac.rules.detachments[d] || fac.rules.detachments[Object.keys(fac.rules.detachments).find((k) => bareId(k) === bareId(d))] || {};
      const dn = ((fac.data.detachments || []).find((x) => x.id === d) || {}).name || '';
      Object.keys(detRules).forEach((n) => push({ key: 'det|' + d + '|' + n, name: n, src: 'Detachment rule' + (det.length > 1 && dn ? ' · ' + dn : ''), text: detRules[n], owner: null }));
    });
    group.forEach((g) => {
      const p = g.u.profile;
      const carried = carriedOf(g);
      (p.datasheet || []).forEach((a) => {
        if (/^(leader|support)$/i.test(a)) return;
        push({ key: g.u.id + '|' + a, name: a, src: g.u.name, text: ruleOf(fac, g.u, a), owner: g });
      });
      (p.wargearAb || []).forEach((a) => {
        if (!Object.keys(carried).some((it) => gnorm(a).includes(it) || it.includes(gnorm(a)))) return;
        push({ key: g.u.id + '|' + a, name: a, src: g.u.name + ' (wargear)', text: ruleOf(fac, g.u, a), owner: g });
      });
      (p.core || []).forEach((c) => {
        if (/feel no pain|stealth|fights first/i.test(c)) push({ key: g.u.id + '|core|' + c, name: c, src: g.u.name + ' (core)', text: 'This unit has ' + c + '.', owner: g, core: true });
      });
      if (g.enh) {
        const e = (fac.data.enhancements || []).find((x) => x.id === g.enh);
        if (e) push({ key: g.u.id + '|enh', name: e.name, src: 'Enhancement · ' + g.u.name, text: pickName(fac.rules.abilities, e.name) || '', owner: g, enh: true });
      }
    });
    // stratagems the player ticked: a Shooting-only one changes ranged attacks, a Fight-only one melee attacks
    Object.values(side.strats || {}).forEach((x) => {
      const r = { key: 'strat|' + x.id, name: x.name, src: 'Stratagem · ' + (x.cp || 0) + 'CP', text: x.text, owner: null, strat: true };
      push(r);
      if (r.options) { r.situational = false; }
      const sh = x.phases.includes('shooting'), fi = x.phases.includes('fight');
      r.effs.forEach((e) => { if (!e.phase && sh !== fi) e.phase = sh ? 'ranged' : 'melee'; });
      r.situational = false;
    });
    // structured modifiers join the rule with the same name, or make their own entry
    (fac.rules.modifiers || []).forEach((m) => {
      if (m.addKeywords && !m.addRule && !m.set && !m.models && !m.ranged && !m.melee && !m.rangedKeywords && !m.meleeKeywords && !m.rangedKeyword && !m.meleeKeyword) return;
      const members = group.filter((g) => modOk(m, g, group, det));
      if (!members.length) return;
      let r = out.find((x) => gnorm(x.name) === gnorm(m.rule) && (!m.enhancement || x.enh)) || null;
      if (!r) {
        const owner = m.from ? group.find((g) => m.from.includes(bareId(g.u.id))) : null;
        r = { key: 'mod|' + m.rule, name: m.rule, src: m.detachment ? 'Detachment rule' : m.gear ? 'Wargear' : owner ? owner.u.name : 'Rule', text: owner ? ruleOf(fac, owner.u, m.rule) : (pickName(fac.rules.abilities, m.rule) || ''), owner, effs: [], mods: [] };
        out.push(r);
      }
      r.mods.push({ m, members: members.map((g) => g.u.id) });
    });
    out.forEach((r) => {
      if (r.mods.length) { const c = coveredBy(r.mods); r.effs = r.effs.filter((e) => !c.has(e.t)); }
      r.once = /once per battle(?! round)/i.test(r.text || '');
    });
    return out.filter((r) => r.effs.length || r.mods.length || (r.options && r.options.length));
  }
  function ruleOn(side, r) {
    if (r.options && !r.picked) return false;
    if (r.strat) return side.ruleState[r.key] !== false;
    // unit abilities used once per battle are switched in the Once per battle card; other once-per-battle rules here
    if (r.once && side.oneShots[r.key] !== undefined) return !!side.oneShots[r.key];
    if (r.once && side.ruleState[r.key] === undefined) return false;
    if (side.ruleState[r.key] !== undefined) return side.ruleState[r.key];
    return !r.situational;
  }

  // does an effect reach this member of the group?
  function effReaches(r, e, g, group, text) {
    const kws = kwsOf(g.u);
    const oi = r.owner ? group.findIndex((x) => x.u.id === r.owner.u.id) : -1;
    if (e.cond.leading && !(r.owner ? oi > 0 : group.length > 1)) return false;
    if (e.cond.ledBy && !group.slice(1).some((x) => phraseFits(e.cond.ledBy, kwsOf(x.u)))) return false;
    if (e.cond.leads && !group.some((x) => (!r.owner || x.u.id !== r.owner.u.id) && phraseFits(e.cond.leads, kwsOf(x.u).concat(kwsOf(x.u).map((k) => k + 'S'))))) return false;
    if (r.owner) {
      // "the bearer" / "this model" is only that model; "that unit", "the bearer's unit", auras and friendly units reach the whole group
      const wide = r.aura || /leading|bearer'?s unit|models in (?:that|his|her|its|the bearer'?s) unit|this model'?s unit|that unit\b|friendly/i.test(text || '');
      if (!wide && g.u.id !== r.owner.u.id) return false;
    }
    return kwFilterOk(e.subj, kws.concat(kws.map((k) => k + 'S')));
  }
  // are an effect's conditions met in this situation?
  function condOk(e, ctx, w, oppKws) {
    const c = e.cond || {};
    if (e.phase && ctx.phase && e.phase !== ctx.phase) return false;
    if (c.charged && !ctx.charged) return false;
    if (c.half && (ctx.phase !== 'ranged' || !w || !(ctx.range <= parseFloat(w.range) / 2))) return false;
    if (c.stationary && !ctx.stationary) return false;
    if (c.closest && !ctx.closest) return false;
    if (c.belowStart && !ctx.belowStart && !ctx.belowHalf) return false;
    if (c.atStart && (ctx.belowStart || ctx.belowHalf)) return false;
    if (c.belowHalf && !ctx.belowHalf) return false;
    if (c.shocked && !ctx.shocked) return false;
    if (c.enemyRange && ctx.phase === 'ranged' && ctx.range > c.enemyRange) return false;
    if (c.within && ctx.phase === 'ranged' && ctx.range > c.within) return false;
    if (oppKws && e.tgt && !kwFilterOk(e.tgt, oppKws.concat(oppKws.map((k) => k + 'S')))) return false;
    return true;
  }

  // the weapon as it is after every rule, plus the roll modifiers
  // a lone common noun at the end of a longer weapon name ("Power weapon", "Bolt pistol") does not name that weapon
  const GENERIC_W = /^(?:weapon|blade|sword|pistol|rifle|cannon|launcher|gauntlet|hammer|staff|spear|glaive|claw|talon|flamer|carbine|bolter|missile|gun|axe|maul|lance|whip|scythe|fist|shield|grenade|array|projector|knife|stave)$/;
  function buffWeapon(side, x, ctx, oppKws) {
    const group = side.group();
    const w = Object.assign({}, x.w, { kw: (x.w.kw || []).slice() });
    const marks = {};
    const mark = (k, n) => { (marks[k] = marks[k] || []).includes(n) || marks[k].push(n); };
    const roll = { hit: 0, wound: 0, rrHit: 0, rrWound: 0, critHit: 6, critWound: 6, ignHit: false, ignWound: false, rrDmg: false, rrA: false, rrOneHit: false, rrOneWound: false, tMinus: 0, from: [] };
    const addKw = (k, n) => {
      const b = k.replace(/ [\dD+]+$/i, '').toLowerCase();
      if (w.kw.some((y) => y.toLowerCase().startsWith(b))) return;
      w.kw.push(k.toLowerCase()); (w._added = w._added || []).push(k.toLowerCase()); mark('kw', n);
    };
    const imp = (stat, by, n) => {
      const v = String(w[stat]);
      if (stat === 'BS' || stat === 'WS') { const k = parseInt(v, 10); if (isNaN(k)) return; w[stat] = Math.max(2, k - by) + '+'; }
      else if (stat === 'AP') w.AP = String((parseInt(v, 10) || 0) - by);
      else if (stat === 'range') { const k = parseInt(v, 10); if (isNaN(k)) return; w.range = (k + by) + '"'; }
      else { const mm = /^(\d+)$/.exec(v); w[stat] = mm ? String(+mm[1] + by) : v + '+' + by; }
      mark(stat === 'range' ? 'range' : stat, n);
    };
    rulesOf(side).forEach((r) => {
      if (!ruleOn(side, r)) return;
      r.mods.forEach(({ m, members }) => {
        if (!members.includes(x.g.u.id)) return;
        const nm = (w.name || '').toLowerCase();
        if (m.weaponName && !nm.includes(m.weaponName)) return;
        if (m.weaponExclude && nm.includes(m.weaponExclude)) return;
        if (m.weaponKw && !(x.w.kw || []).some((y) => y.toLowerCase().startsWith(m.weaponKw))) return;
        const ch = x.type === 'ranged' ? m.ranged : m.melee;
        Object.keys(ch || {}).forEach((k) => { if (k === 'range' && x.type !== 'ranged') return; imp(k, ch[k], r.name); });
        [].concat(x.type === 'ranged' ? [m.rangedKeyword || [], m.rangedKeywords || []] : [m.meleeKeyword || [], m.meleeKeywords || []]).flat().forEach((k) => addKw(k, r.name));
      });
      r.effs.forEach((e) => {
        if (e.def || !effReaches(r, e, x.g, group, r.text) || !condOk(e, ctx, x.w, oppKws)) return;
        if (e.wkw && !(x.w.kw || []).some((k) => k.toLowerCase().startsWith(e.wkw))) return;
        // a rule that names one of the unit's weapons only changes that weapon
        if (r.owner && e.sent) {
          const names = [...new Set((r.owner.u.profile.ranged || []).concat(r.owner.u.profile.melee || []).map((ww) => gnorm(ww.name.split(' – ')[0])))];
          // "lightning claws" names "Twin lightning claws", "thunder hammers" names "Thunder Hammer"
          const sing = (t) => t.split(' ').map((wd) => wd.replace(/s$/, '')).join(' ');
          const sentS = sing(e.sent.replace(/[^a-z' -]/g, ' ').replace(/\s+/g, ' '));
          const names2 = (nm) => { const ws = sing(nm).split(' '); const out2 = []; for (let i = 0; i < ws.length; i++) { const tail = ws.slice(i).join(' '); if (tail.length >= 5 && !(i > 0 && (GENERIC_W.test(tail) || /^(?:melee|ranged) weapon$/.test(tail)))) out2.push(tail); } return out2; };
          // weapons named after "excluding" are left out rather than picked
          const exM = /\((?:excluding|except) ([^)]*)\)|(?:excluding|except|other than) ([a-z' ,-]+?)(?:\)|:|;|\.|$| have| has| get| gain)/.exec(e.sent);
          const exS = exM ? ' ' + sing((exM[1] || exM[2]).replace(/[^a-z' -]/g, ' ').replace(/\s+/g, ' ').trim()) + ' ' : '';
          const own = gnorm(x.w.name.split(' – ')[0]);
          if (exS && names2(own).some((t) => exS.includes(' ' + t + ' '))) return;
          const restS = exM ? sing(e.sent.replace(exM[0], ' ').replace(/[^a-z' -]/g, ' ').replace(/\s+/g, ' ')) : sentS;
          const named = names.filter((nm) => names2(nm).some((t) => (' ' + restS + ' ').includes(' ' + t + ' ')));
          if (named.length && !named.includes(own)) return;
        }
        if (e.t === 'mul') {
          const v = String(w[e.stat]);
          const dm = /^(\d*)D(\d+)(?:\+(\d+))?$/i.exec(v);
          if (dm) w[e.stat] = ((+(dm[1] || 1)) * e.v) + 'D' + dm[2] + (dm[3] ? '+' + (+dm[3] * e.v) : '');
          else if (/^\d+$/.test(v)) w[e.stat] = String(+v * e.v);
          mark(e.stat, r.name);
          return;
        }
        if (['S', 'A', 'D', 'AP'].includes(e.t)) imp(e.t, e.v, r.name);
        else if (e.t === 'kw') addKw(e.v, r.name);
        else if (e.t === 'hit' || e.t === 'wound') { roll[e.t] += e.v; roll.from.push(effLabel(e) + ' – ' + r.name); }
        else if (e.t === 'rrHit' || e.t === 'rrWound') { roll[e.t] = Math.max(roll[e.t], e.v); roll.from.push(effLabel(e) + ' – ' + r.name); }
        else if (e.t === 'critHit' || e.t === 'critWound') { roll[e.t] = Math.min(roll[e.t], e.v); roll.from.push(effLabel(e) + ' – ' + r.name); }
        else if ((e.t === 'BS' && x.type === 'ranged') || (e.t === 'WS' && x.type === 'melee')) imp(e.t, e.v, r.name);
        else if (e.t === 'ignoreMods') { roll.ignHit = true; if (e.v === 2) roll.ignWound = true; roll.from.push(effLabel(e) + ' – ' + r.name); }
        else if (e.t === 'rrDmg' || e.t === 'rrA' || e.t === 'rrOneHit' || e.t === 'rrOneWound') { roll[e.t] = true; roll.from.push(effLabel(e) + ' – ' + r.name); }
        else if (e.t === 'tMinus') { roll.tMinus = Math.max(roll.tMinus, e.v); roll.from.push(effLabel(e) + ' – ' + r.name); }
      });
    });
    return { w, marks, roll };
  }

  // the defending unit's characteristics and protections after its rules
  function buffModels(side, g) {
    const group = side.group();
    const models = (g.u.profile.models || []).map((m) => Object.assign({}, m));
    const marks = {};
    const mark = (k, n) => { (marks[k] = marks[k] || []).includes(n) || marks[k].push(n); };
    rulesOf(side).forEach((r) => {
      if (!ruleOn(side, r)) return;
      r.mods.forEach(({ m, members }) => {
        if (!members.includes(g.u.id)) return;
        models.forEach((o) => {
          Object.keys(m.set || {}).forEach((k) => {
            const better = k === 'InvSv' || k === 'Sv' ? (!o[k] || o[k] === '-' || parseInt(m.set[k], 10) < parseInt(o[k], 10)) : o[k] !== m.set[k];
            if (better) { o[k] = m.set[k]; mark(k, r.name); }
          });
          Object.keys(m.models || {}).forEach((k) => {
            const v = String(o[k]); const n = parseInt(v, 10);
            if (isNaN(n)) return;
            o[k] = ['Sv', 'Ld', 'InvSv'].includes(k) ? Math.max(2, n - m.models[k]) + '+' : (n + m.models[k]) + v.replace(/^\d+/, '');
            mark(k, r.name);
          });
        });
      });
    });
    return { models, marks };
  }
  function defenceOf(side, g, ctx, oppKws) {
    const group = side.group();
    const d = { defHit: 0, defWound: 0, defWoundSgtT: 0, dmgMinus: 0, halve: false, apWorse: 0, fnp: 7, fnpPsy: 7, fnpMW: 7, dmgOne: false, svD1: false, tUp: 0, inv: 7, sv: 7, stealth: false, cover: false, from: [] };
    rulesOf(side).forEach((r) => {
      if (!ruleOn(side, r)) return;
      r.mods.forEach(({ m, members }) => {
        if (!members.includes(g.u.id)) return;
        [].concat(m.addRule || []).forEach((a) => {
          const f = /feel no pain (\d)\+(\*)?/i.exec(a);
          // "Feel No Pain 4+ (Psychic attacks)" / "(mortal wounds)" only works against those
          const fk = /psychic/i.test(a) ? 'fnpPsy' : /mortal/i.test(a) ? 'fnpMW' : 'fnp';
          if (f && !f[2]) { d[fk] = Math.min(d[fk], +f[1]); d.from.push(a + ' – ' + r.name); }
          if (/^benefit of cover$/i.test(a)) { d.cover = true; d.from.push('Benefit of Cover – ' + r.name); }
          if (/^stealth$/i.test(a)) { d.stealth = true; d.from.push('Stealth – ' + r.name); }
        });
      });
      r.effs.forEach((e) => {
        if (!e.def) return;
        if (!e.cond.enemyRange && !effReaches(r, e, g, group, r.text)) return;
        if (!condOk(Object.assign({}, e, { tgt: null }), ctx, null, null)) return;
        const lab = effLabel(e) + ' – ' + r.name;
        if (e.t === 'defHit') d.defHit = 1;
        else if (e.t === 'defWound') { if (e.cond.sGtT) d.defWoundSgtT = 1; else d.defWound = 1; }
        else if (e.t === 'dmgMinus') d.dmgMinus = 1;
        else if (e.t === 'halve') d.halve = true;
        else if (e.t === 'apWorse') d.apWorse = 1;
        else if (e.t === 'fnp') d.fnp = Math.min(d.fnp, e.v);
        else if (e.t === 'fnpPsy') d.fnpPsy = Math.min(d.fnpPsy, e.v);
        else if (e.t === 'fnpMW') d.fnpMW = Math.min(d.fnpMW, e.v);
        else if (e.t === 'dmgOne') d.dmgOne = true;
        else if (e.t === 'svD1') d.svD1 = true;
        else if (e.t === 'tUp') d.tUp = Math.max(d.tUp, e.v);
        else if (e.t === 'inv') d.inv = Math.min(d.inv, e.v);
        else if (e.t === 'stealth') d.stealth = true;
        else if (e.t === 'cover') d.cover = true;
        else if (e.t === 'sv') d.sv = Math.min(d.sv, e.v);
        else return;
        d.from.push(lab);
      });
    });
    return d;
  }

  // ----- one side: faction, detachment, unit, models, attached characters, once-per-battle abilities -----
  function makeSide(role) {
    const side = { role, fac: null, unit: null, counts: {}, attCounts: {}, strats: {}, carry: {}, ruleOpt: {}, weaponOff: {}, attached: [], enh: {}, oneShots: {}, loadouts: {}, oneShotWeapons: false, ruleState: {} };
    const box = mk('section', 'sim-side');
    box.innerHTML = '<div class="sim-side-head"><svg class="sim-flag" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3v18M5 4h11l-2 4 2 4H5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/></svg><h2>' +
      (role === 'att' ? 'Attacker' : 'Defender') + '</h2><button type="button" class="sim-swap" title="Switch attacker and defender"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h14l-4-4M20 16H6l4 4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>Switch sides</button></div>';
    box.querySelector('.sim-swap').addEventListener('click', () => document.dispatchEvent(new Event('sim-swap')));
    const unitCard = card(box, 'Unit', role);
    const facSel = row(unitCard, 'Faction', mk('select', 'sim-input'));
    facSel.innerHTML = '<option value="">Select Army</option>';
    index.groups.forEach((g) => {
      const og = mk('optgroup'); og.label = g.name;
      g.factions.forEach((f) => { const o = mk('option'); o.value = f.id; o.textContent = f.name; og.appendChild(o); });
      facSel.appendChild(og);
    });
    const detSel = row(unitCard, 'Detachment', mk('select', 'sim-input'));
    // the eye next to a detachment shows its rules
    const detEye = (getId) => {
      const eye = mk('button', 'sim-eyebtn sim-deteye', eyeSvg);
      eye.type = 'button';
      eye.setAttribute('aria-label', 'What this detachment does');
      eye.addEventListener('click', () => {
        const id = getId();
        if (!side.fac || !id) return;
        const d = (side.fac.data.detachments || []).find((x) => x.id === id) || {};
        const rs = side.fac.rules.detachments[id] || side.fac.rules.detachments[Object.keys(side.fac.rules.detachments).find((k) => bareId(k) === bareId(id))] || {};
        const list = Object.keys(rs).map((n) => ({ name: n, text: rs[n] }));
        openRulesWindow(d.name || 'Detachment', 'Detachment rule' + (d.points ? ' · ' + d.points + ' DP' : ''), list.length ? list : [{ name: d.name || '', text: 'No rules found for this detachment.' }]);
      });
      return eye;
    };
    const eye1 = detEye(() => detSel.value);
    detSel.parentNode.appendChild(eye1);
    const syncEye = () => { eye1.style.visibility = detSel.value ? 'visible' : 'hidden'; };
    syncEye();
    // more detachments: one row each, plus a button to add another
    side.extraDets = [];
    const extraBox = mk('div', 'sim-dets');
    unitCard.appendChild(extraBox);
    const renderDets = () => {
      extraBox.innerHTML = '';
      syncEye();
      if (!side.fac || !detSel.value) return;
      const all = side.fac.data.detachments || [];
      const dp = (id) => ((all.find((d) => d.id === id) || {}).points || 0);
      side.extraDets.forEach((id, i) => {
        const r = mk('div', 'sim-row', '<span class="sim-label">Detachment ' + (i + 2) + '</span>');
        const sel = mk('select', 'sim-input');
        all.filter((d) => d.id === id || (d.id !== detSel.value && !side.extraDets.includes(d.id))).forEach((d) => { const o = mk('option'); o.value = d.id; o.textContent = d.name + (d.points ? ' (' + d.points + ' DP)' : ''); sel.appendChild(o); });
        sel.value = id;
        sel.addEventListener('change', () => { side.extraDets[i] = sel.value; side.strats = {}; renderDets(); renderAttached(); changed(); });
        const x = mk('button', 'sim-mv', '✕');
        x.type = 'button';
        x.setAttribute('aria-label', 'Remove this detachment');
        x.addEventListener('click', () => { side.extraDets.splice(i, 1); side.strats = {}; renderDets(); renderAttached(); changed(); });
        r.append(sel, detEye(() => sel.value), x);
        extraBox.appendChild(r);
      });
      const left = all.filter((d) => d.id !== detSel.value && !side.extraDets.includes(d.id));
      const total = side.detachment().reduce((a2, id) => a2 + dp(id), 0);
      const r = mk('div', 'sim-row sim-adddet');
      if (left.length) {
        const add = mk('button', 'sim-addbtn', '+ Add detachment');
        add.type = 'button';
        add.addEventListener('click', () => { side.extraDets.push(left[0].id); side.strats = {}; renderDets(); renderAttached(); changed(); });
        r.appendChild(add);
      }
      if (total) r.appendChild(mk('span', 'sim-range', 'Detachment points used: ' + total));
      extraBox.appendChild(r);
    };
    const unitSel = row(unitCard, 'Unit', mk('select', 'sim-input'));
    const modelsBox = mk('div', 'sim-models');
    unitCard.appendChild(modelsBox);
    const profCard = card(box, 'Profiles', role);
    profCard.classList.add('sim-prof');
    // a ticked weapon attacks this target; untick weapons that shoot or fight another unit (split fire)
    profCard.addEventListener('change', (ev) => {
      const t = ev.target;
      if (!t.matches || !t.matches('.sim-wuse input')) return;
      if (t.checked) delete side.weaponOff[t.dataset.base]; else side.weaponOff[t.dataset.base] = true;
      document.dispatchEvent(new Event('sim-change'));
    });
    side.condCard = role === 'att' ? card(box, 'Situation', role) : null;
    const attCard = card(box, 'Attached units', role);
    attCard.classList.add('sim-scroll');
    const allocCard = card(box, 'Damage allocation', role);
    const engCard = card(box, 'Models in Engagement Range', role);
    const ruleCard = card(box, 'Rules in effect', role);
    const shotCard = card(box, 'Once per battle', role);
    const stratCard = card(box, 'Stratagems', role);
    side.box = box;

    const changed = () => { document.dispatchEvent(new Event('sim-change')); };
    async function setFaction() {
      side.fac = null; side.unit = null;
      const f = index.groups.flatMap((g) => g.factions).find((x) => x.id === facSel.value);
      if (f) { try { side.fac = await loadFaction(f); } catch (e) { side.fac = null; } }
      fillDetachments(); fillUnits(); pickUnit();
    }
    facSel.addEventListener('change', async () => { await setFaction(); changed(); });
    // everything this side has chosen, to hand over to the other side
    side.getState = () => JSON.parse(JSON.stringify({
      fac: facSel.value, det: detSel.value, extra: side.extraDets, unit: unitSel.value, counts: side.counts, attCounts: side.attCounts,
      attached: side.attached, enh: side.enh, loadouts: side.loadouts, oneShots: side.oneShots, oneShotWeapons: side.oneShotWeapons,
      ruleState: side.ruleState, allocOrder: side.allocOrder, engagedCnt: side.engagedCnt, carry: side.carry, strats: side.strats, ruleOpt: side.ruleOpt, weaponOff: side.weaponOff,
    }));
    side.setState = async (x) => {
      side._restoring = true;
      facSel.value = x.fac || '';
      await setFaction();
      detSel.value = x.det || '';
      side.extraDets = (x.extra || []).slice();
      unitSel.value = x.unit || '';
      pickUnit();
      if (side.unit) {
        Object.assign(side, { counts: x.counts || {}, attCounts: x.attCounts || {}, attached: x.attached || [], enh: x.enh || {}, loadouts: x.loadouts || {},
          oneShots: x.oneShots || {}, oneShotWeapons: !!x.oneShotWeapons, ruleState: x.ruleState || {}, allocOrder: x.allocOrder || [], engagedCnt: x.engagedCnt || {}, strats: x.keepStrats ? (x.strats || {}) : {}, carry: x.carry || {}, ruleOpt: x.ruleOpt || {}, weaponOff: x.weaponOff || {} });
      }
      renderDets(); renderModels(); renderAttached();
      side._restoring = false;
    };
    detSel.addEventListener('change', () => { side.ruleState = {}; side.strats = {}; side.extraDets = side.extraDets.filter((d) => d !== detSel.value); if (!detSel.value) side.extraDets = []; renderDets(); renderAttached(); changed(); });
    unitSel.addEventListener('change', () => { pickUnit(); changed(); });

    function fillDetachments() {
      detSel.innerHTML = '<option value="">No detachment</option>';
      (side.fac ? side.fac.data.detachments || [] : []).forEach((d) => { const o = mk('option'); o.value = d.id; o.textContent = d.name + (d.points ? ' (' + d.points + ' DP)' : ''); detSel.appendChild(o); });
      side.extraDets = [];
      renderDets();
    }
    function fillUnits() {
      unitSel.innerHTML = '<option value="">Select Unit</option>';
      if (!side.fac) return;
      const groups = {};
      side.fac.units.forEach((u) => { (groups[u.cat] = groups[u.cat] || []).push(u); });
      Object.keys(groups).forEach((c) => {
        const og = mk('optgroup'); og.label = c;
        groups[c].forEach((u) => { const o = mk('option'); o.value = u.id; o.textContent = u.name; og.appendChild(o); });
        unitSel.appendChild(og);
      });
    }
    function pickUnit() {
      side.unit = side.fac && side.fac.units.find((u) => u.id === unitSel.value) || null;
      if (S && !side._restoring) S.st.round = 1;   // a new unit starts a new fight
      side.counts = {}; side.attCounts = {}; side.attached = []; side.enh = {}; side.oneShots = {}; side.loadouts = {}; side.ruleState = {}; side.strats = {}; side.carry = {}; side.ruleOpt = {}; side.weaponOff = {};
      (side.unit && side.unit.profile.counts || []).forEach((c) => { side.counts[c.name] = c.max >= c.min ? c.min : c.max; });
      renderModels(); renderAttached();
    }
    function renderModels() {
      modelsBox.innerHTML = '';
      if (!side.unit) return;
      const counts = side.unit.profile.counts || [];
      if (!counts.length) { modelsBox.appendChild(mk('div', 'sim-row', '<span class="sim-label">Models</span><span class="sim-value">1</span>')); return; }
      counts.forEach((c) => {
        const r = mk('div', 'sim-row', '<span class="sim-label"></span><div class="sim-step"><button type="button" data-d="-1" aria-label="Fewer">−</button><input type="number" class="sim-num"><button type="button" data-d="1" aria-label="More">+</button></div><span class="sim-range"></span>');
        r.querySelector('.sim-label').textContent = c.name;
        r.querySelector('.sim-range').textContent = c.min === c.max ? 'starts with ' + c.min : c.min + '–' + c.max;
        const inp = r.querySelector('input');
        inp.min = 0; inp.max = c.max; inp.value = side.counts[c.name];
        // models can be lost during the game, so the count can go below the starting size (at least 1 model in total)
        const set = (v) => {
          v = Math.max(0, Math.min(c.max, Math.round(+v || 0)));
          const others = Object.keys(side.counts).filter((k) => k !== c.name).reduce((a, k) => a + side.counts[k], 0);
          if (v + others < 1) v = 1 - others;
          side.counts[c.name] = v; inp.value = v; renderShots(); changed(); };
        inp.addEventListener('change', () => set(inp.value));
        r.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => set(side.counts[c.name] + +b.dataset.d)));
        modelsBox.appendChild(r);
      });
    }
    const roleOf = (u) => ((u.profile.core || []).includes('Support') ? 'Support' : 'Leader');
    const kws = (u) => u.profile.keywords || [];
    const isChar = (u) => kws(u).includes('CHARACTER');
    function enhFor(u) {
      if (!side.fac || !side.detachment().length || !isChar(u) || kws(u).includes('EPIC HERO')) return [];   // Epic Heroes take no enhancements
      const all = kws(u).concat(u.profile.factionKeywords || []);
      return (side.fac.data.enhancements || []).filter((e) => side.detachment().includes(e.detachment) && !/\(Upgrade\)/i.test(e.name) &&
        (!e.keywords || e.keywords.every((k) => all.includes(k))));
    }
    function renderAttached() {
      attCard.querySelectorAll('.sim-row, .sim-note, .sim-enh').forEach((x) => x.remove());
      if (!side.unit) { attCard.appendChild(mk('p', 'sim-note', 'Select a unit first.')); renderShots(); return; }
      const u = side.unit;
      if (isChar(u) && enhFor(u).length) attCard.appendChild(enhList(u, u.name + ' (this unit)'));
      const joiners = side.fac.units.filter((x) => x.id !== u.id && (x.profile.leads || []).includes(u.id));
      const rets = side.fac.units.filter((x) => side.fac.rules.retinues[x.id]);
      if (!joiners.length) attCard.appendChild(mk('p', 'sim-note', 'No characters can join this unit.'));
      // selected ones (characters and retinues) go to the top so they stay in view
      const on = [], off = [];
      joiners.forEach((j) => {
        const r = mk('label', 'sim-row sim-check', '<input type="checkbox"><span class="sim-label"></span><span class="sim-tag"></span>');
        r.querySelector('.sim-label').textContent = j.name;
        r.querySelector('.sim-tag').textContent = roleOf(j);
        const cb = r.querySelector('input');
        cb.checked = side.attached.includes(j.id);
        cb.addEventListener('change', () => {
          if (cb.checked) {
            side.attached = side.attached.filter((id) => { const x = side.fac.units.find((y) => y.id === id); return !x || side.fac.rules.retinues[x.id] || roleOf(x) !== roleOf(j); });
            side.attached.push(j.id);
          } else { side.attached = side.attached.filter((id) => id !== j.id); delete side.enh[j.id]; }
          renderAttached(); changed();
        });
        if (cb.checked) { on.push(r); if (enhFor(j).length) on.push(enhList(j, 'Enhancement for ' + j.name)); } else off.push(r);
      });
      const leaders = side.attached.map((id) => side.fac.units.find((y) => y.id === id)).filter(Boolean);
      rets.forEach((rt) => {
        const ledBy = side.fac.rules.retinues[rt.id].ledBy || [];
        if (!leaders.some((l) => ledBy.every((k) => kws(l).includes(k)))) { side.attached = side.attached.filter((id) => id !== rt.id); return; }
        const r = mk('label', 'sim-row sim-check', '<input type="checkbox"><span class="sim-label"></span><span class="sim-tag">Retinue</span>');
        r.querySelector('.sim-label').textContent = rt.name;
        const cb = r.querySelector('input');
        cb.checked = side.attached.includes(rt.id);
        cb.addEventListener('change', () => { side.attached = side.attached.filter((id) => id !== rt.id); if (cb.checked) side.attached.push(rt.id); renderAttached(); changed(); });
        (cb.checked ? on : off).push(r);
      });
      on.concat(off).forEach((r) => attCard.appendChild(r));
      renderShots();
    }
    // enhancements as a list: pick one, the eye shows what it does
    function enhList(u, label) {
      const wrap = mk('div', 'sim-enh');
      wrap.appendChild(mk('div', 'sim-enh-head', esc(label)));
      const name = 'enh-' + role + '-' + u.id;
      const opts = [{ id: '', name: 'No enhancement' }].concat(enhFor(u));
      opts.forEach((e) => {
        const r = mk('label', 'sim-row sim-check sim-enh-row', '<input type="radio"><span class="sim-label"></span>');
        const inp = r.querySelector('input');
        inp.name = name;
        inp.checked = (side.enh[u.id] || '') === e.id;
        r.querySelector('.sim-label').textContent = e.name;
        if (e.id) {
          if (e.points) r.appendChild(mk('span', 'sim-pts', esc(e.points) + ' pts'));
          const eye = mk('button', 'sim-eyebtn', eyeSvg);
          eye.type = 'button';
          eye.setAttribute('aria-label', 'What ' + e.name + ' does');
          eye.addEventListener('click', (ev) => {
            ev.preventDefault(); ev.stopPropagation();
            openRulesWindow(e.name, 'Enhancement', [{ name: e.name, text: pickName(side.fac.rules.abilities, e.name) || '' }]);
          });
          r.appendChild(eye);
        }
        inp.addEventListener('change', () => { if (e.id) side.enh[u.id] = e.id; else delete side.enh[u.id]; changed(); });
        wrap.appendChild(r);
      });
      return wrap;
    }
    function renderShots() {
      shotCard.querySelectorAll('.sim-row, .sim-note').forEach((x) => x.remove());
      if (!side.unit) { shotCard.appendChild(mk('p', 'sim-note', 'Select a unit first.')); return; }
      shotCard.appendChild(mk('p', 'sim-note', 'Click what you want to use in this calculation.'));
      const carriedOneShot = weaponsOf(side.group()).filter((x) => (x.w.kw || []).includes('one shot'));
      if (carriedOneShot.length) {
        const r = mk('label', 'sim-row sim-check', '<input type="checkbox"><span class="sim-label"><strong>One-Shot weapons</strong> <small></small></span><span class="sim-tag"></span>');
        const names = [...new Set(carriedOneShot.map((x) => x.w.name.split(' – ')[0]))];
        r.querySelector('small').textContent = '(' + names.join(', ') + ')';
        const cb = r.querySelector('input');
        const tag = r.querySelector('.sim-tag');
        const sync = () => { tag.textContent = cb.checked ? 'Used' : 'Not used'; tag.classList.toggle('off', !cb.checked); };
        cb.checked = side.oneShotWeapons;
        sync();
        cb.addEventListener('change', () => { side.oneShotWeapons = cb.checked; sync(); changed(); });
        shotCard.appendChild(r);
      }
      const list = [];
      // wargear abilities only when that wargear is carried
      side.group().forEach((gm) => { const u = gm.u; const car = Object.keys(carriedOf(gm)); return (u.profile.datasheet || []).concat((u.profile.wargearAb || []).filter((a) => car.some((it) => gnorm(a).includes(it) || it.includes(gnorm(a))))).forEach((a) => {
        const t = ruleOf(side.fac, u, a);
        if (/once per battle(?! round)/i.test(t)) list.push({ key: u.id + '|' + a, u, a, t });
      }); });
      if (!list.length && !carriedOneShot.length) shotCard.appendChild(mk('p', 'sim-note', 'No once-per-battle abilities.'));
      list.forEach((x) => {
        if (side.oneShots[x.key] === undefined) side.oneShots[x.key] = false;
        const r = mk('label', 'sim-row sim-check', '<input type="checkbox"><span class="sim-label"><strong></strong> <small></small></span><span class="sim-tag"></span>');
        r.querySelector('strong').textContent = x.a;
        r.querySelector('small').textContent = '(' + x.u.name + ')';
        const eye = mk('button', 'sim-eyebtn', eyeSvg);
        eye.type = 'button';
        eye.setAttribute('aria-label', 'What ' + x.a + ' does');
        eye.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); openRulesWindow(x.a, x.u.name, [{ name: x.a, text: x.t }]); });
        r.appendChild(eye);
        const cb = r.querySelector('input');
        const tag = r.querySelector('.sim-tag');
        const sync = () => { tag.textContent = cb.checked ? 'Used' : 'Not used'; tag.classList.toggle('off', !cb.checked); };
        cb.checked = side.oneShots[x.key];
        sync();
        cb.addEventListener('change', () => { side.oneShots[x.key] = cb.checked; sync(); changed(); });
        shotCard.appendChild(r);
      });
    }
    // Rules in effect: every rule that changes the numbers, with a switch and an eye
    // Stratagems: the ones this unit can use, ticked ones are counted
    side.renderStrats = () => {
      stratCard.querySelectorAll('.sim-row, .sim-note').forEach((x) => x.remove());
      if (!side.unit) { stratCard.appendChild(mk('p', 'sim-note', 'Select a unit first.')); return; }
      const list = stratsFor(side);
      const used = list.filter((x) => side.strats[x.id]);
      stratCard.appendChild(mk('p', 'sim-note', (role === 'att' ? 'Stratagems this unit can use in your turn' : 'Stratagems this unit can use in your opponent\'s turn') +
        (side.detachment().length ? '' : ' (pick a detachment to see its stratagems)') + '. Tick the ones you use.' + (used.length ? ' Used: ' + used.reduce((a2, x) => a2 + (x.cp || 0), 0) + ' CP.' : '')));
      if (!list.length) { stratCard.appendChild(mk('p', 'sim-note', 'No stratagems for this unit.')); return; }
      list.sort((a2, b2) => (side.strats[b2.id] ? 1 : 0) - (side.strats[a2.id] ? 1 : 0) || (a2.core - b2.core));
      list.forEach((x) => {
        const p2 = parseRule(x.name, x.text);
        const el = mk('label', 'sim-row sim-check sim-rule', '<input type="checkbox"><span class="sim-label"><strong></strong> <span class="sim-cp"></span> <small></small><span class="sim-effs"></span></span>');
        el.querySelector('strong').textContent = x.name;
        el.querySelector('.sim-cp').textContent = (x.cp || 0) + 'CP';
        el.querySelector('small').textContent = '(' + (x.core ? 'Core · ' : '') + x.phases.map(title).join(', ') + ')';
        el.querySelector('.sim-effs').textContent = p2.effs.length ? [...new Set(p2.effs.map(effLabel))].join(' · ') : 'Does not change the numbers here';
        if (!p2.effs.length) el.querySelector('.sim-effs').classList.add('none');
        const cb = el.querySelector('input');
        cb.checked = !!side.strats[x.id];
        cb.addEventListener('change', () => { if (cb.checked) side.strats[x.id] = x; else delete side.strats[x.id]; changed(); });
        const eye = mk('button', 'sim-eyebtn', eyeSvg);
        eye.type = 'button';
        eye.setAttribute('aria-label', 'What ' + x.name + ' does');
        eye.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); openRulesWindow(x.name, 'Stratagem · ' + (x.cp || 0) + 'CP', [{ name: x.name, text: x.text }]); });
        el.appendChild(eye);
        stratCard.appendChild(el);
      });
    };
    side.renderRules = () => {
      ruleCard.querySelectorAll('.sim-row, .sim-note').forEach((x) => x.remove());
      if (!side.unit) { ruleCard.appendChild(mk('p', 'sim-note', 'Select a unit first.')); return; }
      const rs = rulesOf(side);
      if (!rs.length) { ruleCard.appendChild(mk('p', 'sim-note', 'No rules that change attacks or saves.')); return; }
      ruleCard.appendChild(mk('p', 'sim-note', 'These rules are counted in the profiles and the result. Untick one to leave it out; rules that need a special situation start unticked.'));
      rs.forEach((r) => {
        const on = ruleOn(side, r);
        const el = mk('label', 'sim-row sim-check sim-rule' + (on ? '' : ' off'), '<input type="checkbox"><span class="sim-label"><strong></strong> <small></small><span class="sim-effs"></span></span>');
        el.querySelector('strong').textContent = r.name;
        el.querySelector('small').textContent = '(' + r.src + ')';
        const labs = r.mods.flatMap(({ m }) => modLabels(m)).concat(r.effs.map(effLabel));
        el.querySelector('.sim-effs').textContent = [...new Set(labs)].join(' · ');
        const cb = el.querySelector('input');
        cb.checked = on;
        if (r.options) {
          // pick which option is used
          // one dropdown per option it can use at once (Blessings of Khorne: up to two)
          const picked = String(r.picked || '').split('|');
          const sels = [];
          for (let i = 0; i < (r.pickMax || 1); i++) {
            const sel = mk('select', 'sim-input small sim-opt');
            sel.innerHTML = '<option value="">' + (i ? 'No second choice' : 'Not used') + '</option>';
            r.options.forEach((o) => { const op = mk('option'); op.value = o.name; op.textContent = o.name + ' – ' + [...new Set(o.effs.map(effLabel))].join(', '); sel.appendChild(op); });
            sel.value = picked[i] || '';
            sel.addEventListener('click', (ev) => ev.preventDefault());
            sel.addEventListener('change', () => { side.ruleOpt[r.key] = [...new Set(sels.map((x) => x.value).filter(Boolean))].join('|'); changed(); });
            sels.push(sel);
            el.querySelector('.sim-label').appendChild(sel);
          }
          cb.style.visibility = 'hidden';
          if (!r.picked) el.querySelector('.sim-effs').textContent = 'Pick which one you use';
        }
        if (r.once && side.oneShots[r.key] !== undefined) { cb.disabled = true; el.querySelector('small').textContent = '(' + r.src + ' · switch it on under Once per battle)'; }
        else if (r.once) el.querySelector('small').textContent = '(' + r.src + ' · once per battle)';
        cb.addEventListener('change', () => { side.ruleState[r.key] = cb.checked; changed(); });
        if (r.text) {
          const eye = mk('button', 'sim-eyebtn', eyeSvg);
          eye.type = 'button';
          eye.setAttribute('aria-label', 'What ' + r.name + ' does');
          eye.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); openRulesWindow(r.name, r.src, [{ name: r.name, text: r.text }]); });
          el.appendChild(eye);
        }
        ruleCard.appendChild(el);
      });
    };
    // Profiles: the unit and everything attached, grouped like the list builder, with wargear choices and buffed stats
    function choiceLabel(ch) { return ch.length ? ch.map((x) => x.charAt(0).toUpperCase() + x.slice(1)).join(' + ') : 'Nothing'; }
    function loadoutOf(u) { return side.loadouts[u.id] || (side.loadouts[u.id] = { many: {}, single: {} }); }
    side.renderProfiles = () => {
      profCard.querySelectorAll('.sim-pgroup, .sim-note').forEach((x) => x.remove());
      const g = side.group();
      if (!g.length) { profCard.appendChild(mk('p', 'sim-note', 'Select a unit first.')); return; }
      const opp = S && (role === 'att' ? S.def : S.att);
      const oppKws = opp && opp.unit ? kwsOf(opp.unit) : null;
      const st = S ? S.st : {};
      const ctxR = Object.assign({}, st, { phase: 'ranged', range: st.range || 12, charged: false });
      const ctxM = Object.assign({}, st, { phase: 'melee', range: 0, charged: !!(st.charge && !st.engaged) });
      const wl = weaponsOf(g);
      g.forEach((mem, gi) => {
        const { u, counts } = mem;
        const sk = role + '|' + u.id;
        const box2 = mk('div', 'sim-pgroup' + (gi ? ' attached' : '') + (shut['p|' + sk] ? ' closed' : ''));
        const total = Object.values(counts).reduce((a, b) => a + b, 0) || 1;
        const head = mk('button', 'sim-pname', '<strong></strong> <span class="sim-x"></span>' + chevSvg);
        head.type = 'button';
        head.querySelector('strong').textContent = (total > 1 ? total + ' ' : '') + u.name;
        head.querySelector('.sim-x').textContent = gi ? '(attached)' : '';
        head.addEventListener('click', () => { const c = !box2.classList.contains('closed'); box2.classList.toggle('closed', c); if (c) shut['p|' + sk] = 1; else delete shut['p|' + sk]; saveShut(); });
        box2.appendChild(head);
        const inner = mk('div', 'sim-pbody');
        box2.appendChild(inner);
        const p = u.profile;
        const lo = loadoutOf(u);
        // an attached unit with several models (Cryptothralls) picks how many
        // attached units with several models (Cryptothralls): how many are still alive
        if (gi) (p.counts || []).filter((c) => c.max > 1).forEach((c) => {
          const r = mk('div', 'sim-row sim-gear', '<span class="sim-label"></span><div class="sim-step"><button type="button" data-d="-1" aria-label="Fewer">−</button><input type="number" class="sim-num"><button type="button" data-d="1" aria-label="More">+</button></div><span class="sim-range"></span>');
          r.querySelector('.sim-label').textContent = c.name;
          r.querySelector('.sim-range').textContent = c.min === c.max ? 'starts with ' + c.min : c.min + '–' + c.max;
          const inp = r.querySelector('input');
          inp.value = counts[c.name];
          const set = (v) => {
            v = Math.max(0, Math.min(c.max, Math.round(+v || 0)));
            const others = Object.keys(counts).filter((k) => k !== c.name).reduce((a2, k) => a2 + counts[k], 0);
            if (v + others < 1) v = 1 - others;
            (side.attCounts[u.id] = side.attCounts[u.id] || {})[c.name] = v; inp.value = v; renderShots(); changed();
          };
          inp.addEventListener('change', () => set(inp.value));
          r.querySelectorAll('button').forEach((b2) => b2.addEventListener('click', () => set(counts[c.name] + +b2.dataset.d)));
          inner.appendChild(r);
        });
        (p.slots || []).forEach((sl, k) => {
          if (sl.choices.length < 2) return;
          const defs = (p.defaults && p.defaults[sl.model]) || [];
          const defIdx = Math.max(0, sl.choices.findIndex((ch) => ch.every((x) => defs.some((d) => gnorm(d) === gnorm(x)))));
          const n = counts[sl.model] !== undefined ? counts[sl.model] : total;
          if (sl.many && n > 1) {
            sl.choices.forEach((ch, i) => {
              if (i === defIdx) return;
              const r = mk('div', 'sim-row sim-gear', '<span class="sim-label"></span><div class="sim-step"><button type="button" data-d="-1">−</button><input type="number" class="sim-num" min="0"><button type="button" data-d="1">+</button></div>');
              r.querySelector('.sim-label').textContent = sl.model + ': ' + choiceLabel(ch);
              const inp = r.querySelector('input');
              const key = k + '#' + i;
              const others = () => Object.keys(lo.many).filter((x) => x.startsWith(k + '#') && x !== key).reduce((a, x) => a + lo.many[x], 0);
              inp.value = lo.many[key] || 0;
              const set = (v) => { v = Math.max(0, Math.min(n - others(), Math.round(+v || 0))); lo.many[key] = v; inp.value = v; renderShots(); changed(); };
              inp.addEventListener('change', () => set(inp.value));
              r.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => set((lo.many[key] || 0) + +b.dataset.d)));
              inner.appendChild(r);
            });
          } else {
            const r = mk('div', 'sim-row sim-gear', '<span class="sim-label"></span>');
            r.querySelector('.sim-label').textContent = (sl.model || 'Wargear') + ' weapons';
            const sel = mk('select', 'sim-input small');
            sl.choices.forEach((ch, i) => { const o = mk('option'); o.value = i; o.textContent = choiceLabel(ch); sel.appendChild(o); });
            sel.value = lo.single[k] !== undefined ? lo.single[k] : defIdx;
            sel.addEventListener('change', () => { lo.single[k] = +sel.value; renderShots(); changed(); });
            r.appendChild(sel);
            inner.appendChild(r);
          }
        });
        const cell = (v, rules) => '<td' + (rules && rules.length ? ' class="sim-mod" title="' + esc('Changed by ' + rules.join(', ')) + '"' : '') + '>' + esc(v) + '</td>';
        const tbl = (hd, rows) => '<table class="sim-ptable"><thead><tr>' + hd.map((h) => '<th>' + h + '</th>').join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table>';
        const bm = buffModels(side, mem);
        inner.appendChild(mk('div', 'sim-pcard', '<div class="sim-ptitle">Unit</div>' + tbl(['M', 'T', 'Sv', 'W', 'LD', 'OC', 'InSv'],
          bm.models.map((x) => '<tr class="n"><td colspan="7">' + esc(x.name) + '</td></tr><tr>' +
            [['M', x.M], ['T', x.T], ['Sv', x.Sv], ['W', x.W], ['Ld', x.Ld], ['OC', x.OC], ['InvSv', x.InvSv || '-']].map(([k, v]) => cell(v, bm.marks[k])).join('') + '</tr>'))));
        // protections that are not characteristics
        const dR = defenceOf(side, mem, ctxR, oppKws);
        const dM = defenceOf(side, mem, ctxM, oppKws);
        const prot = [...new Set(dR.from.concat(dM.from))];
        ['ranged', 'melee'].forEach((type) => {
          const ws = wl.filter((x) => x.unit === u && x.type === type);
          if (!ws.length) return;
          const skk = type === 'ranged' ? 'BS' : 'WS';
          const ctx = type === 'ranged' ? ctxR : ctxM;
          const rolls = new Set();
          inner.appendChild(mk('div', 'sim-pcard', '<div class="sim-ptitle">' + (type === 'ranged' ? 'Ranged Weapons' : 'Melee Weapons') + '</div>' +
            tbl(['Range', 'A', skk, 'S', 'AP', 'D'], ws.map((x) => {
              const b = buffWeapon(side, x, ctx, oppKws);
              b.roll.from.forEach((f) => rolls.add(f));
              return '<tr class="n' + (side.weaponOff[x.base] ? ' sim-woff' : '') + '"><td colspan="6"><label class="sim-wuse" title="Untick if this weapon attacks another unit"><input type="checkbox" data-base="' + esc(x.base) + '"' + (side.weaponOff[x.base] ? '' : ' checked') + '></label>' + esc(x.w.name) + (x.n > 1 ? ' <span class="sim-x">(x' + x.n + ')</span>' : '') +
                (b.w.kw.length ? ' ' + b.w.kw.map((k) => '<span role="button" tabindex="0" class="sim-kw' + ((b.w._added || []).includes(k) ? ' added" title="' + esc('From ' + (b.marks.kw || []).join(', ')) : '') + '">' + esc(title(k)) + '</span>').join(' ') : '') + '</td></tr><tr>' +
                [['range', b.w.range], ['A', b.w.A], [skk, b.w[skk]], ['S', b.w.S], ['AP', b.w.AP], ['D', b.w.D]].map(([k, v]) => cell(v, b.marks[k])).join('') + '</tr>';
            })) + (rolls.size ? '<div class="sim-rolls">' + [...rolls].map((f) => '<span class="sim-chip">' + esc(f) + '</span>').join('') + '</div>' : '')));
        });
        if (prot.length) inner.appendChild(mk('div', 'sim-rolls sim-prot', '<span class="sim-rolls-t">Protection:</span>' + prot.map((f) => '<span class="sim-chip def">' + esc(f) + '</span>').join('')));
        // Abilities, Rules and Keywords like in the list builder; every name opens its rule
        inner.dataset.fac = side.fac.f.id;
        inner.dataset.unit = u.id;
        {
          const carried = new Set();
          Object.values(p.defaults || {}).forEach((d) => d.forEach((x) => carried.add(gnorm(x))));
          (p.slots || []).forEach((sl, k) => {
            if (sl.many) sl.choices.forEach((ch, i) => { if ((lo.many[k + '#' + i] || 0) > 0) ch.forEach((x) => carried.add(gnorm(x))); });
            else { const i = lo.single[k]; if (i !== undefined && sl.choices[i]) sl.choices[i].forEach((x) => carried.add(gnorm(x))); }
          });
          if (mem.enh) carried.add(gnorm(mem.enh.name || mem.enh));
          const wa = (p.wargearAb || []).filter((a2) => carried.has(gnorm(a2)) || [...carried].some((c2) => c2.startsWith(gnorm(a2) + ' (') || gnorm(a2).startsWith(c2 + ' (')));
          const abil = (p.datasheet || []).concat(wa);
          const role2 = (p.core || []).find((r) => /^(Leader|Support)$/.test(r));
          if (role2 && !abil.includes(role2)) abil.push(role2);
          if (abil.length) inner.appendChild(simRuleBar('Abilities', abil, side.fac, u.id));
          const rules = (p.faction || []).slice();
          side.detachment().forEach((d) => Object.keys((side.fac.rules.detachments || {})[d] || {}).forEach((r) => { if (!rules.some((x) => nn(x) === nn(r))) rules.push(r); }));
          (p.core || []).forEach((r) => { if (!rules.includes(r)) rules.push(r); });
          wl.filter((x) => x.unit === u).forEach((x) => (x.w.kw || []).forEach((k) => {
            const base = ruleBase(k);
            const label = base === 'Anti' ? 'Anti' : base.replace(/\b\w/g, (c2) => c2.toUpperCase()).replace('Twin-Linked', 'Twin-linked');
            if (!rules.some((r) => ruleBase(r).toLowerCase() === label.toLowerCase())) rules.push(label);
          }));
          if (rules.length) inner.appendChild(simRuleBar('Rules', rules, side.fac, u.id));
          const kwl = mk('div', 'kw-line', '<strong>Keywords:</strong> ');
          (p.keywords || []).concat((p.faction || []).length ? ['Faction: ' + side.fac.f.name] : []).forEach((k) => {
            const c2 = mk('span', 'kw-chip sim-kwc');
            c2.setAttribute('role', 'button'); c2.tabIndex = 0;
            c2.textContent = k.startsWith('Faction: ') ? k : k.toLowerCase().replace(/(^|[ -])(\w)/g, (m, a3, b3) => a3 + b3.toUpperCase());
            if (k.startsWith('Faction: ')) c2.dataset.term = side.fac.f.name;
            kwl.appendChild(c2);
          });
          inner.appendChild(kwl);
        }
        profCard.appendChild(box2);
      });
    };
    side.group = () => {
      if (!side.unit) return [];
      const out = [{ u: side.unit, counts: side.counts }];
      side.attached.forEach((id) => {
        const u = side.fac.units.find((y) => y.id === id);
        if (!u) return;
        const counts = {};
        const own = side.attCounts[u.id] || {};
        (u.profile.counts || []).forEach((c) => { counts[c.name] = own[c.name] !== undefined ? own[c.name] : c.min; });
        out.push({ u, counts });
      });
      out.forEach((x) => { x.lo = side.loadouts[x.u.id] || { many: {}, single: {} }; x.enh = side.enh[x.u.id] || null; });
      return out;
    };
    side.detachment = () => (detSel.value ? [detSel.value].concat(side.extraDets) : []);
    // the models of the unit and its attached units, in the order damage is allocated to them
    side.allocOrder = [];
    side.allocList = () => {
      const g = side.group();
      const items = [];
      g.forEach((mem, gi) => {
        const names = Object.keys(mem.counts);
        const list2 = names.length ? names.map((nm) => ({ model: nm, n: mem.counts[nm] })) : [{ model: ((mem.u.profile.models || [])[0] || {}).name || mem.u.name, n: 1 }];
        // the bodyguard models first by default (the kind the unit has most of when full)
        const maxOf = (nm) => ((mem.u.profile.counts || []).find((c) => c.name === nm) || {}).max || 0;
        if (gi === 0) list2.sort((a2, b2) => (maxOf(b2.model) - maxOf(a2.model)) || (b2.n - a2.n));
        list2.forEach((it) => items.push({ key: mem.u.id + '|' + it.model, g: mem, model: it.model, n: it.n,
          label: gi && list2.length === 1 ? mem.u.name : it.model + (gi ? ' (' + mem.u.name + ')' : '') }));
      });
      const pos = (k) => { const i = side.allocOrder.indexOf(k); return i < 0 ? 1e6 : i; };
      // CHARACTER models cannot be picked while bodyguard models are left (only [PRECISION] gets to them first)
      items.forEach((it) => { it.isChar = kwsOf(it.g.u).includes('CHARACTER'); });
      const guards = items.some((it) => !it.isChar);
      const chr = (it) => (guards && it.isChar ? 1 : 0);
      return items.map((it, i) => Object.assign(it, { _i: i })).sort((a2, b2) => (chr(a2) - chr(b2)) || (pos(a2.key) - pos(b2.key)) || (a2._i - b2._i));
    };
    // how many models of each kind are in Engagement Range and can fight
    side.engagedCnt = {};
    side.inRange = (g, model) => {
      const items = side.allocList().filter((it) => it.g.u.id === g.u.id);
      const it = items.find((x) => gnorm(x.model) === gnorm(model) || gnorm(x.model).replace(/s$/, '') === gnorm(model).replace(/s$/, '')) || (items.length === 1 ? items[0] : null);
      if (!it) return null;
      const k = side.engagedCnt[it.key];
      return { n: it.n, k: k === undefined ? it.n : Math.min(k, it.n) };
    };
    side.renderEng = () => {
      engCard.querySelectorAll('.sim-row, .sim-note').forEach((x) => x.remove());
      const items = side.unit ? side.allocList().filter((it) => it.n > 0) : [];
      if (!items.length) { engCard.appendChild(mk('p', 'sim-note', 'Select a unit first.')); return; }
      engCard.appendChild(mk('p', 'sim-note', 'How many models of each kind are in Engagement Range and fight. Losses are taken from the models that are not fighting first.'));
      items.forEach((it) => {
        const r = mk('div', 'sim-row sim-alloc', '<span class="sim-label"></span><div class="sim-step"><button type="button" data-d="-1" aria-label="Fewer">−</button><input type="number" class="sim-num" min="0"><button type="button" data-d="1" aria-label="More">+</button></div><span class="sim-range"></span>');
        r.querySelector('.sim-label').textContent = it.label;
        r.querySelector('.sim-range').textContent = 'of ' + it.n;
        const inp = r.querySelector('input');
        const cur = () => (side.engagedCnt[it.key] === undefined ? it.n : Math.min(side.engagedCnt[it.key], it.n));
        inp.value = cur();
        const set = (v) => { v = Math.max(0, Math.min(it.n, Math.round(+v || 0))); side.engagedCnt[it.key] = v; inp.value = v; changed(); };
        inp.addEventListener('change', () => set(inp.value));
        r.querySelectorAll('button').forEach((b2) => b2.addEventListener('click', () => set(cur() + +b2.dataset.d)));
        engCard.appendChild(r);
      });
    };
    side.renderAlloc = () => {
      allocCard.querySelectorAll('.sim-row, .sim-note').forEach((x) => x.remove());
      const items = side.unit ? side.allocList().filter((it) => it.n > 0) : [];
      if (!items.length) { allocCard.appendChild(mk('p', 'sim-note', 'Select a unit first.')); return; }
      allocCard.appendChild(mk('p', 'sim-note', 'Damage goes to the first models in this list until they are all destroyed, then to the next. Use the arrows to change the order. CHARACTER models always come after the bodyguard models (only [PRECISION] attacks can hit them first).'));
      items.forEach((it, i) => {
        const r = mk('div', 'sim-row sim-alloc', '<span class="sim-ord"></span><span class="sim-label"></span><span class="sim-range"></span><button type="button" class="sim-mv" data-d="-1" aria-label="Move up">▲</button><button type="button" class="sim-mv" data-d="1" aria-label="Move down">▼</button>');
        r.querySelector('.sim-ord').textContent = (i + 1) + '.';
        r.querySelector('.sim-label').textContent = it.label;
        const lost = side.carry[it.key] || 0;
        r.querySelector('.sim-range').textContent = it.n + ' model' + (it.n === 1 ? '' : 's') + (lost ? ' (one has lost ' + lost + ' wound' + (lost === 1 ? '' : 's') + ')' : '');
        r.querySelectorAll('.sim-mv').forEach((b2) => {
          const j = i + +b2.dataset.d;
          b2.disabled = j < 0 || j >= items.length || (items[j] && !!items[j].isChar !== !!it.isChar && items.some((x) => !x.isChar));
          b2.addEventListener('click', () => {
            const keys = items.map((x) => x.key);
            [keys[i], keys[j]] = [keys[j], keys[i]];
            side.allocOrder = keys;
            changed();
          });
        });
        allocCard.appendChild(r);
      });
    };
    // card order: Unit, Profiles, Attached units, Damage allocation, Models in Engagement Range, Situation, Once per battle, Rules in effect, Stratagems
    [unitCard, profCard, attCard, allocCard, engCard, side.condCard, shotCard, ruleCard, stratCard].forEach((c) => { if (c) box.appendChild(c); });
    renderAttached();
    return side;
  }
  function card(parent, title2, role) {
    const key = 'c|' + role + '|' + title2;
    const c = mk('div', 'sim-card' + (shut[key] ? ' closed' : ''), '<button type="button" class="sim-card-head"><span></span>' + chevSvg + '</button>');
    c.firstChild.firstChild.textContent = title2;
    c.firstChild.addEventListener('click', () => { const x = !c.classList.contains('closed'); c.classList.toggle('closed', x); if (x) shut[key] = 1; else delete shut[key]; saveShut(); });
    parent.appendChild(c);
    return c;
  }
  function row(parent, label, input) {
    const r = mk('div', 'sim-row', '<span class="sim-label"></span>');
    r.firstChild.textContent = label;
    r.appendChild(input);
    parent.appendChild(r);
    return input;
  }

  // ----- the situation (attacker only) -----
  function situation(side) {
    const c = side.condCard;
    const st = { round: 1, overwatch: false, shoot: true, range: 12, charge: true, chargeDist: 7, chargeMade: true, engaged: false, fightBack: true, heal: false, stationary: false, closest: true, belowStart: false, belowHalf: false, shocked: false, targetCover: false, indirect: false, spotted: false };
    const fire = () => document.dispatchEvent(new Event('sim-change'));
    const line = (label, key, numKey, unit) => {
      const r = mk('div', 'sim-row sim-cond', '<label class="sim-check-in"><input type="checkbox"><span></span></label>');
      r.querySelector('span').textContent = label;
      const cb = r.querySelector('input');
      cb.checked = st[key];
      let num = null;
      if (numKey) {
        const w = mk('div', 'sim-dist', '<input type="number" min="0" max="72" class="sim-num"><span></span>');
        num = w.querySelector('input');
        num.value = st[numKey];
        w.querySelector('span').textContent = unit;
        num.addEventListener('change', () => { st[numKey] = Math.max(0, +num.value || 0); num.value = st[numKey]; fire(); });
        r.appendChild(w);
      }
      cb.addEventListener('change', () => { st[key] = cb.checked; sync(); fire(); });
      c.appendChild(r);
      const ln = { cb, num, r, key, numKey };
      lines.push(ln);
      return ln;
    };
    const lines = [];
    const eng = line('Start in Engagement Range', 'engaged');
    const sh = line('Shoot – distance', 'shoot', 'range', '"');
    const ch = line('Charge – distance', 'charge', 'chargeDist', '"');
    c.appendChild(mk('p', 'sim-note', 'A unit that charges also fights, and its charge bonus makes it fight first. In Engagement Range only Close-Quarters weapons can shoot (Monsters and Vehicles can fire everything at -1 to Hit), and the unit fights without charging (no charge bonus: with no Fights First on either side, the player whose turn it is fights first). After a fight in close combat, the next fight starts in Engagement Range.'));
    line('Defender fights back with its survivors', 'fightBack');
    line('Defender fires Overwatch at the charging unit (1CP)', 'overwatch');
    line('Healing and resurrection at the start of each player\'s turn', 'heal');
    line('Remained Stationary (Heavy, Indirect Fire)', 'stationary');
    line('Target has the Benefit of Cover (terrain)', 'targetCover');
    const ind = line('Target not visible: Indirect Fire weapons only', 'indirect');
    const spot = line('A friendly unit can see the target (Indirect Fire)', 'spotted');
    line('Target is the closest eligible target', 'closest');
    line('Target is Below Starting Strength', 'belowStart');
    line('Target is Below Half-strength', 'belowHalf');
    line('Target is Battle-shocked', 'shocked');
    function sync() {
      sh.num.disabled = !st.shoot;
      ch.cb.disabled = st.engaged;
      ch.num.disabled = !st.charge || st.engaged;
      ch.r.classList.toggle('off', st.engaged);
      spot.cb.disabled = !st.indirect;
      spot.r.classList.toggle('off', !st.indirect);
      void eng; void ind;
    }
    sync();
    // put the boxes back in line with st after a change made by the page (Next fight)
    st._refresh = () => { lines.forEach((l) => { l.cb.checked = !!st[l.key]; if (l.num) l.num.value = st[l.numKey]; }); sync(); };
    return st;
  }

  // ----- maths: average results with the buffed profiles -----
  // every die result counts as its average: 6D6 = 1+2+3+4+5+6 = 21
  function diceDist(v) {
    const s = String(v == null ? '0' : v).toUpperCase().replace(/\s/g, '');
    const m = /^(\d*)D(\d+)([+-]\d+)?$/.exec(s);
    if (!m) { const n = parseFloat(s) || 0; return [[n, 1]]; }
    let dist = new Map([[0, 1]]);
    for (let i = 0; i < (+(m[1] || 1)); i++) {
      const nd = new Map();
      dist.forEach((p, a) => { for (let f = 1; f <= +m[2]; f++) nd.set(a + f, (nd.get(a + f) || 0) + p / +m[2]); });
      dist = nd;
    }
    return [...dist.entries()].map(([a, p]) => [a + (+(m[3] || 0)), p]);
  }
  const avgDice = (v) => diceDist(v).reduce((s, [a, p]) => s + a * p, 0);
  const plus = (v) => { const n = parseInt(String(v), 10); return isNaN(n) ? null : n; };
  const p6 = (need) => Math.max(0, Math.min(1, (7 - Math.max(2, Math.min(7, need))) / 6));
  const kwOf = (w, name) => (w.kw || []).find((x) => x.toLowerCase().startsWith(name));
  const has = (w, name) => !!kwOf(w, name);
  const isPistol = (w) => has(w, 'pistol') || has(w, 'close-quarters');
  const woundNeed = (S, T) => (S >= 2 * T ? 2 : S > T ? 3 : S === T ? 4 : 2 * S <= T ? 6 : 5);
  // chance to succeed and to score a critical on one D6, with a modifier and re-rolls
  function rollChance(need, mod, critOn, rr) {
    let ok = 0, crit = 0;
    for (let f = 1; f <= 6; f++) {
      const c = f >= critOn || f === 6;
      if (c) crit++;
      if (c || (f !== 1 && f + mod >= need)) ok++;
    }
    let p = ok / 6, c = crit / 6;
    if (rr === 6) { const q = 1 - p; p += q * p; c += q * c; }
    else if (rr === 1) { p += p / 6; c += c / 6; }
    return { p, c };
  }

  function attack(x, b, def, ctx) {
    const w = b.w;
    const melee = x.type === 'melee';
    const half = !melee && ctx.range <= parseFloat(w.range) / 2;
    // re-rolling a low roll for the number of attacks / the damage: keep a roll at or above average, re-roll the rest
    const rrDist = (v) => { const d0 = diceDist(v); const av = d0.reduce((q, [x0, p0]) => q + x0 * p0, 0); if (d0.length < 2) return d0; const lo = d0.filter(([x0]) => x0 < av).reduce((q, [, p0]) => q + p0, 0); return d0.map(([x0, p0]) => [x0, (x0 >= av ? p0 : 0) + lo * p0]); };
    const dmgDist = b.roll.rrDmg ? rrDist(w.D) : diceDist(w.D);
    let A = b.roll.rrA ? rrDist(w.A).reduce((q, [x0, p0]) => q + x0 * p0, 0) : avgDice(w.A);
    const rf = kwOf(w, 'rapid fire'); if (rf && half) A += avgDice(rf.split(/\s+/).pop());
    // [BLAST X]: X more dice for every 5 models in the target (1 when no X); [CLEAVE X]: the same for melee
    const nOf = (k) => { const v = parseInt(String(k).split(/\s+/)[1], 10); return isNaN(v) ? 1 : v; };
    // [PSYCHIC ASSASSIN]: 6 attacks against a PSYKER unit
    if (has(w, 'psychic assassin') && (def.keywords || []).includes('PSYKER')) A = 6;
    const bl = kwOf(w, 'blast'); if (bl) A += nOf(bl) * Math.floor(def.models / 5);
    const cl = kwOf(w, 'cleave'); if (cl && melee) A += nOf(cl) * Math.floor(def.models / 5);
    // [HUNTER KEYWORD]: this profile can only target units with that keyword
    const hunter = kwOf(w, 'hunter');
    if (hunter) { const need = hunter.split(/\s+/).slice(1).join(' ').toUpperCase(); if (!(def.keywords || []).some((k) => k === need || k === need + 'S' || k + 'S' === need)) A = 0; }
    // every count of dice is a whole number: you never roll 2.3 dice
    const R = (v) => Math.round(v + 1e-9);
    const attacks = R(A * x.n);
    const torrent = has(w, 'torrent');
    // Benefit of Cover (terrain, Stealth, Indirect Fire...): worsen the BS of the ranged attack by 1, unless [IGNORES COVER]
    const indirect = !melee && ctx.indirect && has(w, 'indirect fire');
    // [PSYCHIC]: modifiers to its BS/WS and Hit roll can be ignored (so cover and -1 to Hit do not hurt it)
    const psychic = has(w, 'psychic');
    const coverOn = !melee && !ctx.snap && !psychic && (def.cover || def.stealth || ctx.targetCover || indirect) && !has(w, 'ignores cover');
    const skill = Math.min(7, (plus(melee ? w.WS : w.BS) || 7) + (coverOn ? 1 : 0));
    const susK = kwOf(w, 'sustained hits');
    const sus = susK ? avgDice(susK.split(/\s+/).pop()) : 0;
    const lethal = has(w, 'lethal hits');
    const bigEngaged = !melee && ctx.engaged && !isPistol(w) && kwsOf(x.unit).some((k) => k === 'MONSTER' || k === 'VEHICLE');
    let hitMod = b.roll.hit + (has(w, 'heavy') && ctx.stationary && !melee && !ctx.engaged ? 1 : 0) - def.defHit - (bigEngaged ? 1 : 0);
    if (b.roll.ignHit || psychic) hitMod = Math.max(0, hitMod);   // ignore the modifiers that hurt
    hitMod = Math.max(-1, Math.min(1, hitMod));
    // snap shooting (Overwatch): only an unmodified 6 hits, it is not a Critical Hit, no re-rolls
    // [CONVERSION]: against a target more than 12" away, an unmodified 4+ is a Critical Hit
    let critHitOn = !melee && has(w, 'conversion') && ctx.range > 12 ? Math.min(b.roll.critHit, 4) : b.roll.critHit;
    // "successful Hit rolls are Critical Hits": every roll that hits is a crit
    if (critHitOn === 0) critHitOn = Math.max(2, Math.min(6, skill - hitMod));
    let H = torrent ? { p: 1, c: 0 } : ctx.snap ? { p: 1 / 6, c: 0 } : rollChance(skill, hitMod, critHitOn, b.roll.rrHit);
    // Indirect Fire at a unit it cannot see: unmodified 1-5 fail (1-3 if it Remained Stationary and a friend spots the target), no re-rolls
    if (indirect && !torrent) {
      const lo = ctx.stationary && ctx.spotted ? 4 : 6;
      let ok = 0, cr = 0;
      for (let f = 1; f <= 6; f++) { const c = f >= critHitOn || f === 6; if (c) cr++; if (f === 6 || (f >= lo && f + hitMod >= skill)) ok++; }
      H = { p: ok / 6, c: Math.min(ok, cr) / 6 };
    }
    // re-roll one Hit roll: when at least one die fails, one of them gets a second chance
    const oneH = b.roll.rrOneHit && !b.roll.rrHit && !torrent && !ctx.snap ? (1 - Math.pow(H.p, attacks)) * H.p : 0;
    const hits = R(attacks * H.p + oneH);
    const critHits = Math.min(hits, R(attacks * H.c));
    const extraHits = R(critHits * sus);
    const autoWounds = lethal ? critHits : 0;
    const rollHits = hits - autoWounds + extraHits;
    const S = avgDice(w.S), T = Math.max(1, def.T - (b.roll.tMinus || 0));
    const need = woundNeed(S, T);
    let woundMod = b.roll.wound + (melee && ctx.charged && has(w, 'lance') ? 1 : 0) - def.defWound - (def.defWoundSgtT && S > T ? 1 : 0);
    if (b.roll.ignWound) woundMod = Math.max(0, woundMod);
    woundMod = Math.max(-1, Math.min(1, woundMod));
    let critOn = b.roll.critWound;
    (w.kw || []).forEach((k) => { const m = /^anti-(.+?)\s+(\d)\+$/i.exec(k); if (m && def.keywords.some((dk) => dk === m[1].toUpperCase() || dk === m[1].toUpperCase() + 'S' || dk + 'S' === m[1].toUpperCase())) critOn = Math.min(critOn, +m[2]); });
    const rrW = has(w, 'twin-linked') ? 6 : b.roll.rrWound;
    const Wn = rollChance(need, woundMod, critOn, rrW);
    const oneW = b.roll.rrOneWound && !rrW ? (1 - Math.pow(Wn.p, rollHits)) * Wn.p : 0;
    const rolledW = R(rollHits * Wn.p + oneW);
    const critW = Math.min(rolledW, R(rollHits * Wn.c));
    const wounds = rolledW + autoWounds;
    const mortals = has(w, 'devastating wounds') ? critW : 0;
    const normalWounds = wounds - mortals;
    const AP = Math.max(0, Math.abs(parseInt(w.AP, 10) || 0) - def.apWorse);
    const d1 = String(w.D).trim() === '1';
    const armour = def.Sv + AP - (def.svD1 && d1 ? 1 : 0);
    const save = Math.min(armour, def.Inv || 7);
    const unsaved = R(normalWounds * (1 - p6(save)));
    // damage per attack: the dice spread, then halving and -1, capped at the wounds of one model
    const melta = kwOf(w, 'melta');
    const extra = melta && half ? avgDice(melta.split(/\s+/).pop()) : 0;
    const dmgPer = dmgDist.reduce((s, [v, p]) => {
      let d = def.dmgOne ? 1 : v + extra;
      if (def.halve) d = Math.ceil(d / 2);
      if (def.dmgMinus) d = Math.max(1, d - def.dmgMinus);
      return s + p * Math.min(def.W, d);
    }, 0);
    const fnpN = Math.min(def.fnp, psychic ? def.fnpPsy || 7 : 7);
    const fnpM = Math.min(fnpN, def.fnpMW || 7);
    const keepOf = (v) => (v < 7 ? 1 - p6(v) : 1);
    const fnp = keepOf(fnpN);
    const damage = (unsaved * keepOf(fnpN) + mortals * keepOf(fnpM)) * dmgPer;
    // the same wounds against one group of models (its own save, wounds and protections), for allocating damage in order
    const apRaw = Math.abs(parseInt(w.AP, 10) || 0);
    const vs = (sg, mortal) => {
      const ap = Math.max(0, apRaw - sg.apWorse);
      const arm = sg.Sv + ap - (sg.svD1 && String(w.D).trim() === '1' ? 1 : 0);
      const pass = 1 - p6(Math.min(arm, sg.Inv || 7));
      // damage after -1 Damage / halving (Necrodermis etc.), then Feel No Pain on top
      const raw = dmgDist.reduce((s2, [v, p]) => {
        let d = sg.dmgOne ? 1 : v + extra;
        if (sg.halve) d = Math.ceil(d / 2);
        if (sg.dmgMinus) d = Math.max(1, d - sg.dmgMinus);
        return s2 + p * Math.min(sg.W, d);
      }, 0);
      const fv = Math.min(sg.fnp, psychic ? sg.fnpPsy || 7 : 7, mortal ? sg.fnpMW || 7 : 7);
      const keep = fv < 7 ? 1 - p6(fv) : 1;
      return { pass, per: raw * keep, raw, keep, fnp: fv < 7 ? fv : 0 };
    };
    // average damage of one unsaved wound before it is capped at the model's wounds (for the "(2x) 5.5" line)
    const each = dmgDist.reduce((s2, [v, p]) => {
      let d = def.dmgOne ? 1 : v + extra;
      if (def.halve) d = Math.ceil(d / 2);
      if (def.dmgMinus) d = Math.max(1, d - def.dmgMinus);
      return s2 + p * d;
    }, 0);
    return { name: x.w.name, unit: x.unit.name, n: x.n, attacks, hits: hits + extraHits, wounds, normal: normalWounds, mortals, unsaved: unsaved + mortals, damage, vs, each, capW: def.W, precision: has(w, 'precision'), fnpOn: def.fnp < 7 ? def.fnp : 0,
      haz: has(w, 'hazardous') ? (has(w, 'overcharge') || /overcharge/i.test(x.w.name || '') ? 4 / 6 : 2 / 6) : 0, cover: coverOn };
  }
  function defenderOf(side, ctx, oppKws) {
    const g = side.group();
    if (!g.length) return null;
    const bm = buffModels(side, g[0]);
    // the stats of the models there are most of (Rubric Marines, not the Aspiring Sorcerer)
    const most = Object.keys(g[0].counts).sort((x, y) => g[0].counts[y] - g[0].counts[x])[0];
    const m = (most && bm.models.find((x) => gnorm(x.name) === gnorm(most) || gnorm(x.name).replace(/s$/, '') === gnorm(most).replace(/s$/, ''))) || bm.models[0] || {};
    const d = defenceOf(side, g[0], ctx, oppKws);
    const models = g.reduce((s, x) => s + (Object.values(x.counts).reduce((a, b) => a + b, 0) || 1), 0);
    const inv = Math.min(plus(m.InvSv) || 7, d.inv);
    return Object.assign(d, { T: avgDice(m.T) + (d.tUp || 0), Sv: Math.min(plus(m.Sv) || 7, d.sv), Inv: inv < 7 ? inv : null, W: avgDice(m.W) || 1, models, keywords: kwsOf(side.unit), name: side.unit.name });
  }
  const chargeChance = (dist, mod, rr) => {
    let ok = 0;
    for (let a = 1; a <= 6; a++) for (let b2 = 1; b2 <= 6; b2++) if (a + b2 + mod >= dist) ok++;
    const p = dist <= 1 ? 1 : ok / 36;
    return rr ? p + (1 - p) * p : p;
  };

  function phase(title2, rows, def, note, killed, rounded) {
    const c = mk('div', 'sim-card');
    c.appendChild(mk('div', 'sim-card-head static', esc(title2)));
    if (note) c.appendChild(mk('p', 'sim-note', esc(note)));
    if (!rows.length) { c.appendChild(mk('p', 'sim-note', 'No weapons can attack.')); return { el: c, damage: 0 }; }
    const f = (v) => (Math.round(v * 10) / 10).toString();
    const t = mk('table', 'sim-table');
    t.innerHTML = '<thead><tr><th>Weapon</th><th>Attacks</th><th>Hits</th><th>Wounds</th><th>Unsaved</th><th>Damage</th><th>Feel No Pain</th></tr></thead>';
    const tb = mk('tbody');
    let dmg = 0;
    rows.forEach((r) => {
      dmg += r.damage;
      const tr = mk('tr');
      tr.innerHTML = '<td><span class="sim-w"></span>' + (r.n !== 1 ? ' <span class="sim-x">(x' + f(r.n) + ')</span>' : '') + '<br><small></small></td><td>' + f(r.attacks) + '</td><td>' + f(r.hits) + '</td><td>' + f(r.wounds) + '</td><td>' + f(r.unsaved) + '</td><td>' + f(r.dmgRaw !== undefined ? r.dmgRaw : r.damage) +
        (r.unsaved > 1e-9 ? '<br><small class="sim-each">(' + f(r.unsaved) + 'x) ' + f(r.each) + (r.each > r.capW ? ' · max ' + f(r.capW) + ' per model' : '') + '</small>' : '') + '</td>' +
        '<td><strong>' + f(r.damage) + '</strong>' + (r.fnpSeen ? '<br><small class="sim-each">FNP ' + r.fnpSeen + '+ ignored ' + f(Math.max(0, (r.dmgRaw || 0) - r.damage)) + '</small>' : '<br><small class="sim-each">no FNP</small>') + '</td>';
      tr.querySelector('.sim-w').textContent = r.name;
      tr.querySelector('small').textContent = r.unit;
      tb.appendChild(tr);
    });
    t.appendChild(tb);
    c.appendChild(t);
    const kills = killed !== undefined ? killed : Math.min(def.models, dmg / def.W);
    c.appendChild(mk('div', 'sim-total', 'Damage <strong>' + f(dmg) + '</strong> wound' + (Math.round(dmg) === 1 ? '' : 's') +
      ' · models destroyed <strong>' + (killed !== undefined ? kills : f(kills)) + '</strong> of ' + def.models));
    return { el: c, damage: dmg };
  }

  // ----- damage allocation: the models of a group in the order the player chose -----
  function segsOf(side, ctx, oppKws) {
    return side.allocList().map((it) => {
      const bm = buffModels(side, it.g);
      const m = bm.models.find((x) => gnorm(x.name) === gnorm(it.model) || gnorm(x.name).replace(/s$/, '') === gnorm(it.model).replace(/s$/, '')) || bm.models[0] || {};
      const d = defenceOf(side, it.g, ctx, oppKws);
      const inv = Math.min(plus(m.InvSv) || 7, d.inv);
      return { key: it.key, label: it.label, uid: it.g.u.id, isChar: kwsOf(it.g.u).includes('CHARACTER'), n: it.n, T: (avgDice(m.T) || 1) + (d.tUp || 0), W: avgDice(m.W) || 1, Sv: Math.min(plus(m.Sv) || 7, d.sv), Inv: inv, fnp: d.fnp, fnpPsy: d.fnpPsy, fnpMW: d.fnpMW, dmgOne: d.dmgOne, svD1: d.svD1, dmgMinus: d.dmgMinus, halve: d.halve, apWorse: d.apWorse, cover: d.cover };
    }).filter((x) => x.n > 0);
  }
  // wounds go to the first group until all its models are destroyed, then to the next
  function allocate(rows, segs, dmg) {
    rows.forEach((r) => {
      r.damage = 0; r.unsaved = 0; r.dmgRaw = 0; r.fnpSeen = 0;
      const add = {};   // this weapon's damage on each group after Feel No Pain, rounded to whole wounds at the end
      const addRaw = {};   // the same before Feel No Pain
      const capLeft = (sg) => sg.n * sg.W - (dmg[sg.key] || 0) - (add[sg.key] || 0);
      // [PRECISION]: wounds can go to the attached characters first
      const order = r.precision ? segs.filter((x) => x.isChar).concat(segs.filter((x) => !x.isChar)) : segs;
      let i = 0;
      [[r.normal, false], [r.mortals, true]].forEach(([count, mortal]) => {
        let sum = 0, done = 0;
        for (let k = 0; k < count && i < order.length; k++) {
          while (i < order.length && capLeft(order[i]) <= 1e-9) i++;
          if (i >= segs.length) break;
          const sg = order[i];
          const v = r.vs(sg, mortal);
          // whole unsaved wounds: after k wounds, round(sum of the chances) of them got through
          sum += mortal ? 1 : v.pass;
          const target = Math.round(sum + 1e-9);
          while (done < target) {
            done++; r.unsaved++;
            const got = Math.min(v.per, capLeft(sg));
            add[sg.key] = (add[sg.key] || 0) + got;
            addRaw[sg.key] = (addRaw[sg.key] || 0) + (v.keep > 0 ? got / v.keep : v.raw);
            if (v.fnp) r.fnpSeen = v.fnp;
          }
        }
      });
      Object.keys(add).forEach((k) => {
        const sg = segs.find((x) => x.key === k);
        const c = Math.min(Math.round(add[k] + 1e-9), sg.n * sg.W - (dmg[k] || 0));
        dmg[k] = (dmg[k] || 0) + c;
        r.damage += c;
        r.dmgRaw += Math.max(c, Math.round(addRaw[k] + 1e-9));
      });
    });
  }
  // after each step (all shooting, all fighting) the damage is rounded to whole wounds and only whole models die
  const settle = (segs, dmg) => segs.forEach((sg) => { dmg[sg.key] = Math.min(sg.n * sg.W, Math.round(dmg[sg.key] || 0)); });
  const deadIn = (sg, dmg) => Math.min(sg.n, Math.floor((dmg[sg.key] || 0) / sg.W + 1e-9));
  const killsOf = (segs, dmg) => segs.reduce((a, sg) => a + deadIn(sg, dmg), 0);
  const dmgTotal = (dmg) => Object.values(dmg).reduce((a, b) => a + b, 0);
  // healing gives back the models destroyed last first
  function healed(segs, dmg, wounds) {
    const out2 = Object.assign({}, dmg);
    let h = wounds;
    for (let i = segs.length - 1; i >= 0 && h > 0; i--) { const k = segs[i].key; const u = Math.min(out2[k] || 0, h); out2[k] = (out2[k] || 0) - u; h -= u; }
    return out2;
  }

  let lastFight = null;
  // the losses of one side: fewer models, destroyed characters taken off, wounds lost by a surviving model kept
  function afterLosses(stt, segs, dmg) {
    const x = JSON.parse(JSON.stringify(stt));
    x.carry = {};
    x.attCounts = x.attCounts || {};
    const left = {};   // models left per unit
    segs.forEach((sg) => {
      const dead = deadIn(sg, dmg);
      const n = sg.n - dead;
      const model = sg.key.split('|').slice(1).join('|');
      const rest = (dmg[sg.key] || 0) - dead * sg.W;
      if (n > 0 && rest > 0) x.carry[sg.key] = rest;
      if (sg.uid === x.unit) { if (x.counts && x.counts[model] !== undefined) x.counts[model] = n; }
      else { x.attCounts[sg.uid] = x.attCounts[sg.uid] || {}; x.attCounts[sg.uid][model] = n; }
      left[sg.uid] = (left[sg.uid] || 0) + n;
    });
    x.attached = (x.attached || []).filter((id) => left[id] === undefined || left[id] > 0);
    Object.keys(x.enh || {}).forEach((id) => { if (left[id] === 0) delete x.enh[id]; });
    // the unit itself is gone but a character is left: the character carries on alone
    if (left[x.unit] === 0 && x.attached.length) {
      const nu = x.attached.shift();
      x.unit = nu;
      x.counts = x.attCounts[nu] || {};
    }
    return x;
  }

  function simulate(att, def, st, out) {
    out.innerHTML = '';
    // the current result opens and closes from its heading too
    out.classList.toggle('closed', !!st.resultClosed);
    const rh = mk('div', 'sim-out-head sim-fold', '<h2>Result' + (st.round > 1 ? ' · Fight ' + st.round : '') + '</h2>' + chevSvg);
    rh.setAttribute('role', 'button');
    rh.tabIndex = 0;
    const togR = () => { st.resultClosed = !st.resultClosed; out.classList.toggle('closed', st.resultClosed); document.dispatchEvent(new Event('sim-save')); };
    rh.addEventListener('click', togR);
    rh.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); togR(); } });
    out.appendChild(rh);
    if (st.round > 1) out.appendChild(mk('p', 'sim-note', 'Losses from the earlier fights are kept: the model counts are lower and damaged models keep their lost wounds.'));
    if (!att.unit || !def.unit) { out.appendChild(mk('p', 'sim-note', 'Choose a unit on both sides to see the result.')); return; }
    const oppKws = kwsOf(def.unit);
    const attKws = kwsOf(att.unit);
    const useW = (side, x) => !side.weaponOff[x.base] && (side.oneShotWeapons || !(x.w.kw || []).includes('one shot'));
    let W = weaponsOf(att.group()).filter((x) => useW(att, x));
    const best = (list, ctx, D) => {
      const by = {};
      list.forEach((x) => { const b = buffWeapon(att, x, ctx, oppKws); const r = attack(x, b, D, ctx); if (!by[x.base] || r.damage > by[x.base].damage) by[x.base] = r; });
      return Object.values(by);
    };
    const ctxR = Object.assign({}, st, { phase: 'ranged', range: st.range, charged: false });
    const ctxM = Object.assign({}, st, { phase: 'melee', range: 0, charged: !st.engaged });
    const DR = defenderOf(def, ctxR, attKws);
    const DM = defenderOf(def, ctxM, attKws);
    const prot = (D) => [D.Inv ? D.Inv + '+ invulnerable' : '', D.fnp < 7 ? 'Feel No Pain ' + D.fnp + '+' : '', D.defHit ? '-1 to be hit' : '', D.stealth ? 'Stealth' : '', D.defWound ? '-1 to be wounded' : '', D.defWoundSgtT ? '-1 to be wounded if S > T' : '', D.dmgMinus ? '-1 Damage' : '', D.halve ? 'halve Damage' : '', D.apWorse ? '-1 AP' : '', D.cover ? 'cover' : ''].filter(Boolean).join(', ');
    const names = att.group().map((g) => g.u.name).slice(1).join(', ');
    out.appendChild(mk('p', 'sim-note', esc(att.unit.name) + (names ? ' (' + esc(names) + ')' : '') + ' vs ' + esc(DR.name) +
      ' — T' + DR.T + ', Sv ' + DR.Sv + '+, W' + DR.W + ', ' + DR.models + ' models' + (prot(DR) ? ' · ' + esc(prot(DR)) : '')));
    const f1 = (v) => (Math.round(v * 10) / 10).toString();
    // mortal wounds a rule inflicts in this step, as extra rows (they ignore saves; Feel No Pain still applies)
    const mwRows = (kind, models, side, TD) => {
      side = side || att; TD = TD || DR;
      const rows = [];
      if (models <= 0) return rows;
      rulesOf(side).forEach((rl) => {
        if (!ruleOn(side, rl)) return;
        rl.effs.forEach((e) => {
          if (e.t !== 'mw' || e.when !== kind) return;
          const n = e.dice === 'models' ? models : e.dice;
          let mw = Math.round(n * (e.v <= 1 ? 1 : p6(e.v)) * avgDice(e.per) + 1e-9);
          if (e.cap) mw = Math.min(mw, e.cap);
          rows.push({ name: rl.name + ' (mortal wounds)', unit: side.unit.name, n: 1, attacks: n, hits: n, wounds: mw, normal: 0, mortals: mw, each: 1, capW: TD.W, fnpOn: 0,
            vs: (sg) => { const keep = sg.fnp < 7 ? 1 - p6(sg.fnp) : 1; return { pass: 1, per: Math.min(1, sg.W) * keep, raw: 1, keep, fnp: sg.fnp < 7 ? sg.fnp : 0 }; } });
        });
      });
      return rows;
    };
    const attModels = att.allocList().reduce((a2, it) => a2 + it.n, 0);
    const aDmg = Object.assign({}, att.carry);   // damage on the attacker's models (Overwatch, Crushing Impact 1s, fighting back)
    // the share of each kind of the attacker's models still standing
    const aliveFrom = (segs, dmg) => (g, model) => {
      const mine = segs.filter((sg) => sg.uid === g.u.id);
      const sg = mine.find((x) => gnorm(x.key.split('|').slice(1).join('|')) === gnorm(model)) || (mine.length === 1 ? mine[0] : null);
      if (sg) return sg.n ? Math.max(0, 1 - deadIn(sg, dmg) / sg.n) : 0;
      const n = mine.reduce((a2, x) => a2 + x.n, 0);
      return n ? Math.max(0, 1 - mine.reduce((a2, x) => a2 + deadIn(x, dmg), 0) / n) : 1;
    };
    // ----- Overwatch: the defender shoots the unit that is about to charge, hitting only on 6s -----
    let owKills = 0;
    let segOW = null;
    if (st.overwatch && st.charge && !st.engaged && st.chargeMade) {
      const ctxO = { phase: 'ranged', range: st.chargeDist, charged: false, stationary: false, closest: true, belowStart: false, belowHalf: false, shocked: false, snap: true };
      const ADo = defenderOf(att, ctxO, oppKws);
      segOW = segsOf(att, ctxO, oppKws);
      const list = weaponsOf(def.group()).filter((x) => x.type === 'ranged' && useW(def, x) && !isPistol(x.w) && parseFloat(buffWeapon(def, x, ctxO, attKws).w.range) >= st.chargeDist && st.chargeDist <= 24);
      const by = {};
      list.forEach((x) => { const b = buffWeapon(def, x, ctxO, attKws); const r = attack(x, b, ADo, ctxO); if (!by[x.base] || r.damage > by[x.base].damage) by[x.base] = r; });
      const rows = Object.values(by);
      allocate(rows, segOW, aDmg);
      settle(segOW, aDmg);
      owKills = killsOf(segOW, aDmg);
      const r = phase('Overwatch (' + def.unit.name + ', ' + st.chargeDist + '")', rows, ADo, 'The defender fires Overwatch (1CP) at the unit about to charge: snap shooting hits only on an unmodified 6 (not a Critical Hit) and cannot re-roll Hit rolls.' + (st.chargeDist > 24 ? ' Too far away (more than 24").' : ''), owKills);
      out.appendChild(r.el);
      // the attacker carries on with the models that survived
      if (owKills) {
        const aliveA = aliveFrom(segOW, aDmg);
        W = weaponsOf(att.group(), aliveA).filter((x) => useW(att, x) && x.n > 1e-9);
        att._aliveA = aliveA;
      }
    }
    if (!owKills) att._aliveA = null;
    const segR = segsOf(def, ctxR, attKws);
    const segM = segsOf(def, ctxM, attKws);
    const dDmg = Object.assign({}, def.carry);   // damage on each group of the defender's models, carried from phase to phase (and from the last fight)
    let shootDmg = 0, meleeDmg = 0, shootKills = 0, meleeKills = 0, chargeKills = 0;
    // the T used for Wound rolls: the first models in the allocation order still standing (the bodyguard before the characters)
    const tNow = (segs, dmg, D) => { const sg = segs.find((x) => deadIn(x, dmg) < x.n); if (sg && sg.T) D.T = sg.T; };
    const segSelf = segsOf(att, ctxM, oppKws);   // the attacker's own models, for the damage it does to itself
    // the attacker's own rules that hurt it: Hazardous weapons after it shoots or fights
    const hazard = (side, rows, segs, dmg) => {
      const tests = rows.reduce((a2, r) => a2 + (r.haz ? Math.round(r.n) : 0), 0);
      if (!tests) return null;
      const fails = Math.round(rows.reduce((a2, r) => a2 + (r.haz ? Math.round(r.n) * r.haz : 0), 0) + 1e-9);
      const big = side.group().every((g) => kwsOf(g.u).some((k) => k === 'MONSTER' || k === 'VEHICLE'));
      const mw = fails * (big ? 3 : 1);
      const h = { tests, fails, mw, lost: 0, kills: 0, fnp: 0 };
      if (!mw) return h;
      const row = { normal: 0, mortals: mw, vs: (sg) => { const keep = sg.fnp < 7 ? 1 - p6(sg.fnp) : 1; return { pass: 1, per: Math.min(1, sg.W) * keep, raw: 1, keep, fnp: sg.fnp < 7 ? sg.fnp : 0 }; } };
      const k0 = killsOf(segs, dmg);
      allocate([row], segs, dmg);
      settle(segs, dmg);
      h.lost = row.damage; h.fnp = row.fnpSeen; h.kills = killsOf(segs, dmg) - k0;
      return h;
    };
    const hazNote = (h) => (!h ? '' : ' Hazardous: ' + h.tests + ' hazard roll' + (h.tests === 1 ? '' : 's') + ', about ' + h.fails + ' failed' +
      (h.mw ? ', so its own unit suffers ' + h.mw + ' mortal wound' + (h.mw === 1 ? '' : 's') + (h.fnp ? ' (Feel No Pain ' + h.fnp + '+: ' + h.lost + ' lost)' : '') + (h.kills ? ' and loses ' + h.kills + ' model' + (h.kills === 1 ? '' : 's') : '') : '') + '.');
    const selfHurt = () => { if (killsOf(segSelf, aDmg)) att._aliveA = aliveFrom(segSelf, aDmg); };
    if (st.shoot) {
      // engaged: Close-Quarters weapons only, but MONSTER and VEHICLE models can fire their other guns too (not Blast), at -1 to Hit
      const bigGun = (x) => kwsOf(x.unit).some((k) => k === 'MONSTER' || k === 'VEHICLE');
      let ranged = W.filter((x) => { const b = buffWeapon(att, x, ctxR, oppKws); return parseFloat(b.w.range) >= st.range && (!st.engaged || isPistol(x.w) || (bigGun(x) && !has(x.w, 'blast'))); });
      // a target it cannot see: only [INDIRECT FIRE] weapons (and not while engaged)
      if (st.indirect) ranged = st.engaged ? [] : ranged.filter((x) => has(x.w, 'indirect fire'));
      // out of combat a model fires either its Close-Quarters weapons or its other guns (MONSTER and VEHICLE fire both): take the better
      const cqNote = [];
      if (!st.engaged) {
        const units = [...new Set(ranged.map((x) => x.unit))];
        units.forEach((u) => {
          if (kwsOf(u).some((k) => k === 'MONSTER' || k === 'VEHICLE')) return;
          const mine = ranged.filter((x) => x.unit === u);
          const cq = mine.filter((x) => isPistol(x.w)), other = mine.filter((x) => !isPistol(x.w));
          if (!cq.length || !other.length) return;
          tNow(segR, dDmg, DR);
          const sum = (l) => best(l, ctxR, DR).reduce((a2, r) => a2 + r.damage, 0);
          const useCq = sum(cq) > sum(other);
          if (useCq) cqNote.push(u.name);
          ranged = ranged.filter((x) => x.unit !== u || (useCq ? isPistol(x.w) : !isPistol(x.w)));
        });
      }
      tNow(segR, dDmg, DR);
      const rows = best(ranged, ctxR, DR).concat(mwRows('shooting', attModels));
      allocate(rows, segR, dDmg);
      settle(segR, dDmg);
      shootKills = killsOf(segR, dDmg);
      const hz = hazard(att, rows, segSelf, aDmg);
      selfHurt();
      const notes = [];
      if (st.engaged) notes.push('In Engagement Range: only Close-Quarters weapons, except MONSTER and VEHICLE models, which can fire their other ranged weapons (not Blast) at -1 to Hit.');
      if (st.indirect) notes.push('Target not visible: only [INDIRECT FIRE] weapons, which hit only on an unmodified ' + (st.stationary && st.spotted ? '4+' : '6') + ', cannot re-roll Hit rolls and give the target the Benefit of Cover.');
      if (rows.some((r) => r.cover) && !st.indirect) notes.push('Benefit of Cover: the BS of the attacks is worsened by 1 ([IGNORES COVER] weapons excepted).');
      if (cqNote.length) notes.push('Close-Quarters weapons do more damage here than the other guns, so ' + cqNote.join(', ') + ' fire' + (cqNote.length === 1 && !/s$/i.test(cqNote[0]) ? 's' : '') + ' those.');
      const r = phase('Shooting (' + st.range + '")', rows, DR, notes.join(' ') + hazNote(hz), shootKills, dmgTotal(dDmg));
      out.appendChild(r.el); shootDmg = r.damage;
    }
    let possible = true;
    if (!st.engaged && st.charge) {
      // charge roll modifiers from the attacker's rules
      let mod = 0, rr = false;
      rulesOf(att).forEach((rl) => { if (!ruleOn(att, rl)) return; rl.effs.forEach((e) => { if (e.t === 'charge') mod = Math.max(mod, e.v); if (e.t === 'rrCharge') rr = true; }); });
      const chance = chargeChance(st.chargeDist, mod, rr);
      possible = st.chargeDist <= 12 + mod;
      const c = mk('div', 'sim-card');
      // the player says whether the charge was made
      const head = mk('div', 'sim-card-head static sim-charge-head', '<span></span><label class="sim-made"><input type="checkbox"> Charge made</label>');
      head.querySelector('span').textContent = 'Charge (' + st.chargeDist + '")';
      const cb = head.querySelector('input');
      cb.checked = possible && st.chargeMade;
      cb.disabled = !possible;
      cb.addEventListener('change', () => { st.chargeMade = cb.checked; document.dispatchEvent(new Event('sim-change')); });
      c.appendChild(head);
      c.appendChild(possible
        ? mk('div', 'sim-total', 'Chance to make the charge with 2D6' + (mod ? ' +' + mod : '') + (rr ? ', re-rolling a failed roll' : '') + ': <strong>' + Math.round(chance * 100) + '%</strong>.' + (st.chargeMade ? '' : ' Charge not made: the unit does not fight.'))
        : mk('div', 'sim-total sim-bad', 'A ' + st.chargeDist + '" charge is impossible: 2D6' + (mod ? ' +' + mod : '') + ' can roll at most ' + (12 + mod) + '". The unit does not fight.'));
      out.appendChild(c);
    }
    const fights = st.engaged || (st.charge && possible && st.chargeMade);
    // mortal wounds from ending the Charge move
    const chargeAtt = { rows: [], self: 0 };
    if (!st.engaged && fights) {
      const g0 = att.group()[0];
      const T = avgDice(((buffModels(att, g0).models[0]) || {}).T) || 1;
      const inRange = att.allocList().reduce((a2, it) => a2 + (att.engagedCnt[it.key] === undefined ? it.n : Math.min(att.engagedCnt[it.key], it.n)), 0);
      rulesOf(att).forEach((rl) => {
        if (!ruleOn(att, rl)) return;
        rl.effs.forEach((e) => {
          if (e.t !== 'chargeMW') return;
          const n = e.dice === 'T' ? T : e.dice === 'models' ? inRange : e.dice;
          let mw = Math.round(n * (e.v <= 1 ? 1 : p6(e.v)) * avgDice(e.per) + 1e-9);
          if (e.cap) mw = Math.min(mw, e.cap);
          if (e.self) chargeAtt.self += Math.min(e.cap || 99, Math.round(n / 6 + 1e-9));
          chargeAtt.rows.push({ name: rl.name, unit: att.unit.name, n: 1, attacks: n, hits: n, wounds: mw, normal: 0, mortals: mw, each: 1, capW: DR.W, fnpOn: 0,
            vs: (sg) => { const keep = sg.fnp < 7 ? 1 - p6(sg.fnp) : 1; return { pass: 1, per: Math.min(1, sg.W) * keep, raw: 1, keep, fnp: sg.fnp < 7 ? sg.fnp : 0 }; } });
        });
      });
      if (chargeAtt.rows.length) {
        const before = dmgTotal(dDmg);
        allocate(chargeAtt.rows, segM, dDmg);
        settle(segM, dDmg);
        const k = killsOf(segM, dDmg) - shootKills;
        chargeKills = k;
        let selfTxt = '';
        // the 1s of Crushing Impact hurt the charging unit (its Feel No Pain still works)
        if (chargeAtt.self) {
          const selfRow = { normal: 0, mortals: chargeAtt.self, vs: (sg) => { const keep = sg.fnp < 7 ? 1 - p6(sg.fnp) : 1; return { pass: 1, per: keep, raw: 1, keep, fnp: sg.fnp < 7 ? sg.fnp : 0 }; } };
          allocate([selfRow], segSelf, aDmg);
          settle(segSelf, aDmg);
          selfHurt();
          const lost = selfRow.damage;
          selfTxt = ' Your own unit suffers ' + chargeAtt.self + ' mortal wound' + (chargeAtt.self === 1 ? '' : 's') + ' from the 1s.' + (selfRow.fnpSeen
            ? ' Its Feel No Pain ' + selfRow.fnpSeen + '+ ignores ' + Math.max(0, chargeAtt.self - lost) + ', so it loses ' + lost + ' wound' + (lost === 1 ? '' : 's') + '.'
            : ' It has no Feel No Pain, so it loses ' + lost + ' wound' + (lost === 1 ? '' : 's') + '.');
        }
        const r = phase('Charge: mortal wounds', chargeAtt.rows, DM, 'Rolled when the unit ends its Charge move. Mortal wounds ignore saves.' + selfTxt, k, dmgTotal(dDmg) - before);
        out.appendChild(r.el);
      }
    }
    // ----- who fights first: a Fights First defender strikes before the attacker -----
    const ffOf = (side) => rulesOf(side).some((rl) => ruleOn(side, rl) && rl.effs.some((e) => e.t === 'ff'));
    // a unit that charged this turn gets the charge bonus: it fights in the Fights First step
    const charged = fights && !st.engaged;
    const attFF = charged || ffOf(att), defFF = ffOf(def);
    // both in the same step (both Fights First, or neither): the player whose turn it is (the attacker) picks first
    const defFirst = fights && st.fightBack && defFF && !attFF;
    const whyFirst = 'Every model in the defending unit has Fights First and the attacker has neither a charge bonus nor Fights First, so the defender fights first.';
    let AD = null, segA = [], defSelfKills = 0;
    const ctxB = { phase: 'melee', range: 0, charged: false, stationary: false, closest: true, belowStart: false, belowHalf: false, shocked: false };
    // the attacker's fight
    const attFight = () => {
      // only the models in Engagement Range fight
      const engFrac = (g, model) => { const r0 = att.inRange(g, model); const inR = r0 && r0.n ? r0.k / r0.n : 1; const al = att._aliveA ? att._aliveA(g, model) : 1; return Math.min(inR, al); };
      const engOf = (it) => (att.engagedCnt[it.key] === undefined ? it.n : Math.min(att.engagedCnt[it.key], it.n));
      const deadA = (it) => { const sg = segSelf.find((x) => x.key === it.key); return sg ? deadIn(sg, aDmg) : 0; };
      const fighting = att.allocList().reduce((a2, it) => a2 + Math.max(0, Math.min(engOf(it), it.n - deadA(it))), 0);
      tNow(segM, dDmg, DM);
      const rows = best(meleeOf(att, att.group(), engFrac, ctxM, DM, oppKws, (x) => useW(att, x)), ctxM, DM).concat(mwRows('fight', fighting));
      const allA = att.allocList().reduce((a2, it) => a2 + it.n, 0);
      const before = dmgTotal(dDmg);
      allocate(rows, segM, dDmg);
      settle(segM, dDmg);
      meleeKills = killsOf(segM, dDmg) - shootKills - chargeKills - defSelfKills;
      const hz = hazard(att, rows, segSelf, aDmg);
      const r = phase('Fight', rows, DM, (!defFirst && st.fightBack ? (attFF && !defFF ? (charged ? 'Charge bonus: the unit charged this turn, so it fights first. ' : 'The attacker has Fights First and the defender does not, so the attacker fights first. ') : (attFF ? 'Both units fight in the Fights First step' : 'Neither unit has a charge bonus or Fights First, so both fight in the same step') + ': the player whose turn it is picks first, so the attacker fights first. ') : '') + (fighting < allA ? 'Models fighting (in Engagement Range and still standing): ' + fighting + ' of ' + allA + '.' : '') + hazNote(hz), meleeKills, dmgTotal(dDmg) - before);
      out.appendChild(r.el); meleeDmg = r.damage;
    };
    // the defender fights back with what is left of it
    const defFight = () => {
      AD = defenderOf(att, ctxB, oppKws);
      segA = segsOf(att, ctxB, oppKws);
      // whole models only: each kind of model attacks with the ones of its kind still standing
      const aliveOf = (g, model) => {
        const mine = segM.filter((sg) => sg.uid === g.u.id);
        const sg = mine.find((x) => gnorm(x.key.split('|').slice(1).join('|')) === gnorm(model)) || (mine.length === 1 ? mine[0] : null);
        const r0 = def.inRange(g, model);
        if (sg) {
          if (!sg.n) return 0;
          // the ones in Engagement Range fight, as long as that many are still alive
          const fight = Math.min(r0 ? r0.k : sg.n, sg.n - deadIn(sg, dDmg));
          return Math.max(0, fight / sg.n);
        }
        const n = mine.reduce((a2, x) => a2 + x.n, 0);
        return n ? Math.max(0, 1 - mine.reduce((a2, x) => a2 + deadIn(x, dDmg), 0) / n) : 1;
      };
      const defN = def.allocList().reduce((a2, it) => { const sg = segM.find((x) => x.key === it.key); const k = def.engagedCnt[it.key] === undefined ? it.n : Math.min(def.engagedCnt[it.key], it.n); return a2 + Math.max(0, Math.min(k, it.n - (sg ? deadIn(sg, dDmg) : 0))); }, 0);
      tNow(segA, aDmg, AD);
      const DW = meleeOf(def, def.group(), aliveOf, ctxB, AD, attKws, (x) => useW(def, x));
      const by = {};
      DW.forEach((x) => {
        if (x.n <= 1e-9) return;
        const b = buffWeapon(def, x, ctxB, attKws);
        const r = attack(x, b, AD, ctxB);
        if (!by[x.base] || r.damage > by[x.base].damage) by[x.base] = r;
      });
      // the defender's own fight-phase mortal wounds (Drain Life...) happen in this fight too
      const rows = Object.values(by).concat(mwRows('fight', defN, def, AD));
      const k0 = killsOf(segA, aDmg);
      allocate(rows, segA, aDmg);
      settle(segA, aDmg);
      const kills = killsOf(segA, aDmg) - k0;
      const dk0 = killsOf(segM, dDmg);
      const hz = hazard(def, rows, segM, dDmg);
      const dSelf = killsOf(segM, dDmg) - dk0;
      defSelfKills = dSelf;
      const survivors = DR.models - killsOf(segM, dDmg) + dSelf;
      const r = phase(defFirst ? 'Defender fights first' : 'Defender fights back', rows, AD,
        (defFirst ? whyFirst + ' ' : '') +
        (survivors > 0 ? 'Models still standing: ' + survivors + ' of ' + DR.models + '; fighting (in Engagement Range): ' + defN + '.' : 'No models are left to fight back.') + hazNote(hz), kills, dmgTotal(aDmg));
      out.appendChild(r.el);
      if (defFirst) selfHurt();
    };
    const lossCard = () => {
      if (!(st.shoot || fights)) return;
      const c = mk('div', 'sim-card');
      c.appendChild(mk('div', 'sim-card-head static', 'Defender losses from the attack'));
      const parts = [];
      if (st.shoot) parts.push('shooting <strong>' + shootKills + '</strong>');
      if (chargeAtt.rows.length) parts.push('charge <strong>' + chargeKills + '</strong>');
      if (fights) parts.push('fight <strong>' + meleeKills + '</strong>');
      const tot = shootKills + chargeKills + meleeKills;
      const per = segM.filter((sg) => dDmg[sg.key] > 0).map((sg) => { const d = deadIn(sg, dDmg); const extra = dDmg[sg.key] - d * sg.W; return esc(sg.label) + ' ' + d + '/' + sg.n + ' destroyed' + (extra > 0 && d < sg.n ? ' (one has lost ' + extra + ' wound' + (extra === 1 ? '' : 's') + ')' : ''); });
      c.appendChild(mk('div', 'sim-total', 'Models destroyed: ' + parts.join(' · ') + '<br>Total <strong>' + tot + '</strong> of ' + DR.models + ', <strong>' + (DR.models - tot) + '</strong> left' +
        (per.length ? '<br><small>By allocation order: ' + per.join(' · ') + '</small>' : '')));
      out.appendChild(c);
    };
    if (defFirst) { defFight(); attFight(); lossCard(); }
    else {
      if (fights) attFight();
      lossCard();
      if (fights && st.fightBack) defFight();
    }
    // ----- healing and resurrection at the end, for both sides -----
    const healOf = (side, D) => {
      const out2 = { wounds: 0, list: [] };
      if (!D) return out2;
      const group = side.group();
      rulesOf(side).forEach((r) => {
        if (!ruleOn(side, r)) return;
        r.effs.forEach((e) => {
          if ((e.t !== 'heal' && e.t !== 'revive') || !group.some((g) => effReaches(r, e, g, group, r.text))) return;
          const v = avgDice(e.v);
          const w = e.t === 'revive' ? v * D.W : e.full ? v : Math.min(v, Math.max(0, D.W - 1));
          if (w <= 0) return;
          out2.wounds += w;
          out2.list.push(r.name + ': ' + effLabel(e).replace(/ \(.*\)$/, '') + ' (about ' + f1(w) + ' wounds back)');
        });
      });
      return out2;
    };
    // healing and resurrection happen at the start of a player's turn: the defender's turn comes next
    let dFinal = dDmg;
    const aFinal = aDmg;
    if (st.heal) {
      const hd = healOf(def, DR);
      hd.wounds = Math.round(hd.wounds);
      dFinal = healed(segM, dDmg, hd.wounds);
      const c = mk('div', 'sim-card');
      c.appendChild(mk('div', 'sim-card-head static', 'Start of the defender\'s turn: healing and resurrection'));
      const l = mk('div', 'sim-total');
      let txt = '<strong>Defender (' + esc(def.unit.name) + '):</strong> ';
      if (!hd.list.length) txt += 'nothing to heal with the rules it has ticked';
      else txt += esc(hd.list.join(' · ')) + ' → ' + hd.wounds + ' wounds back<br>' + dmgTotal(dDmg) + ' damage → ' + dmgTotal(dFinal) + ' (' + killsOf(segM, dDmg) + ' → ' + killsOf(segM, dFinal) + ' models destroyed)';
      l.innerHTML = txt;
      c.appendChild(l);
      c.appendChild(mk('p', 'sim-note', 'Rules that heal or bring models back work at the start of their owner\'s turn (Command phase), so they come before the defender attacks in the next fight. The attacker healed at the start of this turn, before this fight.'));
      out.appendChild(c);
    }
    const grand = mk('div', 'sim-grand sim-grand-row');
    const dKill = killsOf(segM, dFinal);
    // the attacker's losses: from fighting back, or only from Overwatch
    const aSegsF = AD ? segA : (segOW || (dmgTotal(aDmg) ? segSelf : null));
    const aModels = aSegsF ? aSegsF.reduce((a2, sg) => a2 + sg.n, 0) : 0;
    const aKill = aSegsF ? killsOf(aSegsF, aFinal) : 0;
    grand.innerHTML = '<div>Defender: <strong>' + dKill + '</strong> of ' + DR.models + ' models destroyed (' + dmgTotal(dFinal) + ' wound' + (dmgTotal(dFinal) === 1 ? '' : 's') + ' lost)' +
      (aSegsF ? '<br>Attacker: <strong>' + aKill + '</strong> of ' + aModels + ' models destroyed (' + dmgTotal(aFinal) + ' wound' + (dmgTotal(aFinal) === 1 ? '' : 's') + ' lost)' : '') + '</div>';
    // Next fight: the losses stay, and the player whose turn it is now (the defender) attacks
    const next = mk('button', 'sim-next', 'Next fight ▸');
    next.type = 'button';
    const wiped = dKill >= DR.models || (aSegsF && aKill >= aModels);
    next.disabled = wiped;
    next.title = wiped ? 'A unit was destroyed: there is no next fight.' : 'Keep the losses and let the defender attack next';
    next.addEventListener('click', () => {
      lastFight = { dSegs: segM, dDmg: dFinal, aSegs: AD ? segA : segsOf(att, ctxM, oppKws), aDmg: aFinal, fought: fights };
      document.dispatchEvent(new Event('sim-next'));
    });
    grand.appendChild(next);
    out.appendChild(grand);
    out.appendChild(mk('p', 'sim-note', 'Averages with the buffed profiles: army, detachment, leader, enhancement and unit rules ticked under Rules in effect are counted, with Hit and Wound modifiers capped at +1/-1. Dice use their average result (6 D6 count as 1+2+3+4+5+6 = 21), and every step is rounded to whole dice and whole wounds. After all the shooting, all the fighting and the fight back, the damage is rounded to whole wounds and only whole models are destroyed; a model that is not destroyed keeps its lost wounds. Tick or untick Charge made to say whether the charge happened (a charge over 12" is impossible). Damage goes to the defender’s models in the order set under Damage allocation; the defender fights back with the models left.'));
  }

  loadJson('index.json').then((idx) => {
    index = idx;
    root.innerHTML = '';
    const att = makeSide('att');
    const def = makeSide('def');
    const st = situation(att);
    S = { att, def, st };
    const grid = mk('div', 'sim-grid');
    grid.append(att.box, def.box);
    root.appendChild(grid);
    // earlier fights stay above the current one
    const hist = mk('div', 'sim-history');
    root.appendChild(hist);
    const out = mk('section', 'sim-out');
    root.appendChild(out);
    // one Reset fights button, next to the arrow of Fight 1
    function placeReset() {
      root.querySelectorAll('.sim-reset').forEach((x) => x.remove());
      const first = hist.querySelector('.sim-past .sim-out-head');
      if (!first) return;
      const rb = mk('button', 'sim-reset', '↺ Reset fights');
      rb.type = 'button';
      rb.title = 'Undo all losses and start again from Fight 1 (your choices stay)';
      rb.addEventListener('click', (ev) => { ev.stopPropagation(); document.dispatchEvent(new Event('sim-reset')); });
      rb.addEventListener('keydown', (ev) => ev.stopPropagation());
      first.insertBefore(rb, first.querySelector('.sim-chev'));
    }
    // click a past fight's heading to open or close it
    function bindPast(snap) {
      const head = snap.querySelector('.sim-out-head');
      if (!head) return;
      const tog = () => snap.classList.toggle('closed');
      head.addEventListener('click', tog);
      head.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); tog(); } });
    }
    // Next fight: keep the losses and switch sides, so the unit whose turn it is now attacks
    document.addEventListener('sim-next', async () => {
      if (swapping || !lastFight) return;
      swapping = true;
      // keep this fight's result in the history
      const snap = out.cloneNode(true);
      snap.classList.add('sim-past');
      snap.querySelectorAll('.sim-next, .sim-reset, .sim-made input').forEach((x) => { if (x.matches('input')) x.disabled = true; else x.remove(); });
      const h2 = snap.querySelector('.sim-out-head h2');
      if (h2) h2.textContent = 'Fight ' + (st.round || 1) + ': ' + (att.unit ? att.unit.name : '') + ' → ' + (def.unit ? def.unit.name : '');
      // earlier fights fold up; click a heading to open or close it
      hist.querySelectorAll('.sim-past').forEach((x) => x.classList.add('closed'));
      snap.classList.add('closed');
      const head = snap.querySelector('.sim-out-head');
      if (head && !head.querySelector('.sim-chev')) { head.insertAdjacentHTML('beforeend', chevSvg); head.setAttribute('role', 'button'); head.tabIndex = 0; }
      bindPast(snap);
      hist.appendChild(snap);
      try {
        // remember how things were before the first fight, for Reset fights
        if ((st.round || 1) === 1) {
          const stCopy = {};
          Object.keys(st).forEach((k) => { if (k !== '_refresh' && k !== 'fight1') stCopy[k] = st[k]; });
          st.fight1 = { att: att.getState(), def: def.getState(), st: JSON.parse(JSON.stringify(stCopy)) };
        }
        const a = afterLosses(att.getState(), lastFight.aSegs, lastFight.aDmg);
        const d = afterLosses(def.getState(), lastFight.dSegs, lastFight.dDmg);
        await att.setState(d);
        await def.setState(a);
        st.round = (st.round || 1) + 1;
        st.resultClosed = false;   // the new fight starts open
        // they fought in close combat, so they are still locked in it: no charge needed next time
        if (lastFight.fought) { st.engaged = true; if (st._refresh) st._refresh(); }
      } catch (e) { console.error(e); }
      swapping = false;
      lastFight = null;
      refresh();
      // show the new fight, not the first one
      try { out.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {}
    });
    document.addEventListener('sim-reset', async () => {
      if (swapping) return;
      swapping = true;
      // no record of how Fight 1 started (fights begun before this button existed): keep the units as they are now, drop the history
      if (!st.fight1) {
        st.round = 1; st.resultClosed = false; st.engaged = false;
        att.carry = {}; def.carry = {};
        if (st._refresh) st._refresh();
        hist.innerHTML = '';
        swapping = false;
        lastFight = null;
        refresh();
        return;
      }
      try {
        const f = st.fight1;
        await att.setState(Object.assign({}, f.att, { keepStrats: true }));
        await def.setState(Object.assign({}, f.def, { keepStrats: true }));
        Object.keys(f.st).forEach((k) => { st[k] = f.st[k]; });
        st.round = 1; st.resultClosed = false; delete st.fight1;
        if (st._refresh) st._refresh();
        hist.innerHTML = '';
      } catch (e) { console.error(e); }
      swapping = false;
      lastFight = null;
      refresh();
    });
    // Switch sides: the attacker's choices go to the defender and the other way round; the Situation stays
    let swapping = false;
    document.addEventListener('sim-swap', async () => {
      if (swapping) return;
      swapping = true;
      try {
        const a = att.getState(), d = def.getState();
        await att.setState(d);
        await def.setState(a);
      } catch (e) { console.error(e); }
      swapping = false;
      refresh();
    });
    const refresh = () => {
      if ((st.round || 1) === 1 && hist.children.length) hist.innerHTML = '';   // a new fight: clear the history
      // one side failing must not stop the other side or the result from showing
      [att, def].forEach((s) => {
        try { s.renderProfiles(); } catch (e) { console.error(e); }
        try { s.renderRules(); } catch (e) { console.error(e); }
        try { s.renderAlloc(); } catch (e) { console.error(e); }
        try { s.renderEng(); } catch (e) { console.error(e); }
        try { s.renderStrats(); } catch (e) { console.error(e); }
      });
      try { simulate(att, def, st, out); } catch (e) { console.error(e); }
      placeReset();
      saveSession();
    };
    // ----- this tab's simulation is kept in sessionStorage: a reload brings it back, closing the tab forgets it -----
    const SESSION_KEY = 'combatSim';
    let restoring = false;
    function saveSession() {
      if (restoring) return;
      try {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify({ v: 1, att: att.getState(), def: def.getState(), st, hist: hist.innerHTML }));
      } catch (e) { /* storage full or blocked: the page still works without it */ }
    }
    async function restoreSession() {
      let saved = null;
      try { saved = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null'); } catch (e) { saved = null; }
      if (!saved || saved.v !== 1) return;
      restoring = true;
      try {
        if (saved.att && saved.att.fac) await att.setState(Object.assign({}, saved.att, { keepStrats: true }));
        if (saved.def && saved.def.fac) await def.setState(Object.assign({}, saved.def, { keepStrats: true }));
        Object.keys(saved.st || {}).forEach((k) => { if (k !== '_refresh') st[k] = saved.st[k]; });
        if (st._refresh) st._refresh();
        if (saved.hist) { hist.innerHTML = saved.hist; hist.querySelectorAll('.sim-past').forEach(bindPast); }
      } catch (e) { console.error(e); }
      restoring = false;
    }
    document.addEventListener('sim-change', refresh);
    document.addEventListener('sim-save', saveSession);
    restoreSession().then(refresh);
  }).catch((e) => { console.error(e); root.textContent = DATA_ERROR; });
}
