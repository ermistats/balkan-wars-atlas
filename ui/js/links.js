/* links.js: the knowledge base, Obsidian-style.
   Every text in the sidebar is scanned for names of people, places, events (battles, treaties) and army routes;
   each mention becomes a link to that page, and every page lists the pages that mention it ("Linked mentions").
   Data: history/aliases.json (the link index), history/people.json (people pages). Without them the index is
   built from the place dossiers and the events alone. */
'use strict';

const KB = {people: {}, idx: null, first: new Map(), back: null, self: null, ready: false};

// accent-, case- and final-sigma-insensitive, one char in → one char out (so positions map back to the original)
function kbNormChar(c){
  const n = c.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  return (n.length === 1 ? n : c.toLowerCase()).replace('ς', 'σ');
}
const kbNorm = s => Array.from(String(s || '')).map(kbNormChar).join('');
// the same but keeping the accents (Σέρβια the town ≠ Σερβία the country)
const kbAccChar = c => { const l = c.toLowerCase(); return (l.length === 1 ? l : c).replace('ς', 'σ'); };
const kbAcc = s => Array.from(String(s || '')).map(kbAccChar).join('');
const isWordCh = c => !!c && /[\p{L}\p{N}]/u.test(c);

async function initLinks(){
  const [people, aliases] = await Promise.all([getJ('history/people.json', {}), getJ('history/aliases.json', [])]);
  KB.people = people && typeof people === 'object' && !Array.isArray(people) ? people : {};
  const entries = [];
  const add = (kind, target, names) => (names || []).forEach(a => {
    a = String(a || '').trim();
    if (a.length < 4 || /^\d+$/.test(a)) return;
    entries.push({a, n: kbNorm(a), na: kbAcc(a), kind, target});
  });
  if (Array.isArray(aliases) && aliases.length) aliases.forEach(e => e && e.target && add(e.kind || 'place', e.target, e.aliases));
  // always also: the names of every page we have (so the links work even before aliases.json exists)
  Object.entries(DOSS).forEach(([k, d]) => { const n = d.names || {}; add('place', k, [n.map_el, n.modern_en, n.modern_local, ...(n.other || [])]); });
  Object.entries(KB.people).forEach(([k, p]) => { const n = p.names || {}; add('person', k, [n.en, n.el, n.local, ...(n.other || [])]); });
  EVENTS.forEach(e => { if (e.id && /battle|siege|treaty|naval|μάχη|πολιορκ|συνθήκη|ναυμαχ/i.test((e.title_en || '') + ' ' + (e.title_el || ''))) add('event', e.id, [e.title_en, e.title_el]); });
  // one alias → one target: drop aliases that point to two different pages
  const byN = new Map();
  entries.forEach(e => { const k = e.na; const x = byN.get(k); if (!x) byN.set(k, e); else if (x.target !== e.target || x.kind !== e.kind) x.bad = true; });
  KB.first.clear();
  [...byN.values()].filter(e => !e.bad).forEach(e => {
    const fw = e.n.split(/[^\p{L}\p{N}]/u)[0]; if (!fw) return;
    if (!KB.first.has(fw)) KB.first.set(fw, []);
    KB.first.get(fw).push(e);
  });
  KB.first.forEach(a => a.sort((x, y) => y.n.length - x.n.length));
  KB.ready = true; KB.back = null;
  document.addEventListener('click', kbClick, true);
}

// find the mentions in a text: [{i, j, kind, target}]
function kbFind(text){
  const out = []; if (!KB.ready || !text) return out;
  const chars = Array.from(text), N = chars.map(kbNormChar), n = N.join(''), na = chars.map(kbAccChar).join('');
  // map from char index to string index of the normalised text (both are per-char, same count)
  for (let i = 0; i < N.length; i++){
    if (!isWordCh(N[i]) || (i > 0 && isWordCh(N[i - 1]))) continue;
    let j = i; while (j < N.length && isWordCh(N[j])) j++;
    const cands = KB.first.get(N.slice(i, j).join('')) || prefixCands(N, i, j);
    if (!cands) continue;
    for (let c = 0; c < cands.length; c++){
      const e = cands[c];
      if (!n.startsWith(e.n, i)) continue;                // one code unit per char (Greek/Latin), so indices agree
      const end = i + Array.from(e.n).length;
      if (isWordCh(N[end])) continue;                     // whole words only
      // aliases that differ only by accents: the accents decide; if none matches exactly, it's ambiguous
      const same = cands.filter(x => x.n === e.n && x.target !== e.target);
      let pick = e;
      if (same.length){ pick = [e, ...same].find(x => na.startsWith(x.na, i)); if (!pick) break; }
      out.push({i, j: end, kind: pick.kind, target: pick.target}); i = end - 1; break;
    }
  }
  return out;
}
// Greek inflection: "Θεσσαλονίκης" should still find the alias "Θεσσαλονίκη" when no inflected alias exists
function prefixCands(N, i, j){
  const w = N.slice(i, j).join('');
  if (w.length < 6) return null;
  for (const cut of [1, 2]){
    const stem = w.slice(0, -cut), a = KB.first.get(stem);
    if (a){
      // accept a known alias that is a single word and the text word only adds a short Greek ending
      const ok = a.filter(e => e.n === stem && /^[α-ω]{1,2}$/.test(w.slice(stem.length)));
      if (ok.length) return ok.map(e => ({...e, n: w}));
    }
  }
  return null;
}
const kbSame = (m, self) => self && m.kind === self.kind && m.target === self.target;
// escape + link; `self` = the page being shown (never link a page to itself)
function lk(text, self = KB.self){
  if (!text) return '';
  const s = String(text), chars = Array.from(s), ms = kbFind(s);
  if (!ms.length) return esc(s);
  let h = '', p = 0;
  for (const m of ms){
    if (kbSame(m, self)) continue;
    h += esc(chars.slice(p, m.i).join(''));
    h += `<a class="xl x-${m.kind}" data-xk="${m.kind}" data-xt="${esc(m.target)}" title="${esc(kbTitle(m.kind, m.target))}">${esc(chars.slice(m.i, m.j).join(''))}</a>`;
    p = m.j;
  }
  return h + esc(chars.slice(p).join(''));
}
function kbTitle(kind, t){
  if (kind === 'person'){ const p = KB.people[t]; return p ? `${kbName(p)} — ${tx(p, 'role')}` : t; }
  if (kind === 'place'){ const d = DOSS[t]; return d ? placeTitle(d) : t; }
  if (kind === 'event'){ const e = evById[t]; return e ? evTitle(e) : t; }
  if (kind === 'route'){ const fb = routeFeat(t); return fb ? featTitle(fb) : t; }
  if (kind === 'phase'){ const ph = phById[t]; return ph ? tx(ph, 'title') : t; }
  return t;
}
const kbName = p => { const n = p.names || {}; return LANG === 'el' ? n.el || n.en : n.en || n.el; };
const routeFeat = id => FEATS.find(fb => fb.l.adv && fb.f.properties.route_id === id);
function kbOpen(kind, t){
  if (kind === 'person' && KB.people[t]) return openPerson(t);
  if (kind === 'place' && DOSS[t]) return openPlace(t);
  if (kind === 'event' && evById[t]) return openEvent(evById[t]);
  if (kind === 'route'){ const fb = routeFeat(t); if (fb){ if (!fb.l.on){ setLayer(fb.l, true); vshow(); } flyTo(fb.b, {pad: 1.25}); return openFeature(fb); } }
  if (kind === 'phase' && phById[t]){
    if (typeof tlFocusPhase === 'function') tlFocusPhase(t);    // the timeline dock opens its list at the phase
    else { EVF.war = 'all'; setTab('events'); }
  }
}
function kbClick(e){
  const a = e.target.closest && e.target.closest('[data-xk]');
  if (!a) return;
  e.preventDefault(); e.stopPropagation();
  kbOpen(a.dataset.xk, a.dataset.xt);
}

/* ---------- backlinks: who mentions this page ---------- */
function kbDocs(){
  const docs = [];
  const put = (kind, key, title, texts) => docs.push({kind, key, title, text: texts.filter(Boolean).join('\n')});
  Object.entries(DOSS).forEach(([k, d]) => put('place', k, placeTitle(d), [d.overview_en, d.before_1912_en, d.war1_en, d.war2_en, d.after_1913_en, d.war_aims_en, d.gains_losses_en, ...(d.timeline || []).map(t => t.text_en)]));
  Object.entries(KB.people).forEach(([k, p]) => put('person', k, kbName(p), [p.overview_en, p.war1_en, p.war2_en, p.after_en]));
  EVENTS.forEach(e => put('event', e.id, evTitle(e), [e.event, e.significance_en, e.title_en]));
  FEATS.filter(fb => fb.l.adv && fb.f.properties.route_id).forEach(fb => { const p = fb.f.properties; put('route', p.route_id, featTitle(fb), [p.summary_en, p.outcome_en, p.name_en]); });
  PHASES.forEach(ph => put('phase', ph.id, tx(ph, 'title'), [ph.summary_en]));
  return docs;
}
function kbBuildBack(){
  KB.back = new Map();
  for (const d of kbDocs()){
    const seen = new Set();
    for (const m of kbFind(d.text)){
      const k = m.kind + ':' + m.target;
      if (seen.has(k) || (m.kind === d.kind && m.target === d.key)) continue;
      seen.add(k);
      // the sentence around the mention, as a snippet
      const chars = Array.from(d.text);
      let a = m.i, b = m.j;
      while (a > 0 && !/[.\n]/.test(chars[a - 1]) && m.i - a < 160) a--;
      while (b < chars.length && !/[.\n]/.test(chars[b]) && b - m.j < 160) b++;
      const snip = chars.slice(a, Math.min(chars.length, b + 1)).join('').trim();
      if (!KB.back.has(k)) KB.back.set(k, []);
      KB.back.get(k).push({kind: d.kind, key: d.key, title: d.title, snip});
    }
  }
  // explicit links in the data count too (event place_key, people's event_ids / place_keys / route_ids, route via / event_ids)
  const link = (kind, key, title, tk, tt) => { const k = tk + ':' + tt; if (!KB.back.has(k)) KB.back.set(k, []); const a = KB.back.get(k); if (!a.some(x => x.kind === kind && x.key === key)) a.push({kind, key, title, snip: ''}); };
  EVENTS.forEach(e => [...new Set([e.place_key, ...(e.place_keys || [])])].forEach(k => { if (k && DOSS[k]) link('event', e.id, evTitle(e), 'place', k); }));
  Object.entries(KB.people).forEach(([k, p]) => {
    (p.event_ids || []).forEach(i => evById[i] && link('person', k, kbName(p), 'event', i));
    (p.place_keys || []).forEach(i => DOSS[i] && link('person', k, kbName(p), 'place', i));
    (p.route_ids || []).forEach(i => link('person', k, kbName(p), 'route', i));
  });
  FEATS.filter(fb => fb.l.adv && fb.f.properties.route_id).forEach(fb => { const p = fb.f.properties;
    (p.via || []).forEach(i => DOSS[i] && link('route', p.route_id, featTitle(fb), 'place', i));
    (p.event_ids || []).forEach(i => evById[i] && link('route', p.route_id, featTitle(fb), 'event', i)); });
}
const KIND_T = {person: 'People', place: 'Places', event: 'Events', route: 'Army routes', phase: 'Phases of the war'};
// the number of pages that mention this one (tab and tile counts)
function backlinksCount(kind, key){
  if (!KB.ready) return 0;
  if (!KB.back) kbBuildBack();
  return (KB.back.get(kind + ':' + key) || []).length;
}
// "Linked mentions": folded unless opts.open
function backlinks(kind, key, opts = {}){
  if (!KB.ready) return '';
  if (!KB.back) kbBuildBack();
  const a = KB.back.get(kind + ':' + key) || [];
  if (!a.length) return '';
  const by = {};
  a.forEach(x => (by[x.kind] = by[x.kind] || []).push(x));
  const body = Object.keys(KIND_T).filter(k => by[k]).map(k => `<div class="bl-g"><div class="bl-gh">${KIND_T[k]} <em>${by[k].length}</em></div>${by[k].slice(0, 40).map(x =>
    `<button class="bl" data-xk="${x.kind}" data-xt="${esc(x.key)}"><b>${esc(x.title)}</b>${x.snip ? `<span>${esc(x.snip.length > 220 ? x.snip.slice(0, 217) + '…' : x.snip)}</span>` : ''}</button>`).join('')}</div>`).join('');
  return `<details class="isec backl"${opts.open ? ' open' : ''}><summary class="sh">Linked mentions (${a.length})</summary>${body}</details>`;
}

/* ---------- people pages ---------- */
function openPerson(key){
  if (!KB.people[key]) return;
  setHash('person=' + encodeURIComponent(key));
  showInfo(() => infoPerson(key), {key: 'h' + key});
}
function infoPerson(key){
  const p = KB.people[key]; if (!p) return '';
  KB.self = {kind: 'person', target: key};
  const n = p.names || {}, side = ctrlKey(p.side), col = side && CTRL[side];
  const alt = [LANG === 'el' ? n.en : n.el, n.local, ...(n.other || [])].filter((x, i, a) => x && x !== kbName(p) && a.indexOf(x) === i);
  const life = [p.born, p.died].filter(Boolean).map(String).map(s => s.slice(0, 4)).join('–');
  const head = pgHead({kicker: `person${side ? ' · ' + esc(ctrlName(side, LANG)) : ''}${life ? ' · ' + esc(life) : ''}`, title: kbName(p),
    sub: esc([tx(p, 'role'), alt.slice(0, 2).join(' · ')].filter(Boolean).join(' · ')), accent: col});
  const evs = (p.event_ids || []).map(i => evById[i]).filter(Boolean).sort((a, b) => evDate(a).localeCompare(evDate(b)));
  const rs = (p.route_ids || []).map(routeFeat).filter(Boolean);
  const pls = (p.place_keys || []).filter(k => DOSS[k]);
  const nb = backlinksCount('person', key);
  const tiles = [
    {v: esc(life), l: P2('Life', 'Ζωή')},
    {v: side ? `<i class="pg-dot" style="background:${col || 'var(--text-4)'}"></i>${esc(ctrlName(side, LANG))}` : '', l: P2('Side', 'Πλευρά'), cls: 'txt' + (ctrlName(side, LANG).length > 12 ? ' wide' : '')},
    {v: evs.length, l: P2('Events', 'Γεγονότα'), tab: 'ev'},
    {v: rs.length, l: P2('Routes', 'Πορείες'), tab: 'ev'},
    {v: pls.length, l: P2('Places', 'Τόποι'), tab: 'ln'}
  ];
  // short: who they were in the wars and one line per era; full: the whole biography (panel.js pgSF)
  const ovL = para(tx(p, 'overview')).replace('class="ip"', 'class="ip lead"');
  let ov = pgSF(tx(p, 'brief') ? para(tx(p, 'brief')).replace('class="ip"', 'class="ip lead"') : '', ovL);
  const eras = [['war1', 'First Balkan War'], ['war2', 'Second Balkan War'], ['after', 'Afterwards']].map(([k, t]) => [t, tx(p, k), k]).filter(x => x[1]);
  if (eras.length) ov += isec('In the wars', `<ol class="eras">${eras.map(([t, s, k]) => `<li class="era-${k === 'after' ? 'after_1913' : k}${tx(p, 'brief') && k !== 'after' ? ' pg-f' : ''}"><b>${t}</b>${pgSF(`<p>${lk(brief(p, k))}</p>`, `<p>${lk(s)}</p>`)}</li>`).join('')}</ol>`);
  let ev = '';
  if (evs.length) ev += isec(`Events (${evs.length})`, `<div class="evl">${evs.map(evRow).join('')}</div>`);
  if (rs.length) ev += isec('Army routes', `<div class="chips">${rs.map(fb => `<button class="chip" data-xk="route" data-xt="${esc(fb.f.properties.route_id)}"><i style="background:${fb.l.color}"></i>${esc(featTitle(fb).slice(0, 48))}</button>`).join('')}</div>`);
  let ln = '';
  if (pls.length) ln += isec('Places', `<div class="chips">${pls.map(k => `<button class="chip" data-place="${esc(k)}">${esc(placeTitle(DOSS[k]))}</button>`).join('')}</div>`);
  ln += backlinks('person', key);
  if ((p.sources || []).length) ln += srcSec(p.sources);
  return pgPage('person', head, tiles, [
    {id: 'ov', label: pgL('ov'), html: ov},
    {id: 'ev', label: pgL('ev'), n: evs.length, html: ev},
    {id: 'ln', label: pgL('ln'), n: pls.length + nb, html: ln}
  ]);
}
