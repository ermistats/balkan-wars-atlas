/* sheets.js: the three maps on the sheet (main map, 1878 inset, 1913 inset) kept apart:
   each map's drawing is clipped to its own frame, lettering may not cross a frame, the sheet margin
   between them is tinted, and the map bar can focus one map: the others are hidden behind an opaque veil. The main
   map is then shown alone as a full rectangle (MAIN_RECT, map.js), including the part the 1913 inset covers on the
   sheet (drawn by fill_main_rect.py); the view keeps to that rectangle. */
'use strict';

const SHEETS = {
  main:      {grp: 'main', title: 'Main map', title_el: 'Κύριος χάρτης', poly: MAIN_FRAME},
  inset1878: {grp: '1878', title: '1878', title_el: '1878', box: [454, 2292, 3005, 4434]},
  inset1913: {grp: '1913', title: '1913', title_el: '1913', box: [457, 4503, 3708, 9109]},
};
const boxPoly = b => [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]];
Object.values(SHEETS).forEach(s => { s.poly = s.poly || boxPoly(s.box); s.bbox = bboxOf([s.poly]); });
const GRP2AREA = {main: 'main', '1878': 'inset1878', '1913': 'inset1913'};
let FOCUS = sessionStorage.getItem('bw.focus2') || 'main';      // default: the main map alone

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
  const p = !s ? boxPoly([440, 1000, 3010, 2270]) : s === SHEETS.inset1913 ? boxPoly([440, 4503, 3708, 9300]) : s === SHEETS.main && FOCUS === 'main' ? boxPoly(MAIN_RECT) : s.poly, m = 6;
  return [[b[0] + m, b[1] + m], [b[2] - m, b[1] + m], [b[2] - m, b[3] - m], [b[0] + m, b[3] - m]].every(([x, y]) => inPoly(x, y, p));
}

function initSheets(){
  // one clip path per map
  for (const [k, s] of Object.entries(SHEETS)){
    const cp = svgEl('clipPath', {id: 'clip-sheet-' + s.grp}, G.defs);
    svgEl('path', {d: polyD(s.poly)}, cp);
    // the colour layer (#ovf) gets its own copy: a clip taken from another <svg> is not always refreshed by Chrome,
    // which left the land colours cut off at straight lines (seen in the baked squares)
    if (G.fdefs) svgEl('path', {d: polyD(s.poly)}, svgEl('clipPath', {id: 'clip-sheetf-' + s.grp}, G.fdefs));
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
    bar.innerHTML = `<button data-focus="main" title="Μόνο ο κύριος χάρτης, 1912–1913, ως πλήρες ορθογώνιο (χωρίς τα ένθετα και τον τίτλο)">Κύριος χάρτης</button>` +
      `<button data-focus="all" title="Όλο το φύλλο: ο κύριος χάρτης, τα δύο ένθετα και ο τίτλος">Όλο το φύλλο</button>` +
      `<button data-focus="greece" title="Όλη η σημερινή Ελλάδα, μαζί με την Κρήτη και τα Δωδεκάνησα, που σχεδιάζονται πέρα από το φύλλο">Όλη η Ελλάδα</button>` +
      `<button data-focus="inset1878" title="Ένθετο: Άγιος Στέφανος και Βερολίνο, 1878">Ένθετο 1878</button>` +
      `<button data-focus="inset1913" title="Ένθετο: τα Βαλκάνια μετά τους πολέμους, 1913">Ένθετο 1913</button>`;
    bar.querySelectorAll('button').forEach(b => b.onclick = () => focusMap(b.dataset.focus, true));
  }
  focusMap(FOCUS, false);
}
// clip each vector layer to its own map (called after the layers are drawn)
function clipSheets(){
  VL.forEach(l => { if (l.g && SHEETS[GRP2AREA[l.grp]]) for (const g of [l.g, l.gf, ...(l.gls || [])]) if (g) g.setAttribute('clip-path', `url(#clip-sheet${g === l.gf && G.fdefs ? 'f' : ''}-${l.grp})`); });
  if (G.army) G.army.setAttribute('clip-path', 'url(#clip-sheet-main)');
  focusFeats();
}
// the insets' town dots live in the main towns layer: hidden while the main map is shown alone (they sit over its corner)
function focusFeats(){
  const off = FOCUS === 'main';
  FEATS.forEach(fb => { const a = fb.f.properties.area; if (fb.el && fb.l.grp === 'main' && a && a !== 'main'){ fb.el.classList.toggle('off-focus', off); if (fb.raw) fb.raw.classList.toggle('off-focus', off); if (fb.ck) fb.ck.classList.toggle('off-focus', off); } });
}
// used by map.js visible(): with one map focused, only that map's names show
function focusOkLabel(o){
  return !SHEETS[FOCUS] || o.a === FOCUS;
}
function focusMap(k, fly){
  if (k !== 'all' && k !== 'greece' && !SHEETS[k]) k = 'all';
  FOCUS = k; sessionStorage.setItem('bw.focus2', k);
  const was = document.body.dataset.focus;
  document.body.dataset.focus = k;
  // the main map's clip: its printed outline, or the full rectangle when it is shown alone
  for (const cp of document.querySelectorAll('#clip-sheet-main path, #clip-sheetf-main path')) cp.setAttribute('d', polyD(k === 'main' ? boxPoly(MAIN_RECT) : MAIN_FRAME));
  if (typeof FEATS !== 'undefined') focusFeats();
  if (was && was !== k && (SHEETS[was] || SHEETS[k]) && typeof layoutLettering === 'function') layoutLettering();
  $$('#mapbar [data-focus]').forEach(b => b.classList.toggle('on', b.dataset.focus === k));
  if (k === 'main' && typeof extLayout === 'function') extLayout(true);
  if (G.veil){
    const all = polyD([[-4000, -4000], [META.W + 4000, -4000], [META.W + 4000, META.H + 4000], [-4000, META.H + 4000]]);
    if (k === 'all' || k === 'greece') G.veil.setAttribute('d', '');
    else G.veil.setAttribute('d', all + polyD(k === 'main' ? boxPoly(MAIN_RECT) : SHEETS[k].poly));     // opaque (CSS): only that map shows
  }
  if (fly){
    if (k === 'all'){ fit(); render(); settleSoon(); }
    else if (k === 'greece') flyTo(GREECE_BOX, {pad: 1.02, maxS: 4});
    else if (k === 'main'){ const {w, h} = visibleViewRect(), [x0, y0, x1, y1] = MAIN_RECT; flyTo(MAIN_RECT, {scale: Math.min(w / (x1 - x0), h / (y1 - y0)) * .98, keepFocus: true}); }
    else { const b = SHEETS[k].bbox; flyTo(b, {pad: 1.04, maxS: 4}); }
  }
}
