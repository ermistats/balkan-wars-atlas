/* tools.js: Map tools (the popover at the top right): which map (a segmented control), map style, the "On the map" toggle
   tiles, then the accordions (all layers, names by kind, scan, data).
   Moved out of panel.js in the Dec 2026 structure round */
'use strict';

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
  // Esc closes the popover and nothing under it (the panel's Esc would clear the selection too). A running tour (window
  // capture) and the timeline's popovers (registered earlier) take Esc first
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || t.hidden) return;
    openTools(false); e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  const MODE_T = {digital: 'Digital', paper: 'Paper', blend: 'Blend'}, FOC_T = {all: 'Whole sheet', main: 'Main map', inset1878: 'Inset 1878', inset1913: 'Inset 1913'};
  const sync = () => {};
  new MutationObserver(sync).observe(document.body, {attributes: true, attributeFilter: ['data-mode', 'data-focus']});
  sync();
  openTools(false);
}

/* ---------------- Map pane ---------------- */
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
  // Show: the map choices (sheets.js builds the buttons) read as one segmented control (controls.css #mapbar)
  const mb = $('#mapbar'); if (mb){ mb.classList.add('seg-map'); mb.setAttribute('role', 'group'); }
  $$('#modeSeg [data-mode]').forEach(b => b.onclick = () => setMode(b.dataset.mode));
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
// one UI icon per tile (stroke = currentColor; these are not the map's symbols)
const QUICK_ICON = {
  armies: '<path d="M3 15c3-1 4.5-4 7-6.5S14.5 5 17 5"/><path d="m13.5 3.5 3.5 1.5-1.5 3.5"/>',
  ops: '<path d="m4.5 4.5 11 11M15.5 4.5l-11 11"/><path d="M3.5 7V3.5H7M16.5 7V3.5H13"/>',
  towns: '<circle cx="10" cy="10" r="6"/><circle cx="10" cy="10" r="2" fill="currentColor"/>',
  physical: '<path d="M2.5 8c2-1.6 3.5-1.6 5 0s3 1.6 5 0 3.5-1.6 5 0M2.5 13c2-1.6 3.5-1.6 5 0s3 1.6 5 0 3.5-1.6 5 0"/>'
};
function buildQuickToggles(){
  const el = $('#quickToggles'); if (!el) return;
  // toggle tiles: the checkbox stays inside its label, so a click anywhere on the tile flips it
  el.innerHTML = QUICK.map(([k, t]) => `<label class="qt" data-qk="${k}"><input type="checkbox" data-q="${k}"><span class="qt-i"><svg viewBox="0 0 20 20" aria-hidden="true">${QUICK_ICON[k] || ''}</svg></span><span class="qt-t">${esc(t)}</span></label>`).join('');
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
