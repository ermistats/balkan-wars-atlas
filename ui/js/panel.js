/* panel.js: the sidebar: tabs, bottom sheet, Map / Places / Events / Info panes */
'use strict';

let LANG = 'el';          // Greek only for now (the English texts stay in the data)
let TAB = 'info', PREV_TAB = 'places';
const TAB_NAME = {info: 'History', places: 'Places', events: 'Events', tours: 'Stories'};
const tx = (o, base) => o ? (o[base + '_' + LANG] || o[base + '_en'] || o[base + '_el'] || '') : '';
const evTitle = e => (LANG === 'el' ? e.title_el || e.title_en : e.title_en || e.title_el) || e.place || e.id;
const evText = e => (LANG === 'el' ? e.event_el || e.event : e.event || e.event_el) || '';
const warName = w => w === 1 ? 'First Balkan War' : w === 2 ? 'Second Balkan War' : w === 0 ? 'Treaty / settlement' : '';
const vbadge = v => v ? `<span class="vd ${esc(v)}" title="${esc(VERD[v] || v)}">${esc(VERD_SHORT[v] || v)}</span>` : '';
const armyBars = arr => (arr || []).map(a => `<i class="ab" style="background:${armyCol(a)}" title="${esc(ARMY_NAME[a] || a)}"></i>`).join('');

/* ---------------- tabs and the bottom sheet ---------------- */
function setTab(t){
  if (t === 'map'){ openTools(true); return; }
  if (t === 'timeline') t = 'events';                    // the Timeline is now part of Events        // the old Map tab is now the Map tools drawer on the right
  if (!TAB_NAME[t]) t = 'info';
  if (t === 'info' && TAB !== 'info') PREV_TAB = TAB;
  TAB = t; $('#side').dataset.tab = t;
  $$('#tabs [data-tab]').forEach(b => { b.classList.toggle('on', b.dataset.tab === t); b.setAttribute('aria-selected', b.dataset.tab === t); });
  $$('.pane').forEach(p => p.hidden = p.id !== 'pane-' + t);
  if (t === 'events') renderEvents();
  if (t === 'places') renderPlaces();
  if (t === 'tours' && typeof renderTours === 'function') renderTours();
  if (t === 'info') paintInfoBack();
  if (isNarrow() && $('#side').dataset.sheet === 'peek') setSheet('half');
}
/* ---------------- Map tools drawer (right side): base map, map sheet, layers, labels ---------------- */
function openTools(v){
  const t = $('#tools'); if (!t) return;
  t.hidden = !v; document.body.classList.toggle('tools-on', !!v);
  if (v) syncQuick();
  localStorage.setItem('bw.tools', v ? '1' : '');
}
function initTools(){
  const t = $('#tools'); if (!t) return;
  $('#toolsTab').onclick = () => openTools(t.hidden);
  $('#toolsClose').onclick = () => openTools(false);
  const open = JSON.parse(localStorage.getItem('bw.tsec') || '{}');
  const secs = $$('#tools details.tsec');
  secs.forEach(d => { d.open = false; d.addEventListener('toggle', () => {
    if (d.open) secs.forEach(o => { if (o !== d) o.open = false; });          // an accordion: one section at a time
    const o = {}; secs.forEach(x => o[x.dataset.k] = x.open); localStorage.setItem('bw.tsec', JSON.stringify(o));
  }); });
  // a popover: a click on the map or Esc closes it
  document.addEventListener('pointerdown', e => { if (!t.hidden && !e.target.closest('#tools, #toolsTab')) openTools(false); }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !t.hidden) openTools(false); });
  const MODE_T = {digital: 'Digital', paper: 'Paper', blend: 'Blend'}, FOC_T = {all: 'Whole sheet', main: 'Main map', inset1878: 'Inset 1878', inset1913: 'Inset 1913'};
  const sync = () => {};
  new MutationObserver(sync).observe(document.body, {attributes: true, attributeFilter: ['data-mode', 'data-focus']});
  sync();
  openTools(false);
}
function setSheet(s){
  const side = $('#side'); side.dataset.sheet = s; side.style.height = '';
  setTimeout(() => { render(); placeCallout(); }, 260);
}
function initSheet(){
  const h = $('#sheetHandle'), side = $('#side');
  let st = null;
  h.addEventListener('pointerdown', e => { st = {y: e.clientY, h: side.getBoundingClientRect().height, moved: false}; h.setPointerCapture(e.pointerId); });
  h.addEventListener('pointermove', e => {
    if (!st) return; const dy = e.clientY - st.y; if (Math.abs(dy) > 4) st.moved = true;
    if (st.moved){ side.style.transition = 'none'; side.style.height = clamp(st.h - dy, 56, innerHeight * .92) + 'px'; }
  });
  h.addEventListener('pointerup', () => {
    if (!st) return; side.style.transition = '';
    if (!st.moved){ const cur = side.dataset.sheet; setSheet(cur === 'peek' ? 'half' : cur === 'half' ? 'full' : 'peek'); }
    else { const r = side.getBoundingClientRect().height / innerHeight; setSheet(r < .25 ? 'peek' : r < .68 ? 'half' : 'full'); }
    st = null;
  });
}
function setSide(open){
  document.body.classList.toggle('side-off', !open);
  localStorage.setItem('bw.side', open ? '' : 'off');
  setTimeout(() => { render(); placeCallout(); }, 280);
}

/* ---------------- Map pane ---------------- */
const PLACE_CATS = ['C', 'P', 'S', 'R', 'M', 'I', 'E', 'B'];
function initMapPane(){
  const cnt = {}, acnt = {};
  LABELS.forEach(o => { cnt[o.c] = (cnt[o.c] || 0) + 1; acnt[o.a] = (acnt[o.a] || 0) + 1; });
  $('#catChips').innerHTML = Object.entries(CATS).map(([k, c]) =>
    `<button class="chip${onCat[k] ? ' on' : ''}" data-cat="${k}" title="${esc(c.g)} · ${cnt[k] || 0}"><i style="background:${c.col}"></i>${esc(c.n)}</button>`).join('');
  $('#areaChips').innerHTML = Object.entries(AREAS).map(([k, n]) =>
    `<button class="chip${onArea[k] ? ' on' : ''}" data-area="${k}" title="${esc(AREA_LONG[k])} · ${acnt[k] || 0} labels">${esc(n)}</button>`).join('');
  $$('#catChips [data-cat]').forEach(b => b.onclick = () => { onCat[b.dataset.cat] = !onCat[b.dataset.cat]; b.classList.toggle('on'); refresh(); });
  $$('#areaChips [data-area]').forEach(b => b.onclick = () => { onArea[b.dataset.area] = !onArea[b.dataset.area]; b.classList.toggle('on'); refresh(); });
  $$('[data-call]').forEach(b => b.onclick = () => { const v = b.dataset.call === '1'; Object.keys(onCat).forEach(k => onCat[k] = v); $$('#catChips [data-cat]').forEach(x => x.classList.toggle('on', v)); refresh(); });
  $$('[data-vall]').forEach(b => b.onclick = () => { const v = b.dataset.vall === '1'; VL.forEach(l => setLayer(l, v)); vshow(); syncLayerUI(); });
  $('#optBoxes').onchange = refresh;
  $('#optLetter').onchange = () => { settle(); };
  $('#optFill').onchange = e => ov.classList.toggle('fill', e.target.checked);
  $('#optText').onchange = refresh;
  $('#optGreg').onchange = () => { refresh(); if (TAB === 'info') paintInfo(); };
  buildQuickToggles();
  $$('[data-mode]').forEach(b => b.onclick = () => setMode(b.dataset.mode));
  $('#scanOp').oninput = $('#scanOp2').oninput = e => setScan(e.target.value);
  setScan(SCAN_OP);
}
function layerSwatch(l){
  const c = l.color;
  if (l.adv){ const dot = l.feats.some(f => String(f.properties.line_style || '').startsWith('dotted')); return lineSwatch(c, dot ? 'dot' : l.war === 2 ? 'w2' : ''); }
  if (l.type === 'battles') return symSwatch('battle'); if (l.type === 'naval_battles') return symSwatch('naval'); if (l.type === 'landings') return symSwatch('landing');
  if (l.type === 'sea' || l.type === 'lakes') return '<span class="sq" style="background:#b7d0d4;border-color:#5f8fa3"></span>';
  if (l.type === 'regions') return '<span class="sq tri"></span>';
  if (l.type === 'towns') return '<svg class="lsw" viewBox="-8 -8 16 16" width="16" height="16"><circle r="4.2" fill="#2a231c" stroke="#f6efdc" stroke-width="1.2"/></svg>';
  if (l.geom === 'Point') return symSwatch('generic');
  const col = l.type === 'rivers' ? '#3f78a6' : l.type === 'coastline' ? '#46708a' : l.type === 'borders' ? '#4a3b30' : l.type === 'graticule' ? '#9a8f78' : c;
  return `<svg class="lsw" viewBox="0 0 40 12" width="40" height="12"><path d="M2 6H38" stroke="${col}" stroke-width="2" ${l.type === 'borders' ? 'stroke-dasharray="7 3 1.5 3"' : ''}/></svg>`;
}
function buildLayerUI(){
  const idx = l => VL.indexOf(l);
  const row = l => `<label class="lr" title="${esc(l.title + (l.title_el ? ' · ' + l.title_el : ''))}"><input type="checkbox" data-vl="${idx(l)}"><span class="sw">${layerSwatch(l)}</span><span class="ln">${esc(l.title)}</span><span class="cnt">${l.feats.length}</span></label>`;
  const groups = [];
  const main = VL.filter(l => l.grp === 'main');
  for (const [th, n, nel] of THEMES){
    const ls = main.filter(l => l.theme === th); if (!ls.length) continue;
    let body;
    if (th === 'military'){
      const w1 = ls.filter(l => l.adv && l.war === 1), w2 = ls.filter(l => l.adv && l.war === 2), ops = ls.filter(l => !l.adv);
      body = (w1.length ? `<div class="lsub">First Balkan War · Α΄</div><div class="lgrid">${w1.map(row).join('')}</div>` : '')
        + (w2.length ? `<div class="lsub">Second Balkan War · Β΄</div><div class="lgrid">${w2.map(row).join('')}</div>` : '')
        + (ops.length ? `<div class="lsub">Operations</div><div class="lgrid">${ops.map(row).join('')}</div>` : '');
    } else body = `<div class="lgrid">${ls.map(row).join('')}</div>`;
    groups.push({id: th, n, nel, ls, body, open: th === 'military'});
  }
  for (const [g, n, nel] of [['1878', '1878 inset · San Stefano', 'Ένθετο 1878'], ['1913', '1913 inset · after the wars', 'Ένθετο 1913']]){
    const ls = VL.filter(l => l.grp === g); if (!ls.length) continue;
    groups.push({id: 'ins' + g, n, nel, ls, body: `<div class="lgrid">${ls.map(row).join('')}</div>`, inset: true});
  }
  const closed = JSON.parse(localStorage.getItem('bw.lgclosed') || 'null');
  $('#layerGroups').innerHTML = !groups.length ? '<p class="hint">No vector data yet.</p>' : (groups.map(g => {
    const isOpen = closed ? !closed.includes(g.id) : g.open;
    return `<div class="lgrp${isOpen ? '' : ' shut'}${g.inset ? ' inset' : ''}" data-g="${g.id}">
      <div class="lg-head"><label><input type="checkbox" data-gall="${g.id}"><span class="lg-n">${esc(g.n)}</span><span class="lg-el">${esc(g.nel)}</span></label>
      <span class="cnt" data-gcnt="${g.id}"></span><button class="chev" aria-label="Expand ${esc(g.n)}"><svg viewBox="0 0 20 20"><path d="m6 8 4 4 4-4"/></svg></button></div>
      <div class="lg-body">${g.body}</div></div>`;
  }).join('') + '<div class="lg-insets-note hint">Insets group the two small maps on the left of the sheet.</div>');
  LGROUPS = Object.fromEntries(groups.map(g => [g.id, g.ls]));
  $$('#layerGroups [data-vl]').forEach(e => e.onchange = () => { setLayer(VL[e.dataset.vl], e.checked); vshow(); syncLayerUI(); });
  $$('#layerGroups [data-gall]').forEach(e => e.onchange = () => { LGROUPS[e.dataset.gall].forEach(l => setLayer(l, e.checked)); vshow(); syncLayerUI(); });
  $$('#layerGroups .chev').forEach(b => b.onclick = () => {
    b.closest('.lgrp').classList.toggle('shut');
    localStorage.setItem('bw.lgclosed', JSON.stringify($$('#layerGroups .lgrp.shut').map(x => x.dataset.g)));
  });
  syncLayerUI();
}
let LGROUPS = {};
// "On the map": one switch per kind of thing, over the detailed layer list
const QUICK = [
  ['armies', 'Army movements', l => l.adv],
  ['ops', 'Battles, naval actions, landings', l => ['battles', 'naval_battles', 'landings'].includes(baseType(l.type))],
  ['towns', 'Towns', l => l.grp === 'main' && baseType(l.type) === 'towns'],
  ['physical', 'Rivers, lakes, coasts', l => l.grp === 'main' && ['rivers', 'minor_rivers', 'lakes', 'coastline'].includes(baseType(l.type))],
];
function buildQuickToggles(){
  const el = $('#quickToggles'); if (!el) return;
  el.innerHTML = QUICK.map(([k, t]) => `<label class="opt qrow"><input type="checkbox" data-q="${k}"><span>${esc(t)}</span></label>`).join('');
  // on click, not change: a document click handler re-syncs the switches before the change event would run
  el.querySelectorAll('[data-q]').forEach(cb => cb.onclick = () => {
    const f = QUICK.find(q => q[0] === cb.dataset.q)[2];
    VL.filter(f).forEach(l => setLayer(l, cb.checked)); vshow(); syncLayerUI();
  });
  syncQuick();
}
function syncQuick(){
  $$('#quickToggles [data-q]').forEach(cb => {
    const ls = VL.filter(QUICK.find(q => q[0] === cb.dataset.q)[2]), n = ls.filter(l => l.on).length;
    cb.closest('label').hidden = !ls.length; cb.checked = ls.length > 0 && n === ls.length; cb.indeterminate = n > 0 && n < ls.length;
  });
}
function syncLayerUI(){
  syncQuick();
  $$('#layerGroups [data-vl]').forEach(e => e.checked = !!VL[e.dataset.vl].on);
  for (const [id, ls] of Object.entries(LGROUPS)){
    const n = ls.filter(l => l.on).length, cb = $(`[data-gall="${id}"]`);
    if (cb){ cb.checked = n === ls.length; cb.indeterminate = n > 0 && n < ls.length; }
    const c = $(`[data-gcnt="${id}"]`); if (c) c.textContent = `${n}/${ls.length}`;
  }
}
function renderDataStatus(){
  const files = [['tiles/meta.json', 'scan tiles'], ['labels.json', 'labels'], ['vectors/manifest.json', 'main-map vectors'], ['vectors/label_layout.json', 'lettering layout'],
    ['vectors/paper_texture.jpg', 'paper texture'], ['vectors/georef.json', 'georeference'], ['insets/manifest.json', 'inset vectors'],
    ['history/events.json', 'events'], ['history/phases.json', 'phases'], ['history/dossiers.json', 'place dossiers'], ['insets/dossiers.json', 'inset dossiers'],
    ['history/label_history.json', 'label notes'], ['stages/stages.json', 'map stages'], ['insets/stages/stages.json', 'inset stages']];
  $('#dataStatus').innerHTML = `<ul class="ds">${files.map(([f, n]) => { const s = DATA[f] || 'missing';
    return `<li class="${s}"><i></i><span>${esc(n)}</span><code>${esc(f)}</code></li>`; }).join('')}</ul><p class="hint">Missing files light up automatically on reload once the data files are there.</p>`;
}

/* ---------------- Places pane ----------------
   one dropdown picks the kind of place (and the order), the search hides behind its button; with "All places" every kind
   is its own section that folds (kept across visits) and shows its most important places first */
let PCAT = 'all';
let PSORT = localStorage.getItem('bw.psort') === 'az' ? 'az' : 'imp';
const PCOL = new Set(JSON.parse(localStorage.getItem('bw.pcol') || '[]'));     // folded sections
const PMORE = new Set();                                                       // sections opened past their first places
const PTOP = 12;
const PCHIPS = [['all', 'All places', 'Όλοι οι τόποι'], ['C', 'Towns', 'Πόλεις'], ['P', 'Regions', 'Χώρες και περιοχές'], ['S', 'Water', 'Θάλασσες, λίμνες, ποταμοί'],
  ['M', 'Mountains', 'Όρη'], ['I', 'Islands', 'Νησιά'], ['D', 'Dates', 'Ημερομηνίες'], ['L', 'Map text', 'Κείμενα του χάρτη']];
const P2 = (en, el) => LANG === 'el' ? el : en;
function initPlaces(){
  const dd = $('#plDDMenu'), db = $('#plDDBtn');
  db.onclick = () => { dd.hidden = !dd.hidden; db.setAttribute('aria-expanded', String(!dd.hidden)); };
  document.addEventListener('pointerdown', e => { if (!dd.hidden && !e.target.closest('#plDD')){ dd.hidden = true; db.setAttribute('aria-expanded', 'false'); } });
  const q = $('#search'), row = $('#plSearchRow'), sb = $('#plSearchBtn');
  sb.onclick = () => {
    if (row.hidden) openPlaceSearch();
    else if (!q.value){ row.hidden = true; sb.classList.remove('on'); }
    else q.focus();
  };
  q.oninput = e => { query = norm(e.target.value.trim()); refresh(); };
}
function openPlaceSearch(){ $('#plSearchRow').hidden = false; $('#plSearchBtn').classList.add('on'); $('#search').focus(); }
function closePlaceSearch(){ const q = $('#search'); if (q.value){ q.value = ''; query = ''; refresh(); } $('#plSearchRow').hidden = true; $('#plSearchBtn').classList.remove('on'); }
function pcatPass(o, k = PCAT){
  if (k === 'all') return PLACE_CATS.includes(o.c);
  if (k === 'S') return o.c === 'S' || o.c === 'R';
  if (k === 'L') return 'LGYHB'.includes(o.c);
  return o.c === k;
}
// how much a place matters: its dossier's importance (1–5), the events linked to it, then the size of its lettering on the
// sheet (the cartographer printed the big towns and regions in bigger letters)
const plDoss = o => o.pk && DOSS[o.pk];
const plImp = o => { const d = plDoss(o); return d ? +d.importance || 0 : 0; };
const plSize = o => { const w = o.b[2] - o.b[0], h = o.b[3] - o.b[1]; return Math.min(w, h); };
function plScore(o){
  if (o._ps != null) return o._ps;
  return (o._ps = plImp(o) * 100 + Math.min((o.ev || []).length, 20) * 4 + Math.min(plSize(o), 400) / 10);
}
// population around 1912 for towns, from the dossier ("157,889 (Greek census 1913)" → 157.889)
function plPop(o){
  const d = plDoss(o), t = d && d.stats && d.stats.population_1910s; if (!t) return '';
  // the first figure: "2.66 million" or "157,889" (never a year)
  const m = String(t).match(/(\d+(?:\.\d+)?)\s*million|\d{1,3}(?:,\d{3})+|\d{5,}/); if (!m) return '';
  const approx = /about|c\.|estimate|approx|~/i.test(t.slice(0, m.index + 2)) ? '≈' : '';
  if (m[1]) return '≈' + (+m[1]).toLocaleString('el-GR') + P2(' million', ' εκ.');
  return approx + (+m[0].replace(/,/g, '')).toLocaleString('el-GR');
}
const plPips = n => `<i class="pl-imp" title="${P2('Importance', 'Σημασία')} ${n}/5">${[1, 2, 3, 4, 5].map(i => `<b${i <= n ? ' class="on"' : ''}></b>`).join('')}</i>`;
function plRow(o){
  const meta = o.c === 'D' ? [o.p, o.g ? P2('modern: ', 'σημερινή: ') + fmtD(o.g) : ''].filter(Boolean).join(' · ')
    : [modernName(o), plPop(o) ? plPop(o) + P2(' people', ' κάτ.') : ''].filter(Boolean).join(' · ');
  const nev = (o.ev || []).length, imp = plImp(o), dup = o._dup || 0;
  return `<div class="pl${o === SELL ? ' sel' : ''}" data-label="${o.id}"><span class="pl-dot" style="background:${CATS[o.c].col}"></span>
    <span class="pl-m"><b>${esc(labelText(o))}${o.u ? ' <span class="warn" title="partly hidden on the map">⚠</span>' : ''}</b><span>${esc(meta || '')}</span></span>
    <span class="pl-r">${dup > 1 ? `<i class="pl-dup" title="${P2(`printed ${dup} times on the map`, `τυπωμένο ${dup} φορές στον χάρτη`)}">×${dup}</i>` : ''}${imp ? plPips(imp) : ''}${nev ? `<i class="nev" title="${nev} ${P2('linked event(s)', 'συνδεδεμένα γεγονότα')}">${nev}</i>` : ''}${o.a !== 'main' ? `<em>${esc(AREAS[o.a])}</em>` : ''}</span></div>`;
}
// one row per place: a river or region printed several times shows once (the selected one, else the biggest lettering)
function plUniq(ls, count){
  const m = new Map();
  ls.forEach(o => { const k = o.pk && o.c !== 'D' ? o.c + o.pk : 'id' + o.id, r = m.get(k);
    if (!r) m.set(k, {o, n: 1});
    else { r.n++; if (o === SELL || (r.o !== SELL && plSize(o) > plSize(r.o))) r.o = o; } });
  return [...m.values()].map(r => { if (!count) r.o._dup = r.n; return r.o; });
}
function renderPlaces(){
  if (TAB !== 'places') return;
  const L = $('#placeList');
  const base = LABELS.filter(o => visible(o));
  // the dropdown: the kinds with how many of each are showing, then the order
  const cur = PCHIPS.find(c => c[0] === PCAT) || PCHIPS[0];
  $('#plDDLbl').textContent = P2(cur[1], cur[2]) + (PSORT === 'az' ? ' · Α–Ω' : '');
  $('#plDDBtn').classList.toggle('set', PCAT !== 'all');
  $('#plDDMenu').innerHTML = PCHIPS.map(([k, en, el]) => `<button role="option" aria-selected="${PCAT === k}" class="${PCAT === k ? 'on' : ''}" data-pc="${k}"><span>${esc(P2(en, el))}</span><em>${plUniq(base.filter(o => pcatPass(o, k)), true).length}</em></button>`).join('')
    + `<div class="tlx-ddsep">${P2('Order', 'Σειρά')}</div>`
    + [['imp', P2('Most important first', 'Τα σημαντικότερα πρώτα')], ['az', P2('A to Z', 'Αλφαβητικά')]].map(([k, t]) => `<button class="${PSORT === k ? 'on' : ''}" data-ps="${k}"><span>${esc(t)}</span></button>`).join('');
  const closeDD = () => { $('#plDDMenu').hidden = true; $('#plDDBtn').setAttribute('aria-expanded', 'false'); };
  $$('#plDDMenu [data-pc]').forEach(b => b.onclick = () => { PCAT = b.dataset.pc; closeDD(); L.scrollTop = 0; renderPlaces(); });
  $$('#plDDMenu [data-ps]').forEach(b => b.onclick = () => { PSORT = b.dataset.ps; localStorage.setItem('bw.psort', PSORT); closeDD(); renderPlaces(); });

  const vis = plUniq(base.filter(o => pcatPass(o)));
  const az = (a, b) => labelText(a).localeCompare(labelText(b), 'el');
  const cmp = PSORT === 'az' ? az : (a, b) => plScore(b) - plScore(a) || az(a, b);
  const hit = o => query && norm(o.t).startsWith(query) ? 0 : 1;
  const order = Object.keys(CATS), groups = new Map();
  vis.forEach(o => { if (!groups.has(o.c)) groups.set(o.c, []); groups.get(o.c).push(o); });
  const G = [...groups.entries()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
  $('#plDDN').textContent = vis.length;
  const one = G.length === 1 || PCAT !== 'all';          // a single kind chosen: no folding, everything listed
  if (!vis.length){ L.innerHTML = `<p class="hint pad">${P2('Nothing matches. Check the search, the kind of place above, and the label and area filters in Map tools.', 'Δεν βρέθηκε τίποτα. Δες την αναζήτηση, το είδος τόπου επάνω και τα φίλτρα στα Εργαλεία χάρτη.')}</p>`; return; }
  L.innerHTML = G.map(([c, ls]) => {
    ls.sort((a, b) => hit(a) - hit(b) || cmp(a, b));
    const has = SELL && ls.includes(SELL);
    const folded = !one && !query && PCOL.has(c) && !has;
    const full = one || query || PMORE.has(c) || PSORT === 'az';
    let show = full ? ls.slice(0, 500) : ls.slice(0, PTOP);
    if (has && !show.includes(SELL)) show = ls.slice(0, ls.indexOf(SELL) + 1);
    const rest = ls.length - show.length;
    const hd = `<button class="lh pl-h${folded ? ' folded' : ''}" data-pg="${c}" aria-expanded="${!folded}"><svg viewBox="0 0 20 20"><path d="m6 8 4 4 4-4"/></svg><b>${esc(P2(CATS[c].n, CATS[c].g))}</b><em>${ls.length}</em></button>`;
    if (folded) return `<section class="pl-g">${hd}</section>`;
    return `<section class="pl-g">${hd}${show.map(plRow).join('')}`
      + (rest > 0 ? `<button class="pl-more" data-pm="${c}">${full ? P2(`…and ${rest} more. Narrow the search.`, `…και ${rest} ακόμη. Στένεψε την αναζήτηση.`) : P2(`Show all ${ls.length}`, `Όλοι οι ${ls.length}`) + ` <span>+${rest}</span>`}</button>` : '')
      + (PMORE.has(c) && !one && !query && PSORT !== 'az' && ls.length > PTOP ? `<button class="pl-more less" data-pl="${c}">${P2('Show fewer', 'Λιγότεροι')}</button>` : '')
      + `</section>`;
  }).join('');
  $$('#placeList [data-pg]').forEach(b => b.onclick = () => { const c = b.dataset.pg; PCOL.has(c) ? PCOL.delete(c) : PCOL.add(c); localStorage.setItem('bw.pcol', JSON.stringify([...PCOL])); renderPlaces(); });
  $$('#placeList [data-pm]').forEach(b => b.onclick = () => { PMORE.add(b.dataset.pm); renderPlaces(); });
  $$('#placeList [data-pl]').forEach(b => b.onclick = () => { PMORE.delete(b.dataset.pl); renderPlaces(); const h = L.querySelector(`[data-pg="${b.dataset.pl}"]`); if (h) h.scrollIntoView({block: 'nearest'}); });
  const sel = L.querySelector('.pl.sel'); if (sel) sel.scrollIntoView({block: 'nearest'});
}

/* ---------------- Events pane: drawn by renderTimeline() in stages.js ---------------- */
const EVF = {war: '1', army: null, front: '', verd: '', q: ''};     // kept for older callers (war switch, links)
function initEvents(){}
const evFront = e => e.front || (e.region ? e.region.replace(/\s*\(.*\)/, '') : '');
const FRONT_NAMES = {macedonia: 'Macedonia', thrace: 'Thrace', epirus: 'Epirus', albania: 'Albania', aegean: 'Aegean', kosovo_sanjak: 'Kosovo & Sanjak', dobruja: 'Dobruja', bulgaria: 'Bulgaria'};
const frontName = f => FRONT_NAMES[f] || f;
function evPass(e){
  if (EVF.war !== 'all' && String(e.war ?? (e.inset ? 0 : '')) !== EVF.war) return false;
  if (EVF.army && !(e.armies || []).some(a => a === EVF.army || (EVF.army === 'turkish' && a === 'ottoman'))) return false;
  if (EVF.front && evFront(e) !== EVF.front) return false;
  if (EVF.verd && e.verified !== EVF.verd) return false;
  if (EVF.q && !norm([e.title_en, e.title_el, e.place, e.place_modern, e.event, e.event_el, e.map_text].join(' ')).includes(EVF.q)) return false;
  return true;
}
const evDate = e => e.date_greg || gregOf(e.date_os) || '';
function evRow(e){
  const [y, m, d] = String(e.date_os || '').split('-');
  return `<div class="evr${SELE === e ? ' sel' : ''}" data-ev="${esc(e.id)}" title="${esc(dateRange(e.date_greg || gregOf(e.date_os), e.date_greg_end))} (modern calendar)">
    <div class="evr-d"><b>${d ? +d : ''}</b><span>${m ? MON_EN[+m - 1] : ''} ${y ? y.slice(2) === '12' || y.slice(2) === '13' ? "'" + y.slice(2) : y : ''}</span></div>
    <div class="evr-m"><div class="evr-t">${esc(evTitle(e))}</div><div class="evr-s">${armyBars(e.armies)}<span>${esc(evPlaceText(e))}</span>${vbadge(e.verified)}</div></div></div>`;
}
function renderEvents(){
  // the war switch on the map picks the war shown here
  // only a change of the war switch moves the list; a re-render (language, data) keeps the war picked here
  if (typeof TL !== 'undefined' && EVF.war !== EVF._seen){ EVF._seen = EVF.war; const w = EVF.war === '1' || EVF.war === '2' ? +EVF.war : 0; if (TL.war !== w){ TL.war = w; TL.front = 'all'; } }
  if (TAB === 'events') renderTimeline();
}

/* ---------------- events on the map ---------------- */
let SELE = null;
function eventLabel(e){ return byId[e.date_label_id] || (e.label_ids || []).map(i => byId[i]).find(Boolean); }
// the places an event is shown at when nothing about it is printed on the map: place_keys (several, or a stand-in for a
// place off the map, see map_note), else place_key
const eventPlaceKeys = e => [...(e.place_keys || []), e.place_key].filter((k, i, a) => k && DOSS[k] && a.indexOf(k) === i);
const evMapNote = e => tx(e, 'map_note');
// the place named in event lists: the printed/modern place, else the names of its places
function evPlaceText(e){
  if (e.place_modern || e.place) return e.place_modern || e.place;
  return eventPlaceKeys(e).map(k => { const d = DOSS[k], n = d.names || {}; return LANG === 'el' ? placeTitle(d) : n.modern_en || placeTitle(d); }).join(', ');
}
// where an event sits on the canvas (the same order focusEvent uses): its printed label, xy, coordinates, its places' names, their coordinates
function eventPoints(e){
  const mid = o => [(o.b[0] + o.b[2]) / 2, (o.b[1] + o.b[3]) / 2], ll = (lon, lat) => GEOREF && lat != null ? ll2px(+lon, +lat) : null;
  const o = eventLabel(e); if (o) return [mid(o)];
  if (Array.isArray(e.xy) && e.xy.length === 2) return [e.xy];
  let p = ll(e.lon, e.lat); if (p) return [p];
  const pks = eventPlaceKeys(e), pls = pks.map(k => primaryLabel(DOSS[k])).filter(Boolean);
  if (pls.length) return pls.filter(x => x.a === pls[0].a).map(mid);
  p = pks.length && ll(DOSS[pks[0]].lon, DOSS[pks[0]].lat); return p ? [p] : [];
}
function focusEvent(e, opts = {}){
  if (!e) return;
  SELE = e;
  const o = eventLabel(e), fly = opts.fly !== false;
  const sub = dateRange(e.date_os, e.date_os_end) + ' O.S.';
  // an event placed by its coordinates or its places: drop the previous selection first, so it never stands in for this one
  const fresh = () => { if (SELL && SELL.el) SELL.el.classList.remove('sel'); SELL = null; };
  const pks = eventPlaceKeys(e), pls = pks.map(k => primaryLabel(DOSS[k])).filter(Boolean);
  if (o){
    selectLabel(o, opts.fly !== false, {info: false});
    const ls = [o, ...(e.label_ids || []).map(i => byId[i]).filter(x => x && x.a === o.a)];
    const b = [Math.min(...ls.map(x => x.b[0])), Math.min(...ls.map(x => x.b[1])), Math.max(...ls.map(x => x.b[2])), Math.max(...ls.map(x => x.b[3]))];
    setHighlight(b, evTitle(e), sub);
    if (typeof fitHighlight === 'function'){ HLL = ls; fitHighlight(); }
  } else if (e.xy){
    fresh();
    const [x, y] = e.xy, b = [x - 20, y - 20, x + 20, y + 20];
    setHighlight(b, evTitle(e), sub, {point: true}); if (fly) flyTo(b);
  } else if (e.lat != null && GEOREF && ll2px(e.lon, e.lat)){
    fresh();
    const p = ll2px(e.lon, e.lat), b = [p[0] - 20, p[1] - 20, p[0] + 20, p[1] + 20]; setHighlight(b, evTitle(e), sub, {point: true}); if (fly) flyTo(b);
  } else if (pls.length){
    // the names of its places on the map, each boxed, the callout over them all
    fresh();
    const ls = pls.filter(x => x.a === pls[0].a);
    const b = [Math.min(...ls.map(x => x.b[0])), Math.min(...ls.map(x => x.b[1])), Math.max(...ls.map(x => x.b[2])), Math.max(...ls.map(x => x.b[3]))];
    if (fly && ls[0].a !== 'main' && typeof FOCUS !== 'undefined' && FOCUS === 'main') focusMap('all', false);
    setHighlight(b, evTitle(e), sub); refresh();
    if (MODE !== 'paper' && typeof layoutLettering === 'function') layoutLettering();
    if (typeof fitHighlight === 'function'){ HLL = ls; fitHighlight(); }
    if (fly) flyTo(b, ls.length > 1 ? {pad: 1.25} : {});
  } else if (pks.length && GEOREF && DOSS[pks[0]].lat != null && ll2px(DOSS[pks[0]].lon, DOSS[pks[0]].lat)){
    fresh();
    const d = DOSS[pks[0]], p = ll2px(d.lon, d.lat), b = [p[0] - 30, p[1] - 30, p[0] + 30, p[1] + 30];
    setHighlight(b, evTitle(e), sub, {point: true}); if (fly) flyTo(b);
  } else clearSelection();      // nowhere on this map: no highlight at all rather than the last one
  // the army routes of this event
  const ids = new Set([...(e.label_ids || []), e.date_label_id].filter(x => x != null));
  const armies = (e.armies || []).map(a => a === 'ottoman' ? 'turkish' : a);
  const fs = FEATS.filter(fb => fb.l.adv && (fb.f.properties.label_ids || []).some(i => ids.has(i)) && (!armies.length || armies.includes(fb.l.army)));
  fs.forEach(fb => { if (!fb.l.on){ setLayer(fb.l, true); } flash(fb); });
  if (fs.length){ vshow(); syncLayerUI(); }
  setHash('ev=' + encodeURIComponent(e.id));
  $$('.evr').forEach(r => r.classList.toggle('sel', r.dataset.ev === e.id));
}
function openEvent(e){ if (!e) return; focusEvent(e); showInfo(() => infoEvent(e), {key: 'e' + e.id}); }
function primaryLabel(d){
  const ls = (d.label_ids || []).map(i => byId[i]).filter(Boolean);
  return ls.find(o => o.a === 'main' && o.c !== 'D') || ls.find(o => o.c !== 'D') || ls[0] || null;
}
function openPlace(key, fly = true){
  const d = DOSS[key]; if (!d) return;
  const o = primaryLabel(d);
  if (o) selectLabel(o, fly, {info: false});
  else if (d.lat != null && GEOREF){ const p = ll2px(d.lon, d.lat); if (p){ const b = [p[0] - 30, p[1] - 30, p[0] + 30, p[1] + 30]; setHighlight(b, placeTitle(d), d.names && d.names.modern_en, {point: true}); if (fly) flyTo(b); } }
  setHash('place=' + encodeURIComponent(key));
  showInfo(() => infoPlace(key), {key: 'p' + key});
}

/* ---------------- Info pane ---------------- */
const INFO = {stack: [], cur: null};
function showInfo(fn, {key} = {}){
  if (INFO.cur && INFO.cur.key === key && key) INFO.cur.fn = fn;
  else { if (INFO.cur) INFO.stack.push(INFO.cur); INFO.cur = {fn, key}; if (INFO.stack.length > 40) INFO.stack.shift(); }
  paintInfo(); setTab('info');
  $('#pane-info').scrollTop = 0;
}
function paintInfo(){
  let h;
  try { h = INFO.cur ? INFO.cur.fn() : ''; } catch (err){ console.error(err); h = `<p class="hint pad">Could not show this item (${esc(err.message)}).</p>`; }
  $('#infoBody').innerHTML = h || `<div class="empty"><svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7.5"/><path d="M10 9v5M10 6.2v.1"/></svg>
    <p>Click anything on the map, a place, a label, an army line, a stage area, or pick an item in the lists. Its story appears here.</p></div>`;
  paintInfoBack();
}
function paintInfoBack(){
  const b = $('#infoBack');
  b.hidden = !INFO.cur;
  b.textContent = INFO.stack.length ? '← Back' : '← ' + TAB_NAME[PREV_TAB];
}
function infoBack(){
  if (INFO.stack.length){ INFO.cur = INFO.stack.pop(); paintInfo(); }
  else setTab(PREV_TAB);
}
const ihead = (kicker, title, sub, extra = '') => `<header class="ih"><div class="ik">${kicker}</div><h2 class="it">${esc(title)}</h2>${sub ? `<div class="is">${sub}</div>` : ''}${extra}</header>`;
const isec = (t, body, cls = '') => body ? `<section class="isec ${cls}"><h3 class="sh">${t}</h3>${body}</section>` : '';
const para = s => s ? `<p class="ip">${typeof lk === 'function' ? lk(s) : esc(s)}</p>` : '';
const lkx = s => typeof lk === 'function' ? lk(s) : esc(s);
// sources: collapsed by default
const srcSec = a => (a || []).length ? `<details class="isec src-d"><summary class="sh">Sources <em>${a.length}</em></summary><ul class="src">${links(a)}</ul></details>` : '';
function links(a){
  return (a || []).filter(Boolean).map(u => { let t = u; try { t = decodeURI(u); } catch (_){} return `<li><a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(t.replace(/^https?:\/\/(www\.)?/, '').slice(0, 90))}</a></li>`; }).join('');
}
const chipL = o => `<button class="chip" data-label="${o.id}" title="${esc(AREA_LONG[o.a])}"><i style="background:${CATS[o.c].col}"></i><span>${esc(o.t.slice(0, 28))}</span><em>${esc(AREAS[o.a])}</em></button>`;
const chipF = fb => `<button class="chip" data-feat="${fb.id}"><i style="background:${fb.l.color}"></i><span>${esc(featTitle(fb).slice(0, 40))}</span></button>`;
function placeTitle(d){ const n = d.names || {}; return n.map_el || n.modern_local || n.modern_en || '?'; }
function placeEvents(key, o){
  const d = DOSS[key] || {}, set = new Set();
  EVENTS.forEach(e => { if (e.place_key === key || (e.place_keys || []).includes(key)) set.add(e); });
  (d.timeline || []).forEach(t => t.event_id && evById[t.event_id] && set.add(evById[t.event_id]));
  (d.key_event_ids || []).forEach(i => evById[i] && set.add(evById[i]));
  (d.label_ids || []).forEach(i => (byId[i] && byId[i].ev || []).forEach(e => set.add(e)));
  if (o) (o.ev || []).forEach(e => set.add(e));
  return [...set].sort((a, b) => evDate(a).localeCompare(evDate(b)));
}
function infoPlace(key, o, opts = {}){
  const d = DOSS[key]; if (!d) return '';
  if (typeof KB !== 'undefined') KB.self = {kind: 'place', target: key};
  const n = d.names || {}, title = placeTitle(d);
  const alt = [n.modern_en, n.modern_local, n.ottoman_tr && 'Ott. ' + n.ottoman_tr, n.bulgarian && 'Bg. ' + n.bulgarian, ...(n.other || [])].filter((x, i, a) => x && x !== title && a.indexOf(x) === i);
  const isCountry = d.type === 'country' || CTRL[key];
  const col = CTRL[key];
  let h = opts.embedded ? `<div class="embed-sep"></div>` : '';
  h += ihead(`${esc(d.type || 'place')}${d.country_today ? ' · today ' + esc(d.country_today) : ''}${d.importance ? ` · <span class="imp" title="importance ${d.importance}/5">${'●'.repeat(d.importance)}${'○'.repeat(5 - d.importance)}</span>` : ''}`,
    title, alt.length ? esc(alt.join(' · ')) : '', col ? `<span class="ctrl-bar" style="background:${col}"></span>` : '');
  h += `<div class="iact">${primaryLabel(d) ? `<button class="btn" data-label="${primaryLabel(d).id}">Show on the map</button>` : ''}${d.lat != null ? `<span class="coord">${(+d.lat).toFixed(2)}°N ${(+d.lon).toFixed(2)}°E</span>` : ''}</div>`;
  h += para(tx(d, 'overview')).replace('class="ip"', 'class="ip lead"');
  if (isCountry){
    h += isec('War aims', para(tx(d, 'war_aims')));
    if ((d.commanders || []).length) h += isec('Commanders', `<ul class="kv">${d.commanders.map(c => `<li><b>${esc(c.name)}</b><span>${esc(c.role || '')}</span></li>`).join('')}</ul>`);
    if ((d.armies || []).length) h += isec('Armies', `<ul class="kv">${d.armies.map(a => `<li><b>${esc(a.name)}</b><span>${esc([a.commander, a.theatre].filter(Boolean).join(' · '))}</span></li>`).join('')}</ul>`);
    h += isec('Gains &amp; losses', para(tx(d, 'gains_losses')));
  }
  const eras = [['before_1912', 'Before 1912'], ['war1', 'First Balkan War'], ['war2', 'Second Balkan War'], ['after_1913', 'After 1913']].map(([k, t]) => [t, tx(d, k), k]).filter(x => x[1]);
  if (eras.length) h += isec('Through the wars', `<ol class="eras">${eras.map(([t, s, k]) => `<li class="era-${k}"><b>${t}</b><p>${lkx(s)}</p></li>`).join('')}</ol>`);
  if ((d.timeline || []).length) h += isec('Timeline', `<ol class="vtl">${d.timeline.map(t => {
    const e = t.event_id && evById[t.event_id];
    return `<li${e ? ` data-ev="${esc(e.id)}" class="link"` : ''}><span class="vtl-d">${esc(fmtD(t.date_os))}${(g => g && g !== fmtD(t.date_os) ? `<i>${esc(g)}</i>` : '')(fmtD(t.date_greg || gregOf(t.date_os)))}</span><span class="vtl-t">${lkx(t['text_' + LANG] || t.text_en || t.text_el || (e ? evTitle(e) : ''))}${e ? ' ' + vbadge(e.verified) : ''}</span></li>`; }).join('')}</ol>`);
  const evs = placeEvents(key, o);
  if (evs.length) h += isec(`Events (${evs.length})`, `<div class="evl">${evs.map(evRow).join('')}</div>`);
  if (o) h += labelBits(o);
  const ls = (d.label_ids || []).map(i => byId[i]).filter(x => x && x !== o);
  if (ls.length) h += isec('On the sheet', `<div class="chips">${ls.slice(0, 30).map(chipL).join('')}</div>`);
  if (d.stats && (d.stats.population_1910s || d.stats.notes)) h += isec('Figures', `<p class="ip small">${d.stats.population_1910s ? 'Population (1910s): <b>' + esc(d.stats.population_1910s) + '</b>. ' : ''}${esc(d.stats.notes || '')}</p>`);
  if (typeof backlinks === 'function') h += backlinks('place', key);
  if ((d.sources || []).length) h += srcSec(d.sources);
  return h;
}
// details that belong to the printed label itself
function labelBits(o){
  let h = '';
  if (o.c === 'D'){
    h += `<div class="krow"><span>Printed (Old Style)</span><b>${esc(o.t)}</b></div>`;
    if (o.g) h += `<div class="krow"><span>Modern calendar</span><b>${esc(fmtD(o.g))}</b></div>`;
    if (o.p){ const t = LABELS.find(x => x.t === o.p && x.c !== 'D' && x.a === o.a); h += `<div class="krow"><span>Place</span>${t ? `<button class="link-btn" data-label="${t.id}">${esc(o.p)}</button>` : `<b>${esc(o.p)}</b>`}</div>`; }
  }
  if (o.dates && o.dates.length) h += isec('Dates printed here', `<div class="chips">${o.dates.map(i => `<button class="chip red" data-label="${i}">${esc(byId[i].t)}${byId[i].g ? `<em>${esc(fmtD(byId[i].g))}</em>` : ''}</button>`).join('')}</div>`);
  if (o.n) h += `<div class="note">⚠ ${esc(o.n)}</div>`;
  if (o.feats && o.feats.length) h += isec('On the vector layers', `<div class="chips">${o.feats.slice(0, 16).map(chipF).join('')}</div>`);
  return h;
}
function infoLabel(o){
  if (o.pk && DOSS[o.pk]) return infoPlace(o.pk, o);
  const c = CATS[o.c];
  let h = ihead(`${esc(c.n)} · ${esc(AREA_LONG[o.a])}`, labelText(o), esc(modernName(o)));
  h += `<div class="iact"><button class="btn" data-label="${o.id}">Show on the map</button></div>`;
  h += labelBits(o);
  const same = LABELS.filter(x => x !== o && x.t === o.t && x.c === o.c);
  if (same.length) h += isec('Same name elsewhere on the sheet', `<div class="chips">${same.map(chipL).join('')}</div>`);
  if (o.hist) h += isec('History behind this label', para(LANG === 'el' ? o.hist.summary_el || o.hist.summary_en : o.hist.summary_en || o.hist.summary_el));
  const evs = (o.ev || []);
  if (evs.length) h += isec(`Events (${evs.length})`, `<div class="evl">${evs.map(evRow).join('')}</div>`);
  if (!o.hist && !evs.length && !o.place) h += `<p class="hint">No research notes for this label yet.</p>`;
  h += `<p class="foot">Box in the merged scan: ${o.b.join(', ')} · label #${o.id}</p>`;
  return h;
}
function infoEvent(e){
  if (typeof KB !== 'undefined') KB.self = {kind: 'event', target: e.id};
  const ph = e.phase_id && phById[e.phase_id];
  let h = ihead(`${esc(warName(e.war) || (e.inset ? 'Treaty / settlement' : ''))}${evFront(e) ? ' · ' + esc(frontName(evFront(e))) : ''}`, evTitle(e),
    LANG === 'el' ? esc(e.title_en || '') : esc(e.title_el || ''));
  h += `<div class="idate">${dualDate(e.date_os, e.date_greg, e.date_os_end, e.date_greg_end)}</div>`;
  if (e.history_date_os && e.history_date_os !== e.date_os) h += `<div class="krow warnrow"><span>Historians date it</span><b>${dualDate(e.history_date_os, e.history_date_greg)}</b></div>`;
  if ((e.armies || []).length) h += `<div class="pills">${e.armies.map(a => `<span class="army-pill"><i style="background:${armyCol(a)}"></i>${esc(ARMY_NAME[a] || a)}</span>`).join('')}</div>`;
  const pks = eventPlaceKeys(e), pk = pks.length === 1 ? pks[0] : e.place_key && DOSS[e.place_key] ? e.place_key : null, o = eventLabel(e);
  h += `<div class="iact"><button class="btn" data-evmap="${esc(e.id)}">Show on the map</button>${pk ? `<button class="btn ghost" data-place="${esc(pk)}">${esc(placeTitle(DOSS[pk]))} — dossier</button>` : o ? `<button class="btn ghost" data-label="${o.id}">${esc(o.t)}</button>` : ''}</div>`;
  h += para(evText(e)).replace('class="ip"', 'class="ip lead"');
  if (typeof battleCardHTML === 'function') h += battleCardHTML(e.id);   // battles.js: rich battle card
  if (e.result) h += `<div class="krow"><span>Result</span><b>${esc(e.result)}</b></div>`;
  h += isec('Why it mattered', para(tx(e, 'significance')));
  if ((e.commanders || []).length) h += isec('Commanders', `<ul class="kv">${e.commanders.map(c => `<li><b>${lkx(c.name)}</b><span>${esc(ARMY_NAME[c.side] || ctrlName(ctrlKey(c.side)) || c.side || '')}</span></li>`).join('')}</ul>`);
  if (e.forces || e.casualties) h += isec('Forces &amp; losses', (e.forces ? `<div class="krow"><span>Forces</span><b>${esc(e.forces)}</b></div>` : '') + (e.casualties ? `<div class="krow"><span>Casualties</span><b>${esc(e.casualties)}</b></div>` : ''));
  if (ph) h += isec('Phase', `<button class="link-btn" data-phase="${esc(ph.id)}">${esc(tx(ph, 'title'))}</button><p class="ip small">${esc(dateRange(ph.date_os_start, ph.date_os_end))} O.S.</p>`);
  h += isec('On the map', `${evMapNote(e) ? `<p class="ip small">${esc(evMapNote(e))}</p>` : ''}${!o && pks.length > 1 ? `<div class="chips">${pks.map(k => `<button class="chip" data-place="${esc(k)}">${esc(placeTitle(DOSS[k]))}</button>`).join('')}</div>` : ''}${e.map_text ? `<div class="krow"><span>Printed</span><b>${esc(e.map_text)}</b></div>` : ''}<div class="krow"><span>Check</span>${vbadge(e.verified)}</div>${e.verification_note ? `<p class="ip small">${esc(e.verification_note)}</p>` : ''}${e.verification_en ? `<details class="more"><summary>English-language sources</summary><p class="ip small">${esc(e.verification_en)}</p></details>` : ''}${e.history_note ? `<p class="ip small">${esc(e.history_note)}</p>` : ''}`);
  const rel = (e.related_event_ids || []).map(i => evById[i]).filter(Boolean);
  if (rel.length) h += isec('Related events', `<div class="evl">${rel.map(evRow).join('')}</div>`);
  const ls = [...new Set([...(e.label_ids || []), e.date_label_id])].map(i => byId[i]).filter(Boolean);
  if (ls.length) h += isec('Labels', `<div class="chips">${ls.map(chipL).join('')}</div>`);
  const src = [...(e.sources || []), ...(e.sources_en || [])];
  if (typeof backlinks === 'function') h += backlinks('event', e.id);
  if (src.length) h += srcSec([...new Set(src)]);
  return h;
}
function infoFeature(fb){
  const p = fb.f.properties, l = fb.l;
  if (typeof KB !== 'undefined') KB.self = l.adv && p.route_id ? {kind: 'route', target: p.route_id} : null;
  const ls = (p.label_ids || []).map(i => byId[i]).filter(Boolean);
  let h;
  if (l.adv){
    const warT = `${l.war === 1 ? 'First' : 'Second'} Balkan War`, warEl = `${l.war === 1 ? 'Α΄' : 'Β΄'} Βαλκανικός πόλεμος`;
    const named = !!(p.name_en || p.name_el);
    h = ihead(`Army route · ${warT}${p.printed === false ? ' · <span class="added-tag" title="Not drawn on the printed map; added from historical sources">added</span>' : ''}`,
      named ? tx(p, 'name') : `${ARMY_NAME[l.army] || l.army} army`,
      esc(named ? (LANG === 'el' ? p.name_en || '' : p.name_el || '') : `${ARMY_NAME_EL[l.army] || ''} στρατός · ${warEl}`),
      `<div class="lswbig">${lineSwatch(l.color, String(p.line_style || '').startsWith('dotted') ? 'dot' : l.war === 2 ? 'w2' : '')}</div>`);
    if (p.date_os_start || p.date_greg_start) h += `<div class="idate">${dualDate(p.date_os_start, p.date_greg_start, p.date_os_end, p.date_greg_end)}</div>`;
    h += `<div class="pills"><span class="army-pill"><i style="background:${l.color}"></i>${esc(ARMY_NAME[l.army] || l.army)} army</span></div>`;
    const form = tx(p, 'formation');
    if (form) h += `<div class="krow"><span>Formation</span><b>${esc(form)}</b></div>`;
    if (p.commander) h += `<div class="krow"><span>Commander</span><b>${lkx(p.commander)}</b></div>`;
    h += para(tx(p, 'summary')).replace('class="ip"', 'class="ip lead"');
    h += isec('Outcome', para(tx(p, 'outcome')));
    const route = ROUTES.get(fb.route) || [fb];
    // the way, town by town
    const via = (p.via || []).filter(Boolean);
    const keyName = k => String(k).replace(/^river_/, 'river ').replace(/_/g, ' ').replace(/(^|\s)\w/g, c => c.toUpperCase());
    if (via.length) h += isec('The way', `<ol class="via">${via.map(k => DOSS[k] ? `<li><button class="link-btn" data-place="${esc(k)}">${esc(placeTitle(DOSS[k]))}</button><span>${esc((DOSS[k].names || {}).modern_en || '')}</span></li>` : `<li><b>${esc(keyName(k))}</b></li>`).join('')}</ol>`);
    const rls = [...new Set(route.flatMap(x => (x.f.properties.label_ids || []).map(i => byId[i]).filter(Boolean)))];
    if (rls.length) h += isec(via.length ? 'Printed along the route' : 'Places along the route', `<div class="chips">${rls.map(chipL).join('')}</div>`);
    const own = route.flatMap(x => (x.f.properties.event_ids || []).map(i => evById[i]).filter(Boolean));
    const near = rls.flatMap(o => o.ev || []).filter(e => !(e.armies || []).length || e.armies.some(a => a === l.army || (l.army === 'turkish' && a === 'ottoman')));
    const evs = [...new Set([...own, ...(own.length ? [] : near)])].sort((a, b) => evDate(a).localeCompare(evDate(b)));
    if (evs.length) h += isec(`Battles &amp; events on this route (${evs.length})`, `<div class="evl">${evs.map(evRow).join('')}</div>`);
    h += `<div class="krow"><span>On the print</span><b>${p.printed === false ? 'not drawn — added from historical sources' : esc((p.line_style || '—') + (p.arrow && p.arrow !== 'none' ? ', with arrowhead' : ''))}</b></div>`;
    if (p.confidence != null) h += `<div class="krow"><span>Confidence</span><b>${Math.round(p.confidence * 100)}%</b></div>`;
    if (p.route_id && typeof backlinks === 'function') h += backlinks('route', p.route_id);
    if ((p.sources || []).length) h += srcSec(p.sources);
    h += `<p class="ip small muted">The print notes: «Όλαι αι γραμμαί κατευθύνσεως αφορούν μόνον προελάσεις στρατευμάτων» — the direction lines show troop advances only.</p>`;
  } else {
    h = ihead(esc(l.title_el ? `${l.title} · ${l.title_el}` : l.title), featTitle(fb), esc(p.kind || ''));
    const hasHist = (p.event_ids || []).length > 0;
    if (p.note && !hasHist) h += `<p class="ip small">${esc(p.note)}</p>`;
    if (p.confidence != null && !hasHist) h += `<div class="krow"><span>Tracing confidence</span><b>${Math.round(p.confidence * 100)}%</b></div>`;
    if (ls.length) h += isec(hasHist ? 'On the map' : 'Labels', `<div class="chips">${ls.map(chipL).join('')}</div>`);
    const own = (p.event_ids || []).map(i => evById[i]).filter(Boolean);
    const evs = own.length ? own : [...new Set(ls.flatMap(o => o.ev || []))];
    if (own.length) h = h.replace('</header>', `</header>${own[0] ? `<div class="idate">${dualDate(own[0].date_os, own[0].date_greg, own[0].date_os_end, own[0].date_greg_end)}</div>` : ''}`);
    if (own.length && evText(own[0])) h += para(evText(own[0])).replace('class="ip"', 'class="ip lead"');
    if (typeof battleCardsHTML === 'function' && (own.length || l.type === 'battles' || l.type === 'naval_battles')) h += battleCardsHTML(evs.map(e => e.id));   // battles.js
    if (evs.length) h += isec(`Events (${evs.length})`, `<div class="evl">${evs.map(evRow).join('')}</div>`);
  }
  return h;
}
function infoStageFeature(f, s){
  const p = f.properties || {};
  let h = ihead(`Stage · ${esc(fmtD(s.date_os))} O.S.`, stageFeatTitle(f), esc(stageTxt(s, 'title')));
  if (p.kind === 'control'){ const k = ctrlKey(p.controller); h += `<div class="krow"><span>Held by</span><b><i class="dot" style="background:${CTRL[k] || '#aaa'}"></i>${esc(ctrlName(k, LANG) || p.controller || '')}</b></div>`; }
  if (p.kind === 'change') h += `<div class="krow"><span>Changed hands</span><b>${esc(ctrlName(ctrlKey(p.from), LANG) || p.from)} → ${esc(ctrlName(ctrlKey(p.to), LANG) || p.to)}</b></div>`;
  if (p.kind === 'siege') h += `<div class="krow"><span>Besieger</span><b>${esc(ctrlName(ctrlKey(p.besieger), LANG) || p.besieger || '')}</b></div><div class="krow"><span>Defender</span><b>${esc(ctrlName(ctrlKey(p.defender), LANG) || p.defender || '')}</b></div>`;
  if (p.note) h += `<p class="ip small">${esc(p.note)}</p>`;
  const evs = (p.event_ids || []).map(i => evById[i]).filter(Boolean);
  if (evs.length) h += isec('Events', `<div class="evl">${evs.map(evRow).join('')}</div>`);
  h += `<div class="iact"><button class="btn ghost" data-stage="${esc(s.id)}">Open this stage in the Timeline</button></div>`;
  return h;
}

/* ---------------- one delegated click handler for all links in the sidebar ---------------- */
function initPanel(){
  $$('#tabs [data-tab]').forEach(b => b.onclick = () => setTab(b.dataset.tab));
  $$('#langSeg [data-lang]').forEach(b => b.onclick = () => setLang(b.dataset.lang));
  $('#infoBack').onclick = infoBack;
  $('#sideHide').onclick = () => isNarrow() ? setSheet('peek') : setSide(false);
  $('#sideShow').onclick = () => isNarrow() ? setSheet($('#side').dataset.sheet === 'peek' ? 'half' : 'peek') : setSide(!document.body.classList.contains('side-off') ? false : true);
  if (localStorage.getItem('bw.side') === 'off' && !isNarrow()) document.body.classList.add('side-off');
  initSheet();
  $('#side').addEventListener('click', e => {
    const a = e.target.closest('[data-label],[data-ev],[data-place],[data-feat],[data-stage],[data-evmap],[data-phase]');
    if (!a) return;
    const d = a.dataset;
    if (d.label != null){ const o = byId[d.label]; if (o){ if (TAB === 'info' && a.classList.contains('btn')) flyTo(o.b); else selectLabel(o, true); } }
    else if (d.evmap){ focusEvent(evById[d.evmap]); if (isNarrow()) setSheet('peek'); }
    else if (d.ev){ openEvent(evById[d.ev]); }
    else if (d.place) openPlace(d.place, true);
    else if (d.feat != null){ const fb = FEATS[+d.feat]; if (fb){ if (!fb.l.on){ setLayer(fb.l, true); vshow(); syncLayerUI(); } flyTo(fb.b); openFeature(fb); } }
    else if (d.stage){ const s = STG.byId[d.stage]; if (s){ setTab('events'); showStage(s.area, STG.list[s.area].indexOf(s)); } }
    else if (d.phase){ const ph = phById[d.phase]; if (ph && typeof TL !== 'undefined'){ TL.war = +ph.war === 2 ? 2 : 1; TL.front = 'all'; } setTab('events'); const h = ph && $(`.tlx-phh[data-ph="${ph.id}"]`); if (h) h.scrollIntoView({block: 'start'}); }
  });
  addEventListener('keydown', e => {
    if (e.target.matches('input,select,textarea') && e.key !== 'Escape') return;
    if (e.key === '/'){ e.preventDefault(); setTab('places'); openPlaceSearch(); }
    if (e.key === 'Escape'){ if (document.activeElement === $('#search')){ closePlaceSearch(); } else { clearSelection(); SELE = null; SELF = null; setHash(''); } document.activeElement.blur(); }
  });
}
function setLang(l){
  LANG = 'el';
  $$('#langSeg [data-lang]').forEach(b => b.classList.toggle('on', b.dataset.lang === LANG));
  paintInfo(); renderEvents(); renderTimeline(); if (STG.on) drawStage();
  if (typeof PLAYBACK !== 'undefined' && PLAYBACK.on){ pbBar(); PLAYBACK.nowKey = ''; pbPaint(); }
  if (typeof renderTours === 'function' && TAB === 'tours') renderTours();
}
