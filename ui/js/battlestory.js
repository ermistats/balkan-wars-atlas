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
    // the tours' own fields: the camera frames the step's battlefield (tourFly), close in
    t.steps.forEach(s => {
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
  const name = t ? String(t.title_en || '').split(':')[0].trim() : '';
  const lab = main || !name ? 'The battle step by step' : `${name}, step by step`;
  return `<button class="btn bs-go" data-bsgo="${esc(id)}" title="${esc(lab)}: the units, their moves and the hours on the battlefield">${BS_SWORDS}${esc(lab)}</button>`;
}
// the Stories tab: its own section, after the two wars
function bsListHTML(list, liveTxt, meta){
  const play = '<svg viewBox="0 0 20 20"><path d="M7 4.5 13.5 10 7 15.5z"/></svg>';
  let h = `<div class="tr-sech bs-sech">${BS_SWORDS}Battles step by step<em>${list.length}</em></div>
    <p class="bs-intro">The main battles and sieges from close up: the units of each side, their moves and how it went, hour by hour. The shading shows, approximately, the ground each side holds.</p><ol class="tr-subs bs-list">`;
  for (const t of list){
    const live = TOUR.on && TOUR.cur === t;
    h += `<li class="tr-row bs-row w${esc(String(t.war || ''))}${live ? ' live' : ''}" data-tour="${esc(t.id)}" title="${esc(t.cover_en || '')}">
      <span class="bs-ico">${BS_SWORDS}</span>
      <span class="tr-rt"><b>${esc(t.title_en)}</b>${t.subtitle_en ? `<em>${esc(t.subtitle_en)}</em>` : ''}<i>${live ? liveTxt(t) : meta(t)}</i></span>
      <button class="tr-rgo" data-tgo="${esc(t.id)}" aria-label="${esc('Start: ' + t.title_en)}">${play}</button></li>`;
  }
  return h + '</ol>';
}
// the card: the two sides, with their colours and commanders
function bsSidesHTML(t, i){
  const sd = (t.sides || []).filter(s => s && s.key);
  // three or more sides: names only (the commanders stay in the tooltip), so the step's own text keeps its room
  const many = sd.length >= 3;
  const sides = sd.length ? `<div class="bs-sides${many ? ' bs-many' : ''}">${sd.map(s => `<span class="bs-side" style="--c:${armyCol(s.key)}"${s.commander_en ? ` title="${esc(s.commander_en)}"` : ''}><i></i><b>${esc(s.name_en || ARMY_NAME[s.key] || s.key)}</b>${s.commander_en ? `<em>${esc(s.commander_en)}</em>` : ''}</span>`).join('')}</div>` : '';
  const loc = i != null && t.steps[i] ? bsLocHTML(t, t.steps[i]) : '';
  return loc ? `<div class="bs-top">${loc}${sides}</div>` : sides;   // the locator floats right; the sides flow beside and under it
}

/* ---------------- drawing ---------------- */
function bsRoot(){
  if (BS.g || !G.ovt) return BS.g;
  BS.g = svgEl('g', {id: 'g-bs'}, G.ovt);
  BS.gl = svgEl('g', {class: 'bs-lines'}, BS.g);
  BS.gp = svgEl('g', {class: 'bs-places'}, BS.g);
  BS.gt = svgEl('g', {class: 'bs-towns'}, BS.g);
  BS.gm = svgEl('g', {class: 'bs-moves'}, BS.g);
  BS.gh = svgEl('g', {class: 'bs-hot'}, BS.g);
  BS.gu = svgEl('g', {class: 'bs-units'}, BS.g);
  // 3.27: a unit clicked or tapped opens its card (bsunit.js)
  BS.gu.addEventListener('click', e => {
    const g = e.target.closest('.bs-u'); if (!g || (typeof moved !== 'undefined' && moved)) return;
    e.stopPropagation();
    if (typeof buOpen === 'function') (BU.id === g.dataset.id ? buClose() : buOpen(g.dataset.id));
  });
  // 3.24: the ground each side holds, under the map's rivers and coasts (#ov, before #g-base)
  if (G.base && G.base.parentNode){ BS.gz = svgEl('g', {id: 'g-bsz'}); G.base.parentNode.insertBefore(BS.gz, G.base); }
  return BS.g;
}
function bsClear(){
  if (typeof t3Off === 'function') t3Off();
  if (typeof buClose === 'function' && BU.id) buClose();
  BS.gtr = null;
  document.body.classList.remove('bstory');
  if (BS.g){ BS.g.remove(); BS.g = null; }
  if (BS.gz){ BS.gz.remove(); BS.gz = null; }
  if (typeof LETTER !== 'undefined') for (const o of LETTER) if (o.dt) o.dt.classList.remove('bs-hide');
  if (typeof bkPaintSoon === 'function') bkPaintSoon();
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
  svgEl('rect', {class: 'bs-hit', x: -24, y: -22, width: 48, height: 52}, s);     // 3.27: the tap area (wider in the touch mode)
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
  lab.textContent = u.name_en || '';
  if (u.status === 'routed' || u.status === 'surrendered') svgEl('path', {class: 'bs-x', d: 'M-19,-14 L19,14'}, s);
  if (u.status === 'besieged') svgEl('circle', {class: 'bs-ring', r: 24, style: `--c:${c}`}, s);
}
// 3.24: the towns in view, drawn plainly (a dark dot, an upright name) so it is clear where each town is: the map's own
// towns (the story's name for one the story names), and the story's towns the print has no symbol for
function bsTownsFor(t, s){
  const f = s.frame; if (!f || typeof FEATS === 'undefined') return [];
  const w = f[2] - f[0], h = f[3] - f[1], x0 = f[0] - w * .3, x1 = f[2] + w * .3, y0 = f[1] - h * .3, y1 = f[3] + h * .3;
  const inV = xy => xy[0] >= x0 && xy[0] <= x1 && xy[1] >= y0 && xy[1] <= y1;
  const own = (t.places || []).filter(p => p.town || p.kind === 'town' || p.kind === 'city');
  const out = [];
  for (const fb of FEATS){
    if (fb.l.type !== 'towns' || !fb.f.geometry) continue;
    const xy = fb.f.geometry.coordinates; if (!inV(xy)) continue;
    const p = own.find(q => Math.hypot(q.xy[0] - xy[0], q.xy[1] - xy[1]) < 1.5);
    const rank = fb.rank || (typeof townRank === 'function' ? townRank(fb.f.properties) : 2);
    out.push({id: 'T' + fb.id, xy, rank, name: p ? p.name_en : String(fb.f.properties.name || '').replace(/\s+/g, ' ').trim(), pid: p ? p.id : null});
  }
  for (const p of own) if (!p.town && !out.some(o => o.pid === p.id) && inV(p.xy)) out.push({id: 'P' + p.id, xy: p.xy, rank: 2, name: p.name_en, pid: p.id});
  // the story's own towns first, then the larger ones
  return out.filter(o => o.name).sort((a, b) => (!!b.pid - !!a.pid) || b.rank - a.rank).slice(0, 18);
}
function bsTown(o, lab){
  const g = svgEl('g', {class: `bs-t r${o.rank}`}, BS.gt);
  g.style.transform = `translate(${o.xy[0]}px,${o.xy[1]}px)`;
  const s = svgEl('g', {class: 'bs-s'}, g);
  svgEl('circle', {class: 'bs-tm', r: o.rank >= 4 ? 5.2 : 4.2}, s);
  if (o.rank >= 5) svgEl('circle', {class: 'bs-tc', r: 1.8}, s);
  if (!lab) return;
  const t = svgEl('text', {class: 'bs-tl', x: lab.x, y: lab.y, 'text-anchor': lab.a}, s);
  t.textContent = o.name;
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
  t.textContent = p.name_en;
}

// The layout of one step, in screen px at the scale the step is shown at: every unit symbol (with its size mark above
// and its name below) gets a place where it covers no other, as near its true position as can be, and the names of
// the step's places go where they cover no unit. A unit moved off its position keeps a thin line back to it.
const BS_TW = (() => { let cx = null; return (txt, font) => {
  if (!cx){ cx = document.createElement('canvas').getContext('2d'); }
  cx.font = font; return cx.measureText(txt || '').width;
}; })();
const BS_FU = '650 10.5px system-ui, "Segoe UI", -apple-system, sans-serif', BS_FP = 'italic 600 11.5px "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif';
const BS_FT = r => `700 ${r >= 4 ? 14.5 : 13}px "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif`;
function bsLayout(t, s, used, ts, towns = []){
  const boxes = [], out = {units: new Map(), labels: new Map(), towns: new Map()};
  const hit = b => { let a = 0; for (const o of boxes){ const w = Math.min(b.x1, o.x1) - Math.max(b.x0, o.x0), h = Math.min(b.y1, o.y1) - Math.max(b.y0, o.y0); if (w > 0 && h > 0) a += w * h; } return a; };
  const CAND = [[0, 0]];
  for (let r = 1; r <= 9; r++) for (let a = 0; a < 16; a++){ const th = a / 16 * 2 * Math.PI; CAND.push([Math.round(Math.cos(th) * r * 30), Math.round(Math.sin(th) * r * 21)]); }
  CAND.sort((p, q) => Math.hypot(p[0], p[1] * 1.3) - Math.hypot(q[0], q[1] * 1.3));
  // the hot rings and the arrowheads are kept clear too (not moved)
  for (const id of s.hot || []){ const p = (t.places || []).find(q => q.id === id); if (p){ const x = p.xy[0] * ts, y = p.xy[1] * ts; boxes.push({x0: x - 6, y0: y - 6, x1: x + 6, y1: y + 6}); } }
  // the towns' dots stay uncovered: a unit standing in a town stands beside its dot, with its line to it
  for (const o of towns){ const x = o.xy[0] * ts, y = o.xy[1] * ts, r = o.rank >= 4 ? 7 : 6; boxes.push({x0: x - r, y0: y - r, x1: x + r, y1: y + r}); }
  for (const u of s.units || []){
    const key = u.id || (u.side + ':' + u.name_en), fort = u.type === 'fort';
    const hw = Math.max(18, BS_TW(u.name_en, BS_FU) / 2 + 3), x = u.xy[0] * ts, y = u.xy[1] * ts;
    const box = (dx, dy) => ({x0: x + dx - hw, x1: x + dx + hw, y0: y + dy - (fort ? 24 : 22), y1: y + dy + 27});
    let best = null;
    for (const [dx, dy] of CAND){ const b = box(dx, dy), a = hit(b); if (!a){ best = [dx, dy, b]; break; } if (!best || a < best[3]) best = [dx, dy, b, a]; }
    boxes.push(best[2]);
    out.units.set(key, {ox: best[0], oy: best[1], box: best[2]});
  }
  // the towns' names, beside their dots where they cover least
  for (const o of towns){
    const x = o.xy[0] * ts, y = o.xy[1] * ts, w = BS_TW(o.name, BS_FT(o.rank)) + 6, d = o.rank >= 4 ? 10 : 9;
    const C = [[d, 4.5, 'start'], [-d, 4.5, 'end'], [0, -d - 2, 'middle'], [0, d + 12, 'middle'], [d - 2, -d + 1, 'start'], [-d + 2, -d + 1, 'end'], [d - 2, d + 9, 'start'], [-d + 2, d + 9, 'end']];
    let best = null;
    for (const [lx, ly, a] of C){
      const x0 = a === 'start' ? x + lx : a === 'end' ? x + lx - w : x + lx - w / 2, b = {x0, x1: x0 + w, y0: y + ly - 12, y1: y + ly + 4};
      const h = hit(b); if (!h){ best = [lx, ly, a, b]; break; } if (!best || h < best[4]) best = [lx, ly, a, b, h];
    }
    boxes.push(best[3]);
    out.towns.set(o.id, {x: best[0], y: best[1], a: best[2]});
  }
  const asTown = new Set(towns.map(o => o.pid).filter(Boolean));
  // the names of the places the step uses: beside the marker, or above / below the unit standing on it. A place whose
  // name a unit standing on it already carries (the fort Aivaz Baba) is not named twice
  const nf = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\(.*?\)/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  for (const p of t.places || []){
    if (!used.has(p.id) || asTown.has(p.id)) continue;                        // a town: drawn with the towns
    if (p.town){ out.labels.set(p.id, {hide: true, occ: true}); continue; }   // the printed town: the map names it
    const pn = nf(p.name_en);
    if (pn.length > 3 && (s.units || []).some(u => Math.hypot(u.xy[0] - p.xy[0], u.xy[1] - p.xy[1]) < .5 && (nf(u.name_en).includes(pn) || pn.includes(nf(u.name_en))))){ out.labels.set(p.id, {hide: true, occ: true}); continue; }
    const x = p.xy[0] * ts, y = p.xy[1] * ts, w = BS_TW(p.name_en, BS_FP) + 4;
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
  if (fresh){
    BS.units.forEach(e => e.remove()); BS.units.clear();
    // the other steps' ground, worked out in idle moments (a few ms to ~60 ms each), so a step change does not wait for it
    const idle = window.requestIdleCallback || (f => setTimeout(f, 120));
    t.steps.forEach((q, k) => { if (k !== i && q._z === undefined) idle(() => { if (q._z === undefined){ try { q._z = bsZones(q); } catch (e){ q._z = null; } } }); });
  }
  BS.story = t; BS.idx = i;
  // places: all the story's names, those this step uses stronger
  const used = new Set([...(s.hot || [])]);
  const near = (xy, q) => Math.hypot(xy[0] - q[0], xy[1] - q[1]) < .5;
  for (const p of t.places || []){
    if ((s.units || []).some(u => near(u.xy, p.xy)) || (s.moves || []).some(m => m.pts.some(q => near(q, p.xy))) || (s.lines || []).some(l => l.pts.some(q => near(q, p.xy)))) used.add(p.id);
  }
  const towns = bsTownsFor(t, s), asTown = new Set(towns.map(o => o.pid).filter(Boolean));
  const ts = bsScaleFor(s), L = bsLayout(t, s, used, ts, towns);
  BS.gp.textContent = '';
  for (const p of t.places || []) if (used.has(p.id) && !asTown.has(p.id)) bsPlace(p, true, L.labels.get(p.id));
  BS.gt.textContent = '';
  for (const o of towns) bsTown(o, L.towns.get(o.id));
  bsZoneShow(s);
  // the map's own names of the towns drawn here step aside (the plain map squares carry no names: map.js bkWant)
  const tid = new Set(towns.filter(o => o.id[0] === 'T').map(o => +o.id.slice(1)));
  if (typeof LETTER !== 'undefined') for (const o of LETTER) if (o.dt) o.dt.classList.toggle('bs-hide', !!(o.town && tid.has(o.town.id)));
  if (typeof bkPaintSoon === 'function') bkPaintSoon();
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
    const g = svgEl('g', {class: `bs-mv k-${m.kind || 'advance'}`, style: `--c:${bsSide(m.side)};--dl:${(.25 + k * .18).toFixed(2)}s`, 'data-u': m.unit}, BS.gm);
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
    const key = u.id || (u.side + ':' + u.name_en);
    keep.add(key);
    let g = BS.units.get(key);
    const sig = [u.type, u.echelon, u.status, u.name_en, u.side].join('|'), isNew = !g;
    if (g && g.dataset.sig !== sig){ g.textContent = ''; bsUnitSym(g, u); g.dataset.sig = sig; }
    if (!g){ g = svgEl('g', {}, BS.gu); g.dataset.sig = sig; g.dataset.id = key; bsUnitSym(g, u); BS.units.set(key, g); }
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
  if (typeof buStep === 'function') buStep();
  if (typeof t3Step === 'function') t3Step(t, i);
}

/* ---------------- 3.24: the ground each side holds ----------------
   Each step shades, softly, the ground nearer to one side's units, fronts and held places than to the other's (within a
   reach about a third of the battlefield's width), in the side's colour; the sea and the lakes stay clear. Computed once
   per step into a small image under the map's rivers and coasts; a new step's ground fades in over the old. */
const BS_RGB = new Map();
function bsRGB(side){
  if (!BS_RGB.has(side)){
    const m = /^#?([0-9a-f]{6})$/i.exec(String(bsSide(side)).trim()), n = m ? parseInt(m[1], 16) : 0x808080;
    BS_RGB.set(side, [n >> 16, (n >> 8) & 255, n & 255]);
  }
  return BS_RGB.get(side);
}
let BS_WET = null;
function bsWet(){
  if (!BS_WET && typeof FEATS !== 'undefined' && typeof geomD === 'function'){
    BS_WET = FEATS.filter(fb => /^(sea|lakes)$/.test(fb.l.type) && fb.f.geometry && /Polygon/.test(fb.f.geometry.type))
      .map(fb => ({b: fb.b, d: geomD(fb.f.geometry), p: null}));
  }
  return BS_WET || [];
}
function bsZones(s){
  const f = s.frame; if (!f) return null;
  const X = [], Y = [], K = [], sides = [];
  const add = (xy, side) => { if (!side || !xy) return; let k = sides.indexOf(side); if (k < 0){ k = sides.length; sides.push(side); } X.push(xy[0]); Y.push(xy[1]); K.push(k); };
  for (const u of s.units || []){
    if (/^(routed|surrendered)$/.test(u.status || '') || /^(ship|fleet)$/.test(u.type || '')) continue;
    add(u.xy, u.side);
  }
  for (const l of s.lines || []) for (let i = 0; i < l.pts.length - 1; i++){
    const a = l.pts[i], b = l.pts[i + 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4));
    for (let j = 0; j <= n; j++) add([a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n], l.side);
  }
  for (const h of s.held || []) add(h.xy, h.side);
  // an attack or advance leaves from ground its side holds (its start and the first stretch); a withdrawal ends on it
  const ut = new Map((s.units || []).map(u => [u.id, u.type || '']));
  for (const m of s.moves || []){
    const p = m.pts; if (!p || p.length < 2 || !m.side || /^(ship|fleet)$/.test(ut.get(m.unit) || '')) continue;   // a fleet holds no ground
    if (/^(attack|advance|pursuit|sortie)$/.test(m.kind || 'advance')){
      const a = p[0], b = p[1]; add(a, m.side); add([a[0] + (b[0] - a[0]) * .2, a[1] + (b[1] - a[1]) * .2], m.side);
    } else if (m.kind === 'withdrawal') add(p[p.length - 1], m.side);
  }
  if (!X.length) return null;
  // the shaded area follows the screen's shape (wide), so a tall narrow step never ends in hard side edges
  const f0 = Math.max(f[2] - f[0], 60), h0 = Math.max(f[3] - f[1], 45), fw = Math.max(f0, h0 * 1.8), fh = Math.max(h0, f0 / 1.8);
  // and covers all the view shows around it, also where a small step is not zoomed in as far as it could be
  const sc = bsScaleFor(s) || 1, cx = (f[0] + f[2]) / 2, cy = (f[1] + f[3]) / 2;
  const RW = Math.max(fw * 2.2, view.clientWidth / sc * 1.7), RH = Math.max(fh * 2.2, view.clientHeight / sc * 1.4), x0 = cx - RW / 2, y0 = cy - RH / 2;
  const c = Math.max(RW / 260, RH / 260, .75), nx = Math.ceil(RW / c), ny = Math.ceil(RH / c);
  const R = Math.min(220, Math.max(26, .3 * Math.max(f0, h0))), R2 = R * R, A = 80;   // reach: from the step's own frame
  const a = document.createElement('canvas'); a.width = nx; a.height = ny;
  const ax = a.getContext('2d'), im = ax.createImageData(nx, ny), D = im.data, ns = X.length, S2 = sides.length;
  const best = new Float64Array(S2), rgb = sides.map(bsRGB);
  // the Ottoman brown is close to the paper's own colour: a little stronger, so its ground reads as plainly as the others'
  const boost = sides.map(k => /^(turkish|ottoman)$/.test(k) ? 1.4 : 1);
  for (let j = 0; j < ny; j++){
    const y = y0 + (j + .5) * c;
    for (let i = 0; i < nx; i++){
      const x = x0 + (i + .5) * c;
      best.fill(Infinity);
      for (let q = 0; q < ns; q++){ const dx = x - X[q], dy = y - Y[q], d = dx * dx + dy * dy; if (d < best[K[q]]) best[K[q]] = d; }
      let k = 0; for (let q = 1; q < S2; q++) if (best[q] < best[k]) k = q;
      if (best[k] >= R2) continue;
      const d = Math.sqrt(best[k]), al = Math.min(1, (R - d) / (R * .45)), o = (j * nx + i) * 4;
      D[o] = rgb[k][0]; D[o + 1] = rgb[k][1]; D[o + 2] = rgb[k][2]; D[o + 3] = Math.round(A * boost[k] * al);
    }
  }
  ax.putImageData(im, 0, 0);
  // softened, and the water cut out sharp
  const up = 2, b = document.createElement('canvas'); b.width = nx * up; b.height = ny * up;
  const bx = b.getContext('2d');
  bx.filter = `blur(${up * 1.6}px)`; bx.imageSmoothingEnabled = true; bx.drawImage(a, 0, 0, nx * up, ny * up); bx.filter = 'none';
  bx.globalCompositeOperation = 'destination-out';
  bx.setTransform(up / c, 0, 0, up / c, -x0 * up / c, -y0 * up / c);
  for (const w of bsWet()){
    if (!w.b || w.b[2] < x0 || w.b[0] > x0 + RW || w.b[3] < y0 || w.b[1] > y0 + RH) continue;
    if (!w.p) w.p = new Path2D(w.d);
    bx.fill(w.p, 'evenodd');
  }
  return {x: x0, y: y0, w: nx * c, h: ny * c, url: b.toDataURL('image/png')};
}
function bsZoneShow(s){
  if (!BS.gz) return;
  if (s._z === undefined){ try { s._z = bsZones(s); } catch (e){ s._z = null; } }
  for (const old of [...BS.gz.children]){ old.classList.add('out'); setTimeout(() => old.remove(), 900); }
  const z = s._z; if (!z) return;
  svgEl('image', {class: 'bs-zone', href: z.url, x: z.x, y: z.y, width: z.w, height: z.h, preserveAspectRatio: 'none'}, BS.gz);
}

/* ---------------- 3.24: where we are ----------------
   A small window on the map in the story card: the region around the battlefield, with the part the map shows framed in
   red, and the region's name, so a close view of one valley still says where in the Balkans it is. The window shows the
   map's own squares without names, at their coarsest level (map.js BKP). */
function bsLocHTML(t, s){
  const f = s.frame, m = typeof BKP !== 'undefined' && BKP; if (!f || !m) return '';
  const top = Math.max(...m.levels), T = m.tile * 2 ** top, [mx0, my0, mx1, my1] = MAIN_RECT;     // T: map px a square covers
  const W = 116, H = 80, fw = f[2] - f[0], fh = f[3] - f[1], cx = (f[0] + f[2]) / 2, cy = (f[1] + f[3]) / 2;
  const cw = Math.min(mx1 - mx0, Math.max(2400, Math.max(fw, fh * W / H) * 8)), ch = cw * H / W, k = W / cw;
  const X0 = clamp(cx - cw / 2, mx0, mx1 - cw), Y0 = clamp(cy - ch / 2, my0, Math.max(my0, my1 - ch));
  let tiles = '';
  for (let j = Math.floor(Y0 / T); j * T < Y0 + ch; j++) for (let i = Math.floor(X0 / T); i * T < X0 + cw; i++)
    tiles += `<img alt="" src="tiles_dig_plain/${top}/${i}_${j}.${m.ext}" style="left:${((i * T - X0) * k).toFixed(2)}px;top:${((j * T - Y0) * k).toFixed(2)}px;width:${(T * k + .3).toFixed(2)}px;height:${(T * k + .3).toFixed(2)}px">`;
  const bw = Math.max(7, fw * k), bh = Math.max(6, fh * k);
  const bl = (f[0] - X0) * k + (fw * k - bw) / 2, bt = (f[1] - Y0) * k + (fh * k - bh) / 2;
  const reg = String(t.subtitle_en || '').split('·')[0].trim();
  return `<figure class="bs-loc" title="Where the battlefield is"><div class="bl-map">${tiles}<i class="bl-box" style="left:${bl.toFixed(1)}px;top:${bt.toFixed(1)}px;width:${bw.toFixed(1)}px;height:${bh.toFixed(1)}px"></i></div>${reg ? `<figcaption>${esc(reg)}</figcaption>` : ''}</figure>`;
}
