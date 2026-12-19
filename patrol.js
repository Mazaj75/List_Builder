// Combat Patrol: pick one of the app's Combat Patrol boxes and read its army, rules and datasheets.
// Data: data/patrols.json (the list) and data/factions/patrols/<patrol>.json + data/rules/patrols/<patrol>.json
if (document.getElementById('PatrolRoot')) {
  const root = document.getElementById('PatrolRoot');
  const mk = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
  const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const norm = (s) => String(s || '').replace(/[’‘]/g, "'").replace(/ \(Aura\)$/i, '').toLowerCase().trim();
  const pickRule = (obj, name) => { if (!obj) return ''; if (obj[name]) return obj[name]; const k = Object.keys(obj).find((x) => norm(x) === norm(name)); return k ? obj[k] : ''; };
  const titleCase = (t) => String(t).replace(/(^'?|[\s(\/-]'?)([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(And|Of|The)\b/g, (m) => m.toLowerCase());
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

  // ----- what the detachment rule and the picked Enhancement change on a datasheet -----
  // a stat with a number in it goes up by n (6" -> 7", D3 -> D3+1); AP gets n better (-1 -> -2)
  function bump(v, n, stat) {
    const t = String(v);
    if (stat === 'AP') { const x = parseInt(t, 10) || 0; return String(x - n); }
    if (/^\d+"?$/.test(t)) return String(parseInt(t, 10) + n) + (t.endsWith('"') ? '"' : '');
    const m = /^(.*?)([+-]\d+)$/.exec(t);
    if (m && /D\d/.test(m[1])) return m[1] + '+' + (parseInt(m[2], 10) + n);
    if (/^\d*D\d+$/.test(t)) return t + '+' + n;
    return t;
  }
  const unitHit = (e, u) => (e.units.includes('*') || e.units.some((x) => u.name.toLowerCase().includes(x.toLowerCase()))) &&
    !(e.not || []).some((x) => u.name.toLowerCase().includes(x.toLowerCase()));
  // a copy of the unit's profile with the changes made; mods[key] = where the change came from
  function modded(P, u) {
    const x = P.data.patrol || {};
    const picked = chosenEnh(P.f.id.replace(/^patrol\./, ''));
    const det = (x.detachmentRule || []).map((r) => r.name).join(', ') || 'Detachment rule';
    const p = JSON.parse(JSON.stringify(u.profile));
    const mods = {};
    const abs = [];
    (x.effects || []).forEach((e) => {
      if (e.src !== 'det' && e.src !== picked) return;
      if (!unitHit(e, u)) return;
      const from = e.src === 'det' ? det + ' (detachment rule)' : e.src + ' (Enhancement)';
      p.models.forEach((m, i) => {
        Object.keys(e.models || {}).forEach((k) => { m[k] = bump(m[k], e.models[k], k); mods['m' + i + k] = from; });
        Object.keys(e.set || {}).forEach((k) => { m[k] = e.set[k]; mods['m' + i + k] = from; });
      });
      [['ranged', e.ranged, e.rkw], ['melee', e.melee, e.mkw]].forEach(([kind, ch, kws]) => {
        (p[kind] || []).forEach((w, i) => {
          if (e.weapon && !w.name.toLowerCase().includes(e.weapon.toLowerCase())) return;
          Object.keys(ch || {}).forEach((k) => { w[k] = bump(w[k], ch[k], k); mods[kind + i + k] = from; });
          (kws || []).forEach((k) => { if (!w.kw.includes(k)) { w.kw.push(k); mods[kind + i + 'kw:' + k] = from; } });
        });
      });
      (e.ab || []).forEach((n) => abs.push({ name: n, from, src: e.src }));
    });
    return { p, mods, abs };
  }
  const modCls = (mods, key) => (mods[key] ? ' class="cp-mod" title="Changed by ' + esc(mods[key]) + '"' : '');

  // short text of a core ability ("Scouts 6\"" -> Scouts) from the core rules
  let core = {};
  loadJson('rules/core.json').then((c) => { core = c || {}; }).catch(() => {});
  function coreText(name) {
    const base = String(name).replace(/\s+\d+(?:\+|")?$/, '').toLowerCase();
    for (const sec of ['abilities', 'terms', 'keywords']) {
      const o = core[sec] || {};
      const k = Object.keys(o).find((x) => x.toLowerCase() === base || x.toLowerCase().startsWith(base + ' ') || x.toLowerCase() === base + ' x');
      if (k && typeof o[k] === 'string') return o[k];
    }
    const k2 = Object.keys(core).find((x) => typeof core[x] === 'string' && x.toLowerCase() === base);
    return k2 ? core[k2] : '';
  }
  // a part of a datasheet (Abilities, Unit composition) that opens and closes; starts closed
  function part(title, content, changed) {
    const w = mk('div', 'cp-part closed');
    const h = mk('div', 'cp-part-head', '<span>' + esc(title) + '</span>' + (changed ? ' <small class="cp-from">changed</small>' : '') + chev);
    if (changed) h.querySelector('span').classList.add('cp-mod');
    h.setAttribute('role', 'button');
    h.tabIndex = 0;
    const tog = () => { w.classList.toggle('closed'); h.setAttribute('aria-expanded', String(!w.classList.contains('closed'))); };
    h.setAttribute('aria-expanded', 'false');
    h.addEventListener('click', tog);
    h.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tog(); } });
    content.classList.add('cp-part-body');
    w.append(h, content);
    return w;
  }
  // ----- one datasheet -----
  function datasheet(P, u, meta) {
    const { p, mods, abs } = modded(P, u);
    const total = (p.counts || []).reduce((a, c) => a + c.min, 0) || 1;
    const slugA = P.f.id.replace(/^patrol\./, '');
    const att = attachOf(slugA);
    const leadsTo = att[u.id] && P.units.find((x) => x.id === att[u.id]);
    const ledBy = P.units.filter((x) => att[x.id] === u.id);
    const b = box(u.name, false, total + (total === 1 ? ' model' : ' models'));
    b.card.classList.add('cp-unit');
    b.card.id = 'u-' + u.id.split('.').pop();
    const body = b.body;
    if (leadsTo) body.appendChild(mk('p', 'cp-attline', 'Leading <b>' + esc(leadsTo.name) + '</b>'));
    if (ledBy.length) body.appendChild(mk('p', 'cp-attline', 'Led by <b>' + esc(ledBy.map((x) => x.name).join(', ')) + '</b>'));
    // models: one row per different profile
    const seen = new Map();
    (p.models || []).forEach((m, i) => {
      const key = ['M', 'T', 'Sv', 'W', 'Ld', 'OC', 'InvSv'].map((k) => m[k]).join('|');
      if (!seen.has(key)) seen.set(key, { m, i, names: [] });
      seen.get(key).names.push(m.name);
    });
    const st = mk('table', 'stat-table cp-stats');
    const hasInv = (p.models || []).some((m) => m.InvSv);
    st.innerHTML = '<tr>' + (seen.size > 1 ? '<th class="cp-left">Model</th>' : '') + ['M', 'T', 'Sv', 'W', 'Ld', 'OC'].concat(hasInv ? ['Inv'] : []).map((c) => '<th>' + c + '</th>').join('') + '</tr>';
    seen.forEach(({ m, i, names }) => {
      const tr = mk('tr', 'w-stats');
      tr.innerHTML = (seen.size > 1 ? '<td class="cp-left">' + esc(names.join(', ')) + '</td>' : '') + ['M', 'T', 'Sv', 'W', 'Ld', 'OC'].map((k) => '<td' + modCls(mods, 'm' + i + k) + '>' + esc(m[k]) + '</td>').join('') + (hasInv ? '<td' + modCls(mods, 'm' + i + 'InvSv') + '>' + esc(m.InvSv || '-') + '</td>' : '');
      st.appendChild(tr);
    });
    body.appendChild(st);
    const weapons = (list, title, skill, kind) => {
      if (!list || !list.length) return;
      const t = mk('table', 'stat-table cp-weapons');
      t.innerHTML = '<tr><th class="cp-left">' + title + '</th><th>Range</th><th>A</th><th>' + skill + '</th><th>S</th><th>AP</th><th>D</th></tr>';
      list.forEach((w, wi) => {
        const tr = mk('tr', 'w-stats');
        tr.innerHTML = '<td class="cp-left cp-wname">' + esc(w.name) + '</td>' + [['range', w.range], ['A', w.A], [skill, w[skill]], ['S', w.S], ['AP', w.AP], ['D', w.D]].map(([k, v]) => '<td' + modCls(mods, kind + wi + k) + '>' + esc(v) + '</td>').join('');
        t.appendChild(tr);
        if ((w.kw || []).length) {
          const kr = mk('tr', 'w-kw');
          const td = mk('td');
          td.colSpan = 7;
          w.kw.forEach((k) => { const c = chip(titleCase(k)); if (mods[kind + wi + 'kw:' + k]) { c.classList.add('cp-mod'); c.title = 'Added by ' + mods[kind + wi + 'kw:' + k]; } td.appendChild(c); });
          kr.appendChild(td);
          t.appendChild(kr);
        }
      });
      body.appendChild(t);
    };
    weapons(p.ranged, 'Ranged weapons', 'BS', 'ranged');
    weapons(p.melee, 'Melee weapons', 'WS', 'melee');
    // rules
    const rl = mk('div', 'cp-rules');
    if ((p.faction || []).length) rl.appendChild(mk('div', 'cp-armyline', '<span class="cp-armylabel">Army rules</span>' + p.faction.map((n) => '<span class="cp-armychip">' + esc(n) + '</span>').join('')));
    const slug = u.id.split('.').pop();
    (p.datasheet || []).forEach((n) => rl.appendChild(ruleItem(n, pickRule(P.rules.units[slug], n) || pickRule(P.rules.abilities, n))));
    // abilities the detachment rule or the picked Enhancement give
    abs.forEach((a) => {
      const enhT = a.src !== 'det' ? (((P.data.patrol || {}).enhancements || []).find((e) => e.name === a.src) || {}).text : '';
      const detT = a.src === 'det' ? ((P.data.patrol || {}).detachmentRule || []).map((r) => r.text).join(' ') : '';
      const own = a.name === a.src ? enhT : (typeof coreText === 'function' ? coreText(a.name) : '') || (a.src === 'det' ? detT : enhT);
      const it = ruleItem(a.name, own);
      it.classList.add('cp-added');
      const t = it.querySelector('.rule-title');
      t.classList.add('cp-mod');
      t.title = 'From ' + a.from;
      t.insertAdjacentHTML('beforeend', ' <small class="cp-from">from ' + esc(a.from) + '</small>');
      rl.appendChild(it);
    });
    body.appendChild(part('Abilities', rl, abs.length > 0));
    // composition, leaders, keywords
    const comp = mk('div', 'cp-comp');
    const ul = mk('ul', 'cp-list');
    (p.composition || []).forEach((l) => { const li = mk('li'); li.textContent = l; ul.appendChild(li); });
    comp.appendChild(ul);
    if ((p.leads || []).length) {
      const names = p.leads.map((id) => (P.units.find((x) => x.id === id) || {}).name || id);
      comp.appendChild(mk('p', 'cp-line', '<b>Leader:</b> can join ' + esc(names.join(', '))));
    }
    body.appendChild(part('Unit composition', comp, false));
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
      // a leader that joined a unit goes in as that unit with the leader attached
      const host = leadsTo || u;
      const leaders = leadsTo ? [u] : ledBy;
      const countsOf = (x) => { const c = {}; (x.profile.counts || []).forEach((k) => { c[k.name] = k.min; }); return c; };
      const attCounts = {};
      leaders.forEach((l) => { attCounts[l.id] = countsOf(l); });
      saved.att = { fac: P.f.id, det: (P.data.detachments[0] || {}).id || '', extra: [], unit: host.id, counts: countsOf(host), attached: leaders.map((l) => l.id), attCounts, enh: {} };
      const pickedName = chosenEnh(slugA);
      const pe = pickedName && (P.data.enhancements || []).find((e) => e.name.replace(/ \(Upgrade\)$/, '') === pickedName);
      const meta = ((P.data.patrol || {}).enhancements || []).find((e) => e.name === pickedName);
      [host].concat(leaders).forEach((x) => { if (pe && !pe.nonCharacter && meta && (meta.fits || []).includes(x.name)) saved.att.enh[x.id] = pe.id; });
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
    // back to every patrol
    const back = mk('button', 'cp-back', '‹ All Combat Patrols');
    back.type = 'button';
    back.addEventListener('click', () => { location.hash = ''; });
    // top row: back on the left, Save on the right
    const top = mk('div', 'cp-top');
    const saveWrap = mk('div', 'cp-savewrap');
    top.append(back, saveWrap);
    root.appendChild(top);
    let P;
    try { P = await loadPatrol(f); } catch (e) { root.appendChild(mk('p', 'sim-note', 'This Combat Patrol could not be loaded.')); return; }
    const d = P.data, x = d.patrol || {};
    P.units = (d.categories || []).flatMap((c) => c.units);
    const head = mk('section', 'cp-title');
    head.innerHTML = '<h1>' + esc(x.name || f.name) + '</h1><div class="cp-meta">' + esc(x.faction || '') + ' · Combat Patrol</div>';
    root.appendChild(head);
    const slugP0 = f.id.replace(/^patrol\./, '');
    loadSaved(slugP0);
    // your choices: the Enhancement, which unit each leader joins, and Save
    const bar = mk('section', 'cp-choices');
    root.appendChild(bar);
    function renderBar() {
      bar.innerHTML = '';
      const att = attachOf(slugP0);
      const taken = (id, me) => Object.keys(att).some((l) => l !== me && att[l] === id);
      P.units.filter((u) => (u.profile.leads || []).length).forEach((lead) => {
        const row = mk('label', 'cp-choice');
        row.appendChild(mk('span', 'cp-clabel', esc(lead.name) + ' joins'));
        const sel = mk('select', 'sim-input cp-csel');
        sel.innerHTML = '<option value="">no unit (on its own)</option>';
        lead.profile.leads.forEach((id) => {
          const t = P.units.find((x) => x.id === id);
          if (!t) return;
          const o = mk('option'); o.value = id; o.textContent = t.name + (taken(id, lead.id) ? ' (already led)' : ''); o.disabled = taken(id, lead.id); sel.appendChild(o);
        });
        sel.value = att[lead.id] || '';
        sel.addEventListener('change', () => {
          const m = Object.assign({}, attachOf(slugP0));
          if (sel.value) m[lead.id] = sel.value; else delete m[lead.id];
          setAttach(slugP0, m);
          renderBar();
          if (showPatrol.redraw) showPatrol.redraw();
        });
        row.appendChild(sel);
        bar.appendChild(row);
      });
      bar.hidden = !bar.children.length;
      const save = mk('button', 'cp-save', '');
      save.type = 'button';
      const sv = savedOf(slugP0);
      const same = sameChoices(slugP0);
      save.innerHTML = same ? '✓ Saved' : 'Save';
      save.classList.toggle('done', same);
      save.title = sv ? 'Last saved ' + new Date(sv.at).toLocaleString() : 'Keep these choices on this device';
      save.addEventListener('click', () => { if (saveNow(slugP0)) renderBar(); });
      saveWrap.innerHTML = '';
      if (sv && !same) saveWrap.appendChild(mk('span', 'cp-unsaved', 'changed since you saved'));
      const reset = mk('button', 'cp-reset', 'Reset');
      reset.type = 'button';
      reset.title = 'Clear the Enhancement and the leaders (press Save to keep that)';
      reset.disabled = !chosenEnh(slugP0) && !Object.keys(attachOf(slugP0)).length;
      reset.addEventListener('click', () => {
        setEnh(slugP0, '');
        setAttach(slugP0, {});
        if (showPatrol.paint) showPatrol.paint();
        if (showPatrol.redraw) showPatrol.redraw();
        renderBar();
      });
      saveWrap.append(reset, save);
    }
    showPatrol.renderBar = renderBar;
    const grid = mk('div', 'cp-grid');
    const left = mk('div', 'cp-col');
    const right = mk('div', 'cp-col');
    grid.append(left, right);
    root.appendChild(grid);
    // army rules
    const ar = box('Army rules', false);
    (x.armyRules || []).forEach((n) => ar.body.appendChild(ruleItem(n, pickRule(P.rules.army, n))));
    if (!(x.armyRules || []).length) ar.body.appendChild(mk('p', 'sim-note', 'This patrol has no army rule.'));
    left.appendChild(ar.card);
    // detachment rule
    const dr = box('Detachment rule', false);
    (x.detachmentRule || []).forEach((r) => dr.body.appendChild(ruleItem(r.name, r.text)));
    if (x.reserves) dr.body.appendChild(ruleItem('Arriving later', x.reserves));
    left.appendChild(dr.card);
    // enhancements: one of the two
    const en = box('Enhancements', false, 'pick one');
    // pick one Enhancement: click it to select, click again to clear; kept for this session
    const slugP = f.id.replace(/^patrol\./, '');
    const items = [];
    const sub = en.card.querySelector('.cp-sub');
    const paint = () => {
      const cur = chosenEnh(slugP);
      items.forEach(({ el, e }) => { const on = cur === e.name; el.classList.toggle('on', on); el.setAttribute('aria-checked', String(on)); });
      // the heading shows the pick, or "pick one" while none is picked
      sub.textContent = cur || 'pick one';
      sub.classList.toggle('cp-picked', !!cur);
    };
    showPatrol.paint = paint;
    (x.enhancements || []).forEach((e) => {
      const el = ruleItem(e.name, e.text, e.upgrade ? 'Upgrade' : '');
      el.classList.add('cp-pickable');
      el.setAttribute('role', 'radio');
      el.tabIndex = 0;
      el.querySelector('.rule-title').insertAdjacentHTML('afterbegin', '<span class="cp-radio" aria-hidden="true"></span>');
      const choose = () => { setEnh(slugP, chosenEnh(slugP) === e.name ? '' : e.name); paint(); if (showPatrol.redraw) showPatrol.redraw(); if (showPatrol.renderBar) showPatrol.renderBar(); };
      el.addEventListener('click', (ev) => { if (!ev.target.closest('a')) choose(); });
      el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); choose(); } });
      items.push({ el, e });
      en.body.appendChild(el);
    });
    paint();
    left.appendChild(en.card);
    // stratagems
    const sg = box('Stratagems', false);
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
      const ms = box('Primary mission', false);
      const M = x.mission;
      if (!M.groups) ms.body.appendChild(ruleItem(M.name, M.text));
      else {
        // the mission as a scoring table: when it scores, then each line with its VP
        ms.body.appendChild(mk('div', 'cp-mname', esc(M.name)));
        if (M.setup) ms.body.appendChild(mk('p', 'cp-msetup', '<b>Setup:</b> ' + render(M.setup)));
        M.groups.forEach((g) => {
          const grp = mk('div', 'cp-mgroup');
          grp.appendChild(mk('div', 'cp-mwhen', esc(g.when)));
          g.rows.forEach((r) => {
            const row = mk('div', 'cp-mrow');
            row.appendChild(mk('span', 'cp-mtext', render(r.text)));
            row.appendChild(mk('span', 'cp-vp', esc(r.vp) + '<small>VP</small>'));
            grp.appendChild(row);
          });
          ms.body.appendChild(grp);
        });
        if (M.action) {
          const a = M.action;
          const act = mk('div', 'cp-mgroup cp-maction');
          act.appendChild(mk('div', 'cp-mwhen', 'Action: ' + esc(a.name)));
          [['Starts', a.starts], ['Units', a.units], ['Limit', a.limit], ['Completes', a.completes], ['Effect', a.effect]].forEach(([k, v]) => {
            if (v) act.appendChild(mk('p', 'cp-mline', '<b>' + k + ':</b> ' + render(v)));
          });
          ms.body.appendChild(act);
        }
      }
      ms.body.appendChild(mk('p', 'sim-note', 'Each player scores only their own patrol\'s mission. The game lasts five battle rounds; a painted army adds 10VP.'));
      right.appendChild(ms.card);
    }
    // datasheets
    const ds = mk('section', 'cp-units');
    ds.appendChild(mk('h2', 'cp-h2', 'Datasheets'));
    const metaOf = (id) => (x.units || []).find((m) => m.id === id);
    const cards = mk('div', 'cp-unitlist');
    ds.appendChild(cards);
    // draw the datasheets again (keeping which ones are open) when the picked Enhancement changes
    function redrawUnits() {
      const openIds = [...cards.querySelectorAll('.cp-unit:not(.closed)')].map((c) => c.id);
      cards.innerHTML = '';
      P.units.forEach((u) => { const c = datasheet(P, u, metaOf(u.id)); if (openIds.includes(c.id)) c.classList.remove('closed'); cards.appendChild(c); });
    }
    showPatrol.redraw = redrawUnits;
    redrawUnits();
    renderBar();
    root.appendChild(ds);
  }

  // no patrol chosen: every patrol as a card
  function showAll() {
    root.innerHTML = '';
    const intro = mk('section', 'cp-title');
    intro.innerHTML = '<h1>Combat Patrol</h1>';
    root.appendChild(intro);
    // each group heading opens and closes its patrols; every group starts closed
    index.groups.forEach((g) => {
      const sec = mk('section', 'cp-group closed');
      const h = mk('h2', 'cp-h2 cp-ghead', '<span>' + esc(g.name.replace(/^Imperium - /, '')) + '</span>' + chev);
      h.setAttribute('role', 'button');
      h.tabIndex = 0;
      const tog = () => {
        sec.classList.toggle('closed');
        h.setAttribute('aria-expanded', String(!sec.classList.contains('closed')));
      };
      h.setAttribute('aria-expanded', String(!sec.classList.contains('closed')));
      h.addEventListener('click', tog);
      h.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tog(); } });
      sec.appendChild(h);
      root.appendChild(sec);
      const grid = mk('div', 'cp-cards');
      g.factions.forEach((f) => {
        const c = mk('button', 'cp-cardbtn');
        c.type = 'button';
        c.innerHTML = '<b>' + esc(f.name) + '</b><span>' + esc(f.faction) + '</span>';
        c.addEventListener('click', () => { location.hash = f.id.replace(/^patrol\./, ''); });
        grid.appendChild(c);
      });
      sec.appendChild(grid);
    });
  }

  // this session: the patrol being looked at, and the Enhancement picked for each patrol
  const SS = (k, v) => { try { if (v === undefined) return sessionStorage.getItem(k); if (v) sessionStorage.setItem(k, v); else sessionStorage.removeItem(k); } catch (e) {} return null; };
  function chosenEnh(slug) { try { return (JSON.parse(SS('cpEnh') || '{}'))[slug] || ''; } catch (e) { return ''; } }
  function setEnh(slug, name) { let o = {}; try { o = JSON.parse(SS('cpEnh') || '{}'); } catch (e) {} if (name) o[slug] = name; else delete o[slug]; SS('cpEnh', JSON.stringify(o)); }
  // leaders attached to units this session: { patrol: { leaderId: unitId } }
  function attachOf(slug) { try { return (JSON.parse(SS('cpAttach') || '{}'))[slug] || {}; } catch (e) { return {}; } }
  function setAttach(slug, map) { let o = {}; try { o = JSON.parse(SS('cpAttach') || '{}'); } catch (e) {} o[slug] = map; SS('cpAttach', JSON.stringify(o)); }
  // saved choices stay on this device (localStorage): { patrol: { enh, attach, at } }
  function savedAll() { try { return JSON.parse(localStorage.getItem('cpSaved') || '{}'); } catch (e) { return {}; } }
  function savedOf(slug) { return savedAll()[slug] || null; }
  function saveNow(slug) {
    const all = savedAll();
    all[slug] = { enh: chosenEnh(slug), attach: attachOf(slug), at: new Date().toISOString() };
    try { localStorage.setItem('cpSaved', JSON.stringify(all)); return true; } catch (e) { return false; }
  }
  // a patrol opened for the first time this session starts from what was saved
  function loadSaved(slug) {
    let seen = [];
    try { seen = JSON.parse(SS('cpSeen') || '[]'); } catch (e) { seen = []; }
    if (seen.includes(slug)) return;
    seen.push(slug);
    SS('cpSeen', JSON.stringify(seen));
    const sv = savedOf(slug);
    if (sv) { setEnh(slug, sv.enh || ''); setAttach(slug, sv.attach || {}); }
  }
  const sameChoices = (slug) => { const sv = savedOf(slug); return !!sv && (sv.enh || '') === chosenEnh(slug) && JSON.stringify(sv.attach || {}) === JSON.stringify(attachOf(slug)); };
  function route() {
    let id = decodeURIComponent(location.hash.replace(/^#/, ''));
    const all = index.groups.flatMap((g) => g.factions);
    // coming back to the tab with no patrol in the address: open the one looked at last in this session
    if (!id && !route.done && SS('cpLast')) { id = SS('cpLast'); history.replaceState(null, '', '#' + id); }
    route.done = true;
    const f = id && all.find((x) => x.id === 'patrol.' + id);
    SS('cpLast', f ? id : '');
    if (f) showPatrol(f); else showAll();
    root.scrollTop = 0;
  }
  loadJson('patrols.json').then((idx) => {
    index = idx;
    window.addEventListener('hashchange', route);
    route();
  }).catch((e) => { console.error(e); root.textContent = 'The Combat Patrol data could not be loaded.'; });
}
