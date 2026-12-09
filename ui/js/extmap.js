/* extmap.js: the map beyond the sheet (3.17). Around the main map lies the rest of the region, from Italy to the
   Caucasus and from Hungary to Libya (vectors/ext_world.json, built by ext_world.py from Natural Earth
   with the conic fitted to the sheet): land, sea, lakes, rivers, the 2-degree graticule, towns and names, drawn in the
   digital map's own colours. It is one SVG (#ext) in #world above the map's layers, with a hole exactly where the main
   map is, so nothing of the sheet is changed or covered. Shown while the main map is shown alone (the default view);
   the whole-sheet and inset views keep the sheet as printed. Plain geography: no history, no clicks (the layer only
   stops clicks reaching what lies beneath it outside the main map). */
'use strict';

const EXT = {j: null, svg: null, labs: [], laid: ''};
// screen sizes (px) of the names by kind; towns by rank, and the zoom from which a rank shows
const EXT_FS = {P: 19, S: 14, Q: 12.5, I: 12.5, M: 12};
const EXT_TFS = {5: 14.5, 4: 13, 3: 12, 2: 11, 1: 10.5};
const EXT_TMIN = {5: 0, 4: .03, 3: .055, 2: .1, 1: .17};
const EXT_DOT = {5: 4.6, 4: 3.8, 3: 3.2, 2: 2.7, 1: 2.3};

async function initExt(){
  const j = await getJ('vectors/ext_world.json', null);
  DATA['vectors/ext_world.json'] = j ? 'loaded' : 'missing';
  if (!j || !j.rect) return;
  EXT.j = j;
  const [x0, y0, x1, y1] = j.rect, w = x1 - x0, h = y1 - y0, [hx0, hy0, hx1, hy1] = j.hole;
  const svg = EXT.svg = svgEl('svg', {id: 'ext', width: w, height: h, viewBox: `${x0} ${y0} ${w} ${h}`, 'aria-hidden': 'true'});
  svg.style.left = x0 + 'px'; svg.style.top = y0 + 'px';
  world.appendChild(svg);
  if (typeof WIN !== 'undefined' && WIN) winApply();          // 3.20: drawn only within the window (map.js)
  const defs = svgEl('defs', null, svg);
  const R = `M${x0} ${y0}H${x1}V${y1}H${x0}Z`, HOLE = `M${hx0} ${hy0}H${hx1}V${hy1}H${hx0}Z`;
  // the hole where the main map is
  svgEl('path', {d: R + HOLE, 'clip-rule': 'evenodd'}, svgEl('clipPath', {id: 'ext-hole'}, defs));
  // the sea: the rectangle less the land
  // the paper of the sheet, tiled from the same origin so it runs on without a seam
  const tile = parseFloat(getComputedStyle(world).getPropertyValue('--paper-size')) || 1024;
  if (typeof PAPER_URL !== 'undefined' && PAPER_URL){
    const pt = svgEl('pattern', {id: 'ext-paper', patternUnits: 'userSpaceOnUse', width: tile, height: tile}, defs);
    svgEl('image', {href: PAPER_URL, width: tile, height: tile, preserveAspectRatio: 'none'}, pt);
  }
  const top = svgEl('g', {'clip-path': 'url(#ext-hole)'}, svg);
  svgEl('path', {d: R, class: 'x-paper'}, top);
  svgEl('path', {d: R, class: 'x-sea'}, top);
  // the coastal ripples: drawn under the land, whose paper fill is opaque, so only their sea side shows (a clip to the sea
  // did the same, but a clip of the whole coastline made every tile of the wider map slow to paint)
  // 3.18: the land, its tint, the ripples, the coast and the rivers cut into the grid (chunks.js): one outline of 7 000
  // points was drawn seven times over, whole, for every tile the browser painted
  const land = [chFeatFromD(j.land, true)];
  const rip = svgEl('g', {class: 'x-rip'}, top);
  [[90, .07], [54, .09], [26, .13], [9, .2]].forEach(([sw, o]) => { const g = svgEl('g', {'stroke-width': sw}, rip); g.style.opacity = o; chunkPaths(g, land, 'line'); });
  chunkPaths(svgEl('g', {class: 'x-land'}, top), land, 'fill', {'fill-rule': 'evenodd'});
  chunkPaths(svgEl('g', {class: 'x-tint'}, top), land, 'fill', {'fill-rule': 'evenodd'});
  // --k (line widths at the zoom) only on the groups that use it: a zoom never restyles the land, tint and ripples
  const kg = EXT.kg = [];
  if (j.lakes) kg.push(svgEl('path', {d: j.lakes, class: 'x-lake'}, top));
  (j.rivers || []).forEach((d, i) => { if (d){ const g = svgEl('g', {class: 'x-riv r' + i}, top); kg.push(g); chunkPaths(g, [chFeatFromD(d, false)], 'line'); } });
  { const g = svgEl('g', {class: 'x-coast'}, top); kg.push(g); chunkPaths(g, land, 'line'); }
  const gg = svgEl('g', {class: 'x-grat'}, top); kg.push(gg);
  (j.grat || []).forEach(([k, v, d]) => { if (d) svgEl('path', {d}, gg); });
  // the main map's frame, where the sheet meets the wider map
  kg.push(svgEl('path', {d: HOLE, class: 'x-frame'}, top));
  // towns and names: built once, laid out (sizes, declutter) whenever the view settles (extLayout)
  const tg = svgEl('g', {class: 'x-towns'}, top), lg = svgEl('g', {class: 'x-labs'}, top); kg.push(tg);
  if (typeof K_ON !== 'undefined' && K_ON) kg.forEach(g => g.style.setProperty('--k', K_ON.toFixed(4)));
  (j.names || []).forEach(([k, t, x, y, a]) => {
    const el = svgEl('text', {class: 'x-n k' + k, 'text-anchor': 'middle'}, lg); el.textContent = t;
    EXT.labs.push({kind: k, t, x, y, a: +a || 0, el, pri: {P: 900, S: 800, I: 700, Q: 650, M: 600}[k] || 500});
  });
  (j.towns || []).forEach(([x, y, r, t]) => {
    const dot = svgEl('circle', {cx: x, cy: y, class: 'x-dot r' + r}, tg);
    const el = svgEl('text', {class: 'x-t r' + r}, lg); el.textContent = t;
    EXT.labs.push({kind: 'T', r, t, x, y, a: 0, el, dot, pri: r * 100});
  });
  EXT.labs.sort((p, q) => q.pri - p.pri);
  extLayout(true);
}
// the names that fit at this zoom, largest first; none over the main map, none over another (a grid of screen boxes)
function extLayout(force){
  if (!EXT.svg || !EXT.j) return;
  if (document.body.dataset.focus !== 'main'){ EXT.laid = ''; return; }
  const s = S, key = s.toFixed(5);
  if (!force && key === EXT.laid) return;
  EXT.laid = key;
  const [hx0, hy0, hx1, hy1] = EXT.j.hole, cell = 80, grid = new Map(), pad = 3;
  const hits = b => { for (let i = Math.floor(b[0] / cell); i <= Math.floor(b[2] / cell); i++) for (let k = Math.floor(b[1] / cell); k <= Math.floor(b[3] / cell); k++){
    const a = grid.get(i + ',' + k); if (a) for (const q of a) if (q[0] < b[2] && q[2] > b[0] && q[1] < b[3] && q[3] > b[1]) return true; } return false; };
  const put = b => { for (let i = Math.floor(b[0] / cell); i <= Math.floor(b[2] / cell); i++) for (let k = Math.floor(b[1] / cell); k <= Math.floor(b[3] / cell); k++){
    const id = i + ',' + k; let a = grid.get(id); if (!a) grid.set(id, a = []); a.push(b); } };
  for (const o of EXT.labs){
    const isT = o.kind === 'T';
    if (isT && s < EXT_TMIN[o.r]){ o.el.style.display = 'none'; o.dot.style.display = 'none'; continue; }
    const fs = isT ? EXT_TFS[o.r] : EXT_FS[o.kind] * (s < .03 ? .85 : 1);
    const sp = o.kind === 'P' ? .42 : o.kind === 'Q' ? .22 : o.kind === 'S' ? .16 : 0;
    const wpx = o.t.length * fs * (.62 + sp) + (isT ? EXT_DOT[o.r] + 5 : 0), hpx = fs * 1.15;
    // the label's box in canvas units (rotated names: their bounding box)
    const ca = Math.abs(Math.cos(o.a * Math.PI / 180)), sa = Math.abs(Math.sin(o.a * Math.PI / 180));
    const bw = (wpx * ca + hpx * sa) / s, bh = (wpx * sa + hpx * ca) / s;
    const cb = isT ? [o.x - EXT_DOT[o.r] / s, o.y - hpx * .6 / s, o.x + wpx / s, o.y + hpx * .6 / s] : [o.x - bw / 2, o.y - bh / 2, o.x + bw / 2, o.y + bh / 2];
    const overMain = cb[2] > hx0 && cb[0] < hx1 && cb[3] > hy0 && cb[1] < hy1;
    const sb = [cb[0] * s - pad, cb[1] * s - pad, cb[2] * s + pad, cb[3] * s + pad];
    if (overMain || hits(sb)){ o.el.style.display = 'none'; if (o.dot) o.dot.style.display = isT && !overMain && o.r >= 3 ? '' : 'none'; continue; }
    put(sb);
    const fe = fs / s;
    o.el.style.display = ''; o.el.style.fontSize = fe.toFixed(1) + 'px'; o.el.style.strokeWidth = (fe * .22).toFixed(1) + 'px';
    if (sp) o.el.style.letterSpacing = (fe * sp).toFixed(1) + 'px';
    if (isT){
      o.dot.style.display = '';
      o.el.setAttribute('x', (o.x + (EXT_DOT[o.r] + 4) / s).toFixed(1)); o.el.setAttribute('y', (o.y + fs * .36 / s).toFixed(1));
    } else {
      o.el.setAttribute('x', o.x); o.el.setAttribute('y', (o.y + fs * .36 / s).toFixed(1));
      o.el.setAttribute('transform', o.a ? `rotate(${o.a} ${o.x} ${o.y})` : '');
    }
  }
}
