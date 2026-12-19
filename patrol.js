// Combat Patrol: pick one of the app's Combat Patrol boxes and read its army, rules and datasheets.
// Data: data/patrols.json (the list) and data/factions/patrols/<patrol>.json + data/rules/patrols/<patrol>.json
if (document.getElementById('PatrolRoot')) {
  const root = document.getElementById('PatrolRoot');
  const mk = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
  const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const norm = (s) => String(s || '').replace(/[’‘]/g, "'").replace(/ \(Aura\)$/i, '').toLowerCase().trim();
  const pickRule = (obj, name) => { if (!obj) return ''; if (obj[name]) return obj[name]; const k = Object.keys(obj).find((x) => norm(x) === norm(name)); return k ? obj[k] : ''; };
  const titleCase = (t) => String(t).replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\b(And|Of|The)\b/g, (m) => m.toLowerCase());
  const chev = '<svg class="sim-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const render = (t) => (typeof plainTerms === 'function' ? plainTerms(t) : esc(t));
  let index = null;
  const cache = {};

  async function loadPatrol(f) {
    if (cache[f.id]) return cache[f.id];
    const data = await loadJson(f.file);
    const rules = { army: {}, abilities: {}, units: {}, detachments: {}, stratagems: {} };
    // the patrol's own rules last, so its wording wins over the full army's
    for (const file of data.rules || []) {
      try {
        const r = await loadJson(file);
        Object.keys(rules).forEach((k) => Object.assign(rules[k], r[k] || {}));
      } catch (e) { /* a missing rules file only means fewer texts */ }
    }
    cache[f.id] = { f, data, rules };
    return cache[f.id];
  }

  // a box with a heading that opens and closes
  function box(title, open, sub) {
    const c = mk('section', 'sim-card cp-box' + (open ? '' : ' closed'));
    const h = mk('div', 'sim-card-head cp-head', '<span>' + esc(title) + '</span>' + (sub ? '<small class="cp-sub">' + esc(sub) + '</small>' : '') + chev);
    h.setAttribute('role', 'button');
    h.tabIndex = 0;
    const tog = () => c.classList.toggle('closed');
    h.addEventListener('click', tog);
    h.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tog(); } });
    c.appendChild(h);
    const body = mk('div', 'cp-body');
    c.appendChild(body);
    return { card: c, body };
  }
  function ruleItem(name, text, tag) {
    const it = mk('div', 'rule-item');
    it.appendChild(mk('div', 'rule-title', esc(name) + (tag ? ' <span class="cp-tag">' + esc(tag) + '</span>' : '')));
    const p = mk('p', 'rule-text' + (text ? '' : ' missing'));
    p.innerHTML = text ? render(text) : 'No summary yet.';
    it.appendChild(p);
    return it;
  }
  function chip(text) { const c = mk('span', 'kw-chip small'); c.textContent = text; return c; }

  // ----- one datasheet -----
  function datasheet(P, u, meta) {
    const p = u.profile;
    const total = (p.counts || []).reduce((a, c) => a + c.min, 0) || 1;
    const b = box(u.name, false, total + (total === 1 ? ' model' : ' models'));
    b.card.classList.add('cp-unit');
    b.card.id = 'u-' + u.id.split('.').pop();
    const body = b.body;
    // models: one row per different profile
    const seen = new Map();
    (p.models || []).forEach((m) => {
      const key = ['M', 'T', 'Sv', 'W', 'Ld', 'OC', 'InvSv'].map((k) => m[k]).join('|');
      if (!seen.has(key)) seen.set(key, { m, names: [] });
      seen.get(key).names.push(m.name);
    });
    const st = mk('table', 'stat-table cp-stats');
    const hasInv = (p.models || []).some((m) => m.InvSv);
    st.innerHTML = '<tr>' + (seen.size > 1 ? '<th class="cp-left">Model</th>' : '') + ['M', 'T', 'Sv', 'W', 'Ld', 'OC'].concat(hasInv ? ['Inv'] : []).map((c) => '<th>' + c + '</th>').join('') + '</tr>';
    seen.forEach(({ m, names }) => {
      const tr = mk('tr', 'w-stats');
      tr.innerHTML = (seen.size > 1 ? '<td class="cp-left">' + esc(names.join(', ')) + '</td>' : '') + ['M', 'T', 'Sv', 'W', 'Ld', 'OC'].map((k) => '<td>' + esc(m[k]) + '</td>').join('') + (hasInv ? '<td>' + esc(m.InvSv || '-') + '</td>' : '');
      st.appendChild(tr);
    });
    body.appendChild(st);
    const weapons = (list, title, skill) => {
      if (!list || !list.length) return;
      const t = mk('table', 'stat-table cp-weapons');
      t.innerHTML = '<tr><th class="cp-left">' + title + '</th><th>Range</th><th>A</th><th>' + skill + '</th><th>S</th><th>AP</th><th>D</th></tr>';
      list.forEach((w) => {
        const tr = mk('tr', 'w-stats');
        tr.innerHTML = '<td class="cp-left cp-wname">' + esc(w.name) + '</td>' + [w.range, w.A, w[skill], w.S, w.AP, w.D].map((v) => '<td>' + esc(v) + '</td>').join('');
        t.appendChild(tr);
        if ((w.kw || []).length) {
          const kr = mk('tr', 'w-kw');
          const td = mk('td');
          td.colSpan = 7;
          w.kw.forEach((k) => td.appendChild(chip(titleCase(k))));
          kr.appendChild(td);
          t.appendChild(kr);
        }
      });
      body.appendChild(t);
    };
    weapons(p.ranged, 'Ranged weapons', 'BS');
    weapons(p.melee, 'Melee weapons', 'WS');
    // rules
    const rl = mk('div', 'cp-rules');
    if ((p.faction || []).length) rl.appendChild(mk('p', 'cp-line', '<b>Army rules:</b> ' + esc(p.faction.join(', '))));
    const slug = u.id.split('.').pop();
    (p.datasheet || []).forEach((n) => rl.appendChild(ruleItem(n, pickRule(P.rules.units[slug], n) || pickRule(P.rules.abilities, n))));
    body.appendChild(rl);
    // composition, leaders, keywords
    const comp = mk('div', 'cp-comp');
    comp.appendChild(mk('div', 'cp-label', 'Unit composition'));
    const ul = mk('ul', 'cp-list');
    (p.composition || []).forEach((l) => { const li = mk('li'); li.textContent = l; ul.appendChild(li); });
    comp.appendChild(ul);
    if ((p.leads || []).length) {
      const names = p.leads.map((id) => (P.units.find((x) => x.id === id) || {}).name || id);
      comp.appendChild(mk('p', 'cp-line', '<b>Leader:</b> can join ' + esc(names.join(', '))));
    }
    body.appendChild(comp);
    const kw = mk('div', 'cp-kws');
    kw.appendChild(mk('span', 'cp-label', 'Keywords '));
    ((meta && meta.keywords) || p.keywords || []).forEach((k) => kw.appendChild(chip(titleCase(k.toLowerCase()))));
    (p.factionKeywords || []).forEach((k) => { const c = chip(titleCase(k.toLowerCase())); c.classList.add('cp-fkw'); kw.appendChild(c); });
    body.appendChild(kw);
    // try it in the simulator
    const sim = mk('button', 'sim-addbtn cp-simbtn', '⚔ Use in Combat Simulation');
    sim.type = 'button';
    sim.addEventListener('click', () => {
      let saved = null;
      try { saved = JSON.parse(sessionStorage.getItem('combatSim') || 'null'); } catch (e) { saved = null; }
      if (!saved || saved.v !== 1) saved = { v: 1, att: {}, def: {}, st: {}, hist: '' };
      const counts = {};
      (p.counts || []).forEach((c) => { counts[c.name] = c.min; });
      saved.att = { fac: P.f.id, det: (P.data.detachments[0] || {}).id || '', extra: [], unit: u.id, counts };
      saved.hist = '';
      saved.st = Object.assign({}, saved.st || {}, { round: 1 });
      delete saved.st.fight1;
      try { sessionStorage.setItem('combatSim', JSON.stringify(saved)); } catch (e) {}
      location.href = 'combatsimulation.html';
    });
    body.appendChild(sim);
    return b.card;
  }

  async function showPatrol(f) {
    root.innerHTML = '';
    root.appendChild(picker(f.id));
    let P;
    try { P = await loadPatrol(f); } catch (e) { root.appendChild(mk('p', 'sim-note', 'This Combat Patrol could not be loaded.')); return; }
    const d = P.data, x = d.patrol || {};
    P.units = (d.categories || []).flatMap((c) => c.units);
    const head = mk('section', 'cp-title');
    head.innerHTML = '<h1>' + esc(x.name || f.name) + '</h1><div class="cp-meta">' + esc(x.faction || '') + ' · Combat Patrol</div>' + (x.blurb ? '<p class="cp-blurb">' + esc(x.blurb) + '</p>' : '');
    // the army at a glance
    const roster = mk('ul', 'cp-roster');
    (x.units || []).forEach((m) => {
      const u = P.units.find((y) => y.id === m.id);
      if (!u) return;
      const li = mk('li');
      const a = mk('a', '', esc(u.name) + ' <span>(' + m.models + (m.models === 1 ? ' model' : ' models') + ')</span>');
      a.href = '#u-' + u.id.split('.').pop();
      a.addEventListener('click', (e) => {
        e.preventDefault();
        const card = document.getElementById('u-' + u.id.split('.').pop());
        if (card) { card.classList.remove('closed'); card.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      });
      li.appendChild(a);
      roster.appendChild(li);
    });
    head.appendChild(roster);
    root.appendChild(head);
    const grid = mk('div', 'cp-grid');
    const left = mk('div', 'cp-col');
    const right = mk('div', 'cp-col');
    grid.append(left, right);
    root.appendChild(grid);
    // army rules
    const ar = box('Army rules', true);
    (x.armyRules || []).forEach((n) => ar.body.appendChild(ruleItem(n, pickRule(P.rules.army, n))));
    if (!(x.armyRules || []).length) ar.body.appendChild(mk('p', 'sim-note', 'This patrol has no army rule.'));
    left.appendChild(ar.card);
    // detachment rule
    const dr = box('Detachment rule', true);
    (x.detachmentRule || []).forEach((r) => dr.body.appendChild(ruleItem(r.name, r.text)));
    if (x.reserves) dr.body.appendChild(ruleItem('Arriving later', x.reserves));
    left.appendChild(dr.card);
    // enhancements: one of the two
    const en = box('Enhancements', true, 'pick one');
    (x.enhancements || []).forEach((e) => en.body.appendChild(ruleItem(e.name, e.text, e.upgrade ? 'Upgrade' : '')));
    left.appendChild(en.card);
    // stratagems
    const sg = box('Stratagems', true);
    (x.stratagems || []).forEach((s) => {
      const it = mk('div', 'rule-item cp-strat');
      it.appendChild(mk('div', 'rule-title', esc(s.name) + ' <span class="cp-cp">' + s.cp + 'CP</span>'));
      it.appendChild(mk('p', 'rule-text', '<b>When:</b> ' + render(s.when)));
      it.appendChild(mk('p', 'rule-text', '<b>Target:</b> ' + render(s.target)));
      it.appendChild(mk('p', 'rule-text', '<b>Effect:</b> ' + render(s.effect)));
      sg.body.appendChild(it);
    });
    sg.body.appendChild(mk('p', 'sim-note', 'Core Stratagems can be used too, except Crushing Impact, Explosives and Rapid Ingress.'));
    right.appendChild(sg.card);
    // mission
    if (x.mission) {
      const ms = box('Primary mission', true);
      ms.body.appendChild(ruleItem(x.mission.name, x.mission.text));
      ms.body.appendChild(mk('p', 'sim-note', 'Each player scores only their own patrol\'s mission. The game lasts five battle rounds; a painted army adds 10VP.'));
      right.appendChild(ms.card);
    }
    // datasheets
    const ds = mk('section', 'cp-units');
    ds.appendChild(mk('h2', 'cp-h2', 'Datasheets'));
    const metaOf = (id) => (x.units || []).find((m) => m.id === id);
    P.units.forEach((u) => ds.appendChild(datasheet(P, u, metaOf(u.id))));
    root.appendChild(ds);
  }

  // the patrol picker: a drop-down grouped like the factions
  function picker(selected) {
    const wrap = mk('div', 'cp-pick');
    const sel = mk('select', 'sim-input');
    sel.setAttribute('aria-label', 'Combat Patrol');
    sel.innerHTML = '<option value="">Choose a Combat Patrol</option>';
    index.groups.forEach((g) => {
      const og = mk('optgroup'); og.label = g.name.replace(/^Imperium - /, '');
      g.factions.forEach((f) => { const o = mk('option'); o.value = f.id; o.textContent = f.name + ' (' + f.faction + ')'; og.appendChild(o); });
      sel.appendChild(og);
    });
    sel.value = selected || '';
    sel.addEventListener('change', () => { location.hash = sel.value ? sel.value.replace(/^patrol\./, '') : ''; });
    wrap.appendChild(sel);
    return wrap;
  }

  // no patrol chosen: every patrol as a card
  function showAll() {
    root.innerHTML = '';
    root.appendChild(picker(''));
    const intro = mk('section', 'cp-title');
    intro.innerHTML = '<h1>Combat Patrol</h1><p class="cp-blurb">Small, fixed armies of about one box each. Every patrol has its own datasheets, rules, two Enhancements to choose from, three Stratagems and its own mission. Games are played on a 44" × 30" board over five battle rounds, with no points.</p>';
    root.appendChild(intro);
    index.groups.forEach((g) => {
      root.appendChild(mk('h2', 'cp-h2', esc(g.name.replace(/^Imperium - /, ''))));
      const grid = mk('div', 'cp-cards');
      g.factions.forEach((f) => {
        const c = mk('button', 'cp-cardbtn');
        c.type = 'button';
        c.innerHTML = '<b>' + esc(f.name) + '</b><span>' + esc(f.faction) + '</span>';
        c.addEventListener('click', () => { location.hash = f.id.replace(/^patrol\./, ''); });
        grid.appendChild(c);
      });
      root.appendChild(grid);
    });
  }

  function route() {
    const id = decodeURIComponent(location.hash.replace(/^#/, ''));
    const f = id && index.groups.flatMap((g) => g.factions).find((x) => x.id === 'patrol.' + id);
    if (f) showPatrol(f); else showAll();
    root.scrollTop = 0;
  }
  loadJson('patrols.json').then((idx) => {
    index = idx;
    window.addEventListener('hashchange', route);
    route();
  }).catch((e) => { console.error(e); root.textContent = 'The Combat Patrol data could not be loaded.'; });
}
