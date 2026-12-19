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
    [['core', 'Warhammer 40,000', 'Core abilities, weapon abilities, game terms and Stratagems', 'rules-40k'],
      ['patrol', 'Combat Patrol', 'How a Combat Patrol game is set up, played and won', 'rules-cp']].forEach(([id, title, sub, cls]) => {
      const b = mk('button', 'rules-side ' + cls, '<span class="rules-side-text"><b>' + esc(title) + '</b><span>' + esc(sub) + '</span></span>');
      b.type = 'button';
      b.addEventListener('click', () => { location.hash = id; });
      wrap.appendChild(b);
    });
    root.appendChild(wrap);
  }

  // ----- the full game: everything in the core rules file, with a search -----
  async function showCore() {
    root.innerHTML = '';
    root.appendChild(backRow());
    root.appendChild(mk('section', 'cp-title', '<h1>Warhammer 40,000</h1><div class="cp-meta">Core rules summaries · 11th edition</div>'));
    let core;
    try { core = await loadJson('rules/core.json'); } catch (e) { root.appendChild(mk('p', 'sim-note', 'The core rules could not be loaded.')); return; }
    const search = mk('input', 'sim-input rules-search');
    search.type = 'search';
    search.placeholder = 'Search the rules…';
    search.setAttribute('aria-label', 'Search the rules');
    root.appendChild(search);
    const parts = [
      ['Core abilities', core.abilities || {}],
      ['Weapon abilities and game terms', core.terms || {}],
      ['Core Stratagems', core.stratagems || {}]
    ];
    const boxes = [];
    parts.forEach(([title, obj]) => {
      const names = Object.keys(obj).filter((k) => typeof obj[k] === 'string').sort((a, b) => a.localeCompare(b));
      const b = box(title, names.length + ' rules');
      names.forEach((n) => b.body.appendChild(item(/^[A-Z' -]+$/.test(n) ? titleCase(n) : n, obj[n])));
      root.appendChild(b.card);
      boxes.push(b);
    });
    // typing opens every part and keeps only the rules that match
    search.addEventListener('input', () => {
      const q = search.value.trim().toLowerCase();
      boxes.forEach((b) => {
        let n = 0;
        b.body.querySelectorAll('.rule-item').forEach((it) => { const on = !q || it.dataset.search.includes(q); it.hidden = !on; if (on) n++; });
        b.card.hidden = !!q && !n;
        if (q) b.card.classList.remove('closed');
        const sub = b.card.querySelector('.cp-sub');
        sub.textContent = q ? n + ' found' : b.body.querySelectorAll('.rule-item').length + ' rules';
      });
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
  function showPatrol() {
    root.innerHTML = '';
    root.appendChild(backRow());
    root.appendChild(mk('section', 'cp-title', '<h1>Combat Patrol</h1><div class="cp-meta">A quick game of about an hour with one Combat Patrol box each</div>'));
    const seq = box('How a game goes', CP_STEPS.length + ' steps');
    const ol = mk('ol', 'rules-steps');
    CP_STEPS.forEach(([t, d]) => { const li = mk('li'); li.appendChild(mk('div', 'rule-title', esc(t))); li.appendChild(mk('p', 'rule-text', render(d))); ol.appendChild(li); });
    seq.body.appendChild(ol);
    seq.card.classList.remove('closed');
    root.appendChild(seq.card);
    const st = box('Stratagems');
    st.body.appendChild(item('Banned core Stratagems', 'Crushing Impact, Explosives and Rapid Ingress cannot be used in a Combat Patrol game. Every other core Stratagem can, together with the three Stratagems of your patrol.'));
    root.appendChild(st.card);
    const sc = box('Scoring');
    sc.body.appendChild(item('Your own mission', 'Every patrol has its own Primary mission, and each player only scores from theirs. You will find each mission on the patrol\'s page in the Combat Patrol tab.'));
    sc.body.appendChild(item('Battle Ready', 'A fully painted army scores 10VP more at the end of the battle.'));
    root.appendChild(sc.card);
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
