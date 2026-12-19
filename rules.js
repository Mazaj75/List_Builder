// Rules: pick a side, the full game (core rules from data/rules/core.json) or Combat Patrol
if (document.getElementById('RulesRoot')) {
  const root = document.getElementById('RulesRoot');
  const mk = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
  const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const render = (t) => (typeof plainTerms === 'function' ? plainTerms(t) : esc(t));
  const chev = '<svg class="sim-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const titleCase = (t) => String(t).toLowerCase().replace(/(^|[\s(\/-])([a-z])/g, (m, a, b) => a + b.toUpperCase());

  function box(title, sub) {
    const c = mk('section', 'sim-card cp-box closed');
    const h = mk('div', 'sim-card-head cp-head', '<span>' + esc(title) + '</span>' + (sub ? '<small class="cp-sub">' + esc(sub) + '</small>' : '') + chev);
    h.setAttribute('role', 'button');
    h.tabIndex = 0;
    const tog = () => c.classList.toggle('closed');
    h.addEventListener('click', tog);
    h.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tog(); } });
    const body = mk('div', 'cp-body');
    c.append(h, body);
    return { card: c, body };
  }
  function item(name, text) {
    const it = mk('div', 'rule-item');
    it.appendChild(mk('div', 'rule-title', esc(name)));
    it.appendChild(mk('p', 'rule-text', render(text)));
    it.dataset.search = (name + ' ' + text).toLowerCase();
    return it;
  }
  function backRow() {
    const top = mk('div', 'cp-top');
    const back = mk('button', 'cp-back', '‹ Rules');
    back.type = 'button';
    back.addEventListener('click', () => { location.hash = ''; });
    top.appendChild(back);
    return top;
  }

  // ----- the two sides -----
  function showChoice() {
    root.innerHTML = '';
    root.classList.add('rules-split');
    const wrap = mk('div', 'rules-pick');
    [['core', 'Warhammer 40,000', 'The full rules: phases, terrain, Stratagems, deployments and missions', 'rules-40k'],
      ['patrol', 'Combat Patrol', 'The full rules for Combat Patrol: setup, layouts, missions and the core rules', 'rules-cp']].forEach(([id, title, sub, cls]) => {
      const b = mk('button', 'rules-side ' + cls, '<span class="rules-side-text"><b>' + esc(title) + '</b><span>' + esc(sub) + '</span></span>');
      b.type = 'button';
      b.addEventListener('click', () => { location.hash = id; });
      wrap.appendChild(b);
    });
    root.appendChild(wrap);
  }

  // ----- the full game: the rulebook (data/rules/rulebook-40k.json) plus the core glossary, with a search -----
  function itemEl(it) {
    const el = mk('div', 'rule-item rb-item');
    el.appendChild(mk('div', 'rule-title', esc(it.t)));
    const ps = it.p === undefined ? [] : [].concat(it.p);
    ps.forEach((t) => el.appendChild(mk('p', 'rule-text', render(t))));
    if (it.s) { const ol = mk('ol', 'rb-steps'); it.s.forEach((t) => ol.appendChild(mk('li', '', render(t)))); el.appendChild(ol); }
    if (it.l) { const ul = mk('ul', 'rb-list'); it.l.forEach((t) => ul.appendChild(mk('li', '', render(t)))); el.appendChild(ul); }
    if (it.tb) {
      const wrap = mk('div', 'rb-tablewrap');
      const t = mk('table', 'rb-table');
      t.innerHTML = '<tr>' + it.tb.h.map((h) => '<th>' + esc(h) + '</th>').join('') + '</tr>' +
        it.tb.r.map((r) => '<tr>' + r.map((c, i) => (i === 0 ? '<th scope="row">' : '<td>') + render(c) + (i === 0 ? '</th>' : '</td>')).join('') + '</tr>').join('');
      wrap.appendChild(t);
      el.appendChild(wrap);
    }
    if (it.map) el.appendChild(deployMap(it.map));
    el.dataset.search = JSON.stringify(it).toLowerCase();
    return el;
  }
  // a deployment map drawn from its measurements (44" x 60" battlefield, shown lying on its side)
  function deployMap(m) {
    const W = 60, H = 44, k = 10; // the long side runs left to right
    const P = (pt) => [pt[1] * k, pt[0] * k]; // board x (0-44) goes down, board y (0-60) goes right
    const poly = (pts, cls) => '<polygon class="' + cls + '" points="' + pts.map((q) => P(q).join(',')).join(' ') + '"/>';
    let g = '';
    g += '<rect class="dm-board" x="0" y="0" width="' + W * k + '" height="' + H * k + '"/>';
    for (let i = 6; i < W; i += 6) g += '<line class="dm-grid" x1="' + i * k + '" y1="0" x2="' + i * k + '" y2="' + H * k + '"/>';
    for (let i = 6; i < H; i += 6) g += '<line class="dm-grid" x1="0" y1="' + i * k + '" x2="' + W * k + '" y2="' + i * k + '"/>';
    const polys = (v) => (Array.isArray(v[0][0]) ? v : [v]);
    polys(m.att).forEach((pg) => { g += poly(pg, 'dm-att'); });
    polys(m.deff).forEach((pg) => { g += poly(pg, 'dm-def'); });
    if (m.circle) { const c = P([22, 30]); g += '<circle class="dm-board" cx="' + c[0] + '" cy="' + c[1] + '" r="' + m.circle * k + '"/>'; }
    if (m.areas) {
      const pl = (pts) => pts.map((q) => P(q).join(',')).join(' ');
      m.areas.forEach((a) => { g += '<polygon class="dm-area" points="' + pl(a) + '"/>'; });
      // features are stored in quarter inches: x, y, w, h (board x across, y along)
      const rects = (arr, cls) => { let o = '<g class="' + cls + '">'; for (let i = 0; i < arr.length; i += 4) { o += '<rect x="' + arr[i + 1] * k / 4 + '" y="' + arr[i] * k / 4 + '" width="' + arr[i + 3] * k / 4 + '" height="' + arr[i + 2] * k / 4 + '"/>'; } return o + '</g>'; };
      g += rects(m.dq || [], 'dm-dense') + rects(m.lq || [], 'dm-light');
    }
    const l0 = P(m.line[0]), l1 = P(m.line[1]);
    g += '<line class="dm-line" x1="' + l0[0] + '" y1="' + l0[1] + '" x2="' + l1[0] + '" y2="' + l1[1] + '"/>';
    const lab = (pt, txt) => { const q = P(pt); return '<text class="dm-lab" x="' + q[0] + '" y="' + (q[1] + 4) + '">' + txt + '</text>'; };
    m.home.forEach((o) => { const q = P(o); g += '<rect class="dm-home" x="' + (q[0] - 13) + '" y="' + (q[1] - 13) + '" width="26" height="26" rx="4"/>'; g += lab(o, 'H'); });
    m.exp.forEach((o) => { const q = P(o); g += '<rect class="dm-exp" x="' + (q[0] - 12) + '" y="' + (q[1] - 12) + '" width="24" height="24" transform="rotate(45 ' + q[0] + ' ' + q[1] + ')"/>'; g += lab(o, 'E'); });
    m.cen.forEach((o) => { const q = P(o); g += '<circle class="dm-cen" cx="' + q[0] + '" cy="' + q[1] + '" r="14"/>'; g += lab(o, 'C'); });
    // which long or short edge belongs to whom
    const edgeTxt = m.edge === 'long' ? ['Attacker\'s edge', 'Defender\'s edge'] : ['Attacker\'s edge', 'Defender\'s edge'];
    const svg = '<svg class="rb-map" viewBox="-40 -30 ' + (W * k + 80) + ' ' + (H * k + 60) + '" role="img" aria-label="Deployment map">' +
      (m.edge === 'long'
        ? '<text class="dm-edge dm-edge-att" x="' + W * k / 2 + '" y="-10">' + edgeTxt[0] + ' (60")</text><text class="dm-edge dm-edge-def" x="' + W * k / 2 + '" y="' + (H * k + 24) + '">' + edgeTxt[1] + '</text>'
        : '<text class="dm-edge dm-edge-att" transform="translate(-14 ' + H * k / 2 + ') rotate(-90)">' + edgeTxt[0] + ' (44")</text><text class="dm-edge dm-edge-def" transform="translate(' + (W * k + 26) + ' ' + H * k / 2 + ') rotate(90)">' + edgeTxt[1] + '</text>') +
      g + '</svg>';
    const legend = '<div class="rb-legend"><span><b style="color:#e03131">■</b> Attacker zone</span><span><b style="color:#1a73e8">■</b> Defender zone</span><span>H home objective</span><span>E expansion objective</span><span>C centre objective</span><span>- - - territory line</span>' + (m.areas ? '<span><b class="dm-key dm-key-area"></b> terrain area</span><span><b class="dm-key dm-key-dense"></b> dense terrain</span><span><b class="dm-key dm-key-light"></b> light terrain</span>' : '') + '</div>';
    return mk('div', 'rb-mapwrap', svg + legend);
  }
  // one mission as a scoring table (same look as the Combat Patrol missions)
  function missionEl(M, kind) {
    const el = mk('div', 'rule-item rb-item rb-mission');
    el.appendChild(mk('div', 'rule-title', esc(M.n) + (M.d ? ' <span class="cp-tag">' + esc(M.d) + '</span>' : '')));
    if (M.pre) el.appendChild(mk('p', 'cp-msetup', render(M.pre)));
    (M.g || []).forEach(([when, rows]) => {
      const grp = mk('div', 'cp-mgroup');
      grp.appendChild(mk('div', 'cp-mwhen', esc(when)));
      rows.forEach(([txt, vp]) => {
        const row = mk('div', 'cp-mrow');
        row.appendChild(mk('span', 'cp-mtext', render(txt)));
        row.appendChild(mk('span', 'cp-vp', esc(vp) + '<small>VP</small>'));
        grp.appendChild(row);
      });
      el.appendChild(grp);
    });
    if (M.a) {
      const a = M.a, act = mk('div', 'cp-mgroup cp-maction');
      act.appendChild(mk('div', 'cp-mwhen', 'Action: ' + esc(a.name)));
      [['Starts', a.starts], ['Units', a.units], ['Limit', a.limit], ['Completes', a.completes], ['Effect', a.effect]].forEach(([k2, v]) => act.appendChild(mk('p', 'cp-mline', '<b>' + k2 + ':</b> ' + render(v))));
      el.appendChild(act);
    }
    el.dataset.search = JSON.stringify(M).toLowerCase() + ' ' + kind;
    return el;
  }
  async function showCore() {
    root.innerHTML = '';
    root.appendChild(backRow());
    root.appendChild(mk('section', 'cp-title', '<h1>Warhammer 40,000</h1><div class="cp-meta">11th edition rules, Chapter Approved 2026-27 · summarised in our own words</div>'));
    let rb, core;
    try { [rb, core] = await Promise.all([loadJson('rules/rulebook-40k.json'), loadJson('rules/core.json').catch(() => ({}))]); }
    catch (e) { root.appendChild(mk('p', 'sim-note', 'The rules could not be loaded.')); return; }
    const search = mk('input', 'sim-input rules-search');
    search.type = 'search';
    search.placeholder = 'Search the rules… (e.g. fall back, cover, overwatch)';
    search.setAttribute('aria-label', 'Search the rules');
    root.appendChild(search);
    // jump list
    const nav = mk('nav', 'rb-nav');
    root.appendChild(nav);
    const boxes = [];
    const add = (id, title, items, open) => {
      const b = box(title, items.length + (items.length === 1 ? ' entry' : ' entries'));
      b.card.id = 'rb-' + id;
      if (open) b.card.classList.remove('closed');
      items.forEach((x) => b.body.appendChild(x));
      root.appendChild(b.card);
      boxes.push(b);
      const a = mk('a', 'rb-navlink', esc(title));
      a.href = '#core';
      a.addEventListener('click', (e) => { e.preventDefault(); b.card.classList.remove('closed'); b.card.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
      nav.appendChild(a);
      return b;
    };
    rb.sections.forEach((s) => add(s.id, s.title, s.items.map(itemEl), !!s.open));
    // missions: which Primary Mission you get, then every card
    const finder = mk('div', 'rule-item rb-item rb-finder');
    finder.appendChild(mk('div', 'rule-title', 'Find your Primary Mission'));
    const selRow = mk('div', 'rb-finder-row');
    const mkSel = (label) => { const l = mk('label', 'rb-finder-lab', '<span>' + label + '</span>'); const s2 = mk('select', 'sim-input'); rb.dispositions.forEach((d) => { const o = mk('option'); o.value = d.n; o.textContent = d.n; s2.appendChild(o); }); l.appendChild(s2); selRow.appendChild(l); return s2; };
    const mine = mkSel('Your Force Disposition'), theirs = mkSel('Your opponent\'s');
    finder.appendChild(selRow);
    const res = mk('div', 'rb-finder-res');
    finder.appendChild(res);
    let layoutPick = 0, layoutData = null;
    const showRes = () => {
      const n = rb.vs[mine.value][theirs.value]; const M = rb.primary.find((x) => x.n === n);
      res.innerHTML = ''; res.appendChild(missionEl(M, 'primary'));
      const lw = mk('div', 'rb-layouts');
      lw.appendChild(mk('div', 'cp-mwhen', 'Battlefield'));
      res.appendChild(lw);
      if (!layoutData) {
        lw.appendChild(mk('p', 'rule-text rb-muted', 'Loading terrain layouts…'));
        loadJson('rules/layout-maps-40k.json').then((d) => { layoutData = d.layouts || {}; showRes(); }).catch(() => { lw.lastChild.textContent = 'The terrain layouts could not be loaded.'; });
        return;
      }
      const lays = layoutData[mine.value + '|' + theirs.value] || layoutData[theirs.value + '|' + mine.value];
      if (!lays) { lw.appendChild(mk('p', 'rule-text rb-muted', 'No terrain layouts for this pairing.')); return; }
      if (layoutPick >= lays.length) layoutPick = 0;
      const tabs = mk('div', 'rb-laytabs');
      const holder = mk('div', 'rb-layhold');
      const draw = () => {
        const L = lays[layoutPick];
        if (!L.img) { holder.innerHTML = ''; holder.appendChild(mk('p', 'rule-text rb-muted', 'This layout could not be loaded. Reload the page.')); return; }
        [...tabs.children].forEach((b, i) => b.classList.toggle('on', i === layoutPick));
        holder.innerHTML = '';
        holder.appendChild(mk('p', 'rule-text', '<b>' + esc(L.n) + '</b> · the recommended tournament layout for this pairing. Roll off to decide who is Attacker. Tap the map to open it full size.'));
        const a = mk('a', 'rb-layimg');
        a.href = L.img; a.target = '_blank'; a.rel = 'noopener';
        const img = mk('img'); img.src = L.img; img.alt = L.n + ' terrain layout'; img.loading = 'lazy';
        a.appendChild(img); holder.appendChild(a);
      };
      lays.forEach((L, i) => { const b = mk('button', 'rb-laytab', esc(L.n.replace('Layout ', ''))); b.type = 'button'; b.title = L.n; b.addEventListener('click', () => { layoutPick = i; draw(); }); tabs.appendChild(b); });
      lw.appendChild(tabs); lw.appendChild(holder); draw();
    };
    mine.addEventListener('change', showRes); theirs.addEventListener('change', showRes);
    showRes();
    finder.dataset.search = 'find your primary mission force disposition';
    const grid = mk('div', 'rule-item rb-item');
    grid.appendChild(mk('div', 'rule-title', 'All pairings'));
    const disp = rb.dispositions.map((d) => d.n);
    const tw = mk('div', 'rb-tablewrap');
    tw.innerHTML = '<table class="rb-table rb-vs"><tr><th>You \\ Opponent</th>' + disp.map((d) => '<th>' + esc(d) + '</th>').join('') + '</tr>' +
      disp.map((d) => '<tr><th scope="row">' + esc(d) + '</th>' + disp.map((o) => '<td>' + esc(rb.vs[d][o]) + '</td>').join('') + '</tr>').join('') + '</table>';
    grid.appendChild(tw);
    grid.dataset.search = 'pairings ' + JSON.stringify(rb.vs).toLowerCase();
    const dispItem = itemEl({ t: 'Force Dispositions', p: 'Your detachments give you Force Disposition cards. Before the battle each player secretly picks one; the pair decides each player\'s Primary Mission.', l: rb.dispositions.map((d) => d.n + ': ' + d.t) });
    add('primary', 'Primary missions', [dispItem, finder, grid].concat(rb.primary.map((M) => missionEl(M, 'primary'))));
    add('secondary', 'Secondary missions', rb.secondary.map((M) => missionEl(M, 'secondary')));
    add('twists', 'Twists', rb.twists.map((x) => itemEl({ t: x.n, p: x.t })));
    // the core glossary the rest of the site uses for its pop-ups
    const gl = (obj) => Object.keys(obj || {}).filter((k) => typeof obj[k] === 'string').sort((a, b) => a.localeCompare(b)).map((n) => item(/^[A-Z' -]+$/.test(n) ? titleCase(n) : n, obj[n]));
    add('glossary', 'Glossary: core terms', gl(core.terms).concat(gl(core.abilities)));
    // typing opens every part and keeps only what matches
    search.addEventListener('input', () => {
      const q = search.value.trim().toLowerCase();
      boxes.forEach((b) => {
        let n = 0;
        [...b.body.children].forEach((it) => { const hay = it.dataset.search || it.textContent.toLowerCase(); const on = !q || q.split(/\s+/).every((w) => hay.includes(w)); it.hidden = !on; if (on) n++; });
        b.card.hidden = !!q && !n;
        if (q) b.card.classList.remove('closed');
        const sub = b.card.querySelector('.cp-sub');
        const total = b.body.children.length;
        sub.textContent = q ? n + ' found' : total + (total === 1 ? ' entry' : ' entries');
      });
      nav.hidden = !!q;
    });
  }

  // ----- Combat Patrol: the game in short, in our own words -----
  const CP_STEPS = [
    ['Choose your patrols', 'Each player picks one Combat Patrol. Its units, wargear, rules, Stratagems and mission are fixed, so there are no points and no army list.'],
    ['Roll for the layout', 'Roll a D6: 1–2 is layout A, 3–4 layout B and 5–6 layout C. The layout shows where the terrain, the objectives and both deployment zones go.'],
    ['Set up the battlefield', 'The battlefield is 44" × 30". Place the terrain as the layout shows.'],
    ['Attacker and defender', 'Agree which battlefield edges belong to the attacker and the defender, then roll off: the winner chooses which one they are.'],
    ['Battle formations', 'In secret, each player notes which units start inside TRANSPORTS, which start in strategic reserves (at most half of the patrol\'s units, counting any the patrol forces into reserves), which leaders join which units (optional), and which of the two Enhancements they take. Then both reveal. Each patrol already names its Warlord.'],
    ['Deploy', 'Starting with the defender, players take turns setting up one unit at a time wholly within their deployment zone. If one player runs out of units, the other sets up the rest of theirs.'],
    ['First turn', 'Roll off: the winner takes the first turn.'],
    ['Pre-battle rules', 'Starting with the player going first, players take turns resolving any rules their units use before the battle.'],
    ['Play five battle rounds', 'Each player scores Victory points only from their own patrol\'s mission. Keep playing all five battle rounds, even if a player has no models left.'],
    ['Winner', 'The player with the most VP wins; equal VP is a draw. A fully painted (Battle Ready) army adds 10VP; for a player\'s first few games, you can agree to skip this, but use it at events.']
  ];
  // a mission from a patrol file (groups of scoring lines, maybe an action)
  function cpMissionEl(M, who) {
    const el = mk('div', 'rule-item rb-item rb-mission');
    el.appendChild(mk('div', 'rule-title', esc(M.name) + (who ? ' <span class="cp-tag">' + esc(who) + '</span>' : '')));
    if (!M.groups) { el.appendChild(mk('p', 'rule-text', render(M.text || ''))); return el; }
    if (M.setup) el.appendChild(mk('p', 'cp-msetup', '<b>Setup:</b> ' + render(M.setup)));
    M.groups.forEach((g) => {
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
    if (M.action) {
      const A = M.action, act = mk('div', 'cp-mgroup cp-maction');
      act.appendChild(mk('div', 'cp-mwhen', 'Action: ' + esc(A.name)));
      [['Starts', A.starts], ['Units', A.units], ['Limit', A.limit], ['Completes', A.completes], ['Effect', A.effect]].forEach(([k2, v]) => { if (v) act.appendChild(mk('p', 'cp-mline', '<b>' + k2 + ':</b> ' + render(v))); });
      el.appendChild(act);
    }
    return el;
  }
  const CP_BANNED = ['Crushing Impact', 'Explosives', 'Rapid Ingress'];
  const CP_SKIP = ['muster', 'sequence', 'deploy', 'stratagems'];
  async function showPatrol() {
    root.innerHTML = '';
    root.appendChild(backRow());
    root.appendChild(mk('section', 'cp-title', '<h1>Combat Patrol</h1><div class="cp-meta">One Combat Patrol box each, a 44" × 30" battlefield, about an hour · summarised in our own words</div>'));
    let rb, core, idx;
    try { [rb, core, idx] = await Promise.all([loadJson('rules/rulebook-40k.json'), loadJson('rules/core.json').catch(() => ({})), loadJson('patrols.json')]); }
    catch (e) { root.appendChild(mk('p', 'sim-note', 'The rules could not be loaded.')); return; }
    const search = mk('input', 'sim-input rules-search');
    search.type = 'search';
    search.placeholder = 'Search the rules… (e.g. reserves, overwatch, layout)';
    search.setAttribute('aria-label', 'Search the rules');
    root.appendChild(search);
    const nav = mk('nav', 'rb-nav');
    root.appendChild(nav);
    const boxes = [];
    const add = (id, title, items, open) => {
      const b = box(title, items.length + (items.length === 1 ? ' entry' : ' entries'));
      b.card.id = 'cpr-' + id;
      if (open) b.card.classList.remove('closed');
      items.forEach((x) => b.body.appendChild(x));
      root.appendChild(b.card);
      boxes.push(b);
      const a = mk('a', 'rb-navlink', esc(title));
      a.href = '#patrol';
      a.addEventListener('click', (e) => { e.preventDefault(); b.card.classList.remove('closed'); b.card.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
      nav.appendChild(a);
      return b;
    };
    // 1. the game in order
    const steps = CP_STEPS.map(([t, d], i) => itemEl({ t: (i + 1) + '. ' + t, p: d }));
    steps.unshift(itemEl({ t: 'What is different from a full game', l: [
      'No points and no army list: each player uses one Combat Patrol, with its units, wargear, Warlord, rules, two Enhancements (pick one), three Stratagems and its own mission already set.',
      'The battlefield is 44" × 30" and the terrain, objectives and deployment zones come from one of three layouts (A, B or C).',
      'Each player scores only from their own patrol\'s Primary mission. There are no Secondary missions, Twists or Force Dispositions.',
      'Crushing Impact, Explosives and Rapid Ingress can\'t be used. Everything else in the core rules works as normal.',
      'At most half of a patrol\'s units can start in strategic reserves (units the patrol forces into reserves count too).'
    ] }));
    add('sequence', 'How a game goes', steps, true);
    // 2. the battlefield layouts
    const lay = mk('div', 'rule-item rb-item rb-finder');
    lay.appendChild(mk('p', 'rule-text', 'Roll a D6: 1–2 Layout A, 3–4 Layout B, 5–6 Layout C. The layout shows where the terrain, the objectives and both deployment zones go. Tap the map to open it full size.'));
    const tabs = mk('div', 'rb-laytabs');
    const holder = mk('div', 'rb-layhold');
    let pick = 0;
    const draw = (rolled) => {
      [...tabs.querySelectorAll('.rb-laytab')].forEach((b2, i) => b2.classList.toggle('on', i === pick));
      holder.innerHTML = '';
      const L = 'ABC'[pick];
      holder.appendChild(mk('p', 'rule-text', (rolled ? 'You rolled <b>' + rolled + '</b>: ' : '') + '<b>Layout ' + L + '</b>'));
      const a = mk('a', 'rb-layimg');
      a.href = 'images/layouts/cp-layout-' + L.toLowerCase() + '.webp'; a.target = '_blank'; a.rel = 'noopener';
      const img = mk('img'); img.src = a.href; img.alt = 'Combat Patrol Layout ' + L; img.loading = 'lazy';
      a.appendChild(img); holder.appendChild(a);
    };
    ['A', 'B', 'C'].forEach((L, i) => { const b2 = mk('button', 'rb-laytab', L); b2.type = 'button'; b2.addEventListener('click', () => { pick = i; draw(); }); tabs.appendChild(b2); });
    const roll = mk('button', 'rb-laytab rb-roll', 'Roll D6');
    roll.type = 'button';
    roll.addEventListener('click', () => { const d = 1 + Math.floor(Math.random() * 6); pick = d <= 2 ? 0 : d <= 4 ? 1 : 2; draw(d); });
    tabs.appendChild(roll);
    lay.appendChild(tabs); lay.appendChild(holder);
    lay.dataset.search = 'battlefield layouts layout deployment map terrain objectives d6 roll 44 30';
    draw();
    add('layouts', 'Battlefield layouts', [lay]);
    // 3. missions: pick both patrols
    const pats = [];
    (idx.groups || []).forEach((g) => (g.factions || []).forEach((f) => pats.push(f)));
    const mf = mk('div', 'rule-item rb-item rb-finder');
    mf.appendChild(mk('div', 'rule-title', 'Your mission and your opponent\'s'));
    mf.appendChild(mk('p', 'rule-text', 'Each player scores Victory points only from their own patrol\'s mission. Pick both patrols to see the two missions side by side.'));
    const row = mk('div', 'rb-finder-row');
    const mkSel = (label, def) => { const l = mk('label', 'rb-finder-lab', '<span>' + label + '</span>'); const s2 = mk('select', 'sim-input'); pats.forEach((f) => { const o = mk('option'); o.value = f.file; o.textContent = f.name + ' (' + f.faction + ')'; s2.appendChild(o); }); s2.selectedIndex = def; l.appendChild(s2); row.appendChild(l); return s2; };
    let last = 0; try { const c = sessionStorage.getItem('cpLast'); const i = pats.findIndex((f) => f.id === c || f.file.includes(c)); if (c && i >= 0) last = i; } catch (e) { /* no storage */ }
    const me = mkSel('Your patrol', last), opp = mkSel('Opponent\'s patrol', last === 0 ? 1 : 0);
    mf.appendChild(row);
    const both = mk('div', 'rb-missions2');
    mf.appendChild(both);
    const showM = async () => {
      both.innerHTML = '';
      const [a2, b2] = await Promise.all([loadJson(me.value), loadJson(opp.value)]).catch(() => [null, null]);
      if (!a2 || !b2) { both.appendChild(mk('p', 'sim-note', 'The missions could not be loaded.')); return; }
      [[a2, 'You'], [b2, 'Opponent']].forEach(([d, who]) => { const x = d.patrol || {}; if (x.mission) both.appendChild(cpMissionEl(x.mission, who + ': ' + (x.name || d.name))); });
    };
    me.addEventListener('change', showM); opp.addEventListener('change', showM);
    showM();
    mf.dataset.search = 'mission missions primary victory points vp score scoring patrol ' + pats.map((f) => f.name).join(' ').toLowerCase();
    const scoring = itemEl({ t: 'Scoring and winning', l: [
      'The battle lasts five battle rounds. Keep playing to the end even if a player has no models left.',
      'Each player scores only from their own patrol\'s Primary mission, at the times the mission says.',
      'A painted (Battle Ready) army adds 10VP at the end of the battle. For a player\'s first games you can agree to skip this; use it at events.',
      'Most VP wins; equal VP is a draw.'
    ] });
    add('missions', 'Missions and scoring', [mf, scoring]);
    // 4. Stratagems: the core ones, with the three you can't use
    const strat = (rb.sections.find((x) => x.id === 'stratagems') || { items: [] }).items.map((it) => {
      const banned = CP_BANNED.some((n) => it.t.startsWith(n));
      const clean = Object.assign({}, it, { p: it.p && [].concat(it.p).map((t) => t.replace(' (Not allowed in Combat Patrol.)', '')) });
      const el = itemEl(clean);
      if (banned) { el.classList.add('rb-banned'); el.querySelector('.rule-title').insertAdjacentHTML('beforeend', ' <span class="rb-ban">Not in Combat Patrol</span>'); }
      return el;
    });
    strat.splice(1, 0, itemEl({ t: 'In Combat Patrol', p: 'You can use your patrol\'s own three Stratagems (on its page in the Combat Patrol tab) and every core Stratagem below except Crushing Impact, Explosives and Rapid Ingress.' }));
    add('stratagems', 'Stratagems', strat);
    // 5. the core rules, which Combat Patrol uses in full
    rb.sections.filter((x) => !CP_SKIP.includes(x.id)).forEach((x) => add(x.id, x.title, x.items.map(itemEl), false));
    const gl = (obj) => Object.keys(obj || {}).filter((k) => typeof obj[k] === 'string').sort((a, b) => a.localeCompare(b)).map((n) => item(/^[A-Z' -]+$/.test(n) ? titleCase(n) : n, obj[n]));
    add('glossary', 'Glossary: core terms', gl(core.terms).concat(gl(core.abilities)));
    search.addEventListener('input', () => {
      const q = search.value.trim().toLowerCase();
      boxes.forEach((b) => {
        let n = 0;
        [...b.body.children].forEach((it) => { const hay = it.dataset.search || it.textContent.toLowerCase(); const on = !q || q.split(/\s+/).every((w) => hay.includes(w)); it.hidden = !on; if (on) n++; });
        b.card.hidden = !!q && !n;
        if (q) b.card.classList.remove('closed');
        const sub = b.card.querySelector('.cp-sub');
        const total = b.body.children.length;
        sub.textContent = q ? n + ' found' : total + (total === 1 ? ' entry' : ' entries');
      });
      nav.hidden = !!q;
    });
    const go = mk('button', 'cp-back rules-go', 'Open the Combat Patrols ›');
    go.type = 'button';
    go.addEventListener('click', () => { location.href = 'combatpatrol.html'; });
    root.appendChild(go);
  }

  function route() {
    const id = location.hash.replace(/^#/, '');
    root.classList.remove('rules-split');
    if (id === 'core') showCore(); else if (id === 'patrol') showPatrol(); else showChoice();
    root.scrollTop = 0;
  }
  window.addEventListener('hashchange', route);
  route();
}
