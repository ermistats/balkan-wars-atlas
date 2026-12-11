/* bsunit.js (3.27): a unit of a battle story, clicked or tapped, opens its card beside it: what it is, who led it, how
   strong it was, where it came from (history/battle_stories/src: roster, researched), its state in this step, the move
   it makes in this step (from, by, to, how far, and what it was: desc_el), and its course through the whole battle,
   step by step (a dot per step; a click goes to that step). While the card is open the unit and its moves stand out,
   and a dashed trail shows where it has been since it came onto the field. The card follows the unit as the map moves
   and the steps change; it works the same over the 3D terrain (terrain3d.js gives it the unit's place on screen). */
'use strict';

const BU = {id: null, el: null, raf: 0, last: '', anchor: null};
const BU_ECH = {army: 'Στρατιά', corps: 'Σώμα στρατού', division: 'Μεραρχία', brigade: 'Ταξιαρχία', regiment: 'Σύνταγμα',
  battalion: 'Τάγμα', detachment: 'Απόσπασμα', group: 'Ομάδα', fort: 'Οχυρό', ship: 'Πλοίο'};
const BU_TYPE = {infantry: 'πεζικό', cavalry: 'ιππικό', artillery: 'πυροβολικό', hq: 'στρατηγείο', fort: 'οχυρό', ship: 'πολεμικό πλοίο',
  fleet: 'στόλος', irregulars: 'άτακτοι και εθελοντές', engineers: 'μηχανικό'};
const BU_ST = {holding: 'Κρατά τη θέση του', advancing: 'Προχωρεί', attacking: 'Επιτίθεται', withdrawing: 'Υποχωρεί', reserve: 'Σε εφεδρεία',
  firing: 'Βάλλει', besieged: 'Πολιορκείται', routed: 'Διαλύθηκε', surrendered: 'Παραδόθηκε'};
const BU_MV = {advance: 'Προέλαση', attack: 'Επίθεση', withdrawal: 'Υποχώρηση', pursuit: 'Καταδίωξη', sortie: 'Έξοδος', landing: 'Απόβαση', feint: 'Αντιπερισπασμός'};

// what kind of unit, in words: «Σύνταγμα πεζικού», «Μεραρχία», «Οχυρό», «Πολεμικό πλοίο»
function buKind(u){
  const e = BU_ECH[u.echelon], t = BU_TYPE[u.type];
  if (u.type === 'fort' || u.type === 'ship' || u.type === 'fleet') return t ? t[0].toUpperCase() + t.slice(1) : (e || '');
  if (u.type === 'hq') return e ? `Στρατηγείο · ${e}` : 'Στρατηγείο';
  if (e && t && u.type !== 'infantry') return `${e} · ${t}`;
  return e || (t ? t[0].toUpperCase() + t.slice(1) : '');
}
const buSideName = (t, k) => { const s = (t.sides || []).find(q => q.key === k); return (s && s.name_el) || ARMY_NAME[k] || k || ''; };
// the unit in each step of the story, and its moves there
function buTrack(t, id){
  return t.steps.map(s => ({u: (s.units || []).find(q => q.id === id) || null, mv: (s.moves || []).filter(m => m.unit === id)}));
}
function buMoveHTML(m){
  const kind = BU_MV[m.kind] || 'Κίνηση';
  const km = m.km ? ` · ≈ ${m.km >= 10 ? Math.round(m.km) : String(m.km).replace('.', ',')} χλμ.` : '';
  const route = m.from_el || m.to_el ? `<p class="uc-route">${m.from_el ? `<span>${esc(m.from_el)}</span>` : ''}${(m.via_el || []).map(v => `<i>μέσω</i><span>${esc(v)}</span>`).join('')}${m.to_el ? `<b aria-hidden="true">→</b><span>${esc(m.to_el)}</span>` : ''}</p>` : '';
  return `<div class="uc-mv k-${esc(m.kind || 'advance')}"><div class="uc-mvh"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 10h12M11 5.5 15.5 10 11 14.5"/></svg>${esc(kind)}${km}</div>${route}${m.desc_el ? `<p class="uc-desc">${esc(m.desc_el)}</p>` : ''}</div>`;
}
function buHTML(t, i, id){
  if (id.startsWith('w:')) return typeof w3HTML === 'function' ? w3HTML(t, i, id.slice(2)) : '';   // a fortification (works3d.js)
  const tr = buTrack(t, id), cur = tr[i].u; if (!cur) return '';
  const first = tr.findIndex(x => x.u), last = tr.length - 1 - [...tr].reverse().findIndex(x => x.u);
  const r = (t.roster || {})[id] || {}, name = r.full_el || cur.name_el || '';
  const col = armyCol(cur.side) || '#666';
  const chips = [`<span class="uc-st st-${esc(cur.status || 'x')}">${esc(BU_ST[cur.status] || '')}</span>`];
  if (first === i && i > 0) chips.push('<span class="uc-new">Φτάνει στο πεδίο σε αυτό το βήμα</span>');
  else if (first === i && i === 0) chips.push('<span class="uc-old">Στο πεδίο από την αρχή</span>');
  if (last === i && i < tr.length - 1) chips.push('<span class="uc-old">Τελευταία εμφάνιση</span>');
  const row = (k, v) => v ? `<dt>${k}</dt><dd>${esc(v)}</dd>` : '';
  const dl = row('Διοικητής', r.commander_el) + row('Δύναμη', r.strength_el) + row('Υπάγεται', r.parent_el) + row('Θέση', cur.at_el) + row('Προέλευση', r.origin_el);
  const mv = tr[i].mv.map(buMoveHTML).join('');
  // the whole battle: a dot per step (its state then; a ring when it moved), the current one marked
  const dots = tr.map((x, k) => x.u
    ? `<button class="ut-d st-${esc(x.u.status || 'x')}${k === i ? ' on' : ''}${x.mv.length ? ' mv' : ''}" data-uc="go" data-i="${k}" title="${esc(`Βήμα ${k + 1}: ${BU_ST[x.u.status] || ''}${x.mv.length ? ' · ' + x.mv.map(m => (BU_MV[m.kind] || 'κίνηση').toLowerCase()).join(', ') : ''}`)}" aria-label="Βήμα ${k + 1}"></button>`
    : `<span class="ut-d no" title="Βήμα ${k + 1}: δεν είναι στο πεδίο"></span>`).join('');
  const span = first === last ? `Στο πεδίο μόνο στο βήμα ${first + 1}` : `Στο πεδίο στα βήματα ${first + 1}–${last + 1}`;
  return `<header class="uc-h"><svg class="uc-sym" viewBox="-21 -19 42 34" aria-hidden="true"></svg>
      <div class="uc-tt"><b>${esc(name)}</b><span>${esc([buKind(cur), buSideName(t, cur.side)].filter(Boolean).join(' · '))}</span></div>
      <button class="uc-x" data-uc="x" title="Κλείσιμο" aria-label="Κλείσιμο"><svg viewBox="0 0 20 20"><path d="m5 5 10 10M15 5 5 15"/></svg></button></header>
    <div class="uc-body" style="--c:${col}">
      <div class="uc-chips">${chips.join('')}</div>
      ${dl ? `<dl class="uc-dl">${dl}</dl>` : ''}
      ${mv ? `<section class="uc-sec"><h4>Η κίνηση σε αυτό το βήμα</h4>${mv}</section>` : ''}
      ${r.role_el ? `<section class="uc-sec"><h4>Στη μάχη</h4><p class="uc-role">${esc(r.role_el)}</p></section>` : ''}
      ${buWorkLink(t, i, cur)}
      <section class="uc-sec uc-trk"><h4>${esc(span)}</h4><div class="ut-row">${dots}</div></section>
    </div>`;
}
// a garrison standing on a fortification: a link to the fortification's card (3D, where the works are drawn)
function buWorkLink(t, i, u){
  if (typeof T3 === 'undefined' || !T3.on || !t.works || typeof w3State !== 'function') return '';
  const w = t.works.find(w => w.xy && w3State(w, i) && Math.hypot(w.xy[0] - u.xy[0], w.xy[1] - u.xy[1]) < Math.max(1.5, (w.size || 0) * .6));
  return w ? `<button class="uc-wlink" data-uc="work" data-w="${esc(w.id)}"><svg viewBox="-21 -19 42 34" aria-hidden="true">${w3Glyph(w)}</svg><span>${esc(w.name_el)}</span><b aria-hidden="true">→</b></button>` : '';
}
function buEnsure(){
  if (BU.el) return BU.el;
  const c = BU.el = document.createElement('section');
  c.className = 'bs-uc'; c.id = 'bsUnit'; c.setAttribute('role', 'dialog'); c.dataset.ui = '';
  c.addEventListener('click', e => {
    const b = e.target.closest('[data-uc]'); if (!b) return;
    if (b.dataset.uc === 'x') buClose();
    else if (b.dataset.uc === 'go' && typeof goStep === 'function'){ goStep(+b.dataset.i); }
    else if (b.dataset.uc === 'work' && typeof w3Open === 'function'){ const n = W3.items.findIndex(x => x.w.id === b.dataset.w); if (n >= 0) w3Open(n); }
  });
  // the reader is busy with the card: the story waits
  c.addEventListener('pointerenter', () => { if (typeof TOUR !== 'undefined') TOUR.hold = true; });
  c.addEventListener('pointerleave', () => { if (typeof TOUR !== 'undefined'){ TOUR.hold = false; if (TOUR.auto && typeof armAuto === 'function') armAuto(); } });
  for (const ev of ['pointerdown', 'wheel', 'dblclick']) c.addEventListener(ev, e => e.stopPropagation(), {passive: true});
  return c;
}
function buOpen(id){
  const t = BS.story, i = BS.idx; if (!t || i < 0) return;
  BU.id = id;
  const c = buEnsure();
  if (c.parentNode !== view) view.appendChild(c);
  buPaint();
}
function buPaint(){
  const t = BS.story, i = BS.idx, c = BU.el; if (!c || !BU.id || !t) return;
  const h = buHTML(t, i, BU.id);
  if (!h){ buClose(); return; }
  c.innerHTML = h; c.hidden = false;
  const cur = t.steps[i].units.find(u => u.id === BU.id);
  const sym = c.querySelector('.uc-sym');
  if (sym && cur && typeof bsUnitSym === 'function'){
    const g = svgEl('g', {class: `bs-u st-${cur.status || 'x'}`}, sym); bsUnitSym(g, cur);
    for (const x of g.querySelectorAll('.bs-ld, .bs-ul, .bs-hit')) x.remove();
  }
  buMark();
  BU.last = '';
  buPlace();
  if (!BU.raf) BU.raf = requestAnimationFrame(buFollow);
}
function buClose(){
  BU.id = null; BU.anchor = null;
  if (BU.el){ BU.el.hidden = true; BU.el.innerHTML = ''; }
  cancelAnimationFrame(BU.raf); BU.raf = 0;
  buMark();
  if (typeof TOUR !== 'undefined'){ TOUR.hold = false; if (TOUR.auto && typeof armAuto === 'function') armAuto(); }
  if (typeof t3Units === 'function') t3Units();
}
// the unit, its moves and its trail stand out; the rest steps back a little
function buMark(){
  if (!BS.g) return;
  const id = BU.id;
  BS.g.classList.toggle('bs-focus', !!id && !id.startsWith('w:'));
  for (const [k, g] of BS.units) g.classList.toggle('sel', k === id);
  for (const g of BS.gm ? BS.gm.children : []) g.classList.toggle('sel', !!id && g.dataset.u === id);
  if (!BS.gtr){ BS.gtr = svgEl('g', {class: 'bs-trail'}); BS.g.insertBefore(BS.gtr, BS.gm); }
  BS.gtr.textContent = '';
  const t = BS.story, i = BS.idx;
  if (typeof T3 !== 'undefined' && T3.on && t && T3.cur){ t3Overlay(t, i, 1); t3Units(); }
  if (!id || !t) return;
  // where it has been since it came onto the field: its place in each step up to this one
  const pts = [];
  for (let k = 0; k <= i; k++){ const u = (t.steps[k].units || []).find(q => q.id === id); if (u){ const p = pts[pts.length - 1]; if (!p || Math.hypot(p[0] - u.xy[0], p[1] - u.xy[1]) > .5) pts.push(u.xy); } }
  if (pts.length < 2) return;
  const u = t.steps[i].units.find(q => q.id === id), g = svgEl('g', {style: `--c:${bsSide(u ? u.side : '')}`}, BS.gtr);
  svgEl('path', {class: 'bs-trl', d: 'M' + pts.map(p => p.join(',')).join(' L')}, g);
  for (const p of pts.slice(0, -1)){ const d = svgEl('g', {class: 'bs-trd'}, g); d.style.transform = `translate(${p[0]}px,${p[1]}px)`; svgEl('circle', {r: 3.2, class: 'bs-s'}, d); }
}
// a new step: the card follows its unit (closed when the unit is no longer on the field)
function buStep(){
  if (!BU.id) return;
  const t = BS.story, wk = BU.id.startsWith('w:') && t && typeof w3Find === 'function' ? w3Find(t, BU.id.slice(2)) : null;
  const ok = t && (wk ? w3State(wk, BS.idx) : t.steps[BS.idx].units.some(u => u.id === BU.id));
  if (ok) buPaint(); else buClose();
}

/* placing: beside the unit (the free area, clear of the panel and the dock); on a phone at the top of the free area */
function buAnchor(){
  if (BU.anchor) return BU.anchor();
  const g = BS.units.get(BU.id), fr = g && g.querySelector('.bs-fr');
  if (!fr) return null;
  const r = fr.getBoundingClientRect(), v = view.getBoundingClientRect();
  return {x0: r.left - v.left, y0: r.top - v.top, x1: r.right - v.left, y1: r.bottom - v.top};
}
function buPlace(){
  const c = BU.el; if (!c || c.hidden) return;
  const a = buAnchor(); if (!a){ return; }
  const R = visibleViewRect(), narrow = isNarrow() || document.body.classList.contains('touchui') && view.clientWidth < 700;
  const key = [Math.round(a.x0), Math.round(a.y0), Math.round(a.x1), Math.round(a.y1), R.x, R.y, R.w, R.h, narrow].join(',');
  if (key === BU.last) return; BU.last = key;
  c.classList.toggle('narrow', narrow);
  if (narrow){
    c.style.left = (R.x + 8) + 'px'; c.style.width = Math.max(240, R.w - 16 - (isNarrow() ? 56 : 0)) + 'px';
    // above the floating story card when there is room for it, else over it
    const tc = typeof TOUR !== 'undefined' && TOUR.card && TOUR.card.parentNode === view && !TOUR.card.classList.contains('tc-off') ? TOUR.card : null;
    const room = tc ? tc.getBoundingClientRect().top - view.getBoundingClientRect().top - R.y - 16 : 0;
    c.style.top = (R.y + 8) + 'px'; c.style.maxHeight = Math.max(180, room >= 170 ? room : R.h * .6) + 'px';
    return;
  }
  c.style.width = ''; c.style.maxHeight = Math.max(200, R.h - 16) + 'px';
  const w = c.offsetWidth, h = c.offsetHeight, gap = 14;
  let left = a.x1 + gap;
  if (left + w > R.x + R.w - 8) left = a.x0 - gap - w;                               // no room on the right: on the left
  if (left < R.x + 8) left = clamp((a.x0 + a.x1) / 2 - w / 2, R.x + 8, Math.max(R.x + 8, R.x + R.w - w - 8));
  const top = clamp((a.y0 + a.y1) / 2 - h / 2, R.y + 8, Math.max(R.y + 8, R.y + R.h - h - 8));
  c.style.left = Math.round(left) + 'px'; c.style.top = Math.round(top) + 'px';
}
function buFollow(){ BU.raf = 0; if (!BU.id) return; buPlace(); BU.raf = requestAnimationFrame(buFollow); }
addEventListener('keydown', e => { if (e.key === 'Escape' && BU.id){ buClose(); e.stopPropagation(); } }, true);
