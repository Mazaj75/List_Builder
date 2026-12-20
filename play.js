// Play: set up a game (Warhammer 40,000 or Combat Patrol), generate the missions and the battlefield,
// then keep score and a log while you play. Games are kept in this browser (localStorage, key "games").
if (document.getElementById('PlayRoot')) {
  const root = document.getElementById('PlayRoot');
  const mk = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
  const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const render = (t) => (typeof plainTerms === 'function' ? plainTerms(t) : esc(t));
  const chev = '<svg class="sim-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const d6 = () => 1 + Math.floor(Math.random() * 6);
  const pickOne = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const btn = (label, cls, fn) => { const b = mk('button', 'pl-btn' + (cls ? ' ' + cls : ''), label); b.type = 'button'; if (fn) b.addEventListener('click', fn); return b; };
  const DISPOS = ['Take and Hold', 'Purge the Foe', 'Disruption', 'Reconnaissance', 'Priority Assets'];
  const ROUNDS = 5;
  const homeFilter = { name: '', from: '', to: '', fromText: '', toText: '' };   // the games filter on the Play page (kept while the page is open)
  const secClosed = new Set();   // secondary cards the player has folded away (kept while the page is open)

  // ----- storage -----
  const readGames = () => { try { return JSON.parse(localStorage.getItem('games') || '[]'); } catch (e) { return []; } };
  const writeGames = (g) => { try { localStorage.setItem('games', JSON.stringify(g)); return true; } catch (e) { return false; } };
  const readLists = () => { try { return JSON.parse(localStorage.getItem('lists') || '[]'); } catch (e) { return []; } };
  function saveGame(g) {
    g.updated = new Date().toISOString();
    const all = readGames();
    const i = all.findIndex((x) => x.id === g.id);
    if (i >= 0) all[i] = g; else all.unshift(g);
    writeGames(all);
  }
  const newId = () => 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  // ----- shared data -----
  let rbP = null, layP = null, idxP = null, patP = null;
  const rulebook = () => (rbP = rbP || loadJson('rules/rulebook-40k.json'));
  const layouts = () => (layP = layP || loadJson('rules/layout-maps-40k.json').then((d) => d.layouts || {}));
  const factionIndex = () => (idxP = idxP || loadJson('index.json'));
  const patrolIndex = () => (patP = patP || loadJson('patrols.json'));
  const files = {};
  const file = (f) => (files[f] = files[f] || loadJson(f));
  async function findFaction(id) {
    const idx = await factionIndex();
    for (const g of idx.groups) { const f = g.factions.find((x) => x.id === id); if (f) return f; }
    return null;
  }
  async function patrolList() {
    const idx = await patrolIndex();
    const out = [];
    (idx.groups || []).forEach((g) => (g.factions || []).forEach((f) => out.push(f)));
    return out;
  }
  // what a saved list holds: name, faction, points, force disposition and its units
  async function listInfo(list) {
    const info = { name: list.name || 'Unnamed list', faction: '', points: typeof list.total === 'number' ? list.total : null, dispo: '', units: [] };
    const fac = await findFaction(list.factionId).catch(() => null);
    if (fac) info.faction = fac.name;
    if (fac && fac.file) {
      const data = await file(fac.file).catch(() => null);
      if (data) {
        const names = {}, pts = {};
        data.categories.forEach((c) => c.units.forEach((u) => { names[u.id] = u.name; pts[u.id] = u.points; }));
        (data.enhancements || []).forEach((e) => { names[e.id] = e.name; pts[e.id] = e.points; });
        info.units = (list.units || []).map((u) => (names[u.unit] || u.unit) + (u.enh && names[u.enh] ? ' (' + names[u.enh] + ')' : ''));
        if (info.points === null) info.points = (list.units || []).reduce((s, u) => s + (pts[u.unit] || 0) + (u.enh ? pts[u.enh] || 0 : 0), 0);
        const entry = (list.config || []).find((e) => e.type === 'dispo' && e.dispo);
        const dId = entry ? entry.dispo : list.dispo;
        const detEntry = (list.config || []).find((e) => e.type === 'detachment');
        const detIds = detEntry ? detEntry.picks || [] : list.detachments || [];
        const dets = (data.detachments || []).filter((x) => detIds.includes(x.id));
        info.detachment = dets.map((x) => x.name).join(', ');
        const d = dId && (data.dispositions || []).find((x) => x.id === dId);
        if (d) info.dispo = d.name;
        info.allowed = typeof allowedDispositions === 'function' ? allowedDispositions(data, dets) : [];
        if (!d && info.allowed.length === 1) info.dispo = info.allowed[0].name;
      }
    }
    return info;
  }

  // what a pasted list holds: faction (from its name in the text), detachment, Force Disposition, units and points
  async function readPasted(text, factionId) {
    const idx = await factionIndex();
    const all = idx.groups.flatMap((g) => g.factions).filter((f) => f.file);
    const T = importNorm(text);
    let fac = factionId ? all.find((f) => f.id === factionId) : null;
    if (!fac) fac = all.filter((f) => T.includes(importNorm(f.name))).sort((a, b) => b.name.length - a.name.length)[0] || null;
    const out = { faction: fac, detIds: [], dispo: '', units: [], points: null };
    if (!fac) return out;
    const [data, sizes] = await Promise.all([file(fac.file), loadJson('battle-sizes.json').catch(() => ({ sizes: [] }))]);
    out.data = data;
    let parsed = null;
    try { parsed = typeof parseList === 'function' ? parseList(text, data, {}, sizes, 2000) : null; } catch (e) { parsed = null; }
    if (parsed) {
      out.detIds = parsed.detachments || [];
      const names = {};
      data.categories.forEach((c) => c.units.forEach((u) => { names[u.id] = u.name; }));
      out.units = (parsed.units || []).map((u) => names[u.unit] || u.unit);
      const d = parsed.dispo && (data.dispositions || []).find((x) => x.id === parsed.dispo);
      if (d) out.dispo = d.name;
    }
    if (!out.dispo) {
      const dets = (data.detachments || []).filter((x) => out.detIds.includes(x.id));
      const allowed = typeof allowedDispositions === 'function' && dets.length ? allowedDispositions(data, dets) : [];
      if (allowed.length === 1) out.dispo = allowed[0].name;
    }
    // the total: the list's own header line ("Name (1995 points)", "Xenos - Necrons - Name - [1995 pts]"),
    // otherwise the points of the unit lines added up (SHORT has no total, and its first unit line is not one)
    const unitNames = new Set();
    data.categories.forEach((c) => c.units.forEach((u) => unitNames.add(importNorm(u.name))));
    const unitLine = (l) => unitNames.has(importNorm(l.replace(/^\s*(?:[•*\-+]\s*)?(?:Char\d+:\s*)?(?:\d+\s*x\s+)?/i, '').split(/\s*[([]\s*[\d,.]+\s*(?:pts|points)/i)[0].trim()));
    const ptsIn = (l) => { const q = /[([]\s*([\d,.]+)\s*(?:pts|points)\b/i.exec(l); return q ? Number(q[1].replace(/[,.]/g, '')) || 0 : 0; };
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    const first = lines[0] || '';
    if (first && !unitLine(first) && !/^(incursion|strike force|onslaught|combat patrol)\b/i.test(first) && ptsIn(first)) out.points = ptsIn(first);
    if (!out.points) {
      const sum = lines.filter(unitLine).reduce((a, l) => a + ptsIn(l), 0);
      if (sum) out.points = sum;
    }
    return out;
  }

  // a pop-up in the site's own style; resolves true for the main button, false otherwise
  function ask(opts) {
    return new Promise((resolve) => {
      const ov = mk('div', 'term-overlay');
      const box = mk('div', 'term-pop pl-pop' + (opts.warn ? ' pl-pop-warn' : ''));
      box.setAttribute('role', 'alertdialog');
      box.setAttribute('aria-modal', 'true');
      const head = mk('div', 'term-pop-head');
      head.appendChild(mk('div', 'term-pop-title', (opts.warn ? '<span class="pl-pop-icon" aria-hidden="true">⚠</span>' : '') + esc(opts.title)));
      const x = mk('button', 'term-pop-close', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4l16 16M20 4L4 20" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="square"/></svg>');
      x.type = 'button';
      x.setAttribute('aria-label', 'Close');
      head.appendChild(x);
      box.appendChild(head);
      const body = mk('div', 'pl-pop-body');
      if (opts.html) body.innerHTML = opts.html; else body.appendChild(mk('p', 'term-pop-text', esc(opts.text || '')));
      box.appendChild(body);
      const row = mk('div', 'pl-pop-btns');
      let done = false;
      const close = (v) => { if (done) return; done = true; ov.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
      const onKey = (e) => { if (e.key === 'Escape') close(false); };
      if (opts.cancel !== false) row.appendChild(btn(opts.cancel || 'Cancel', '', () => close(false)));
      const okB = btn(opts.ok || 'OK', 'pl-primary' + (opts.danger ? ' pl-danger' : ''), () => close(true));
      row.appendChild(okB);
      box.appendChild(row);
      ov.appendChild(box);
      x.addEventListener('click', () => close(false));
      ov.addEventListener('click', (e) => { if (e.target === ov) close(false); });
      document.addEventListener('keydown', onKey);
      document.body.appendChild(ov);
      okB.focus();
    });
  }

  // ----- small pieces -----
  function card(title, open, sub) {
    const c = mk('section', 'sim-card cp-box pl-card' + (open ? '' : ' closed'));
    const h = mk('div', 'sim-card-head cp-head', '<span>' + esc(title) + '</span>' + (sub ? '<small class="cp-sub">' + esc(sub) + '</small>' : '') + chev);
    h.setAttribute('role', 'button');
    h.tabIndex = 0;
    const tog = () => c.classList.toggle('closed');
    h.addEventListener('click', tog);
    h.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tog(); } });
    const body = mk('div', 'cp-body pl-body');
    c.append(h, body);
    return { card: c, body, head: h };
  }
  function field(label, control) {
    const l = mk('label', 'pl-field', '<span>' + esc(label) + '</span>');
    l.appendChild(control);
    return l;
  }
  function select(options, value) {
    const s = mk('select', 'sim-input');
    options.forEach(([v, t]) => { const o = mk('option'); o.value = v; o.textContent = t; s.appendChild(o); });
    if (value !== undefined) s.value = value;
    return s;
  }
  function input(type, value, ph) {
    const i = mk(type === 'textarea' ? 'textarea' : 'input', 'sim-input');
    if (type !== 'textarea') i.type = type;
    if (value !== undefined && value !== null) i.value = value;
    if (ph) i.placeholder = ph;
    return i;
  }
  // a mission card in the same look as the Rules page (40K format: n, g, a; patrol format: name, groups, action)
  function missionEl(M, tag) {
    const el = mk('div', 'rule-item rb-item rb-mission');
    const name = M.n || M.name;
    el.appendChild(mk('div', 'rule-title', esc(name) + (tag ? ' <span class="cp-tag">' + esc(tag) + '</span>' : '')));
    const pre = M.pre || M.setup;
    if (pre) el.appendChild(mk('p', 'cp-msetup', render(pre)));
    if (M.t) el.appendChild(mk('p', 'rule-text', render(M.t)));
    if (M.text && !M.groups) el.appendChild(mk('p', 'rule-text', render(M.text)));
    const groups = M.g ? M.g.map(([when, rows]) => ({ when, rows: rows.map(([text, vp]) => ({ text, vp })) })) : (M.groups || []);
    groups.forEach((g) => {
      const grp = mk('div', 'cp-mgroup');
      grp.appendChild(mk('div', 'cp-mwhen', esc(g.when)));
      g.rows.forEach((r) => {
        const row = mk('div', 'cp-mrow');
        row.appendChild(mk('span', 'cp-mtext', render(r.text)));
        row.appendChild(mk('span', 'cp-vp', esc(r.vp) + '<small>VP</small>'));
        grp.appendChild(row);
      });
      el.appendChild(grp);
    });
    const A = M.a || M.action;
    if (A) {
      const act = mk('div', 'cp-mgroup cp-maction');
      act.appendChild(mk('div', 'cp-mwhen', 'Action: ' + esc(A.name)));
      [['Starts', A.starts], ['Units', A.units], ['Limit', A.limit], ['Completes', A.completes], ['Effect', A.effect]].forEach(([k, v]) => { if (v) act.appendChild(mk('p', 'cp-mline', '<b>' + k + ':</b> ' + render(v))); });
      el.appendChild(act);
    }
    return el;
  }
  const fmtTime = (iso) => { try { return new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } };
  const sum = (a) => (a || []).reduce((s, v) => s + (Number(v) || 0), 0);
  const total = (g, side) => sum(g.vp[side].p) + sum(g.vp[side].s) + (g.painted[side] ? 10 : 0);
  const who = (g, side) => (side === 'me' ? (g.me.label || 'You') : (g.opp.label || 'Opponent'));
  const isYou = (g, side) => who(g, side) === 'You';
  // "You score" / "Anna scores"
  const does = (g, side, verb) => who(g, side) + ' ' + (isYou(g, side) ? ({ goes: 'go', won: 'won' }[verb] || verb.replace(/s$/, '')) : verb);
  const whose = (g, side) => (isYou(g, side) ? 'Your' : who(g, side) + '\'s');

  // a typed date as yyyy-mm-dd; a month or a year counts from its first day (from) or to its last day (to)
  function parseDay(text, end) {
    const t = String(text || '').trim();
    if (!t) return '';
    const pad = (n) => String(n).padStart(2, '0');
    const ok = (y, m, d) => { const x = new Date(y, m - 1, d); return x.getFullYear() === y && x.getMonth() === m - 1 && x.getDate() === d; };
    const last = (y, m) => new Date(y, m, 0).getDate();
    let m;
    if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t))) { const [y, mo, d] = [+m[1], +m[2], +m[3]]; return ok(y, mo, d) ? y + '-' + pad(mo) + '-' + pad(d) : null; }
    const parts = t.split(/[.\/\s-]+/).filter(Boolean).map(Number);
    if (parts.some((n) => !Number.isInteger(n))) return null;
    const year = new Date().getFullYear();
    const fixY = (y) => (y < 100 ? 2000 + y : y);
    if (parts.length === 3) { const [d, mo, y0] = parts; const y = fixY(y0); return ok(y, mo, d) ? y + '-' + pad(mo) + '-' + pad(d) : null; }
    if (parts.length === 2) {
      if (parts[1] > 31) { const [mo, y0] = parts; const y = fixY(y0); if (mo < 1 || mo > 12) return null; return y + '-' + pad(mo) + '-' + pad(end === 'to' ? last(y, mo) : 1); }
      const [d, mo] = parts; return ok(year, mo, d) ? year + '-' + pad(mo) + '-' + pad(d) : null;
    }
    if (parts.length === 1 && parts[0] >= 1900 && parts[0] < 2200) return parts[0] + (end === 'to' ? '-12-31' : '-01-01');
    return null;
  }

  // ===== home: start a game or continue one =====
  function showHome() {
    root.innerHTML = '';
    root.appendChild(mk('section', 'cp-title', '<h1>Play</h1><div class="cp-meta">Set up a game, generate the missions and the battlefield, then keep score as you play</div>'));
    const pick = mk('div', 'pl-modes');
    [['40k', 'Warhammer 40,000', 'Your army list against your opponent\'s. Force Dispositions decide the missions, with a recommended terrain layout.', 'pl-mode-40k'],
      ['cp', 'Combat Patrol', 'One Combat Patrol each. Roll for the layout; each patrol brings its own mission.', 'pl-mode-cp']].forEach(([id, t, d, cls]) => {
      const b = mk('button', 'pl-mode ' + cls, '<b>' + esc(t) + '</b><span>' + esc(d) + '</span>');
      b.type = 'button';
      b.addEventListener('click', () => { location.hash = 'new-' + id; });
      pick.appendChild(b);
    });
    root.appendChild(pick);
    const games = readGames();
    const c = card('Your games', true, games.length ? games.length + (games.length === 1 ? ' game' : ' games') : '');
    // filter: a player's name, and a date range (either end can be left empty)
    const fRow = mk('div', 'pl-filter');
    const fName = input('search', homeFilter.name, 'Player name');
    // dates are typed like 20.12.2026 or 20. 12. 2026 (also 20.12. for this year, 12.2026 for a month, 2026 for a year);
    // the calendar button next to each box picks a day instead
    const dateBox = (k) => {
      const wrap = mk('div', 'pl-datebox');
      const t = input('text', homeFilter[k + 'Text'] || '', k === 'from' ? 'e.g. 1.11.2026' : 'e.g. 20.12.2026');
      t.inputMode = 'numeric';
      t.setAttribute('aria-label', k === 'from' ? 'From date' : 'To date');
      const pick = mk('input'); pick.type = 'date'; pick.className = 'pl-datepick'; pick.tabIndex = -1; pick.setAttribute('aria-hidden', 'true');
      const cal = btn('<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 2v2H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2V2h-2v2H9V2zm-2 7h14v10H5z" fill="currentColor"/></svg>', 'pl-calbtn', () => { try { pick.showPicker(); } catch (e) { pick.focus(); pick.click(); } });
      cal.setAttribute('aria-label', 'Pick a date');
      const apply = () => {
        const r = parseDay(t.value, k);
        t.classList.toggle('pl-bad', !!t.value.trim() && !r);
        homeFilter[k] = r || '';
        homeFilter[k + 'Text'] = t.value;
        drawCols();
      };
      t.addEventListener('input', apply);
      pick.addEventListener('change', () => { if (!pick.value) return; const [y, m, d] = pick.value.split('-'); t.value = (+d) + '. ' + (+m) + '. ' + y; apply(); });
      wrap.append(t, cal, pick);
      wrap.clearIt = () => { t.value = ''; t.classList.remove('pl-bad'); homeFilter[k + 'Text'] = ''; };
      return wrap;
    };
    const fFrom = dateBox('from');
    const fTo = dateBox('to');
    const fClear = btn('Clear', '', () => { homeFilter.name = homeFilter.from = homeFilter.to = ''; fName.value = ''; fFrom.clearIt(); fTo.clearIt(); drawCols(); });
    fRow.append(field('Player', fName), field('From', fFrom), field('To', fTo), fClear);
    if (games.length) c.body.appendChild(fRow);
    const cols = mk('div', 'pl-gamecols');
    c.body.appendChild(cols);
    const dayOf = (iso) => { const d = new Date(iso); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
    const matches = (g) => {
      const q = homeFilter.name.trim().toLowerCase();
      if (q && ![who(g, 'me'), who(g, 'opp')].some((n) => n.toLowerCase().includes(q))) return false;
      const d = dayOf(g.created);
      if (homeFilter.from && d < homeFilter.from) return false;
      if (homeFilter.to && d > homeFilter.to) return false;
      return true;
    };
    const drawCols = () => {
      cols.innerHTML = '';
      const shown = games.filter(matches);
      const filtering = !!(homeFilter.name.trim() || homeFilter.from || homeFilter.to);
      fClear.hidden = !filtering;
    [['40k', 'Warhammer 40,000'], ['cp', 'Combat Patrol']].forEach(([mode, title]) => {
      const col = mk('div', 'pl-gamecol');
      const mine = shown.filter((g) => (g.mode === 'cp' ? 'cp' : '40k') === mode);
      col.appendChild(mk('div', 'pl-gamecol-title', esc(title) + ' <small>' + mine.length + (mine.length === 1 ? ' game' : ' games') + '</small>'));
      if (!mine.length) col.appendChild(mk('p', 'sim-note', filtering ? 'No ' + title + ' games match the filter.' : 'No ' + title + ' games yet.'));
      mine.forEach((g) => {
        const row = mk('div', 'pl-game');
        const a = total(g, 'me'), b = total(g, 'opp');
        const state = g.status === 'done' ? (a > b ? 'Won' : a < b ? 'Lost' : 'Draw') : 'Round ' + g.round + ' of ' + ROUNDS;
        const made = (() => { try { return new Date(g.created).toLocaleString([], { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } })();
        const info = mk('button', 'pl-game-main', '<span class="pl-game-top"><b>' + esc(who(g, 'me')) + ' vs ' + esc(who(g, 'opp')) + '</b><small>' + esc(made) + '</small></span>' +
          '<span>' + esc(state) + ' · ' + a + '–' + b + ' VP</span>');
        info.type = 'button';
        info.addEventListener('click', () => { location.hash = 'g=' + g.id; });
        const del = btn('Delete', 'pl-del', async () => {
          if (!(await ask({ title: 'Delete this game?', text: who(g, 'me') + ' vs ' + who(g, 'opp') + ' and its whole log will be deleted. This can\'t be undone.', ok: 'Delete', danger: true }))) return;
          writeGames(readGames().filter((x) => x.id !== g.id));
          showHome();
        });
        del.setAttribute('aria-label', 'Delete game');
        row.append(info, del);
        col.appendChild(row);
      });
      cols.appendChild(col);
    });
    };
    fName.addEventListener('input', () => { homeFilter.name = fName.value; drawCols(); });
    drawCols();
    root.appendChild(c.card);
  }

  // ===== setup =====
  async function showSetup(mode) {
    root.innerHTML = '';
    const page = mk('div', 'pl-narrow');
    root.appendChild(page);
    const top = mk('div', 'cp-top');
    top.appendChild(btn('‹ Back', 'cp-back', () => { location.hash = ''; }));
    page.appendChild(top);
    page.appendChild(mk('section', 'cp-title', '<h1>' + (mode === 'cp' ? 'New Combat Patrol game' : 'New Warhammer 40,000 game') + '</h1>'));
    const form = mk('div', 'pl-setup');
    page.appendChild(form);
    const sides = {};
    if (mode === 'cp') {
      const pidx = await patrolIndex().catch(() => ({ groups: [] }));
      const groups = (pidx.groups || []).filter((gr) => (gr.factions || []).length);
      const pats = [];
      groups.forEach((gr) => gr.factions.forEach((f) => pats.push(Object.assign({ group: gr.name }, f))));
      let last = 0;
      try { const c = sessionStorage.getItem('cpLast'); const i = pats.findIndex((f) => c && (f.id === c || f.file.includes(c))); if (i >= 0) last = i; } catch (e) { /* no storage */ }
      // the patrol list, grouped (and optionally filtered) by the parent faction: Adeptus Astartes, Imperium, Chaos, Xenos
      const fillPats = (sel, grp, want) => {
        sel.innerHTML = '';
        groups.filter((gr) => !grp || gr.name === grp).forEach((gr) => {
          const og = mk('optgroup'); og.label = gr.name;
          gr.factions.forEach((f) => og.appendChild(Object.assign(mk('option'), { value: f.file, textContent: f.name + ' (' + f.faction + ')' })));
          sel.appendChild(og);
        });
        if (want && [...sel.options].some((o) => o.value === want)) sel.value = want;
      };
      ['me', 'opp'].forEach((side) => {
        const c = card(side === 'me' ? 'Your Combat Patrol' : 'Your opponent\'s Combat Patrol', true);
        const name = input('text', '', side === 'me' ? 'Your name (optional)' : 'Opponent\'s name (optional)');
        const start = pats[side === 'me' ? last : (last === 0 ? 1 : 0)] || pats[0] || {};
        const grpSel = select([['', 'All factions']].concat(groups.map((gr) => [gr.name, gr.name])), '');
        const sel = mk('select', 'sim-input');
        fillPats(sel, '', start.file);
        grpSel.addEventListener('change', () => fillPats(sel, grpSel.value, sel.value));
        c.body.append(field('Player', name), field('Faction group', grpSel), field('Combat Patrol', sel));
        sides[side] = { name, sel };
        form.appendChild(c.card);
      });
      const go = btn('Generate the game', 'pl-primary', async () => {
        go.disabled = true;
        const g = baseGame('cp');
        for (const side of ['me', 'opp']) {
          const f = pats.find((x) => x.file === sides[side].sel.value) || {};
          const d = await file(f.file).catch(() => ({}));
          const p = d.patrol || {};
          g[side] = { label: sides[side].name.value.trim() || (side === 'me' ? 'You' : 'Opponent'), army: p.name || f.name, faction: f.faction, patrolFile: f.file, mission: p.mission || null };
        }
        const roll = d6();
        g.map = { roll, layout: roll <= 2 ? 'A' : roll <= 4 ? 'B' : 'C' };
        g.map.img = 'images/layouts/cp-layout-' + g.map.layout.toLowerCase() + '.webp';
        g.cp = { me: 0, opp: 0 };
        addLog(g, 'Game created: ' + g.me.army + ' vs ' + g.opp.army + '.');
        addLog(g, 'Layout roll: ' + roll + ', Layout ' + g.map.layout + '.');
        saveGame(g);
        location.hash = 'g=' + g.id;
      });
      form.appendChild(go);
      return;
    }
    // ----- 40K -----
    const lists = readLists();
    // which faction each saved list belongs to, so the lists can be filtered and grouped by faction
    const facOf = {};
    await Promise.all(lists.map(async (l) => { const f = await findFaction(l.factionId).catch(() => null); facOf[l.id] = f ? f.name : 'Other'; }));
    const facNames = [...new Set(lists.map((l) => facOf[l.id]))].sort((a, b) => a.localeCompare(b));
    const fillLists = (sel, fac) => {
      const keep = sel.value;
      sel.innerHTML = '';
      const shown = lists.filter((l) => !fac || facOf[l.id] === fac);
      const first = mk('option'); first.value = ''; first.textContent = !lists.length ? 'No saved lists yet' : shown.length ? '— pick one of your lists —' : 'No lists for this faction';
      sel.appendChild(first);
      (fac ? [fac] : facNames).forEach((fn) => {
        const mine = shown.filter((l) => facOf[l.id] === fn);
        if (!mine.length) return;
        const grp = mk('optgroup'); grp.label = fn;
        mine.forEach((l) => { const o = mk('option'); o.value = l.id; o.textContent = (l.name || 'Unnamed list') + (typeof l.total === 'number' && l.total ? ' · ' + l.total + ' pts' : ''); grp.appendChild(o); });
        sel.appendChild(grp);
      });
      sel.value = shown.some((l) => l.id === keep) ? keep : '';
    };
    const sizeCard = card('Game size', true);
    const size = select([['1000', 'Incursion – 1000 points'], ['2000', 'Strike Force – 2000 points'], ['custom', 'Custom limit']], '2000');
    const custom = input('number', '', 'Points limit');
    custom.min = '0';
    const customF = field('Points limit', custom);
    sizeCard.body.append(field('Battle size', size), customF);
    form.appendChild(sizeCard.card);
    const limit = () => (size.value === 'custom' ? Number(custom.value) || 0 : Number(size.value));
    const sizeSync = () => { customF.hidden = size.value !== 'custom'; ['me', 'opp'].forEach((sd) => sides[sd] && sides[sd].check()); };
    size.addEventListener('change', sizeSync);
    custom.addEventListener('input', sizeSync);
    customF.hidden = true;
    for (const side of ['me', 'opp']) {
      const c = card(side === 'me' ? 'Your army' : 'Your opponent\'s army', true);
      const name = input('text', '', side === 'me' ? 'Your name (optional)' : 'Opponent\'s name (optional)');
      c.body.appendChild(field('Player', name));
      const how = select([['list', side === 'me' ? 'One of my saved lists' : 'One of my saved lists'], ['text', 'Paste a list']], side === 'me' ? (lists.length ? 'list' : 'text') : 'text');
      c.body.appendChild(field(side === 'me' ? 'Your list' : 'Their list', how));
      const facSel = select([['', 'All factions']].concat(facNames.map((f) => [f, f])), '');
      const sel = mk('select', 'sim-input');
      fillLists(sel, '');
      const fromList = mk('div', 'pl-fromlist');
      fromList.append(field('Faction', facSel), field('Army list', sel));
      facSel.addEventListener('change', () => { fillLists(sel, facSel.value); sel.dispatchEvent(new Event('change')); });
      const pts = input('number', '', 'Points');
      const paste = input('textarea', '', 'Paste the list here: the app\'s export, NewRecruit or similar');
      paste.rows = 6;
      const recog = mk('p', 'pl-listline');
      const facAll = mk('select', 'sim-input');
      facAll.appendChild(Object.assign(mk('option'), { value: '', textContent: '— Faction —' }));
      factionIndex().then((idx) => idx.groups.forEach((gr) => { const og = mk('optgroup'); og.label = gr.name; gr.factions.filter((f) => f.file).forEach((f) => og.appendChild(Object.assign(mk('option'), { value: f.id, textContent: f.name }))); facAll.appendChild(og); })).catch(() => {});
      const detSel = mk('select', 'sim-input');
      const typed = mk('div', 'pl-typed');
      // a field for each thing the pasted list doesn't say; what it does say is only shown
      const facF = field('Faction', facAll);
      const detF = field('Detachment', detSel);
      const ptsF = field('Points', pts);
      const unitsLine = mk('p', 'pl-missline');
      typed.append(field('List', paste), recog, unitsLine, facF, detF, ptsF);
      const showMissing = (r) => {
        const has = !!paste.value.trim();
        facF.hidden = !has || !!(r && r.faction && !facPicked);
        detF.hidden = !has || !facData || !!(r && r.detIds && r.detIds.length && !detPicked);
        ptsF.hidden = !has || !!(r && r.points && !ptsTyped);
        unitsLine.hidden = !(has && r && r.faction && !r.units.length);
        unitsLine.innerHTML = '<b>Units:</b> <span class="pl-warn-inline">none of the units were recognised</span>';
      };
      let facPicked = false, detPicked = false, ptsTyped = false;
      let pasted = { units: [] }, facData = null;
      const fillDets = (ids) => {
        detSel.innerHTML = '';
        detSel.appendChild(Object.assign(mk('option'), { value: '', textContent: facData ? '— Detachment —' : 'Pick the faction first' }));
        ((facData && facData.detachments) || []).forEach((d) => detSel.appendChild(Object.assign(mk('option'), { value: d.id, textContent: d.name })));
        if (ids && ids.length) detSel.value = ids[0];
      };
      fillDets([]);
      const dispoFromDet = () => {
        if (!facData || !detSel.value || typeof allowedDispositions !== 'function') return;
        const allowed = allowedDispositions(facData, facData.detachments.filter((d) => d.id === detSel.value));
        setDispo(allowed.length === 1 ? allowed[0].name : '', allowed);
      };
      let timer = null;
      const readIt = async (factionId) => {
        const text = paste.value;
        if (!text.trim() && !factionId) { recog.textContent = ''; setDispo(null); facPicked = false; ptsTyped = false; showMissing(null); return; }
        const r = await readPasted(text, factionId).catch(() => null);
        if (!r) return;
        pasted = r;
        facData = r.data || null;
        facAll.value = r.faction ? r.faction.id : '';
        fillDets(r.detIds);
        if (r.dispo) setDispo(r.dispo); else if (facData && detSel.value) dispoFromDet(); else setDispo('');
        if (r.points && !ptsTyped) pts.value = r.points;
        if (!r.points && !ptsTyped) pts.value = '';
        detPicked = false;
        const det = facData && detSel.value && r.detIds.length ? facData.detachments.find((d) => d.id === detSel.value) : null;
        const got = [];
        if (r.faction && !facPicked) got.push('<b>' + esc(r.faction.name) + '</b>');
        if (det) got.push(esc(det.name));
        if (r.dispo) got.push(esc(r.dispo));
        if (r.units.length) got.push(r.units.length + ' units');
        if (r.points && !ptsTyped) got.push(r.points + ' pts');
        recog.innerHTML = got.length ? 'Read from the list: ' + got.join(' · ') : '';
        recog.hidden = !got.length;
        showMissing(r);
        check();
      };
      paste.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => readIt(''), 400); });
      facAll.addEventListener('change', () => { facPicked = !!facAll.value; readIt(facAll.value); });
      detSel.addEventListener('change', () => { detPicked = true; if (!pasted.dispo) dispoFromDet(); });
      const summary = mk('div', 'pl-listsum');
      const warn = mk('p', 'pl-warn');
      // the Force Disposition comes from the list; it can only be picked by hand when the list doesn't say
      const dispo = select([['', '— Force Disposition —']].concat(DISPOS.map((d) => [d, d])), '');
      const dispoLine = mk('p', 'pl-dispo');
      const dispoF = field('Force Disposition', dispo);
      const setDispo = (name, allowed) => {
        const opts = (allowed && allowed.length ? allowed.map((a) => a.name || a) : DISPOS);
        dispo.innerHTML = '';
        [['', '— Force Disposition —']].concat(opts.map((d) => [d, d])).forEach(([v, t]) => dispo.appendChild(Object.assign(mk('option'), { value: v, textContent: t })));
        if (name === null || name) { dispo.value = name || ''; dispoLine.hidden = true; dispoF.hidden = true; return; }
        dispo.value = '';
        dispoLine.hidden = true;
        dispoF.hidden = false;
      };
      setDispo(null);
      c.body.append(fromList, typed, summary, warn, dispoLine, dispoF);
      let listPts = null;
      const points = () => (how.value === 'list' ? listPts : (Number(pts.value) || null));
      const check = () => {
        const p2 = points(), lim = limit();
        warn.textContent = p2 && lim && p2 > lim ? '⚠ ' + p2 + ' pts is ' + (p2 - lim) + ' over the ' + lim + ' point limit.' : '';
      };
      pts.addEventListener('input', () => { ptsTyped = !!pts.value; check(); });
      const sync = () => {
        const useList = how.value === 'list';
        fromList.hidden = !useList;
        typed.hidden = useList;
        summary.hidden = !useList;
        if (useList) sel.dispatchEvent(new Event('change')); else readIt('');
        check();
      };
      how.addEventListener('change', sync);
      sync();
      sel.addEventListener('change', async () => {
        summary.innerHTML = '';
        listPts = null;
        check();
        const l = lists.find((x) => x.id === sel.value);
        if (!l) { setDispo(null); return; }
        const info = await listInfo(l);
        listPts = info.points;
        check();
        summary.appendChild(mk('p', 'pl-listline', '<b>' + esc(info.faction || 'Unknown faction') + '</b>' + (info.detachment ? ' · ' + esc(info.detachment) : '') + (info.points !== null ? ' · ' + info.points + ' pts' : '') + ' · ' + info.units.length + ' units' + (info.dispo ? ' · ' + esc(info.dispo) : '')));
        setDispo(info.dispo || '', info.allowed);
      });
      sides[side] = { name, how, sel, pts, paste, dispo, dispoF: () => dispoF, points, check, facAll, detSel, typedInfo: () => ({ pasted, facData }) };
      form.appendChild(c.card);
    }
    const opt = card('Options', true);
    const secMode = select([['tactical', 'Tactical (draw two each turn)'], ['fixed', 'Fixed (pick two for the battle)'], ['none', 'No secondary missions']], 'tactical');
    const twist = select([['none', 'No Twist'], ['random', 'Draw a random Twist']], 'none');
    opt.body.append(field('Secondary missions', secMode), field('Twist', twist));
    form.appendChild(opt.card);
    const err = mk('p', 'pl-err');
    const go = btn('Generate the game', 'pl-primary', async () => {
      err.textContent = '';
      const lim = limit();
      const over = ['me', 'opp'].filter((sd) => sides[sd].points() && lim && sides[sd].points() > lim)
        .map((sd) => (sides[sd].name.value.trim() || (sd === 'me' ? 'Your army' : 'Your opponent\'s army')) + ' is ' + sides[sd].points() + ' pts (' + (sides[sd].points() - lim) + ' over)');
      const noFac = ['me', 'opp'].filter((sd) => sides[sd].how.value === 'text' && sides[sd].paste.value.trim() && !sides[sd].facAll.value);
      if (noFac.length) { err.textContent = (noFac.length === 2 ? 'Neither list says' : (noFac[0] === 'me' ? 'Your list doesn\'t say' : 'Your opponent\'s list doesn\'t say')) + ' which faction it is. Pick it in the army section above.'; return; }
      const missing = ['me', 'opp'].filter((sd) => !sides[sd].dispo.value && !sides[sd].dispoF().hidden);
      if (missing.length) { err.textContent = (missing.length === 2 ? 'Neither list says' : (missing[0] === 'me' ? 'Your list doesn\'t say' : 'Your opponent\'s list doesn\'t say')) + ' which Force Disposition it uses. Pick it in the army section above.'; return; }
      if (over.length && !(await ask({ warn: true, title: 'Over the ' + lim + ' point limit', html: '<ul class="pl-pop-list">' + over.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ul><p class="term-pop-text">You can still start the game. The warning is kept in the game log.</p>', ok: 'Start anyway', cancel: 'Go back' }))) return;
      const d1 = sides.me.dispo.value || pickOne(DISPOS), d2 = sides.opp.dispo.value || pickOne(DISPOS);
      go.disabled = true;
      try {
        const [rb, lay] = await Promise.all([rulebook(), layouts()]);
        const g = baseGame('40k');
        for (const side of ['me', 'opp']) {
          const s = sides[side];
          const useList = s.how.value === 'list';
          const l = useList ? lists.find((x) => x.id === s.sel.value) : null;
          const base = { label: s.name.value.trim() || (side === 'me' ? 'You' : 'Opponent'), dispo: side === 'me' ? d1 : d2 };
          if (l) {
            const info = await listInfo(l);
            Object.assign(base, { listId: l.id, army: info.name, faction: info.faction, detachment: info.detachment, points: info.points, units: info.units });
          } else {
            const { pasted, facData } = s.typedInfo();
            const fac = s.facAll.value ? s.facAll.selectedOptions[0].textContent : '';
            const det = facData && s.detSel.value ? (facData.detachments.find((d) => d.id === s.detSel.value) || {}).name : '';
            Object.assign(base, { army: fac ? fac + (det ? ' – ' + det : '') : (side === 'me' ? 'Your army' : 'Opponent\'s army'), faction: fac, detachment: det, points: Number(s.pts.value) || null, units: pasted.units || [], text: s.paste.value.trim() });
          }
          g[side] = base;
        }
        g.limit = lim || null;
        g.size = size.value === 'custom' ? 'Custom' : size.value === '1000' ? 'Incursion' : 'Strike Force';
        g.me.primary = rb.vs[d1][d2];
        g.opp.primary = rb.vs[d2][d1];
        const lays = lay[d1 + '|' + d2] || lay[d2 + '|' + d1] || [];
        const L = lays.length ? pickOne(lays) : null;
        g.map = L ? { layout: L.n.replace('Layout ', ''), img: L.img, key: lay[d1 + '|' + d2] ? d1 + '|' + d2 : d2 + '|' + d1 } : null;
        g.sec = { mode: secMode.value, me: { active: [], used: [] }, opp: { active: [], used: [] } };
        if (twist.value === 'random') g.twist = pickOne(rb.twists).n;
        g.cp = { me: 0, opp: 0 };
        addLog(g, 'Game created: ' + g.me.army + ' vs ' + g.opp.army + (g.limit ? ', ' + g.size + ' (' + g.limit + ' points)' : '') + '.');
        ['me', 'opp'].forEach((sd) => { if (g.limit && g[sd].points > g.limit) addLog(g, 'Warning: ' + whose(g, sd) + ' army is ' + g[sd].points + ' pts, ' + (g[sd].points - g.limit) + ' over the limit.'); });
        addLog(g, 'Force Dispositions: ' + who(g, 'me') + ' ' + d1 + (sides.me.dispo.value ? '' : ' (random)') + ', ' + who(g, 'opp') + ' ' + d2 + (sides.opp.dispo.value ? '' : ' (random)') + '.');
        addLog(g, 'Primary Missions: ' + who(g, 'me') + ' ' + g.me.primary + ', ' + who(g, 'opp') + ' ' + g.opp.primary + '.');
        if (g.map) addLog(g, 'Battlefield: Layout ' + g.map.layout + '.');
        if (g.twist) addLog(g, 'Twist: ' + g.twist + '.');
        saveGame(g);
        location.hash = 'g=' + g.id;
      } catch (e) {
        go.disabled = false;
        err.textContent = 'The game could not be generated. Check your connection and try again.';
      }
    });
    form.append(mk('p', 'sim-note', 'Faction, detachment, Force Disposition and points are read from the lists. Anything a pasted list doesn\'t say gets its own field.'), go, err);
  }
  function baseGame(mode) {
    return {
      id: newId(), mode, created: new Date().toISOString(), status: 'live',
      round: 1, turn: null, attacker: null, first: null,
      vp: { me: { p: Array(ROUNDS).fill(0), s: Array(ROUNDS).fill(0) }, opp: { p: Array(ROUNDS).fill(0), s: Array(ROUNDS).fill(0) } },
      painted: { me: false, opp: false }, log: []
    };
  }
  // CP bookkeeping: how much each player gained and spent over the game
  function cpChange(g, side, n) {
    g.cpStats = g.cpStats || { me: { gained: 0, spent: 0 }, opp: { gained: 0, spent: 0 } };
    g.cp[side] = Math.max(0, g.cp[side] + n);
    if (n > 0) g.cpStats[side].gained += n; else g.cpStats[side].spent -= n;
  }
  // the Command phase: both players gain 1CP (Core CP)
  function commandPhase(g) {
    cpChange(g, 'me', 1); cpChange(g, 'opp', 1);
    addLog(g, 'Command phase (' + whose(g, g.turn) + ' turn): both players gain 1CP. CP ' + g.cp.me + '–' + g.cp.opp + '.');
  }
  function addLog(g, text, kind) {
    g.log.push({ at: new Date().toISOString(), round: g.round, text, kind: kind || 'auto' });
  }

  // ===== the game =====
  async function showGame(id) {
    const g = readGames().find((x) => x.id === id);
    if (!g) { showHome(); return; }
    const rbAll = await rulebook().catch(() => null);
    const rb = g.mode === '40k' ? rbAll : null;
    const save = () => saveGame(g);
    const rerender = () => draw();
    function draw() {
      const keep = {};
      root.querySelectorAll('.pl-card').forEach((c) => { if (c.dataset.k) keep[c.dataset.k] = c.classList.contains('closed'); });
      const scroll = root.scrollTop;
      root.innerHTML = '';
      const top = mk('div', 'cp-top');
      top.appendChild(btn('‹ Back', 'cp-back pl-keep', () => { location.hash = ''; }));
      root.appendChild(top);
      const head = mk('section', 'pl-head');
      if (g.limit) head.appendChild(mk('div', 'pl-size', esc(g.size || '') + ' · ' + g.limit + ' points' + (['me', 'opp'].some((sd) => g[sd].points > g.limit) ? ' · <span class="pl-warn-inline">⚠ over the limit</span>' : '')));
      const armyLine = (sd) => esc(g[sd].army || '') + (g[sd].points ? ' (' + g[sd].points + ' pts)' : '');
      head.appendChild(mk('div', 'pl-vs', '<span>' + esc(who(g, 'me')) + '<small>' + armyLine('me') + '</small></span><b>vs</b><span>' + esc(who(g, 'opp')) + '<small>' + armyLine('opp') + '</small></span>'));
      root.appendChild(head);
      const left = root;
      const add = (k, title, open, sub) => { const c = card(title, k in keep ? !keep[k] : open, sub); c.card.dataset.k = k; root.appendChild(c.card); return c; };

      // ----- round, turn and the roll-offs -----
      const flow = add('flow', g.status === 'done' ? 'Battle over' : 'Battle round ' + g.round + ' of ' + ROUNDS, true, g.turn && g.status !== 'done' ? whose(g, g.turn) + ' turn' : '');
      if (g.status === 'done') {
        const a = total(g, 'me'), b = total(g, 'opp');
        flow.body.appendChild(mk('p', 'pl-result', a === b ? 'Draw, ' + a + '–' + b + ' VP' : esc(does(g, a > b ? 'me' : 'opp', 'won')) + ', ' + Math.max(a, b) + '–' + Math.min(a, b) + ' VP'));
        flow.body.appendChild(mk('p', 'sim-note', 'The game is over, so the score, CP, cards and notes are locked. Continue the game to change anything.'));
        flow.body.appendChild(btn('Continue the game', 'pl-primary pl-keep', () => { g.status = 'live'; addLog(g, 'Game reopened.'); save(); rerender(); }));
      } else {
        const rolls = mk('div', 'pl-rolls');
        const rollRow = (label, key, after) => {
          const r = mk('div', 'pl-roll');
          const other = g[key] === 'me' ? 'opp' : 'me';
          r.appendChild(mk('span', '', '<b>' + label + ':</b> ' + (g[key] ? (key === 'attacker' ? esc(does(g, g[key], 'attacks')) + ', ' + esc(does(g, other, 'defends')) : esc(does(g, g[key], 'goes')) + ' first') : 'not decided')));
          const roll = btn(g[key] ? 'Roll again' : 'Roll off', '', () => {
            let a, b;
            do { a = d6(); b = d6(); } while (a === b);
            const winner = a > b ? 'me' : 'opp';
            g[key] = winner;
            addLog(g, label + ' roll-off: ' + who(g, 'me') + ' ' + a + ', ' + who(g, 'opp') + ' ' + b + '. ' + does(g, winner, 'wins') + '.');
            if (after) after(winner);
            save(); rerender();
          });
          const set = select([['', 'Set by hand'], ['me', who(g, 'me')], ['opp', who(g, 'opp')]], '');
          set.addEventListener('change', () => { if (!set.value) return; g[key] = set.value; addLog(g, label + ': ' + who(g, set.value) + ' (set by hand).'); if (after) after(set.value); save(); rerender(); });
          r.append(roll, set);
          rolls.appendChild(r);
        };
        rollRow('Attacker', 'attacker');
        rollRow('First turn', 'first', (w) => { if (!g.turn) { g.turn = w; commandPhase(g); } else if (g.round === 1) g.turn = w; });
        flow.body.appendChild(rolls);
        const nav = mk('div', 'pl-turns');
        const prev = btn('‹ Back a turn', '', () => {
          if (!g.first) return;
          if (g.turn === g.first) { if (g.round > 1) { g.round--; g.turn = g.first === 'me' ? 'opp' : 'me'; } }
          else g.turn = g.first;
          addLog(g, 'Went back to round ' + g.round + ', ' + (isYou(g, g.turn) ? 'your' : who(g, g.turn) + '\'s') + ' turn.');
          save(); rerender();
        });
        const next = btn(g.turn && g.turn !== g.first && g.round === ROUNDS ? 'End the battle' : 'Next turn ›', 'pl-primary', () => {
          if (!g.first) { ask({ title: 'Who goes first?', text: 'Roll off for the first turn (or set it by hand) before starting the turns.', ok: 'OK', cancel: false }); return; }
          addLog(g, 'End of ' + (isYou(g, g.turn) ? 'your' : who(g, g.turn) + '\'s') + ' turn (round ' + g.round + ').');
          if (g.turn === g.first) { g.turn = g.first === 'me' ? 'opp' : 'me'; commandPhase(g); }
          else if (g.round < ROUNDS) { g.round++; g.turn = g.first; addLog(g, 'Battle round ' + g.round + ' begins.'); commandPhase(g); }
          else { g.status = 'done'; addLog(g, 'The battle ends. Final score ' + total(g, 'me') + '–' + total(g, 'opp') + '.'); }
          save(); rerender();
        });
        prev.disabled = !g.first || (g.round === 1 && g.turn === g.first);
        const endB = btn('End the game now', 'pl-endbtn', async () => { if (!(await ask({ title: 'End the game now?', text: 'The score is final at ' + total(g, 'me') + '–' + total(g, 'opp') + ' VP. You can reopen the game later.', ok: 'End the game' }))) return; g.status = 'done'; addLog(g, 'Game ended. Final score ' + total(g, 'me') + '–' + total(g, 'opp') + '.'); save(); rerender(); });
        nav.append(prev, next, endB);
        flow.body.appendChild(nav);
        flow.body.appendChild(mk('p', 'sim-note', 'Each new turn starts with a Command phase, so both players gain 1CP automatically. Use − and + under Command points when you spend or gain CP.'));
      }

      // ----- Command points -----
      const cpc = add('cp', 'Command points', true, g.cp.me + '–' + g.cp.opp + ' CP');
      const cgrid = mk('div', 'pl-score');
      ['me', 'opp'].forEach((side) => {
        const col = mk('div', 'pl-side pl-cpside' + (g.turn === side && g.status !== 'done' ? ' on' : ''));
        col.appendChild(mk('div', 'pl-side-name', esc(who(g, side))));
        const big = mk('div', 'pl-cpbig');
        const minus = btn('−', 'pl-step', () => { if (g.cp[side] > 0) { cpChange(g, side, -1); addLog(g, does(g, side, 'spends') + ' 1CP (' + g.cp[side] + ' left).'); save(); rerender(); } });
        const plus = btn('+', 'pl-step', () => { cpChange(g, side, 1); addLog(g, does(g, side, 'gains') + ' 1CP (' + g.cp[side] + ').'); save(); rerender(); });
        minus.setAttribute('aria-label', 'Spend 1CP'); plus.setAttribute('aria-label', 'Gain 1CP');
        minus.disabled = !g.cp[side];
        big.append(minus, mk('div', 'pl-total', g.cp[side] + '<small>CP</small>'), plus);
        col.appendChild(big);
        const st = (g.cpStats && g.cpStats[side]) || { gained: 0, spent: 0 };
        col.appendChild(mk('small', 'pl-deck', 'Gained ' + st.gained + ' · spent ' + st.spent));
        cgrid.appendChild(col);
      });
      cpc.body.appendChild(cgrid);

      // ----- score -----
      const sc = add('score', 'Score', true, total(g, 'me') + '–' + total(g, 'opp') + ' VP');
      const grid = mk('div', 'pl-score');
      ['me', 'opp'].forEach((side) => {
        const col = mk('div', 'pl-side' + (g.turn === side && g.status !== 'done' ? ' on' : ''));
        col.appendChild(mk('div', 'pl-side-name', esc(who(g, side))));
        col.appendChild(mk('div', 'pl-total', total(g, side) + '<small>VP</small>'));
        const t = mk('table', 'pl-vptable');
        const hasSec = g.mode === '40k' && g.sec && g.sec.mode !== 'none';
        t.innerHTML = '<tr><th>Round</th><th>Primary</th>' + (hasSec ? '<th>Secondary</th>' : '') + '</tr>';
        for (let r = 0; r < ROUNDS; r++) {
          const tr = mk('tr', r + 1 === g.round && g.status !== 'done' ? 'now' : '');
          tr.appendChild(mk('th', '', String(r + 1)));
          (hasSec ? ['p', 's'] : ['p']).forEach((k) => {
            const td = mk('td');
            const inp = input('number', g.vp[side][k][r] || '', '0');
            inp.min = '0'; inp.inputMode = 'numeric';
            inp.setAttribute('aria-label', who(g, side) + ' round ' + (r + 1) + (k === 'p' ? ' primary' : ' secondary') + ' VP');
            inp.addEventListener('change', () => {
              const v = Math.max(0, Number(inp.value) || 0);
              const old = g.vp[side][k][r] || 0;
              if (v === old) return;
              g.vp[side][k][r] = v;
              addLog(g, who(g, side) + ' ' + (k === 'p' ? 'primary' : 'secondary') + ' VP in round ' + (r + 1) + ': ' + old + ' → ' + v + '.');
              save(); rerender();
            });
            td.appendChild(inp);
            tr.appendChild(td);
          });
          t.appendChild(tr);
        }
        col.appendChild(t);
        const pl = mk('label', 'pl-check');
        const cb = mk('input'); cb.type = 'checkbox';
        cb.checked = !!g.painted[side];
        cb.addEventListener('change', () => { g.painted[side] = cb.checked; addLog(g, does(g, side, cb.checked ? 'gets' : 'loses') + ' the 10VP Battle Ready bonus.'); save(); rerender(); });
        pl.append(cb, mk('span', '', 'Battle Ready (painted): +10VP'));
        col.appendChild(pl);
        grid.appendChild(col);
      });
      sc.body.appendChild(grid);
      if (g.mode === '40k') sc.body.appendChild(mk('p', 'sim-note', 'Limits: up to 15VP per round from primaries and 15VP from secondaries (45VP each over the battle).'));

      // ----- secondary missions (40K) -----
      if (g.mode === '40k' && rb && g.sec && g.sec.mode !== 'none') {
        const sec = add('sec', 'Secondary missions', true, g.sec.mode === 'fixed' ? 'Fixed' : 'Tactical');
        const cols = mk('div', 'pl-score pl-seccols');
        ['me', 'opp'].forEach((side) => {
          const s = g.sec[side];
          const col = mk('div', 'pl-side');
          col.appendChild(mk('div', 'pl-side-name', esc(who(g, side))));
          if (g.sec.mode === 'fixed' && s.active.length < 2) {
            const choose = select([['', '— add a Fixed mission —']].concat(rb.secondary.filter((m) => !s.active.includes(m.n)).map((m) => [m.n, m.n])), '');
            choose.addEventListener('change', () => { if (!choose.value) return; s.active.push(choose.value); addLog(g, does(g, side, 'picks') + ' Fixed mission ' + choose.value + '.'); save(); rerender(); });
            col.appendChild(choose);
          }
          if (g.sec.mode === 'tactical') {
            const left = rb.secondary.filter((m) => !s.active.includes(m.n) && !s.used.includes(m.n));
            const draw2 = btn(s.active.length >= 2 ? 'Two cards in hand' : 'Draw up to two', '', () => {
              const pool = left.slice();
              const drawn = [];
              while (s.active.length < 2 && pool.length) { const m = pool.splice(Math.floor(Math.random() * pool.length), 1)[0]; s.active.push(m.n); drawn.push(m.n); }
              if (drawn.length) addLog(g, does(g, side, 'draws') + ' ' + drawn.join(' and ') + '.');
              save(); rerender();
            });
            draw2.disabled = s.active.length >= 2 || !left.length;
            // drew the cards at the table: pick them by hand
            const manual = select([['', s.active.length >= 2 ? 'Two cards in hand' : '— or pick the card you drew —']].concat(left.map((m) => [m.n, m.n]).sort((a, b) => a[1].localeCompare(b[1]))), '');
            manual.disabled = !left.length;
            manual.hidden = s.active.length >= 2;
            manual.setAttribute('aria-label', 'Pick the card you drew');
            manual.addEventListener('change', () => { if (!manual.value) return; s.active.push(manual.value); addLog(g, does(g, side, 'draws') + ' ' + manual.value + ' (picked by hand).'); save(); rerender(); });
            const drawRow = mk('div', 'pl-drawrow');
            drawRow.append(draw2, manual);
            col.appendChild(drawRow);
            col.appendChild(mk('small', 'pl-deck', left.length + ' cards left in the deck'));
          }
          s.active.forEach((n) => {
            const M = rb.secondary.find((m) => m.n === n);
            const key = side + '|' + n;
            const wrap = mk('div', 'pl-sec' + (secClosed.has(key) ? ' pl-sec-closed' : ''));
            const mEl = M ? missionEl(M) : mk('div', 'rule-item rb-item rb-mission', '<div class="rule-title">' + esc(n) + '</div>');
            const head = mEl.querySelector('.rule-title');
            head.classList.add('pl-sec-head');
            head.insertAdjacentHTML('beforeend', chev);
            head.setAttribute('role', 'button');
            head.tabIndex = 0;
            const tog = () => { wrap.classList.toggle('pl-sec-closed'); if (wrap.classList.contains('pl-sec-closed')) secClosed.add(key); else secClosed.delete(key); };
            head.addEventListener('click', tog);
            head.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tog(); } });
            wrap.appendChild(mEl);
            const acts = mk('div', 'pl-sec-acts');
            const vpIn = input('number', '', 'VP');
            vpIn.min = '0'; vpIn.inputMode = 'numeric';
            const scoreB = btn('Score', 'pl-primary', () => {
              const v = Math.max(0, Number(vpIn.value) || 0);
              if (!v) { vpIn.focus(); return; }
              g.vp[side].s[g.round - 1] = (g.vp[side].s[g.round - 1] || 0) + v;
              addLog(g, does(g, side, 'scores') + ' ' + n + ' for ' + v + 'VP.');
              if (g.sec.mode === 'tactical') { s.active = s.active.filter((x) => x !== n); s.used.push(n); }
              save(); rerender();
            });
            acts.append(vpIn, scoreB);
            if (g.sec.mode === 'tactical') {
              acts.appendChild(btn('Discard', '', () => { s.active = s.active.filter((x) => x !== n); s.used.push(n); addLog(g, does(g, side, 'discards') + ' ' + n + '.'); save(); rerender(); }));
              acts.appendChild(btn('Discard for 1CP', '', () => { s.active = s.active.filter((x) => x !== n); s.used.push(n); cpChange(g, side, 1); addLog(g, does(g, side, 'discards') + ' ' + n + ' and ' + (isYou(g, side) ? 'gain' : 'gains') + ' 1CP (' + g.cp[side] + ').'); save(); rerender(); }));
            } else {
              acts.appendChild(btn('Remove', '', () => { s.active = s.active.filter((x) => x !== n); addLog(g, does(g, side, 'removes') + ' Fixed mission ' + n + '.'); save(); rerender(); }));
            }
            wrap.appendChild(acts);
            col.appendChild(wrap);
          });
          if (s.used.length && g.sec.mode === 'tactical') col.appendChild(mk('small', 'pl-deck', 'Done or discarded: ' + s.used.map(esc).join(', ')));
          cols.appendChild(col);
        });
        sec.body.appendChild(cols);
      }

      // ----- missions -----
      const ms = add('missions', 'Primary missions', false);
      const mgrid = mk('div', 'rb-missions2');
      ['me', 'opp'].forEach((side) => {
        let M = null;
        if (g.mode === 'cp') M = g[side].mission;
        else if (rb) M = rb.primary.find((m) => m.n === g[side].primary);
        if (M) mgrid.appendChild(missionEl(M, who(g, side)));
      });
      ms.body.appendChild(mgrid);
      if (g.twist && rb) {
        const T = rb.twists.find((t) => t.n === g.twist);
        if (T) ms.body.appendChild(missionEl({ n: 'Twist: ' + T.n, t: T.t }));
      }

      // ----- battlefield -----
      const bf = add('map', 'Battlefield and game log', true, (g.map ? 'Layout ' + g.map.layout + ' · ' : '') + g.log.length + (g.log.length === 1 ? ' log entry' : ' log entries'));
      const bfGrid = mk('div', 'pl-bfgrid');
      const mapCol = mk('div', 'pl-mapcol');
      const logCol = mk('div', 'pl-logcol');
      bfGrid.append(mapCol, logCol);
      bf.body.appendChild(bfGrid);
      if (g.map) {
        const tabs = mk('div', 'rb-laytabs');
        ['A', 'B', 'C'].forEach((L) => {
          const b = btn(L, 'rb-laytab' + (g.map.layout === L ? ' on' : ''), async () => {
            if (g.mode === 'cp') g.map.img = 'images/layouts/cp-layout-' + L.toLowerCase() + '.webp';
            else { const lay = await layouts(); const e = (lay[g.map.key] || []).find((x) => x.n === 'Layout ' + L); if (e) g.map.img = e.img; }
            g.map.layout = L;
            addLog(g, 'Battlefield changed to Layout ' + L + '.');
            save(); rerender();
          });
          tabs.appendChild(b);
        });
        if (g.mode === 'cp') tabs.appendChild(btn('Roll D6', 'rb-laytab rb-roll', () => {
          const r = d6(); const L = r <= 2 ? 'A' : r <= 4 ? 'B' : 'C';
          g.map.layout = L; g.map.img = 'images/layouts/cp-layout-' + L.toLowerCase() + '.webp';
          addLog(g, 'Layout roll: ' + r + ', Layout ' + L + '.'); save(); rerender();
        }));
        mapCol.appendChild(tabs);
        const a = mk('a', 'rb-layimg');
        a.href = g.map.img; a.target = '_blank'; a.rel = 'noopener';
        const img = mk('img'); img.src = g.map.img; img.alt = 'Layout ' + g.map.layout; img.loading = 'lazy';
        a.appendChild(img);
        mapCol.appendChild(a);
      } else mapCol.appendChild(mk('p', 'sim-note', 'No recommended layout for this pairing.'));

      // ----- the armies -----
      const ar = add('armies', 'Armies', false);
      const agrid = mk('div', 'rb-missions2');
      ['me', 'opp'].forEach((side) => {
        const s = g[side];
        const el = mk('div', 'rule-item rb-item pl-army');
        el.appendChild(mk('div', 'rule-title', esc(s.army || '') + ' <span class="cp-tag">' + esc(who(g, side)) + '</span>'));
        el.appendChild(mk('p', 'pl-listline', [s.faction, s.detachment, s.points ? s.points + (g.limit ? ' / ' + g.limit : '') + ' pts' : '', s.dispo].filter(Boolean).map(esc).join(' · ')));
        if (g.limit && s.points > g.limit) el.appendChild(mk('p', 'pl-warn', '⚠ ' + (s.points - g.limit) + ' pts over the ' + g.limit + ' point limit.'));
        if (s.units && s.units.length) { const ul = mk('ul', 'rb-list'); s.units.forEach((u) => ul.appendChild(mk('li', '', esc(u)))); el.appendChild(ul); }
        if (s.text) el.appendChild(mk('pre', 'pl-pasted', esc(s.text)));
        const lists = readLists();
        const l = s.listId && lists.find((x) => x.id === s.listId);
        if (l) el.appendChild(btn('Open in the list editor', 'pl-keep', () => { try { sessionStorage.setItem('newList', JSON.stringify(l)); } catch (e) { /* no storage */ } location.href = 'listeditor.html'; }));
        if (s.patrolFile) el.appendChild(btn('Open the Combat Patrol', 'pl-keep', () => { location.href = 'combatpatrol.html#' + (s.patrolFile.split('/').pop().replace('.json', '')); }));
        agrid.appendChild(el);
      });
      ar.body.appendChild(agrid);

      // ----- log -----
      const logIn = mk('div', 'pl-loginner');
      logCol.appendChild(logIn);
      const lg = { body: logIn };
      logIn.appendChild(mk('div', 'pl-logtitle', 'Game log'));
      const noteRow = mk('div', 'pl-note');
      const note = input('text', '', 'Add a note: what happened, a rules call, a reminder…');
      const sideSel = select([['', 'General'], ['me', who(g, 'me')], ['opp', who(g, 'opp')]], '');
      const addNote = () => {
        const t = note.value.trim();
        if (!t) return;
        addLog(g, (sideSel.value ? who(g, sideSel.value) + ': ' : '') + t, 'note');
        save(); rerender();
      };
      note.addEventListener('keydown', (e) => { if (e.key === 'Enter') addNote(); });
      noteRow.append(note, sideSel, btn('Add', 'pl-primary', addNote));
      lg.body.appendChild(noteRow);
      const filt = select([['all', 'Everything'], ['note', 'Notes only']], 'all');
      filt.classList.add('pl-keep');
      const listEl = mk('ol', 'pl-log');
      const fill = () => {
        listEl.innerHTML = '';
        g.log.map((e, i) => [e, i]).reverse().filter(([e]) => filt.value === 'all' || e.kind === 'note').forEach(([e, i]) => {
          const li = mk('li', e.kind === 'note' ? 'note' : '');
          li.appendChild(mk('span', 'pl-log-when', 'R' + e.round + ' · ' + esc(new Date(e.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))));
          li.appendChild(mk('span', 'pl-log-text', esc(e.text)));
          if (e.kind === 'note') { const x = btn('×', 'pl-log-del', () => { g.log.splice(i, 1); save(); rerender(); }); x.setAttribute('aria-label', 'Delete note'); li.appendChild(x); }
          listEl.appendChild(li);
        });
      };
      filt.addEventListener('change', fill);
      fill();
      lg.body.append(field('Show', filt), listEl);
      const logFoot = mk('div', 'pl-logfoot');
      logFoot.appendChild(btn('Copy the game log', 'pl-keep', () => {
        const txt = who(g, 'me') + ' (' + (g.me.army || '') + ') vs ' + who(g, 'opp') + ' (' + (g.opp.army || '') + ')\nScore: ' + total(g, 'me') + '–' + total(g, 'opp') + ' VP\n\n' + g.log.map((e) => 'R' + e.round + ' ' + e.text).join('\n');
        (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => ask({ title: 'Game log copied', text: 'Paste it wherever you like.', ok: 'OK', cancel: false }))
          .catch(() => ask({ title: 'Copy the game log', html: '<textarea class="sim-input pl-copy" readonly rows="10">' + esc(txt) + '</textarea>', ok: 'Close', cancel: false }));
      }));
      lg.body.appendChild(logFoot);

      // ----- end -----
      const endRow = mk('div', 'pl-end');
      if (endRow.children.length) left.appendChild(endRow);
      // a finished game is read-only until it is continued
      if (g.status === 'done') {
        root.querySelectorAll('input, select, textarea, button').forEach((el) => { if (!el.classList.contains('pl-keep')) el.disabled = true; });
        root.classList.add('pl-locked');
      } else root.classList.remove('pl-locked');
      root.scrollTop = scroll;
    }
    draw();
  }

  function route() {
    const h = decodeURIComponent(location.hash.slice(1));
    root.scrollTop = 0;
    root.classList.remove('pl-locked');
    if (h === 'new-40k') showSetup('40k');
    else if (h === 'new-cp') showSetup('cp');
    else if (h.startsWith('g=')) showGame(h.slice(2));
    else showHome();
  }
  window.addEventListener('hashchange', route);
  route();
}
