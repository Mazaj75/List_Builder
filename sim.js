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
    // "when a KILLER unit is selected to attack", "Target one TZEENTCH unit": the stratagem's own unit
    const m3 = /\b(?:when|after|just after|just before) an? (?:friendly )?((?:[A-Z][A-Z'’-]*[A-Z] )+)unit\b(?! (?:from your opponent|of your opponent))/.exec(text) || /\btarget one (?:friendly )?((?:[A-Z][A-Z'’-]*[A-Z] )+)unit\b/i.exec(text);
    if (m1) seg = m1[1];
    else if (m2) seg = m2[1];
    else if (m3 && !/^(?:ENEMY )/.test(m3[1])) seg = m3[1];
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
    applyGains(side);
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
    // Combat Patrol battles do not allow Crushing Impact, Explosives or Rapid Ingress
    const patrol = /^patrol\./.test((side.fac.f || {}).id || '');
    Object.keys(coreRules.stratagems || {}).forEach((n) => {
      if (patrol && /^(?:crushing impact|explosives|rapid ingress)$/i.test(n.trim())) return;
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
  const kwsBase = (u) => (u.profile.keywords || []).concat(u.profile.factionKeywords || []).map((k) => String(k).toUpperCase().replace(/[’‘]/g, "'"));
  // keywords a unit gets from rules in play (KILLER, HALO OVERRIDE, SOUL FORGE, DESTROYER CULT...), set by applyGains
  const EXTRA_KW = new Map();
  const kwsOf = (u) => { const b = kwsBase(u); const x = EXTRA_KW.get(u); return x && x.size ? b.concat([...x].filter((k) => !b.includes(k))) : b; };
  // "KELERMORPH, LOCUS and SANCTUS models gain KILLER" / "that unit has HALO OVERRIDE" / "they gain HALO OVERRIDE"
  function gainsOfText(text) {
    const out = [];
    const t = String(text || '').replace(/[’‘]/g, "'");
    const gm = /([A-Z][A-Z'-]*(?:(?:,\s*(?:and\s+|or\s+)?|\s+and\s+|\s+or\s+|\s)[A-Z][A-Z'-]*)*)\s+(?:units?|models?)(?: from your army)?\s+gains?\s+(?:the\s+)?([A-Z][A-Z'-]+(?: [A-Z][A-Z'-]+)*)/g;
    let m;
    while ((m = gm.exec(t))) {
      const list = m[1].replace(/^(?:[A-Z]{1,2}\b[ ,]*)+/, '').trim();
      const kws = m[2].split(/ and /);
      if (list) kws.forEach((kw) => out.push({ kw: kw.trim(), from: list.split(/,\s*(?:and\s+|or\s+)?|\s+and\s+|\s+or\s+/).map((x) => x.trim()).filter(Boolean) }));
    }
    const own = /\b(?:that unit|the bearer'?s unit|models in (?:the bearer'?s|this|that) unit|this unit|its unit|they) (?:has|have|gains?|gain the|has the|have the) ([A-Z][A-Z'-]+(?: [A-Z][A-Z'-]+)*)(?= keyword|\b)/g;
    while ((m = own.exec(t))) if (!/^(?:A|AN|THE)$/.test(m[1])) out.push({ kw: m[1].replace(/ KEYWORDS?$/, ''), from: null });
    return out.filter((g) => g.kw.length > 2 && !/^(?:CP|D3|D6|AP|BS|WS)$/.test(g.kw));
  }
  function applyGains(side) {
    const group = side.group();
    group.forEach((g) => EXTRA_KW.delete(g.u));
    if (!group.length || !side.fac) return;
    const add = (g, k) => { let st = EXTRA_KW.get(g.u); if (!st) EXTRA_KW.set(g.u, (st = new Set())); st.add(k); };
    const det = side.detachment();
    // structured "addKeywords" data (Destroyer Ankh, Murdermind, Wolf-Touched)
    (side.fac.rules.modifiers || []).forEach((m) => { if (!m.addKeywords) return; group.forEach((g) => { if (modOk(m, g, group, det)) m.addKeywords.forEach((k) => add(g, String(k).toUpperCase())); }); });
    // twice, so a keyword one rule hands out can pass on through another ("VEHICLE units gain SOUL FORGE")
    for (let pass = 0; pass < 2; pass++) {
      rulesOf(side).forEach((r) => {
        if (!(r.gains || []).length || !ruleOn(side, r)) return;
        r.gains.forEach((gn) => {
          const to = gn.from ? group.filter((g) => gn.from.some((ph) => phraseFits(ph, kwsOf(g.u).concat(kwsOf(g.u).map((k) => k + 'S'))))) : (r.owner && !/that unit|bearer'?s unit|they/i.test(r.text || '') ? [r.owner] : group);
          to.forEach((g) => add(g, gn.kw));
        });
      });
    }
  }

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
  const SITUATIONAL = /\bbondsman\b|(?:pick|choose|select|use) one (?!enemy|friendly|unit|model|objective|other|of your|target)|can use one\b|wounds? remaining|^damaged|doctrine|(?:pick|choose|select) one of|select one:|in your opponent'?s turn|overwatch|afflicted|objective marker|disembark|ingress|this turn, it (?:arrived|was set up)|set up (?:on the battlefield )?this turn|advanced this turn|if it advanced|fell back|\bmarked\b|within range of an objective/i;

  const avgD0 = (v) => { const m = /^(\d*)d(\d)(?:\+(\d+))?$/i.exec(String(v).trim()); return m ? (+(m[1] || 1)) * (+m[2] + 1) / 2 + (+(m[3] || 0)) : (+v || 0); };
  // expected mortal wounds from one D6 on a table ("on 2-3 D3, on 4-5 3, on a 6 D3+3") or "each 4+ inflicts 1 mortal wound"
  function mwTable(sent) {
    const s0 = String(sent).toLowerCase().replace(/–/g, '-').replace(/\b(one|two|three) mortal wounds?/g, (x, w) => ({ one: 1, two: 2, three: 3 })[w] + ' mortal wound').replace(/\broll (?:one |a |an |\d+ ?)?d6(?: (?:per|for each) [a-z' ]+)?/g, 'roll').replace(/\broll (?:\w+ )?d3(?:\+\d)?/g, 'roll');
    // "on a 1 it becomes Battle-shocked; otherwise ... suffers 2D3 mortal wounds", or no roll at all
    let mo = /on a 1 [^;:.]*(?:;|,)\s*otherwise[^.]*?suffers (\d*d\d(?:\+\d)?|\d+) mortal wounds?/.exec(s0);
    if (mo) return 5 / 6 * avgD0(mo[1]);
    const re = /(?:on (?:a |an )?(?:roll of )?)?(?<![d\d+])([1-6])(?!d)(?:\s*-\s*([1-6])|(\+))?,?\s*(?:(it|that (?:enemy )?unit|the (?:enemy |target )?unit|the target|each (?:struck|caught) unit|this (?:model|unit)|this model's unit|your unit|that model)\s+)?(?:suffers?|deals?|inflicts?|takes?)?\s*(d3\+3|d3\+1|d6\+\d|2d3|d3|d6|\d)(?![\d+])\s*(?:mortal wounds?)?(?=\s*(?:mortal|,|;|\.|:|$| and| against| on| \(|\)| if| per| to| after| instead))/g;
    const face = {};
    let m, any = false;
    while ((m = re.exec(s0))) {
      const lo = +m[1], hi = m[2] ? +m[2] : m[3] ? 6 : lo;
      if (m[4] && /this|your/.test(m[4])) continue;   // the roll that hurts your own unit
      if (hi < lo) continue;
      any = true;
      for (let f = lo; f <= hi; f++) if (face[f] === undefined) face[f] = avgD0(m[5]);
    }
    if (any) return Object.values(face).reduce((a, b) => a + b, 0) / 6;
    mo = !/\broll\b/.test(s0) && /(?:that unit|the target|it) suffers (\d*d\d(?:\+\d)?|\d+) mortal wounds?/.exec(s0);
    return mo ? avgD0(mo[1]) : null;
  }
  const p6Local = (need) => Math.max(0, Math.min(1, (7 - Math.max(2, Math.min(7, need))) / 6));
  function mwOfText(text) {
    const W = { one: 1, a: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
    const tl = String(text || '').toLowerCase().replace(/\broll (one|a|two|three|four|five|six|seven|eight|nine|ten|twelve) d6/g, (x, w) => 'roll ' + W[w] + ' d6');
    if (!/mortal wound/.test(tl)) return null;
    // not on your turn, not when something is destroyed, not on your own unit, not a resource or a Battle-shock test
    // Exploding Horrors: each Brimstone Horror on a 4+ = 1 mortal wound when the unit fights
    if (/that brimstone horror is destroyed and the enemy unit suffers 1 mortal wound/.test(tl)) return { t: 'mwX', when: 'fight', avg: 0.5, dice: 'models', cap: 0, moveOver: false, deep: false, splash: false, within: 0, phase: null, cond: {}, subj: { any: [], not: [] }, tgt: { any: [], not: [] }, def: false };
    const yourCmd = /(?:start|end) of your command phase/.test(tl) && !/objective marker/.test(tl);
    if (/your opponent'?s|opponent'?s (?:movement|shooting|charge|fight|command)|enemy unit (?:ends|is set up|falls back|is selected to fall back|declares)|when an enemy unit|falls back|(?:is|was|just) destroyed|destroys? an?\b|battle-shock test|leadership test|first battle round|deadly demise|objective marker|miracle|pain token|each time (?:it|that unit) moves|when it moves|is poisoned|snared|fell back|each 1 inflicts|each of those cult units|psychic roll[^.]*on a 1 (?:this|it) (?:unit|model)? ?suffers/.test(tl)) return null;
    if (/command phase/.test(tl) && !yourCmd) return null;
    // "on a 5+ it is struck/caught, and after those attacks each struck unit suffers D3 mortal wounds"
    const sc = /on a (\d)\+,? (?:that unit |it )?is (?:struck|caught)[^.]*?suffers (\d*d\d(?:\+\d)?|\d+) mortal wounds?/.exec(tl.replace(/:/g, ','));
    const avg = sc ? p6Local(+sc[1]) * avgD0(sc[2]) : mwTable(tl);
    if (avg === null || avg <= 0) return null;
    let when = null, moveOver = false, deep = false;
    if (/moved over/.test(tl)) { when = 'move'; moveOver = true; }
    else if (/set up using deep strike|is set up on the battlefield/.test(tl)) { when = 'move'; deep = true; }
    else if (/end of your movement phase|ends? a normal (?:or advance )?move|makes a normal move|after this (?:unit|model) moves/.test(tl) || yourCmd) when = 'move';
    else if (/at the start of any phase/.test(tl)) when = 'fight';
    else if (/if all of that unit'?s attacks target one enemy unit/.test(tl)) when = 'shoot';
    else if (/charge move/.test(tl)) when = 'charge';
    else if (/start of the fight phase|end of your fight phase|selected to fight|(?:unit|model) fights\b/.test(tl)) when = 'fight';
    else if (/shooting phase|has shot|selects? a target|picks? a target|when (?:targeting|you pick a target)|selected to shoot/.test(tl)) when = 'shoot';
    if (!when) return null;
    let dice = 1;
    let m;
    if (/(?:one )?d6 (?:per|for each) (?:model|[a-z' ]+ in (?:this|the) unit)|per atalan jackal|for each model in this unit/.test(tl)) dice = 'models';
    else if ((m = /roll (\d+) ?d6/.exec(tl))) dice = +m[1];
    const cap = /\(max (\d+)\)|max(?:imum)? (\d+)/.exec(tl);
    const within = /within (\d+)"/.exec(tl);
    const splash = /selects? a target|picks? a target|when (?:targeting|you pick a target)|for that unit and (?:for )?each other/.test(tl) && !/moved over/.test(tl);
    const tgt = { any: [], not: [] };
    if (/(?:pick|select) one enemy (?:monster or )?vehicle|one enemy monster or vehicle/.test(tl)) tgt.any.push(/monster/.test(tl) ? 'MONSTER' : 'VEHICLE', 'VEHICLE');
    if (/excluding monster(?:s)? and vehicle|excluding monster and vehicle units/.test(tl)) tgt.not.push('MONSTER', 'VEHICLE');
    return { t: 'mwX', when, avg, dice, cap: cap ? +(cap[1] || cap[2]) : 0, moveOver, deep, splash, within: within && when !== 'charge' && when !== 'fight' && !splash ? +within[1] : 0, phase: null, cond: {}, subj: { any: [], not: [] }, tgt, def: false };
  }
  function retalOfText(text) {
    const tl = String(text || '').toLowerCase();
    if (!/mortal wound/.test(tl)) return null;
    let m;
    // Lethal Ichor: each melee attack allocated to this unit, 4+ = 1 mortal wound on the attacker (max six)
    if ((m = /each time a melee attack is allocated to a model in this unit[^.]*?roll one d6(?: \(max (\w+) per attacking unit\))?[^.]*?each (\d)\+ inflicts 1 mortal wound/.exec(tl))) return { t: 'retal', when: 'meleeAlloc', need: +m[2], cap: m[1] ? ({ six: 6 })[m[1]] || +m[1] || 0 : 0, phase: null, cond: {}, subj: { any: [], not: [] }, tgt: { any: [], not: [] }, def: true };
    // Repulsor Grid: each unmodified save of 6 against shooting = 1 mortal wound on the shooter
    if (/after an enemy unit has shot at this unit, each unmodified saving throw of 6/.test(tl)) return { t: 'retal', when: 'save6', phase: 'ranged', cond: {}, subj: { any: [], not: [] }, tgt: { any: [], not: [] }, def: true };
    // "roll one D6 for each model destroyed: each 4+ (on a 6) inflicts 1 mortal wound on the attacking unit" (Brutal Attrition, Grip of the Walking Pox)
    if ((m = /roll one d6 (?:\(max (\d)\) )?for each (?:of your )?models? destroyed:? (?:each (\d)\+|on a (\d)\+?) (?:inflicts 1 mortal wound on the attacking unit|the attacker suffers 1 mortal wound)/.exec(tl))) return { t: 'retal', when: 'perDeath', need: +(m[2] || m[3]), cap: m[1] ? +m[1] : 0, phase: 'melee', cond: {}, subj: { any: [], not: [] }, tgt: { any: [], not: [] }, def: true };
    // "At the end of your opponent's Fight phase ... roll one D6: on a 1-3 it suffers D3 mortal wounds..." (Boom Bomb)
    if (/at the end of your opponent'?s fight phase, pick one enemy unit/.test(tl)) { const avg = mwTable(tl); if (avg) return { t: 'retal', when: 'endFight', avg, phase: null, cond: {}, subj: { any: [], not: [] }, tgt: { any: [], not: [] }, def: true }; }
    // "when an enemy unit ends a move within 8" of this unit, roll one D6: on a 3+ ... 1 mortal wound" (Drakolithe): the charge sets it off
    if (/when an enemy unit ends a move within \d+" of this unit/.test(tl)) { const avg = mwTable(tl); if (avg) return { t: 'retal', when: 'charged', avg, phase: null, cond: {}, subj: { any: [], not: [] }, tgt: { any: [], not: [] }, def: true }; }
    // "after an enemy unit destroys a GENESTEALER CULTS CHARACTER, roll one D6: on a 2+ it suffers D3 mortal wounds" (Saintly Paroxysm)
    if (/after an enemy unit destroys a [a-z ]*character\. roll one d6/.test(tl)) { const avg = mwTable(tl); if (avg) return { t: 'retal', when: 'onDeath', avg, char: true, phase: 'melee', cond: {}, subj: { any: [], not: [] }, tgt: { any: [], not: [] }, def: true }; }
    // Death Visions: when this model is destroyed by melee attacks, the attacker rolls on a table
    if (/when this model is destroyed by an enemy unit'?s attacks in the fight phase/.test(tl)) { const avg = mwTable(tl); if (avg) return { t: 'retal', when: 'onDeath', avg, phase: 'melee', cond: {}, subj: { any: [], not: [] }, tgt: { any: [], not: [] }, def: true }; }
    // Metalodermal Tesla Weave: an enemy that ends a charge against the unit rolls on a table
    if (/when an enemy unit ends a charge move within engagement range of (?:the bearer'?s|this) unit/.test(tl)) { const avg = mwTable(tl); if (avg) return { t: 'retal', when: 'charged', avg, phase: null, cond: {}, subj: { any: [], not: [] }, tgt: { any: [], not: [] }, def: true }; }
    return null;
  }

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
      // "(excluding [BLAST] weapons)": every weapon but those
      const wkNot = wk && /(?:excluding|except|without|other than|lose|non-)\s*\(?$/.test(s.slice(Math.max(0, wk.index - 14), wk.index).trim() + ' ').valueOf() ? wk[1] : null;
      const wkNot2 = wk && /(?:excluding|except|without|other than)\s*$/.test(s.slice(Math.max(0, wk.index - 14), wk.index)) ? wk[1] : null;
      const base = { phase, cond, subj, tgt, wkw: wk && !(wkNot || wkNot2) ? wk[1] : null, wkwNot: wkNot || wkNot2 || null, sent: s };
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
      {
        const dd = Object.assign({}, base, { def: true, phase: null, subj: { any: [], not: [] }, tgt: { any: [], not: [] } });
        // "change its Damage to 0" once (Chaos Familiar, Stealth Drones twice, Channeller Stones once per turn)
        if (/change (?:its|that attack'?s|the) damage(?: of that attack)? to 0|change (?:the )?damage of that attack to 0/.test(s)) { add('dmgZero', /twice per battle/.test(sf) ? 2 : 1, dd); if (/friendly [a-z' -]+ within \d+"/.test(sf)) situational = true; return; }
        // "Those attacks fail on an unmodified Hit roll of 1-3" (Speediest Freeks)
        if ((m0 = /(?:those |the )?attacks fail on (?:an )?unmodified hit rolls? of 1-(\d)/.exec(s))) { add('hitFloor', +m0[1] + 1, dd); return; }
        // "At the start of your opponent's Shooting phase ... on 2-5 subtract 1 from that unit's Hit rolls" (Horrible Fascination, Mind Control)
        if (/start of your opponent'?s shooting phase, pick one enemy unit[^.]*on 2-5 subtract 1 from that unit'?s hit rolls/.test(text.toLowerCase())) { if (!effs.some((e) => e.t === 'defHit')) add('defHit', 1, Object.assign({}, dd, { phase: 'ranged' })); return; }
        // "re-roll invulnerable saving throws of 1"
        if (/re-?roll invulnerable saving throws? of 1/.test(s)) { add('rrInv1', 1, dd); return; }
        // "subtract 1 from the Wound roll of Psychic Attacks made by enemy units within 12"" (P'tarix)
        if (/subtract 1 from the wound roll of psychic attacks/.test(s)) { add('defWoundPsy', 1, dd); return; }
        // "enemy DAEMON units within 9" also subtract 1 from their Hit and Wound rolls" (Grimoire of True Names)
        if ((m0 = /enemy ([a-z]+) units within \d+" (?:also )?subtract 1 from their hit and wound rolls/.exec(s))) { const by = { any: [m0[1].toUpperCase().replace(/S$/, '')], not: [] }; add('defHit', 1, Object.assign({}, dd, { byKw: by })); add('defWound', 1, Object.assign({}, dd, { byKw: by })); return; }
        // "has a 3+ Save characteristic" (Shieldvanes), "add 2 to the bearer's Wounds" (Blasphemous Engine)
        if ((m0 = /has a (\d)\+ save characteristic/.exec(s))) add('sv', +m0[1], dd);
        if ((m0 = /add (\d) to the (?:bearer'?s|this model'?s) wounds/.exec(s))) add('wUp', +m0[1], dd);
      }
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
        // "units more than 12" from that enemy unit have Stealth" (December 2026 wording): only against distant shooters
        if (/\bstealth\b/.test(s)) { const far = /more than (\d+)" (?:away|from)/.exec(s); add('stealth', 1, far ? Object.assign({}, d, { cond: Object.assign({}, d.cond, { beyond: +far[1] }) }) : d); }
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
      if (/ignores? (?:any or all )?modifiers to (?:its |their )?(?:[a-z, ]*)(?:bs|ws|the hit roll|hit rolls?|the hit and wound rolls)/.test(s)) add('ignoreMods', /wound/.test(s.slice(s.search(/ignores? (?:any or all )?modifiers/))) ? 2 : 1, a);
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
      if (/re-?roll (?:the |their |its |this model'?s |that unit'?s |this unit'?s )?(?:advance and |advance or )?charge rolls?|charge rolls? (?:for this unit |for this model )?(?:may|can) be re-?rolled|re-?roll (?:advance and )?charge rolls? (?:made )?for/.test(s)) add('rrCharge', 1, Object.assign({}, a, { cond: {} }));
      // "re-roll rolls to determine a weapon's Attacks", "re-roll the roll for the number of attacks"
      if (/re-?roll (?:the )?rolls? (?:to determine|for the number of attacks|for how many attacks)|re-?roll (?:the )?(?:number of )?attacks rolls?/.test(s) && !/re-?roll (?:the )?rolls? to determine (?:a weapon'?s |the )?number of attacks/.test(s)) add('rrA', 1, a);
      // Fire Overwatch that hits on 4+/5+ instead of 6s (Sentinel Protocols, Sentinel Construct)
      if ((m0 = /(?:snap shooting attacks hit|shoots with fire overwatch, it hits) on unmodified hit rolls of (\d)\+/.exec(s))) add('owHit', +m0[1], Object.assign({}, a, { phase: null }));
      // "choose one: its melee attacks get +1 to the Hit roll, or attacks that target it get -1" (Bladeguard): the attacking half
      if (/choose one: its melee attacks get \+1 to the hit roll/.test(sf)) add('hit', 1, Object.assign({}, a, { phase: 'melee' }));
      // "change one Hit roll, Wound roll (or saving throw) ... to an unmodified 6": one failed die becomes a hit
      if (/change one hit(?:,| or| roll)[^.]*to an unmodified 6/.test(s)) add('oneSix', 1, a);
      // "re-roll one roll of that type" (Armoured Wrath) / Command Re-roll: one Hit roll gets a second chance
      if (/re-?roll one roll of that type|use it just after you make an advance, charge, damage, hazard, hit/.test(s)) add('rrOneHit', 1, a);
      // "add 6" to the Range" of weapons
      if ((m0 = /add (\d+)" to the range of (?:the bearer'?s |its |\[(melta)\] |ranged )?(?:\[melta\] )?(?:ranged )?weapons/.exec(s))) add('range', +m0[1], Object.assign({}, a, { phase: 'ranged', wkw: m0[2] || (/\[melta\]/.test(s) ? 'melta' : a.wkw), notKw: /excluding \[torrent\]/.test(s) ? 'torrent' : null }));
      // "heavy bolters ... have [BLAST]" (Overlapping Destruction)
      if (/(?:have|has|gain) \[blast\]/.test(s) && !/lose \[blast\]|excluding \[blast\]/.test(s)) add('kw', 'blast', a);
      // Rapid Fire bonus at any range (Codex Fire-patterns)
      if (/rapid fire bonus whenever the target is within the weapon'?s range/.test(s)) add('rfFull', 1, a);
      // Critical Wounds with better Armour Penetration (Crack Shot, Damaged Armour)
      if ((m0 = /critical wounds? (?:scored by [^.]*? )?(?:have|has) an armour penetration of -(\d)/.exec(s))) add('critAP', -(+m0[1]), a);
      else if (/critical wounds? [^.]*?(?:gain|get) \+1 armour penetration/.test(s)) add('critAP', 1, a);
      // "ignore all modifiers to its Ballistic Skill and to its Hit and Wound rolls" (Obsessive Ruthlessness)
      if (/ignore all modifiers to its ballistic skill and to its hit and wound rolls/.test(s)) add('ignoreMods', 2, a);
      // "+1 Armour Penetration" written that way (Wrath of Khorne)
      if (/\+1 armour penetration/.test(s) && !effs.some((e) => e.t === 'AP' && e.sent === s)) add('AP', 1, Object.assign({}, a, { phase: a.phase || (/melee/.test(s) ? 'melee' : null) }));
      // spend points to add Damage (Piledriver, Iron Ambassador): the most it can be, ticked by hand
      if ((m0 = /spend up to (\d)\s?yp: add that much to the damage/.exec(s))) { add('D', +m0[1], a); situational = true; }
      // "adds 1 to its Strength, Armour Penetration and Damage for each other friendly ..." / "adds 1 to the Attacks and Strength of its Destructor for each other": one more, ticked by hand
      if (/adds 1 to (?:its |the )?strength, armour penetration and damage for each other/.test(s)) { add('S', 1, a); add('AP', 1, a); add('D', 1, a); situational = true; }
      if (/adds 1 to the attacks and strength of its [a-z]+ for each other/.test(s)) { add('A', 1, a); add('S', 1, a); situational = true; }
      if (/add d3 to the attacks and strength of this model'?s \[psychic\] weapons/.test(s)) { add('A', 2, Object.assign({}, a, { wkw: 'psychic' })); add('S', 2, Object.assign({}, a, { wkw: 'psychic' })); situational = true; }
      // "this model subtracts 1 from the Hit roll of each of its attacks" (Damaged)
      if (/(?:this model|the unit) subtracts? 1 from (?:the |its )?hit rolls?(?: of each of its attacks)?|subtract 1 from the unit'?s hit rolls|subtracts 1 from the hit roll of each of its attacks/.test(s) && !/enemy/.test(s)) add('hit', -1, a);
      // "your WRAITH CONSTRUCT unit's attacks against it ignore modifiers to Armour Penetration and/or Damage"
      if (/ignore modifiers to armour penetration and\/or damage/.test(s)) add('ignAPD', 1, a);
      // "each melee wound this model scores also inflicts 1 mortal wound" (Rapturous Blows): ticked by hand
      if (/each melee wound this model scores also inflicts 1 mortal wound/.test(s)) { add('mwPerWound', 1, Object.assign({}, a, { phase: 'melee' })); situational = true; }
      // "each attack that targets that enemy unit gets +1 Armour Penetration" (Cosmic Distortion): ticked by hand
      if (/each attack that targets that enemy unit gets \+1 armour penetration/.test(s)) { add('AP', 1, a); situational = true; }
      // weapon stats set outright: "has a Range of 18" and a Damage of 8"
      if ((m0 = /has a range of (\d+)" and a damage of (\d+)/.exec(s))) add('setD', +m0[2], a);
      // after the attacks, the target is suppressed: -1 to its Hit rolls until your next turn (it fights back worse)
      if (/suppressed[^.]*subtract(?:ing)? 1 from (?:the hit roll of )?its (?:attacks|hit rolls?)|stunned until your next turn, subtracting 1 from the hit roll|subtracts 1 from its hit rolls until your next|suppressed until the start of your next turn: its attacks get -1 to the hit roll/.test(sf) || /suppressed until the start of your next turn: its attacks get -1 to the hit roll/.test(text.toLowerCase())) add('suppress', 1, Object.assign({}, a, { phase: /after (?:this unit|this model|the bearer|it) (?:has )?(?:shot|shoots)|after shooting|shooting phase/.test(sf) ? 'ranged' : /fought|fight phase/.test(sf) ? 'melee' : null }));
      // "subtract 1 from the Attacks of that unit's melee weapons" at the start of the fight (Paroxysm)
      if (/on a 2\+ subtract 1 from the attacks of/.test(s) || /subtract 1 from the attacks of (?:its|that unit'?s|the target'?s) melee weapons/.test(s)) add('aMinus', 1, a);
      // an extra melee weapon: "A 3, WS 2+, S 5, AP -2, D 2"
      if (!effs.some((e) => e.t === 'extraW') && (m0 = /(?:gains?|is equipped with) (?:an extra|a) melee weapon(?: with these characteristics)?: a (\d+), ws (\d)\+, s (\d+), ap (-?\d), d (\d+)/.exec(text.toLowerCase()))) add('extraW', 1, Object.assign({}, a, { w: { range: 'Melee', A: m0[1], WS: m0[2] + '+', S: m0[3], AP: m0[4], D: m0[5], kw: [] } }));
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
    // mortal wounds from a table or a pool of dice, at a moment of your turn the fight covers
    // (end of the Movement phase, moving over the target, start of the Shooting phase, after the charge, start of the fight...)
    if (!effs.some((e) => e.t === 'mw' || e.t === 'chargeMW')) { const x = mwOfText(text); if (x) { effs.push(x); if (x.moveOver || x.deep) situational = true; } }
    // the enemy suffers mortal wounds when it charges or fights this unit, or shoots at it (Lethal Ichor, Repulsor Grid...)
    { const x = retalOfText(text); if (x) effs.push(x); }
    // "add 1 ... against VEHICLE units, or 2 against FORTIFICATIONS": the second target gets the bigger number
    effs.slice().forEach((e) => {
      const m = e.sent && typeof e.v === 'number' && /,? or (\d) (?:against|vs\.?|to) ([a-z][a-z' -]*?)(?: units?)?(?:[.;,]|$)/.exec(e.sent);
      if (!m || !e.tgt) return;
      const kw = m[2].toUpperCase();
      const i = e.tgt.any.findIndex((k) => k === kw || k + 'S' === kw || k === kw + 'S');
      if (i < 0) return;
      e.tgt = { any: e.tgt.any.filter((_, j) => j !== i), not: e.tgt.not.slice() };
      effs.splice(effs.indexOf(e) + 1, 0, Object.assign({}, e, { v: +m[1], tgt: { any: [kw.replace(/S$/, '')], not: [] } }));
    });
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
    else if (e.t === 'mwX') t = 'Mortal wounds ' + ({ move: e.moveOver ? 'after moving over the target' : e.deep ? 'when set up by Deep Strike' : 'in the Movement phase', shoot: 'in the Shooting phase', charge: 'after the charge', fight: 'in the Fight phase' })[e.when] + ' (about ' + (Math.round(e.avg * 100) / 100) + ' per ' + (e.dice === 'models' ? 'model' : e.dice === 1 ? 'roll' : 'die, ' + e.dice + ' dice: ' + (Math.round(e.avg * e.dice * 10) / 10) + ' in all') + (e.cap ? ', max ' + e.cap : '') + (e.within ? ', within ' + e.within + '"' : '') + ')';
    else if (e.t === 'retal' && e.when === 'perDeath') t = 'For each of its models destroyed in melee, the attacker suffers 1 mortal wound on a ' + e.need + '+' + (e.cap ? ' (max ' + e.cap + ')' : '');
    else if (e.t === 'retal' && e.when === 'endFight') t = 'At the end of the enemy Fight phase, mortal wounds on the enemy (about ' + (Math.round(e.avg * 100) / 100) + ')';
    else if (e.t === 'retal' && e.when === 'onDeath') t = 'When destroyed in melee, the attacker suffers mortal wounds (about ' + (Math.round(e.avg * 100) / 100) + ')';
    else if (e.t === 'retal') t = e.when === 'meleeAlloc' ? 'Melee attackers suffer mortal wounds (' + e.need + '+ per attack' + (e.cap ? ', max ' + e.cap : '') + ')' : e.when === 'save6' ? 'Shooters suffer 1 mortal wound per saving throw of 6' : 'A charging enemy suffers mortal wounds (about ' + (Math.round(e.avg * 100) / 100) + ')';
    else if (e.t === 'dmgZero') t = (e.v === 2 ? 'Twice' : 'Once') + ': Damage of a failed save becomes 0';
    else if (e.t === 'hitFloor') t = 'Attacks against it fail on unmodified Hit rolls of 1-' + (e.v - 1);
    else if (e.t === 'rrInv1') t = 'Re-roll invulnerable saves of 1';
    else if (e.t === 'defWoundPsy') t = '-1 to be wounded by Psychic Attacks';
    else if (e.t === 'wUp') t = '+' + e.v + ' Wounds';
    else if (e.t === 'oneSix') t = 'One Hit roll becomes an unmodified 6';
    else if (e.t === 'range') t = '+' + e.v + '" Range' + (e.wkw ? ' ([' + e.wkw.toUpperCase() + '] weapons)' : '');
    else if (e.t === 'rfFull') t = 'Rapid Fire bonus at any range';
    else if (e.t === 'critAP') t = e.v < 0 ? 'Critical Wounds have AP ' + e.v : 'Critical Wounds +' + e.v + ' AP';
    else if (e.t === 'setD') t = 'Damage ' + e.v;
    else if (e.t === 'suppress') t = 'Target suppressed: -1 to Hit when it fights back';
    else if (e.t === 'aMinus') t = 'Enemy melee weapons -1 Attack';
    else if (e.t === 'extraW') t = 'Extra melee weapon (A ' + e.w.A + ', WS ' + e.w.WS + ', S ' + e.w.S + ', AP ' + e.w.AP + ', D ' + e.w.D + ')';
    else if (e.t === 'ignAPD') t = 'Ignore modifiers to AP and Damage';
    else if (e.t === 'mwPerWound') t = 'Each melee wound also inflicts 1 mortal wound';
    else if (e.t === 'owHit') t = 'Fire Overwatch hits on ' + e.v + '+';
    else if (e.t === 'gain') t = 'Gains the ' + e.v + ' keyword';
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
    if (e.wkwNot) c.push('not [' + e.wkwNot.toUpperCase() + '] weapons');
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
    if (e.cond.beyond) c.push('shooter more than ' + e.cond.beyond + '" away');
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

  // ----- wargear with the list builder's own rules (p.lo): the same options, unit-size limits ("1 per 5 models")
  //       and defaults; only the unit sizes are free, since models can already be dead here -----
  const SIM_LO = new Map();
  function simLoInfo(u) {
    const lo = u.profile && u.profile.lo;
    if (!lo) return null;
    let x = SIM_LO.get(u);
    if (!x) {
      const free = Object.assign({}, lo, { tiers: null, models: lo.models.map((m) => Object.assign({}, m, { min: 0, max: Math.max(m.max || 1, 99) })) });
      x = { unit: { profile: { lo: free } } };
      SIM_LO.set(u, x);
    }
    return x;
  }
  // the builder's inst for this unit in the simulation: model counts from the steppers, choices kept in lo.wg
  function simLoInst(u, counts, lo) {
    const L = u.profile.lo;
    const total = Object.values(counts || {}).reduce((a, b) => a + b, 0);
    const c = {};
    L.models.forEach((m) => { const k = mKey(m); c[k] = counts && counts[m.name] !== undefined ? counts[m.name] : counts && counts[k] !== undefined ? counts[k] : (L.models.length === 1 && total ? total : m.min || 1); });
    return { counts: c, wg: (lo && lo.wg) || {} };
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
    // give(item, how many each model carries, model, how many models) or give(item, models, model)
    const give = (it, n, model, models) => {
      if (models !== undefined) { const each = n; n = models; if (alive) n *= alive(model); if (n <= 0) return; const c0 = n * each; carried[gnorm(it)] = (carried[gnorm(it)] || 0) + c0; const mk0 = model || ''; (by[mk0] = by[mk0] || {})[gnorm(it)] = (by[mk0][gnorm(it)] || 0) + c0; return; }
      if (alive) n *= alive(model);
      if (n <= 0) return;
      const c = n * (per[gnorm(it)] || 1);
      carried[gnorm(it)] = (carried[gnorm(it)] || 0) + c;
      const mk2 = model || '';
      (by[mk2] = by[mk2] || {})[gnorm(it)] = (by[mk2][gnorm(it)] || 0) + c;
    };
    if (p.lo) {
      const info = simLoInfo(u);
      const one = p.lo.models.length === 1 ? p.lo.models[0].name : '';
      loItems(simLoInst(u, counts, lo), info).forEach((sec) => sec.items.forEach((it) => give(it.name, it.count / Math.max(1, sec.n), sec.name || one, sec.n)));
      return carried;
    }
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
  function meleeOf(side, group, alive, ctx, D, kws, use, score, better) {
    const out = {};
    group.forEach((g) => {
      const carried = carriedOf(g, alive ? (model) => alive(g, model) : null);
      const p = g.u.profile;
      // extra melee weapons a rule gives the model (Emperor's Light, Imperium's Sword...)
      const extras = [];
      rulesOf(side).forEach((rl) => { if (!ruleOn(side, rl) || !rl.owner || rl.owner.u.id !== g.u.id) return; rl.effs.forEach((e) => { if (e.t === 'extraW') extras.push(Object.assign({ name: rl.name }, e.w)); }); });
      const pm = p.melee.concat(extras);
      const profilesOf = (base) => pm.filter((w) => gnorm(w.name.split(' – ')[0]) === base);
      const by0 = carried.__by || { '': carried };
      const by = {};
      Object.keys(by0).forEach((k) => { by[k] = Object.assign({}, by0[k]); });
      if (extras.length) { const k0 = Object.keys(by).find((k) => Object.values(by[k]).some((v) => v > 0)) || Object.keys(by)[0]; if (k0 !== undefined) { const alive0 = Math.max(0, ...Object.values(by[k0]).filter((v) => typeof v === 'number')); extras.forEach((w) => { by[k0][gnorm(w.name)] = Math.min(1, alive0 || 0); }); } }
      Object.keys(by).forEach((model) => {
        const items = Object.keys(by[model]).filter((base) => profilesOf(base).length);
        const mkX = (base, w, n) => ({ unit: g.u, g, w, type: 'melee', n, base: g.u.id + '|melee|' + base });
        const usable = items.filter((base) => use(mkX(base, profilesOf(base)[0], 1)));
        const extra = usable.filter((base) => profilesOf(base).some((w) => (w.kw || []).some((k) => /extra attacks/i.test(k))));
        let normal = usable.filter((base) => !extra.includes(base));
        if (normal.length > 1) {
          // pick the weapon that does the most damage to this target
          let bestB = normal[0], bestD = -1, bestS = null;
          normal.forEach((base) => profilesOf(base).forEach((w) => {
            const x = mkX(base, w, 100);   // compared on many attacks so rounding does not hide the difference
            const d0 = attack(x, buffWeapon(side, x, ctx, kws), D, ctx).damage / x.n;
            // with the real number of models: the one that destroys the most models wins, then damage per attack
            const s0 = score ? score(attack(mkX(base, w, by[model][base]), buffWeapon(side, mkX(base, w, by[model][base]), ctx, kws), D, ctx)).slice(0, 1).concat([d0]) : [d0];
            if (!bestS || (better ? better(s0, bestS) : s0[0] > bestS[0])) { bestS = s0; bestD = d0; bestB = base; }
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
      r.gains = r.strat ? [] : gainsOfText(r.text);
      r.gains.forEach((gn) => r.effs.push({ t: 'gain', v: gn.kw, phase: null, cond: {}, subj: { any: [], not: [] }, tgt: { any: [], not: [] }, def: false }));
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
    return out.filter((r) => r.effs.length || r.mods.length || (r.options && r.options.length) || (r.gains || []).length);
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
      // (core rules: a rule for "this/that unit" covers every model of an attached unit, e.g. Plasmacyte also arms an attached Skorpekh Lord)
      const wide = r.aura || /leading|bearer'?s unit|models in (?:that|his|her|its|the bearer'?s|this|the) unit|this model'?s unit|(?:that|this|the) unit\b|friendly/i.test(text || '');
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
    if (c.beyond && (ctx.phase !== 'ranged' || !(ctx.range > c.beyond))) return false;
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
    const roll = { hit: 0, wound: 0, rrHit: 0, rrWound: 0, critHit: 6, critWound: 6, ignHit: false, ignWound: false, rrDmg: false, rrA: false, rrOneHit: false, rrOneWound: false, tMinus: 0, oneSix: false, rfFull: false, critAP: 0, critAPset: 0, from: [] };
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
        if (e.wkwNot && (x.w.kw || []).some((k) => k.toLowerCase().startsWith(e.wkwNot))) return;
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
        else if (e.t === 'range' && x.type === 'ranged' && !(e.notKw && (x.w.kw || []).some((k) => k.toLowerCase().startsWith(e.notKw)))) imp('range', e.v, r.name);
        else if (e.t === 'setD') { w.D = String(e.v); mark('D', r.name); }
        else if (e.t === 'oneSix' || e.t === 'rfFull' || e.t === 'ignAPD' || e.t === 'mwPerWound') { roll[e.t] = true; roll.from.push(effLabel(e) + ' – ' + r.name); }
        else if (e.t === 'critAP') { if (e.v < 0) roll.critAPset = Math.max(roll.critAPset, -e.v); else roll.critAP += e.v; roll.from.push(effLabel(e) + ' – ' + r.name); }
      });
    });
    // the enemy's rules that make this unit fight worse (suppressed, Paroxysm)
    if (ctx && ctx.suppressed) { roll.hit -= 1; roll.from.push('Suppressed: -1 to Hit'); }
    if (ctx && ctx.aMinus && x.type === 'melee') { const v = String(w.A); const mm = /^(\d+)$/.exec(v); if (mm) { w.A = String(Math.max(1, +mm[1] - 1)); mark('A', 'Paroxysm'); } }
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
    const d = { defHit: 0, defWound: 0, defWoundSgtT: 0, dmgMinus: 0, halve: false, apWorse: 0, fnp: 7, fnpPsy: 7, fnpMW: 7, dmgOne: false, svD1: false, tUp: 0, inv: 7, sv: 7, stealth: false, cover: false, dmgZero: 0, hitFloor: 0, rrInv1: false, defWoundPsy: 0, wUp: 0, from: [] };
    rulesOf(side).forEach((r) => {
      if (!ruleOn(side, r)) return;
      r.mods.forEach(({ m, members }) => {
        if (!members.includes(g.u.id)) return;
        if (m.beyond && !(ctx.phase === 'ranged' && ctx.range > m.beyond)) return;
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
        // only against attackers with that keyword (Grimoire of True Names: DAEMON)
        if (e.byKw && !(oppKws && kwFilterOk(e.byKw, oppKws.concat(oppKws.map((k) => k + 'S'))))) return;
        const lab = effLabel(e) + ' – ' + r.name;
        if (e.t === 'dmgZero') d.dmgZero += e.v;
        else if (e.t === 'hitFloor') d.hitFloor = Math.max(d.hitFloor, e.v);
        else if (e.t === 'rrInv1') d.rrInv1 = true;
        else if (e.t === 'defWoundPsy') d.defWoundPsy = 1;
        else if (e.t === 'wUp') d.wUp = Math.max(d.wUp, e.v);
        else if (e.t === 'defHit') d.defHit = 1;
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
        if (p.lo) {
          // the list builder's wargear rules: same options and the same "1 per 5 models" limits
          const info = simLoInfo(u);
          const inst = simLoInst(u, counts, lo);
          const save = () => { lo.wg = inst.wg; renderShots(); changed(); };
          const lab = (o) => (o.items.length ? o.items.map(([nm, k2]) => (k2 > 1 ? k2 + 'x ' : '') + nm).join(' + ') : 'Nothing');
          const st0 = loState(inst, info);
          st0.secs.forEach((sec) => {
            const who = sec.name || u.name;
            sec.groups.forEach((sg) => {
              const g = sg.g;
              if (g.options.length < 2 || sg.T < 1) return;
              if (sg.T === 1) {
                // one model: pick one
                const r = mk('div', 'sim-row sim-gear', '<span class="sim-label"></span>');
                r.querySelector('.sim-label').textContent = who + ' weapons';
                const sel = mk('select', 'sim-input small');
                const opts = g.options.map((o, oi) => ({ o, oi }));
                if (g.def < 0 && !g.options.some((o) => !o.items.length)) opts.unshift({ o: { items: [] }, oi: -1 });
                const pickedI = sg.n.findIndex((v) => v > 0);
                opts.forEach(({ o, oi }) => { const op = mk('option'); op.value = oi; op.textContent = lab(o); op.disabled = oi >= 0 && sg.room[oi] <= 0 && pickedI !== oi; sel.appendChild(op); });
                sel.value = pickedI;
                sel.addEventListener('change', () => { loSetOption(inst, info, sg.k, +sel.value, 1); save(); });
                r.appendChild(sel);
                inner.appendChild(r);
              } else {
                // several models: how many take each option, the default takes the rest
                g.options.forEach((o, oi) => {
                  if (oi === g.def) return;
                  const free = g.def >= 0 ? sg.n[g.def] : sg.none;
                  const max = Math.min(sg.room[oi], sg.n[oi] + free);
                  const r = mk('div', 'sim-row sim-gear', '<span class="sim-label"></span><div class="sim-step"><button type="button" data-d="-1">−</button><input type="number" class="sim-num" min="0"><button type="button" data-d="1">+</button></div><span class="sim-range"></span>');
                  r.querySelector('.sim-label').textContent = who + ': ' + lab(o);
                  const inp = r.querySelector('input');
                  inp.value = sg.n[oi]; inp.max = max;
                  if (sg.caps[oi] < sg.T) r.querySelector('.sim-range').textContent = 'max ' + sg.caps[oi];
                  const set = (v) => { loSetOption(inst, info, sg.k, oi, Math.max(0, Math.min(max, Math.round(+v || 0)))); save(); };
                  inp.addEventListener('change', () => set(inp.value));
                  r.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => set(sg.n[oi] + +b.dataset.d)));
                  r.querySelector('[data-d="-1"]').disabled = sg.n[oi] <= 0;
                  r.querySelector('[data-d="1"]').disabled = sg.n[oi] >= max;
                  inner.appendChild(r);
                });
              }
            });
            // optional extras ("can be equipped with...")
            sec.extras.forEach((sx) => {
              if (sx.cap <= 0) return;
              const r = mk('div', 'sim-row sim-gear', '<span class="sim-label"></span><div class="sim-step"><button type="button" data-d="-1">−</button><input type="number" class="sim-num" min="0"><button type="button" data-d="1">+</button></div><span class="sim-range"></span>');
              r.querySelector('.sim-label').textContent = who + ': ' + lab(sx.x);
              const inp = r.querySelector('input');
              inp.value = sx.n; inp.max = sx.cap;
              r.querySelector('.sim-range').textContent = 'max ' + sx.cap;
              const set = (v) => { inst.wg = Object.assign({}, inst.wg, { [sx.k]: Math.max(0, Math.min(sx.cap, Math.round(+v || 0))) }); save(); };
              inp.addEventListener('change', () => set(inp.value));
              r.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => set(sx.n + +b.dataset.d)));
              inner.appendChild(r);
            });
          });
        }
        if (!p.lo) (p.slots || []).forEach((sl, k) => {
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
          if (p.lo) loItems(simLoInst(u, counts, lo), simLoInfo(u)).forEach((sec) => sec.items.forEach((it) => carried.add(gnorm(it.name))));
          else Object.values(p.defaults || {}).forEach((d) => d.forEach((x) => carried.add(gnorm(x))));
          if (!p.lo) (p.slots || []).forEach((sl, k) => {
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
    // "ignore modifiers to Armour Penetration and/or Damage": the target's -1 AP, -1 Damage and halving do nothing
    const ignAPD = (d0) => (b.roll.ignAPD ? Object.assign({}, d0, { apWorse: 0, dmgMinus: 0, halve: false }) : d0);
    def = ignAPD(def);
    const melee = x.type === 'melee';
    const half = !melee && ctx.range <= parseFloat(w.range) / 2;
    // re-rolling a low roll for the number of attacks / the damage: keep a roll at or above average, re-roll the rest
    const rrDist = (v) => { const d0 = diceDist(v); const av = d0.reduce((q, [x0, p0]) => q + x0 * p0, 0); if (d0.length < 2) return d0; const lo = d0.filter(([x0]) => x0 < av).reduce((q, [, p0]) => q + p0, 0); return d0.map(([x0, p0]) => [x0, (x0 >= av ? p0 : 0) + lo * p0]); };
    const dmgDist = b.roll.rrDmg ? rrDist(w.D) : diceDist(w.D);
    let A = b.roll.rrA ? rrDist(w.A).reduce((q, [x0, p0]) => q + x0 * p0, 0) : avgDice(w.A);
    const rf = kwOf(w, 'rapid fire'); if (rf && (half || b.roll.rfFull)) A += avgDice(rf.split(/\s+/).pop());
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
    // (since the December 2026 update [IGNORES COVER] does nothing against a unit with Stealth)
    const indirect = !melee && ctx.indirect && has(w, 'indirect fire');
    // [PSYCHIC]: modifiers to its BS/WS and Hit roll can be ignored (so cover and -1 to Hit do not hurt it)
    const psychic = has(w, 'psychic');
    const coverOn = !melee && !ctx.snap && !psychic && (def.cover || def.stealth || ctx.targetCover || indirect) && (!has(w, 'ignores cover') || def.stealth);
    // "attacks fail on an unmodified Hit roll of 1-3": nothing below 4+ hits
    const skill = Math.max(def.hitFloor || 0, Math.min(7, (plus(melee ? w.WS : w.BS) || 7) + (coverOn ? 1 : 0)));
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
    let H = torrent ? { p: 1, c: 0 } : ctx.snap ? { p: (7 - (ctx.snapNeed || 6)) / 6, c: 0 } : rollChance(skill, hitMod, critHitOn, b.roll.rrHit);
    // Indirect Fire at a unit it cannot see: unmodified 1-5 fail (1-3 if it Remained Stationary and a friend spots the target), no re-rolls
    if (indirect && !torrent) {
      const lo = ctx.stationary && ctx.spotted ? 4 : 6;
      let ok = 0, cr = 0;
      for (let f = 1; f <= 6; f++) { const c = f >= critHitOn || f === 6; if (c) cr++; if (f === 6 || (f >= lo && f + hitMod >= skill)) ok++; }
      H = { p: ok / 6, c: Math.min(ok, cr) / 6 };
    }
    // re-roll one Hit roll: when at least one die fails, one of them gets a second chance
    const oneH = (b.roll.rrOneHit && !b.roll.rrHit && !torrent && !ctx.snap ? (1 - Math.pow(H.p, attacks)) * H.p : 0) +
      // change one Hit roll to an unmodified 6: one failed die hits
      (b.roll.oneSix && !torrent && !ctx.snap ? 1 - Math.pow(H.p, attacks) : 0);
    const hits = R(attacks * H.p + oneH);
    const critHits = Math.min(hits, R(attacks * H.c));
    const extraHits = R(critHits * sus);
    const autoWounds = lethal ? critHits : 0;
    const rollHits = hits - autoWounds + extraHits;
    const S = avgDice(w.S), T = Math.max(1, def.T - (b.roll.tMinus || 0));
    const need = woundNeed(S, T);
    let woundMod = b.roll.wound + (melee && ctx.charged && has(w, 'lance') ? 1 : 0) - def.defWound - (def.defWoundSgtT && S > T ? 1 : 0) - (def.defWoundPsy && psychic ? 1 : 0);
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
    // Critical Wounds with a better AP (Crack Shot -3, Damaged Armour +1): their share of the wounds saves worse
    const critShare = normalWounds > 0 && (b.roll.critAP || b.roll.critAPset) ? Math.min(1, (critW - mortals) / normalWounds) : 0;
    const passOf = (Sv, Inv, apWorse, svD1, rrInv1) => {
      const one = (ap0) => { const arm = Sv + Math.max(0, ap0 - apWorse) - (svD1 && d1 ? 1 : 0); const useInv = (Inv || 7) < arm; const p0 = p6(Math.min(arm, Inv || 7)); return useInv && rrInv1 ? p0 + (1 / 6) * p0 : p0; };
      const apN = Math.abs(parseInt(w.AP, 10) || 0);
      const apC = Math.max(apN + (b.roll.critAP || 0), b.roll.critAPset || 0);
      return (1 - critShare) * one(apN) + critShare * one(apC);
    };
    const unsaved = R(normalWounds * (1 - passOf(def.Sv, def.Inv, def.apWorse, def.svD1, def.rrInv1)));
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
    const vs = (sg0, mortal) => {
      const sg = ignAPD(sg0);
      const pass = 1 - passOf(sg.Sv, sg.Inv, sg.apWorse, sg.svD1, sg.rrInv1);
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
    return { mwpw: !!b.roll.mwPerWound && melee, name: x.w.name, unit: x.unit.name, n: x.n, attacks, hits: hits + extraHits, wounds, normal: normalWounds, mortals, unsaved: unsaved + mortals, damage, vs, each, capW: def.W, precision: has(w, 'precision'), fnpOn: def.fnp < 7 ? def.fnp : 0,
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
    return Object.assign(d, { T: avgDice(m.T) + (d.tUp || 0), Sv: Math.min(plus(m.Sv) || 7, d.sv), Inv: inv < 7 ? inv : null, W: (avgDice(m.W) || 1) + (d.wUp || 0), models, keywords: kwsOf(side.unit), name: side.unit.name });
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
      return { key: it.key, label: it.label, uid: it.g.u.id, isChar: kwsOf(it.g.u).includes('CHARACTER'), n: it.n, T: (avgDice(m.T) || 1) + (d.tUp || 0), W: (avgDice(m.W) || 1) + (d.wUp || 0), Sv: Math.min(plus(m.Sv) || 7, d.sv), Inv: inv, fnp: d.fnp, fnpPsy: d.fnpPsy, fnpMW: d.fnpMW, dmgOne: d.dmgOne, svD1: d.svD1, dmgMinus: d.dmgMinus, halve: d.halve, apWorse: d.apWorse, cover: d.cover, rrInv1: d.rrInv1, dmgZero: d.dmgZero };
    }).filter((x) => x.n > 0);
  }
  // wounds go to the first group until all its models are destroyed, then to the next
  function allocate(rows, segs, dmg) {
    // "change the Damage of that attack to 0": the first failed save(s) of the battle do nothing (kept with the damage record)
    if (dmg.__zero === undefined) Object.defineProperty(dmg, '__zero', { value: segs.reduce((a2, sg) => Math.max(a2, sg.dmgZero || 0), 0), writable: true, enumerable: false });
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
            if (!mortal && dmg.__zero > 0 && (sg.dmgZero || 0) > 0) { dmg.__zero--; continue; }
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
    applyGains(att); applyGains(def);
    const oppKws = kwsOf(def.unit);
    const attKws = kwsOf(att.unit);
    const useW = (side, x) => !side.weaponOff[x.base] && (side.oneShotWeapons || !(x.w.kw || []).includes('one shot'));
    let W = weaponsOf(att.group()).filter((x) => useW(att, x));
    // a weapon with several profiles fires the one that destroys the most models here (then the most damage),
    // worked out against this target's toughness, saves, Feel No Pain, wounds and the damage it already has
    // if earlier attacks already destroyed the target, every profile scores 0 there, so the last tie-breaks are
    // the same against an undamaged target (models destroyed, then damage)
    const fightScore = (r, segs, dmg) => {
      if (!segs) return [0, r.damage];
      const cp = Object.assign({}, dmg); allocate([r], segs, cp); settle(segs, cp);
      const fresh = {}; allocate([r], segs, fresh); settle(segs, fresh);
      return [killsOf(segs, cp), dmgTotal(cp) - dmgTotal(dmg), killsOf(segs, fresh), dmgTotal(fresh), r.damage];
    };
    const better = (a2, b2) => { for (let i = 0; i < a2.length; i++) { if (a2[i] > b2[i] + 1e-9) return true; if (a2[i] < b2[i] - 1e-9) return false; } return false; };
    const best = (list, ctx, D, segs, dmg) => {
      const by = {}, sc = {};
      list.forEach((x) => { const b = buffWeapon(att, x, ctx, oppKws); const r = attack(x, b, D, ctx); const s0 = fightScore(r, segs, dmg); if (!by[x.base] || better(s0, sc[x.base])) { by[x.base] = r; sc[x.base] = s0; } });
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
          if (e.t === 'mwX') {
            if ((kind === 'shooting' ? !['move', 'shoot'].includes(e.when) : e.when !== 'fight')) return;
            if (e.within && kind === 'shooting' && st.range > e.within) return;
            if (e.tgt && !kwFilterOk(e.tgt, kwsOf(TD === DR ? def.unit : att.unit).concat(kwsOf(TD === DR ? def.unit : att.unit).map((k) => k + 'S')))) return;
            const n2 = e.dice === 'models' ? models : e.dice;
            let mw2 = Math.round(n2 * e.avg + 1e-9);
            if (e.cap) mw2 = Math.min(mw2, e.cap);
            if (mw2 > 0) rows.push({ name: rl.name + ' (mortal wounds' + (e.when === 'move' ? ', Movement phase' : '') + ')', unit: side.unit.name, n: 1, attacks: n2, hits: n2, wounds: mw2, normal: 0, mortals: mw2, each: 1, capW: TD.W, fnpOn: 0,
              vs: (sg) => { const keep = sg.fnp < 7 ? 1 - p6(sg.fnp) : 1; return { pass: 1, per: Math.min(1, sg.W) * keep, raw: 1, keep, fnp: sg.fnp < 7 ? sg.fnp : 0 }; } });
            return;
          }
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
      // "its snap shooting attacks hit on unmodified Hit rolls of 4+/5+" (Sentinel Protocols, Sentinel Construct)
      rulesOf(def).forEach((rl) => { if (!ruleOn(def, rl)) return; rl.effs.forEach((e) => { if (e.t === 'owHit') ctxO.snapNeed = Math.min(ctxO.snapNeed || 6, e.v); }); });
      const ADo = defenderOf(att, ctxO, oppKws);
      segOW = segsOf(att, ctxO, oppKws);
      const list = weaponsOf(def.group()).filter((x) => x.type === 'ranged' && useW(def, x) && !isPistol(x.w) && parseFloat(buffWeapon(def, x, ctxO, attKws).w.range) >= st.chargeDist && st.chargeDist <= 24);
      const by = {};
      const sc = {};
      list.forEach((x) => { const b = buffWeapon(def, x, ctxO, attKws); const r = attack(x, b, ADo, ctxO); const s0 = fightScore(r, segOW, aDmg); if (!by[x.base] || better(s0, sc[x.base])) { by[x.base] = r; sc[x.base] = s0; } });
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
    // ----- damage that comes back: the defender's Deadly Demise, Lethal Ichor, Repulsor Grid, Tesla Weave -----
    const ddOf = (u) => { const c = (u.profile.core || []).find((x) => /^deadly demise/i.test(x)); return c ? avgDice((/deadly demise\s+(\S+)/i.exec(c) || [])[1] || '1') : 0; };
    // a ticked rule can make Deadly Demise go off on 4+, 3+, 2+ or without a roll
    const ddChance = (side) => { let pr = 1 / 6; rulesOf(side).forEach((rl) => { if (!ruleOn(side, rl)) return; const t = String(rl.text || '').toLowerCase(); if (!/deadly demise/.test(t)) return; if (/inflicted automatically|without rolling|do not roll/.test(t)) pr = 1; else { const m = /deadly demise[^.]*?on a (\d)\+/.exec(t); if (m) pr = Math.max(pr, p6(+m[1])); } }); return pr; };
    const deadBy = (segs, dmg) => segs.map((sg) => deadIn(sg, dmg));
    const backRows = (side, victimSegs, deadBefore, dmg, within6, extra) => {
      const rows = [];
      if (within6) {
        let mwDD = 0;
        const pr = ddChance(side);
        victimSegs.forEach((sg, i) => { const g = side.group().find((x) => x.u.id === sg.uid); if (!g) return; const k = deadIn(sg, dmg) - deadBefore[i]; if (k > 0) mwDD += k * pr * ddOf(g.u); });
        mwDD = Math.round(mwDD + 1e-9);
        if (mwDD > 0) rows.push({ name: 'Deadly Demise (mortal wounds)', unit: side.unit.name, n: 1, attacks: 0, hits: 0, wounds: mwDD, normal: 0, mortals: mwDD, each: 1, capW: 1, fnpOn: 0,
          vs: (sg) => { const keep = sg.fnp < 7 ? 1 - p6(sg.fnp) : 1; return { pass: 1, per: Math.min(1, sg.W) * keep, raw: 1, keep, fnp: sg.fnp < 7 ? sg.fnp : 0 }; } });
      }
      (extra || []).forEach((x) => { if (x.mw > 0) rows.push({ name: x.name + ' (mortal wounds)', unit: side.unit.name, n: 1, attacks: x.dice || 0, hits: x.dice || 0, wounds: x.mw, normal: 0, mortals: x.mw, each: 1, capW: 1, fnpOn: 0,
        vs: (sg) => { const keep = sg.fnp < 7 ? 1 - p6(sg.fnp) : 1; return { pass: 1, per: Math.min(1, sg.W) * keep, raw: 1, keep, fnp: sg.fnp < 7 ? sg.fnp : 0 }; } }); });
      return rows;
    };
    const retalOf = (when) => { const out2 = []; rulesOf(def).forEach((rl) => { if (!ruleOn(def, rl)) return; rl.effs.forEach((e) => { if (e.t === 'retal' && e.when === when) out2.push({ rl, e }); }); }); return out2; };
    const hurtBack = (title2, rows, segsHit, dmgHit, onAtt) => {
      if (!rows.length) return 0;
      const k0 = killsOf(segsHit, dmgHit);
      allocate(rows, segsHit, dmgHit);
      settle(segsHit, dmgHit);
      const k = killsOf(segsHit, dmgHit) - k0;
      if (onAtt) selfHurt();
      const r = phase(title2, rows, { W: 1, models: segsHit.reduce((a2, sg) => a2 + sg.n, 0) }, onAtt ? 'Mortal wounds the defender’s rules inflict on the attacking unit (its Feel No Pain still works).' : 'Mortal wounds the attacker’s exploding models inflict on the defender.', k, dmgTotal(dmgHit));
      out.appendChild(r.el);
      return k;
    };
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
          const sum = (l) => best(l, ctxR, DR, segR, dDmg).reduce((a2, r) => a2 + r.damage, 0);
          const useCq = sum(cq) > sum(other);
          if (useCq) cqNote.push(u.name);
          ranged = ranged.filter((x) => x.unit !== u || (useCq ? isPistol(x.w) : !isPistol(x.w)));
        });
      }
      tNow(segR, dDmg, DR);
      const rows = mwRows('shooting', attModels).concat(best(ranged, ctxR, DR, segR, dDmg));
      const dB0 = deadBy(segR, dDmg);
      allocate(rows, segR, dDmg);
      settle(segR, dDmg);
      shootKills = killsOf(segR, dDmg);
      const saves6 = retalOf('save6').map(({ rl }) => ({ name: rl.name, mw: Math.round(rows.reduce((a2, r0) => a2 + (r0.normal || 0), 0) / 6 + 1e-9) }));
      const backS = backRows(def, segR, dB0, dDmg, st.range <= 6, saves6);
      const hz = hazard(att, rows, segSelf, aDmg);
      selfHurt();
      const notes = [];
      if (st.engaged) notes.push('In Engagement Range: only Close-Quarters weapons, except MONSTER and VEHICLE models, which can fire their other ranged weapons (not Blast) at -1 to Hit.');
      if (st.indirect) notes.push('Target not visible: only [INDIRECT FIRE] weapons, which hit only on an unmodified ' + (st.stationary && st.spotted ? '4+' : '6') + ', cannot re-roll Hit rolls and give the target the Benefit of Cover.');
      if (rows.some((r) => r.cover) && !st.indirect) notes.push('Benefit of Cover: the BS of the attacks is worsened by 1 ([IGNORES COVER] weapons excepted, unless the target has Stealth).');
      if (cqNote.length) notes.push('Close-Quarters weapons do more damage here than the other guns, so ' + cqNote.join(', ') + ' fire' + (cqNote.length === 1 && !/s$/i.test(cqNote[0]) ? 's' : '') + ' those.');
      const r = phase('Shooting (' + st.range + '")', rows, DR, notes.join(' ') + hazNote(hz), shootKills, dmgTotal(dDmg));
      out.appendChild(r.el); shootDmg = r.damage;
      hurtBack('Defender\u2019s rules hit back (shooting)', backS, segSelf, aDmg, true);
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
          if (e.t === 'mwX' && e.when === 'charge') {
            if (e.tgt && !kwFilterOk(e.tgt, oppKws.concat(oppKws.map((k) => k + 'S')))) return;
            const n2 = e.dice === 'models' ? inRange : e.dice;
            let mw2 = Math.round(n2 * e.avg + 1e-9);
            if (e.cap) mw2 = Math.min(mw2, e.cap);
            if (mw2 > 0) chargeAtt.rows.push({ name: rl.name, unit: att.unit.name, n: 1, attacks: n2, hits: n2, wounds: mw2, normal: 0, mortals: mw2, each: 1, capW: DR.W, fnpOn: 0,
              vs: (sg) => { const keep = sg.fnp < 7 ? 1 - p6(sg.fnp) : 1; return { pass: 1, per: Math.min(1, sg.W) * keep, raw: 1, keep, fnp: sg.fnp < 7 ? sg.fnp : 0 }; } });
            return;
          }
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
      if (!st.engaged && charged) hurtBack('Defender\u2019s rules hit the charging unit', backRows(def, segM, [], dDmg, false, retalOf('charged').map(({ rl, e }) => ({ name: rl.name, mw: Math.round(e.avg + 1e-9) }))), segSelf, aDmg, true);
      const fighting = att.allocList().reduce((a2, it) => a2 + Math.max(0, Math.min(engOf(it), it.n - deadA(it))), 0);
      tNow(segM, dDmg, DM);
      // mortal wounds rolled at the start of the fight / when the unit is selected to fight come before its attacks
      const rows = mwRows('fight', fighting).concat(best(meleeOf(att, att.group(), engFrac, ctxM, DM, oppKws, (x) => useW(att, x), (r) => fightScore(r, segM, dDmg), better), ctxM, DM, segM, dDmg));
      // "each melee wound this model scores also inflicts 1 mortal wound": one more row
      const pw = rows.filter((r0) => r0.mwpw).reduce((a2, r0) => a2 + (r0.wounds || 0), 0);
      if (pw > 0) rows.push({ name: 'Mortal wounds for each melee wound', unit: att.unit.name, n: 1, attacks: pw, hits: pw, wounds: pw, normal: 0, mortals: pw, each: 1, capW: DM.W, fnpOn: 0,
        vs: (sg) => { const keep = sg.fnp < 7 ? 1 - p6(sg.fnp) : 1; return { pass: 1, per: Math.min(1, sg.W) * keep, raw: 1, keep, fnp: sg.fnp < 7 ? sg.fnp : 0 }; } });
      const allA = att.allocList().reduce((a2, it) => a2 + it.n, 0);
      const before = dmgTotal(dDmg);
      const dB1 = deadBy(segM, dDmg);
      allocate(rows, segM, dDmg);
      settle(segM, dDmg);
      const allocN = rows.reduce((a2, r0) => a2 + (r0.normal || 0), 0);
      const ichor = retalOf('meleeAlloc').map(({ rl, e }) => { const n0 = e.cap ? Math.min(e.cap, allocN) : allocN; return { name: rl.name, dice: n0, mw: Math.round(n0 * p6(e.need) + 1e-9) }; });
      const killedNow = killsOf(segM, dDmg) - dB1.reduce((a2, v) => a2 + v, 0);
      retalOf('perDeath').forEach(({ rl, e }) => { const n0 = e.cap ? Math.min(e.cap, killedNow) : killedNow; ichor.push({ name: rl.name, dice: n0, mw: Math.round(n0 * p6(e.need) + 1e-9) }); });
      retalOf('endFight').forEach(({ rl, e }) => ichor.push({ name: rl.name, mw: Math.round(e.avg + 1e-9) }));
      retalOf('onDeath').forEach(({ rl, e }) => { if (e.char) { if (segM.some((sg, i) => sg.isChar && deadIn(sg, dDmg) > dB1[i])) ichor.push({ name: rl.name, mw: Math.round(e.avg + 1e-9) }); } });
      // Death Visions: the defender's model destroyed in this fight hits back
      retalOf('onDeath').forEach(({ rl, e }) => { if (!rl.owner || e.char) return; const mine = segM.map((sg, i) => [sg, i]).filter(([sg]) => sg.uid === rl.owner.u.id); if (mine.length && mine.every(([sg, i]) => deadIn(sg, dDmg) >= sg.n && dB1[i] < sg.n)) ichor.push({ name: rl.name, mw: Math.round(e.avg + 1e-9) }); });
      const backF = backRows(def, segM, dB1, dDmg, true, ichor);
      meleeKills = killsOf(segM, dDmg) - shootKills - chargeKills - defSelfKills;
      const hz = hazard(att, rows, segSelf, aDmg);
      const r = phase('Fight', rows, DM, (!defFirst && st.fightBack ? (attFF && !defFF ? (charged ? 'Charge bonus: the unit charged this turn, so it fights first. ' : 'The attacker has Fights First and the defender does not, so the attacker fights first. ') : (attFF ? 'Both units fight in the Fights First step' : 'Neither unit has a charge bonus or Fights First, so both fight in the same step') + ': the player whose turn it is picks first, so the attacker fights first. ') : '') + (fighting < allA ? 'Models fighting (in Engagement Range and still standing): ' + fighting + ' of ' + allA + '.' : '') + hazNote(hz), meleeKills, dmgTotal(dDmg) - before);
      out.appendChild(r.el); meleeDmg = r.damage;
      hurtBack('Defender\u2019s rules hit back (fight)', backF, segSelf, aDmg, true);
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
      // the attacker's rules that leave the defender fighting worse: suppressed by its shooting (or by its fight, if it fought first), Paroxysm
      const supOn = (ph) => rulesOf(att).some((rl) => ruleOn(att, rl) && rl.effs.some((e) => e.t === ph.t && (!e.tgt || kwFilterOk(e.tgt, oppKws.concat(oppKws.map((k) => k + 'S')))) && ph.ok(e)));
      ctxB.suppressed = supOn({ t: 'suppress', ok: (e) => (e.phase === 'ranged' ? st.shoot && shootDmg >= 0 : e.phase === 'melee' ? !defFirst && fights : (st.shoot || (!defFirst && fights))) });
      ctxB.aMinus = supOn({ t: 'aMinus', ok: () => true });
      const DW = meleeOf(def, def.group(), aliveOf, ctxB, AD, attKws, (x) => useW(def, x), (r) => fightScore(r, segA, aDmg), better);
      const by = {}, sc = {};
      DW.forEach((x) => {
        if (x.n <= 1e-9) return;
        const b = buffWeapon(def, x, ctxB, attKws);
        const r = attack(x, b, AD, ctxB);
        const s0 = fightScore(r, segA, aDmg);
        if (!by[x.base] || better(s0, sc[x.base])) { by[x.base] = r; sc[x.base] = s0; }
      });
      // the defender's own fight-phase mortal wounds (Drain Life...) happen in this fight too
      const rows = Object.values(by).concat(mwRows('fight', defN, def, AD));
      const k0 = killsOf(segA, aDmg);
      const dB2 = deadBy(segA, aDmg);
      allocate(rows, segA, aDmg);
      settle(segA, aDmg);
      const backA = backRows(att, segA, dB2, aDmg, true, []);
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
      hurtBack('Attacker\u2019s Deadly Demise (Defender losses)', backA, segM, dDmg, false);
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

  // the factions, then the Combat Patrols (data/patrols.json) as their own groups at the end
  Promise.all([loadJson('index.json'), loadJson('patrols.json').catch(() => ({ groups: [] }))]).then(([idx, cp]) => {
    index = { groups: idx.groups.concat((cp.groups || []).map((g) => Object.assign({}, g, { name: 'Combat Patrol: ' + g.name.replace(/^Imperium - /, '') }))) };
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
