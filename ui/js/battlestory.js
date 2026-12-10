/* battlestory.js (3.23): the battles step by step. history/battle_stories.json (tools/battle_build.py, from the
   researched files in history/battle_stories/src) holds, per main battle or siege, steps with the units of each side
   (map pixels), their moves, the fronts and fortified lines, and a text. The stories run in the story player
   (tours.js): the card, the step dots, the keys and auto-play are the tours' own; this file draws the battlefield in
   #ovt (#g-bs) and keeps each unit as one element, so a unit glides from its place in one step to the next.
   Sizes are screen-constant through --k (map.js setK), as for the rest of the lettering. */
'use strict';

const BS = {list: [], byEvent: {}, g: null, units: new Map(), story: null, idx: -1};
const BS_ECH = {army: 'XXXX', corps: 'XXX', division: 'XX', brigade: 'X', regiment: 'III', battalion: 'II', detachment: 'I'};
const BS_SWORDS = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4l9.5 9.5M16 4l-9.5 9.5M11.5 15.5l4-4M8.5 15.5l-4-4M14 14l2 2M6 14l-2 2"/></svg>';

async function bsLoad(){
  const j = await getJ('history/battle_stories.json', null);
  const arr = j && Array.isArray(j.stories) ? j.stories : [];
  BS.list = arr.filter(t => t && t.id && Array.isArray(t.steps) && t.steps.length);
  for (const t of BS.list){
    t.kind = 'battle';
    t.title_el = t.title_el || ''; t.cover_el = t.cover_el || '';
    // the tours' own fields: the camera frames the step's battlefield (tourFly), close in
    t.steps.forEach(s => {
      s.title_el = s.title_el || ''; s.text_el = s.text_el || '';
      s.war = t.war;
      s.more_event = t.card_id || (t.event_ids || [])[0];
      if (s.frame) s.focus = {box: s.frame, min_w: 60, min_h: 45, max_s: 4, routes: false};
    });
    for (const id of [t.card_id, ...(t.event_ids || [])]) if (id && !BS.byEvent[id]) BS.byEvent[id] = t.id;
  }
  // a battle page opens its story (panel.js pgBattle / pgEvent: bsBtn)
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-bsgo]'); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    if (typeof startTour === 'function') startTour(b.dataset.bsgo, 0);
  });
  return BS.list;
}

/* ---------------- entry points ---------------- */
function bsBtn(eventId){
  const id = BS.byEvent[eventId]; if (!id) return '';
  // on the battle's own page "the battle"; on a page the story only takes in (a town taken on the way, the armistice)
  // the story's name, so it is clear which battle it opens
  const t = BS.list.find(q => q.id === id), main = t && (t.card_id === eventId || !t.card_id && (t.event_ids || [])[0] === eventId);
  const name = t ? String(t.title_el || '').split(':')[0].trim() : '';
  const lab = main || !name ? 'Η μάχη βήμα βήμα' : `${name} βήμα βήμα`;
  return `<button class="btn bs-go" data-bsgo="${esc(id)}" title="${esc(lab)}: οι μονάδες, οι κινήσεις και οι ώρες στο πεδίο της μάχης">${BS_SWORDS}${esc(lab)}</button>`;
}
// the Stories tab: its own section, after the two wars
function bsListHTML(list, liveTxt, meta){
  const play = '<svg viewBox="0 0 20 20"><path d="M7 4.5 13.5 10 7 15.5z"/></svg>';
  let h = `<div class="tr-sech bs-sech">${BS_SWORDS}Οι μάχες βήμα βήμα<em>${list.length}</em></div>
    <p class="bs-intro">Οι κυριότερες μάχες και πολιορκίες από κοντά: οι μονάδες κάθε πλευράς, οι κινήσεις τους και η εξέλιξη ώρα με την ώρα.</p><ol class="tr-subs bs-list">`;
  for (const t of list){
    const live = TOUR.on && TOUR.cur === t;
    h += `<li class="tr-row bs-row w${esc(String(t.war || ''))}${live ? ' live' : ''}" data-tour="${esc(t.id)}" title="${esc(t.cover_el || '')}">
      <span class="bs-ico">${BS_SWORDS}</span>
      <span class="tr-rt"><b>${esc(t.title_el)}</b>${t.subtitle_el ? `<em>${esc(t.subtitle_el)}</em>` : ''}<i>${live ? liveTxt(t) : meta(t)}</i></span>
      <button class="tr-rgo" data-tgo="${esc(t.id)}" aria-label="${esc('Έναρξη: ' + t.title_el)}">${play}</button></li>`;
  }
  return h + '</ol>';
}
// the card: the two sides, with their colours and commanders
function bsSidesHTML(t){
  const sd = (t.sides || []).filter(s => s && s.key);
  if (!sd.length) return '';
  return `<div class="bs-sides">${sd.map(s => `<span class="bs-side" style="--c:${armyCol(s.key)}"><i></i><b>${esc(s.name_el || ARMY_NAME[s.key] || s.key)}</b>${s.commander_el ? `<em>${esc(s.commander_el)}</em>` : ''}</span>`).join('')}</div>`;
}

/* ---------------- drawing ---------------- */
function bsRoot(){
  if (BS.g || !G.ovt) return BS.g;
  BS.g = svgEl('g', {id: 'g-bs'}, G.ovt);
  BS.gl = svgEl('g', {class: 'bs-lines'}, BS.g);
  BS.gp = svgEl('g', {class: 'bs-places'}, BS.g);
  BS.gm = svgEl('g', {class: 'bs-moves'}, BS.g);
  BS.gh = svgEl('g', {class: 'bs-hot'}, BS.g);
  BS.gu = svgEl('g', {class: 'bs-units'}, BS.g);
  return BS.g;
}
function bsClear(){
  document.body.classList.remove('bstory');
  if (BS.g){ BS.g.remove(); BS.g = null; }
  BS.units.clear(); BS.story = null; BS.idx = -1;
}
const bsSide = k => armyCol(k) || '#666';
// a smooth path through the points (Catmull-Rom as cubic Béziers); two points get a slight bow, as drawn by hand
function bsCurve(p){
  if (p.length === 2){
    const [a, b] = p, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, dx = b[0] - a[0], dy = b[1] - a[1];
    return `M${a[0]},${a[1]} Q${mx - dy * .12},${my + dx * .12} ${b[0]},${b[1]}`;
  }
  let d = `M${p[0][0]},${p[0][1]}`;
  for (let i = 0; i < p.length - 1; i++){
    const p0 = p[Math.max(0, i - 1)], p1 = p[i], p2 = p[i + 1], p3 = p[Math.min(p.length - 1, i + 2)];
    d += ` C${p1[0] + (p2[0] - p0[0]) / 6},${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6},${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`;
  }
  return d;
}
// the direction the path arrives in at its end (from the curve's last control point)
function bsEndAngle(p){
  const b = p[p.length - 1];
  let a = p[p.length - 2];
  if (p.length === 2){ const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, dx = b[0] - a[0], dy = b[1] - a[1]; a = [mx - dy * .12, my + dx * .12]; }
  return Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI;
}
function bsUnitSym(g, u){
  const t = u.type || 'infantry', c = bsSide(u.side);
  const ld = svgEl('g', {class: 'bs-ld', style: `--c:${c}`}, g);
  svgEl('path', {class: 'bs-ldl', d: 'M0,0'}, ld); svgEl('circle', {class: 'bs-ldd', r: 2.6}, ld);
  const s = svgEl('g', {class: 'bs-s'}, g);
  if (t === 'fort'){
    svgEl('path', {class: 'bs-fr', d: 'M0,-12 L11,-4 L7,10 L-7,10 L-11,-4 Z', style: `--c:${c}`}, s);
    svgEl('path', {class: 'bs-mk', d: 'M-4,3 L-4,-2 L-2,-2 L-2,0 L0,0 L0,-2 L2,-2 L2,0 L4,0 L4,-2', style: `--c:${c}`}, s);
  } else if (t === 'ship' || t === 'fleet'){
    svgEl('path', {class: 'bs-fr', d: 'M-16,-2 L16,-2 L11,8 L-12,8 Z', style: `--c:${c}`}, s);
    svgEl('path', {class: 'bs-mk', d: 'M-6,-2 L-6,-8 L4,-8 L4,-2 M-1,-8 L-1,-12', style: `--c:${c}`}, s);
  } else {
    svgEl('rect', {class: 'bs-fr' + (t === 'irregulars' ? ' irr' : ''), x: -15, y: -10, width: 30, height: 20, rx: 2, style: `--c:${c}`}, s);
    const mk = {infantry: 'M-15,-10 L15,10 M-15,10 L15,-10', irregulars: 'M-15,-10 L15,10 M-15,10 L15,-10', cavalry: 'M-15,10 L15,-10',
      engineers: 'M-8,4 L-8,-4 L8,-4 L8,4 M0,-4 L0,4', hq: 'M-15,-10 L-15,10'}[t];
    if (mk) svgEl('path', {class: 'bs-mk', d: mk, style: `--c:${c}`}, s);
    if (t === 'artillery') svgEl('circle', {class: 'bs-dot', r: 4, style: `--c:${c}`}, s);
  }
  const ech = BS_ECH[u.echelon];
  if (ech) svgEl('text', {class: 'bs-ech', y: t === 'fort' ? -15 : -13}, s).textContent = ech;
  const lab = svgEl('text', {class: 'bs-ul', y: t === 'fort' || t === 'ship' || t === 'fleet' ? 22 : 23}, s);
  lab.textContent = u.name_el || '';
  if (u.status === 'routed' || u.status === 'surrendered') svgEl('path', {class: 'bs-x', d: 'M-19,-14 L19,14'}, s);
  if (u.status === 'besieged') svgEl('circle', {class: 'bs-ring', r: 24, style: `--c:${c}`}, s);
}
function bsPlace(p, on, lab){
  const occ = lab && lab.occ;
  const g = svgEl('g', {class: `bs-p k-${p.kind || 'x'}${on ? ' on' : ''}${occ ? ' occ' : ''}`}, BS.gp);
  g.style.transform = `translate(${p.xy[0]}px,${p.xy[1]}px)`;
  const s = svgEl('g', {class: 'bs-s'}, g);
  const k = p.kind;
  if (k === 'hill' || k === 'mountain') svgEl('path', {class: 'bs-pm', d: 'M-4.5,3 L0,-4 L4.5,3 Z'}, s);
  else if (k === 'fort') svgEl('rect', {class: 'bs-pm', x: -3.5, y: -3.5, width: 7, height: 7}, s);
  else if (k === 'pass') svgEl('path', {class: 'bs-pm ln', d: 'M-4,-4 Q-1,0 -4,4 M4,-4 Q1,0 4,4'}, s);
  else if (k === 'bridge') svgEl('path', {class: 'bs-pm ln', d: 'M-5,-2 L5,-2 M-5,2 L5,2'}, s);
  else if (k !== 'river' && k !== 'sea' && k !== 'lake') svgEl('circle', {class: 'bs-pm', r: 2.6}, s);
  if (lab && lab.hide) return;
  const wet = k === 'river' || k === 'sea' || k === 'lake';
  const t = svgEl('text', {class: 'bs-pl', x: lab ? lab.x : wet ? 0 : 7, y: lab ? lab.y : 3.5, 'text-anchor': lab ? lab.a : wet ? 'middle' : 'start'}, s);
  t.textContent = p.name_el;
}

// The layout of one step, in screen px at the scale the step is shown at: every unit symbol (with its size mark above
// and its name below) gets a place where it covers no other, as near its true position as can be, and the names of
// the step's places go where they cover no unit. A unit moved off its position keeps a thin line back to it.
const BS_TW = (() => { let cx = null; return (txt, font) => {
  if (!cx){ cx = document.createElement('canvas').getContext('2d'); }
  cx.font = font; return cx.measureText(txt || '').width;
}; })();
const BS_FU = '650 10.5px system-ui, "Segoe UI", -apple-system, sans-serif', BS_FP = 'italic 600 11.5px "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif';
function bsLayout(t, s, used, ts){
  const boxes = [], out = {units: new Map(), labels: new Map()};
  const hit = b => { let a = 0; for (const o of boxes){ const w = Math.min(b.x1, o.x1) - Math.max(b.x0, o.x0), h = Math.min(b.y1, o.y1) - Math.max(b.y0, o.y0); if (w > 0 && h > 0) a += w * h; } return a; };
  const CAND = [[0, 0]];
  for (let r = 1; r <= 9; r++) for (let a = 0; a < 16; a++){ const th = a / 16 * 2 * Math.PI; CAND.push([Math.round(Math.cos(th) * r * 30), Math.round(Math.sin(th) * r * 21)]); }
  CAND.sort((p, q) => Math.hypot(p[0], p[1] * 1.3) - Math.hypot(q[0], q[1] * 1.3));
  // the hot rings and the arrowheads are kept clear too (not moved)
  for (const id of s.hot || []){ const p = (t.places || []).find(q => q.id === id); if (p){ const x = p.xy[0] * ts, y = p.xy[1] * ts; boxes.push({x0: x - 6, y0: y - 6, x1: x + 6, y1: y + 6}); } }
  for (const u of s.units || []){
    const key = u.id || (u.side + ':' + u.name_el), fort = u.type === 'fort';
    const hw = Math.max(18, BS_TW(u.name_el, BS_FU) / 2 + 3), x = u.xy[0] * ts, y = u.xy[1] * ts;
    const box = (dx, dy) => ({x0: x + dx - hw, x1: x + dx + hw, y0: y + dy - (fort ? 24 : 22), y1: y + dy + 27});
    let best = null;
    for (const [dx, dy] of CAND){ const b = box(dx, dy), a = hit(b); if (!a){ best = [dx, dy, b]; break; } if (!best || a < best[3]) best = [dx, dy, b, a]; }
    boxes.push(best[2]);
    out.units.set(key, {ox: best[0], oy: best[1], box: best[2]});
  }
  // the names of the places the step uses: beside the marker, or above / below the unit standing on it. A place whose
  // name a unit standing on it already carries (the fort «Οχυρό Αϊβάζ Μπαμπά») is not named twice
  const nf = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\(.*?\)/g, '').toLowerCase().replace(/ς/g, 'σ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  for (const p of t.places || []){
    if (!used.has(p.id)) continue;
    if (p.town){ out.labels.set(p.id, {hide: true, occ: true}); continue; }   // the printed town: the map names it
    const pn = nf(p.name_el);
    if (pn.length > 3 && (s.units || []).some(u => Math.hypot(u.xy[0] - p.xy[0], u.xy[1] - p.xy[1]) < .5 && (nf(u.name_el).includes(pn) || pn.includes(nf(u.name_el))))){ out.labels.set(p.id, {hide: true, occ: true}); continue; }
    const x = p.xy[0] * ts, y = p.xy[1] * ts, w = BS_TW(p.name_el, BS_FP) + 4;
    const wet = p.kind === 'river' || p.kind === 'sea' || p.kind === 'lake';
    const on = [...out.units.values()].find(v => v.ox === 0 && v.oy === 0 && v.box.x0 <= x && v.box.x1 >= x && v.box.y0 <= y && v.box.y1 >= y);
    const C = on ? [[0, on.box.y0 - y - 4, 'middle'], [0, on.box.y1 - y + 12, 'middle'], [on.box.x1 - x + 4, 3.5, 'start'], [on.box.x0 - x - 4, 3.5, 'end']]
      : wet ? [[0, 3.5, 'middle'], [0, -10, 'middle'], [0, 16, 'middle']]
      : [[7, 3.5, 'start'], [-7, 3.5, 'end'], [0, -8, 'middle'], [0, 15, 'middle'], [7, -8, 'start'], [-7, -8, 'end'], [7, 15, 'start'], [-7, 15, 'end']];
    let best = null;
    for (const [lx, ly, a] of C){
      const x0 = a === 'start' ? x + lx : a === 'end' ? x + lx - w : x + lx - w / 2, b = {x0, x1: x0 + w, y0: y + ly - 10, y1: y + ly + 3};
      const h = hit(b); if (!h){ best = [lx, ly, a, b]; break; } if (!best || h < best[4]) best = [lx, ly, a, b, h];
    }
    boxes.push(best[3]);
    out.labels.set(p.id, {x: best[0], y: best[1], a: best[2], occ: !!on});
  }
  return out;
}
function bsScaleFor(s){
  const f = s.frame; if (!f || typeof tourFreeRect !== 'function') return S;
  const fr = tourFreeRect(), w = Math.max(f[2] - f[0], 60), h = Math.max(f[3] - f[1], 45);
  return clampS(Math.min((fr.x1 - fr.x0) / (w * 1.18), (fr.y1 - fr.y0) / (h * 1.18), 4));
}
function bsStep(t, i){
  const root = bsRoot(); if (!root) return;
  document.body.classList.add('bstory');
  const s = t.steps[i], fresh = BS.story !== t;
  if (fresh){ BS.units.forEach(e => e.remove()); BS.units.clear(); }
  BS.story = t; BS.idx = i;
  // places: all the story's names, those this step uses stronger
  const used = new Set([...(s.hot || [])]);
  const near = (xy, q) => Math.hypot(xy[0] - q[0], xy[1] - q[1]) < .5;
  for (const p of t.places || []){
    if ((s.units || []).some(u => near(u.xy, p.xy)) || (s.moves || []).some(m => m.pts.some(q => near(q, p.xy))) || (s.lines || []).some(l => l.pts.some(q => near(q, p.xy)))) used.add(p.id);
  }
  const ts = bsScaleFor(s), L = bsLayout(t, s, used, ts);
  BS.gp.textContent = '';
  for (const p of t.places || []) if (used.has(p.id)) bsPlace(p, true, L.labels.get(p.id));
  // fronts and fortified lines
  BS.gl.textContent = '';
  for (const l of s.lines || []){
    const g = svgEl('g', {class: `bs-line k-${l.kind || 'front'}`, style: `--c:${bsSide(l.side)}`}, BS.gl);
    const d = bsCurve(l.pts);
    svgEl('path', {class: 'bs-lc', d}, g); svgEl('path', {class: 'bs-lf', d}, g);
  }
  // moves: drawn on, then the head. An arrow stops short of a unit standing at its end (or leaves one at its start)
  // by the symbol's size at the scale the step is shown at, so the head is not hidden under it
  BS.gm.textContent = '';
  // an end inside a unit's box (as laid out) is pulled back along the arrow until it is clear of it
  const UB = [...L.units.values()].map(v => v.box);
  const inBox = (x, y, pad) => UB.some(b => x > b.x0 - pad && x < b.x1 + pad && y > b.y0 - pad && y < b.y1 + pad);
  const trim = (p, a, b, pad) => {
    const ax = p[a][0] * ts, ay = p[a][1] * ts, bx = p[b][0] * ts, by = p[b][1] * ts, n = Math.hypot(bx - ax, by - ay) || 1;
    let l = 0; while (l < n * .45 && inBox(bx + (ax - bx) / n * l, by + (ay - by) / n * l, pad)) l += 2;
    return l ? [p[b][0] + (p[a][0] - p[b][0]) / n * l, p[b][1] + (p[a][1] - p[b][1]) / n * l] : p[b];
  };
  (s.moves || []).forEach((m, k) => {
    const g = svgEl('g', {class: `bs-mv k-${m.kind || 'advance'}`, style: `--c:${bsSide(m.side)};--dl:${(.25 + k * .18).toFixed(2)}s`}, BS.gm);
    const q = m.pts.map(v => v.slice()), n = q.length;
    q[n - 1] = trim(q, n - 2, n - 1, 5); q[0] = trim(q, 1, 0, 1);
    m = {...m, pts: q};
    const d = bsCurve(m.pts);
    svgEl('path', {class: 'bs-mc', d, pathLength: 1}, g); svgEl('path', {class: 'bs-mf', d, pathLength: 1}, g);
    const e = m.pts[m.pts.length - 1], h = svgEl('g', {class: 'bs-hd'}, g);
    h.style.transform = `translate(${e[0]}px,${e[1]}px) rotate(${bsEndAngle(m.pts).toFixed(1)}deg)`;
    svgEl('path', {class: 'bs-hp', d: 'M4,0 L-11,-8.5 L-7,0 L-11,8.5 Z'}, svgEl('g', {class: 'bs-s'}, h));
  });
  // where the decisive thing happens
  BS.gh.textContent = '';
  for (const id of s.hot || []){
    const p = (t.places || []).find(q => q.id === id); if (!p) continue;
    const g = svgEl('g', {class: 'bs-h'}, BS.gh); g.style.transform = `translate(${p.xy[0]}px,${p.xy[1]}px)`;
    const sg = svgEl('g', {class: 'bs-s'}, g); svgEl('circle', {class: 'bs-hw', r: 20}, sg); svgEl('circle', {class: 'bs-hw w2', r: 20}, sg);
  }
  // units: one element per unit id, moved (with a glide) rather than redrawn, at the place the layout gave it
  const keep = new Set();
  for (const u of s.units || []){
    const key = u.id || (u.side + ':' + u.name_el);
    keep.add(key);
    let g = BS.units.get(key);
    const sig = [u.type, u.echelon, u.status, u.name_el, u.side].join('|'), isNew = !g;
    if (g && g.dataset.sig !== sig){ g.textContent = ''; bsUnitSym(g, u); g.dataset.sig = sig; }
    if (!g){ g = svgEl('g', {}, BS.gu); g.dataset.sig = sig; bsUnitSym(g, u); BS.units.set(key, g); }
    // screen-constant offsets (--ox/--oy in screen px under the --k scale), with the line back to the true position
    const o = L.units.get(key) || {ox: 0, oy: 0};
    g.style.setProperty('--ox', o.ox + 'px'); g.style.setProperty('--oy', o.oy + 'px');
    const far = Math.hypot(o.ox, o.oy) > 14;
    g.querySelector('.bs-ldl').setAttribute('d', far ? `M0,0 L${o.ox},${o.oy}` : 'M0,0');
    g.classList.toggle('ld', far);
    g.style.transform = `translate(${u.xy[0]}px,${u.xy[1]}px)`;
    g.setAttribute('class', `bs-u st-${u.status || 'x'} t-${u.type || 'infantry'}${isNew ? ' in' : ''}${far ? ' ld' : ''}`);
    if (isNew) requestAnimationFrame(() => requestAnimationFrame(() => g.classList.remove('in')));
  }
  for (const [key, g] of BS.units) if (!keep.has(key)){ g.classList.add('out'); BS.units.delete(key); setTimeout(() => g.remove(), 450); }
}
