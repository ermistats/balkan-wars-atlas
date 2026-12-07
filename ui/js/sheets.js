/* sheets.js: the three maps on the sheet (main map, 1878 inset, 1913 inset) kept apart:
   each map's drawing is clipped to its own frame, lettering may not cross a frame, the sheet margin
   between them is tinted, and the map bar can focus one map (zoom + veil over the others). "Greece only" hides
   everything outside GREECE_BOX (map.js) behind an opaque veil and keeps the view on that rectangle. */
'use strict';

const SHEETS = {
  main:      {grp: 'main', title: 'Main map', title_el: 'Κύριος χάρτης', poly: MAIN_FRAME},
  inset1878: {grp: '1878', title: '1878', title_el: '1878', box: [454, 2292, 3005, 4434]},
  inset1913: {grp: '1913', title: '1913', title_el: '1913', box: [457, 4503, 3708, 9109]},
};
const boxPoly = b => [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]];
Object.values(SHEETS).forEach(s => { s.poly = s.poly || boxPoly(s.box); s.bbox = bboxOf([s.poly]); });
const GRP2AREA = {main: 'main', '1878': 'inset1878', '1913': 'inset1913'};
let FOCUS = sessionStorage.getItem('bw.focus') || 'all';

function polyD(p){ return 'M' + p.map(q => q.join(',')).join('L') + 'Z'; }
function inPoly(x, y, p){
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++){
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}
// lettering of a map must stay inside that map (the publisher lines under the 1913 inset may sit just below it)
function boxInSheet(o, b){
  const s = SHEETS[o.a];
  if (!s && !(o.a === 'title' && o.b[2] < 3005)) return true;
  const p = !s ? boxPoly([440, 1000, 3010, 2270]) : s === SHEETS.inset1913 ? boxPoly([440, 4503, 3708, 9300]) : s.poly, m = 6;
  return [[b[0] + m, b[1] + m], [b[2] - m, b[1] + m], [b[2] - m, b[3] - m], [b[0] + m, b[3] - m]].every(([x, y]) => inPoly(x, y, p));
}

function initSheets(){
  // one clip path per map
  for (const [k, s] of Object.entries(SHEETS)){
    const cp = svgEl('clipPath', {id: 'clip-sheet-' + s.grp}, G.defs);
    svgEl('path', {d: polyD(s.poly)}, cp);
  }
  // the margin of the sheet around the three maps, tinted in the digital view
  const ww = WORLD_W || META.W, wh = WORLD_H || META.H;      // the sheet + the drawn southern extension (map.js EXT_BOX)
  const sheet = polyD([[0, 0], [ww, 0], [ww, wh], [0, wh]]);
  const holes = Object.values(SHEETS).map(s => polyD(s.poly)).join('');
  G.gutter = svgEl('path', {d: sheet + holes, class: 'gutter', 'fill-rule': 'evenodd'}); G.base.insertBefore(G.gutter, G.base.firstChild);
  G.veil = svgEl('path', {class: 'veil', 'fill-rule': 'evenodd'}); G.hl.parentNode.insertBefore(G.veil, G.hl);
  // map bar
  const bar = $('#mapbar');
  if (bar){
    bar.innerHTML = `<button data-focus="all" title="The whole sheet and the drawn extension to the south">Whole sheet</button>` +
      `<button data-focus="greece" title="Only Greece and its neighbours, cropped to a rectangle: today's Greece with Crete, the Dodecanese and the Anatolian coast, the rest of the sheet hidden">Greece only</button>` +
      Object.entries(SHEETS).map(([k, s]) => `<button data-focus="${k}" title="${k === 'main' ? 'The main map, 1912–1913' : k === 'inset1878' ? 'Inset: San Stefano and Berlin, 1878' : 'Inset: the Balkans after the wars, 1913'}">${k === 'main' ? s.title : 'Inset ' + s.title}</button>`).join('');
    bar.querySelectorAll('button').forEach(b => b.onclick = () => focusMap(b.dataset.focus, true));
  }
  focusMap(FOCUS, false);
}
// clip each vector layer to its own map (called after the layers are drawn)
function clipSheets(){
  VL.forEach(l => { if (l.g && SHEETS[GRP2AREA[l.grp]]) l.g.setAttribute('clip-path', `url(#clip-sheet-${l.grp})`); });
  if (G.army) G.army.setAttribute('clip-path', 'url(#clip-sheet-main)');
}
// used by map.js visible(): in the Greece-only view a name shows only if it lies wholly inside the rectangle
function focusOkLabel(o){
  if (FOCUS !== 'greece') return true;
  const b = o.b, B = GREECE_BOX;
  return o.a === 'main' && b[0] >= B[0] && b[1] >= B[1] && b[2] <= B[2] && b[3] <= B[3];
}
function focusMap(k, fly){
  if (k !== 'all' && k !== 'greece' && !SHEETS[k]) k = 'all';
  FOCUS = k; sessionStorage.setItem('bw.focus', k);
  const was = document.body.dataset.focus;
  document.body.dataset.focus = k;
  if (was && was !== k && (was === 'greece' || k === 'greece') && typeof layoutLettering === 'function') layoutLettering();
  $$('#mapbar [data-focus]').forEach(b => b.classList.toggle('on', b.dataset.focus === k));
  if (G.veil){
    const all = polyD([[-4000, -4000], [META.W + 4000, -4000], [META.W + 4000, META.H + 4000], [-4000, META.H + 4000]]);
    if (k === 'all') G.veil.setAttribute('d', '');
    else if (k === 'greece') G.veil.setAttribute('d', all + polyD(boxPoly(GREECE_BOX)));     // opaque (CSS): only the rectangle shows
    else G.veil.setAttribute('d', polyD([[-4000, -4000], [META.W + 4000, -4000], [META.W + 4000, META.H + 4000], [-4000, META.H + 4000]]) + polyD(SHEETS[k].poly));
  }
  if (fly){
    if (k === 'all'){ fit(); render(); settleSoon(); }
    else if (k === 'greece'){ const {w, h} = visibleViewRect(), [x0, y0, x1, y1] = GREECE_BOX; flyTo(GREECE_BOX, {scale: Math.min(w / (x1 - x0), h / (y1 - y0)) * .98, keepFocus: true}); }
    else { const b = SHEETS[k].bbox; flyTo(b, {pad: 1.04, maxS: 4}); }
  }
}
