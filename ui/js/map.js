/* map.js: the view (tiles, pan/zoom), overlay groups, label boxes, selection highlight, callout, base mode */
'use strict';

const CATS = {
  C:{n:'Πόλεις και κωμοπόλεις', g:'Πόλεις', col:'#c62828'},
  P:{n:'Χώρες και περιοχές', g:'Χώρες/περιοχές', col:'#2e7d32'},
  S:{n:'Θάλασσες, κόλποι, λίμνες', g:'Θάλασσες/λίμνες', col:'#00838f'},
  R:{n:'Ποταμοί', g:'Ποταμοί', col:'#1565c0'},
  M:{n:'Όρη', g:'Όρη', col:'#795548'},
  I:{n:'Νησιά', g:'Νησιά', col:'#00897b'},
  D:{n:'Ημερομηνίες', g:'Ημερομηνίες', col:'#c2185b'},
  E:{n:'Ναυμαχίες', g:'Ναυμαχίες', col:'#3949ab'},
  B:{n:'Σημειώσεις συνόρων και ετών', g:'Σύνορα/έτη', col:'#ef6c00'},
  L:{n:'Υπόμνημα και τίτλος', g:'Υπόμνημα/τίτλος', col:'#455a64'},
  G:{n:'Μοίρες καννάβου', g:'Μοίρες', col:'#757575'},
  Y:{n:'Σύμβολα', g:'Σύμβολα', col:'#8e24aa'},
  H:{n:'Χειρόγραφα σημάδια', g:'Χειρόγραφα', col:'#f9a825'},
};
const AREAS = {main:'Κύριος χάρτης', inset1878:'Ένθετο 1878', inset1913:'Ένθετο 1913', title:'Τίτλος'};
const AREA_LONG = {main:'Κύριος χάρτης', inset1878:'Ένθετο · Συνθήκη του Αγίου Στεφάνου (1878)', inset1913:'Ένθετο · τα σύνορα μετά τους πολέμους (1913)', title:'Τίτλος και στοιχεία έκδοσης'};
// main-map frame and legend box (from vectors/REPORT.md)
// bottom extended from 8830 (printed neat line) to the 1913 inset's bottom edge, then (south_ext) beyond the sheet to Crete, the Dodecanese and Kastellorizo,
// and (east_strip, east_strip.py) right of the printed edge x 11895 to 12950, so the main map is a full rectangle
const MAIN_FRAME = [[3095,1015],[12950,1015],[12950,11800],[3800,11800],[3800,4440],[3095,4440]];
// the main map as a full rectangle: in the "Main map" view (sheets.js) the notch under the 1913 inset is drawn too
const MAIN_RECT = [3095, 1015, 12950, 11800];
// the drawn world: the sheet plus the southern extension beyond it; fit / zoom limits use it (set in initOverlay)
const EXT_BOX = [3800, 9109, 12950, 11800], GREECE_BOX = [4250, 4700, 12950, 11780];
let WORLD_W = 0, WORLD_H = 0;
const LEGEND_BOX = [10465, 7630, 11895, 8830];

const view = $('#view'), world = $('#world'), ov = $('#ov'), tip = $('#tip');
let META = null, LABELS = [], byId = {};
let S = 1, TX = 0, TY = 0;                     // screen = canvas * S + T
const onCat = {}, onArea = {};
let query = '';
let MODE = sessionStorage.getItem('bw.mode2') || 'digital';  // the digital map is the main view; paper and blend are side options
if (!['paper', 'digital', 'blend'].includes(MODE)) MODE = 'digital';
let SCAN_OP = +(localStorage.getItem('bw.scan') || 0.45);
const G = {};

function initOverlay(){
  WORLD_W = Math.max(META.W, EXT_BOX[2]); WORLD_H = Math.max(META.H, EXT_BOX[3]);
  ov.setAttribute('width', WORLD_W); ov.setAttribute('height', WORLD_H); ov.setAttribute('viewBox', `0 0 ${WORLD_W} ${WORLD_H}`);
  world.style.width = WORLD_W + 'px'; world.style.height = WORLD_H + 'px';
  world.style.setProperty('--ww', WORLD_W + 'px'); world.style.setProperty('--wh', WORLD_H + 'px');
  // 3.20: the paper and its vignette, drawn only within the window (winApply) rather than over the whole world
  G.bg = document.createElement('div'); G.bg.id = 'wbg'; world.prepend(G.bg);
  G.defs = svgEl('defs', null, ov);
  // 3.18: the filled layers, cut into the grid (carto.js CHUNK_T, chunks.js), in their own SVG under #ov; it mirrors
  // #ov's classes (mode, stage) like #ovt, and carries no --k
  G.fill = svgEl('svg', {id: 'ovf', width: WORLD_W, height: WORLD_H, viewBox: `0 0 ${WORLD_W} ${WORLD_H}`});
  ov.before(G.fill); G.fdefs = svgEl('defs', null, G.fill);
  // the lettering, label boxes, sheet veil and highlight live in a second SVG (#ovt) right above #ov, promoted to its
  // own compositor layer (perf.css): while the view zooms, the compositor scales that layer instead of re-rasterising
  // hundreds of haloed glyphs every frame; settle() re-rasterises it once at the final scale. #ovt mirrors #ov's classes.
  G.ovt = svgEl('svg', {id: 'ovt', width: WORLD_W, height: WORLD_H, viewBox: `0 0 ${WORLD_W} ${WORLD_H}`});
  ov.after(G.ovt);
  const mirror = () => { const c = ov.getAttribute('class') || ''; G.ovt.setAttribute('class', c); G.fill.setAttribute('class', c); };
  mirror(); new MutationObserver(mirror).observe(ov, {attributes: true, attributeFilter: ['class']});
  for (const k of ['base', 'stage', 'army', 'nhit', 'sym']) G[k] = svgEl('g', {id: 'g-' + k}, ov);   // nhit: carto.js nameHits
  for (const k of ['text', 'boxes', 'texts', 'hl']) G[k] = svgEl('g', {id: 'g-' + k}, G.ovt);
}

/* ---------------- label boxes (paper mode) ---------------- */
const visible = o => onCat[o.c] && onArea[o.a] && (!query || o.k.includes(query)) && (typeof warOkLabel !== 'function' || warOkLabel(o)) && (typeof playOkLabel !== 'function' || playOkLabel(o)) && (typeof focusOkLabel !== 'function' || focusOkLabel(o));
function buildBoxes(){
  const sorted = [...LABELS].sort((a, b) => b.area - a.area);     // small boxes on top
  for (const o of sorted){
    const [x0, y0, x1, y1] = o.b, p = 4;
    const r = svgEl('rect', {x: x0 - p, y: y0 - p, width: x1 - x0 + 2 * p, height: y1 - y0 + 2 * p, rx: 4, class: 'lbox' + (o.u ? ' unc' : '')}, G.boxes);
    r.style.stroke = CATS[o.c].col; r.style.fill = CATS[o.c].col;
    r.onmouseenter = e => showTip(o, e); r.onmousemove = moveTip; r.onmouseleave = hideTip;
    r.onclick = () => { if (!moved) selectLabel(o, false); };
    o.el = r;
  }
}
function labelText(o){
  if (o.c === 'D'){ let s = o.t; if ($('#optGreg').checked && o.g) s += '  →  ' + o.g; return s; }
  if (o.c === 'Y' && !o.t) return 'σύμβολο χάρτη';
  return o.t;
}
// apply search / category / area filters to the map and the lists
function refresh(){
  const showBoxes = $('#optBoxes').checked, showText = $('#optText').checked;
  G.texts.textContent = '';
  let n = 0;
  for (const o of LABELS){
    const v = visible(o); if (v) n++;
    if (o.el) o.el.style.display = (v && showBoxes) || o === SELL ? '' : 'none';
    if (v && showText && MODE === 'paper'){
      const [x0, y0, x1, y1] = o.b, h = Math.max(14, Math.min(60, (y1 - y0) * .55, (x1 - x0) * .25 + 10));
      const t = svgEl('text', {x: x0, y: y0 - 8, 'font-size': h, fill: CATS[o.c].col}, G.texts); t.textContent = labelText(o);
    }
  }
  setHud(`${n} από ${LABELS.length} επιγραφές`);
  if (typeof renderPlaces === 'function') renderPlaces();
  settleSoon();
}

/* ---------------- tooltip ---------------- */
const VERD = {match:'✓ συμφωνεί με την ιστορία', partial:'≈ συμφωνεί εν μέρει', mismatch:'✗ διαφέρει από την ιστορία', not_on_map:'δεν τυπώνεται στον χάρτη', unverified:'? η ημερομηνία δεν έχει ελεγχθεί'};
const VERD_SHORT = {match:'✓ συμφωνεί', partial:'≈ εν μέρει', mismatch:'✗ διαφέρει', not_on_map:'∅ εκτός χάρτη', unverified:'? ανεπαλήθευτο'};
function showTip(o, e){
  const c = CATS[o.c];
  let h = `<div class="c">${c.n} · ${c.g}</div><div class="t">${esc(labelText(o))}</div>`;
  if (o.c === 'D'){ if (o.p) h += `<div class="n">τόπος: ${esc(o.p)}</div>`; if (o.g) h += `<div class="n">νέο ημερολόγιο: ${esc(fmtD(o.g))}</div>`; }
  const mn = modernName(o); if (mn) h += `<div class="n">σήμερα: ${esc(mn)}</div>`;
  if (o.ev && o.ev.length) h += `<div class="n">${esc(typeof evTitle === 'function' ? evTitle(o.ev[0]) : o.ev[0].title_el || o.ev[0].title_en || '')}${o.ev.length > 1 ? ` (+${o.ev.length - 1})` : ''}</div>`;
  tipHTML(h, e);
}
function tipHTML(h, e){ tip.innerHTML = h; tip.style.display = 'block'; moveTip(e); }
function moveTip(e){
  const w = tip.offsetWidth, h = tip.offsetHeight;
  let x = e.clientX + 14, y = e.clientY + 14;
  if (x + w > innerWidth - 8) x = e.clientX - w - 14;
  if (y + h > innerHeight - 8) y = e.clientY - h - 14;
  tip.style.left = x + 'px'; tip.style.top = y + 'px';
}
const hideTip = () => { tip.style.display = 'none'; };
// 3.19: of a modern name given as "English / local", the Greek form when there is one, else the first
const mnPick = (...xs) => { const ps = xs.filter(Boolean).flatMap(s => String(s).split(' / ')).map(s => s.trim()).filter(Boolean); return ps.find(s => /[Ͱ-Ͽ]/.test(s)) || ps[0] || ''; };
function modernName(o){
  const d = o.pk && DOSS[o.pk], p = o.place, h = o.hist;
  if (d && d.names && d.names.modern_en) return mnPick(d.names.modern_en, d.names.modern_local) + (d.country_today ? ', ' + d.country_today : '');
  if (p && p.modern_name) return mnPick(p.modern_name, p.modern_name_local) + (p.country_today ? ', ' + p.country_today : '') + (p.identified === false ? ' (αβέβαιο)' : '');
  if (h && h.modern_name && !/^n\/a/.test(h.modern_name)) return h.modern_name + (h.country_today && h.country_today !== 'n/a' ? ', ' + h.country_today : '');
  return '';
}

/* ---------------- selection highlight + small callout ---------------- */
let SELL = null;                // selected label
let CALL = null;                // {b:[x0,y0,x1,y1], title, sub, pt?}
let HL_T = 0;                   // when the current selection was made: its box glows for the first few seconds only
const hlAge = el => { el.style.animationDelay = -Math.min(performance.now() - HL_T, 9999) + 'ms'; return el; };
function setHighlight(b, title, sub, opts = {}){
  G.hl.textContent = ''; HLL = null; HL_T = performance.now();
  CALL = b ? {b, title, sub} : null;
  unpick();
  if (b){
    const p = 10, [x0, y0, x1, y1] = b;
    // a route or a symbol lights up itself (see pick()); the ring only marks a spot with nothing exact under it
    if (opts.point){ if (opts.ring !== false) svgEl('circle', {cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, class: 'hl-ring'}, G.hl); }
    else svgEl('rect', {x: x0 - p, y: y0 - p, width: x1 - x0 + 2 * p, height: y1 - y0 + 2 * p, rx: 8, class: 'hl-box'}, G.hl);
  }
  paintCallout();
}
// the clicked map element itself stays lit (a battle symbol, a landing…)
let PICKED = null;
function pick(el){ unpick(); if (el){ PICKED = el; el.classList.add('picked'); } }
function unpick(){ if (PICKED){ PICKED.classList.remove('picked'); PICKED = null; } }
function clearSelection(){
  if (SELL && SELL.el) SELL.el.classList.remove('sel');
  SELL = null; setHighlight(null); clearRouteHot(); refresh();
}
// × on the map: clear the selection and the item open in the History tab
function closeSelection(){
  clearSelection();
  if (typeof SELF !== 'undefined') SELF = null;
  if (typeof INFO !== 'undefined'){ INFO.cur = null; INFO.stack.length = 0; if (typeof paintInfo === 'function') paintInfo(); }
  setHash('');
}
// the selection box follows the drawn lettering (its size changes with the zoom), not the box of the print
let HLL = null;                 // labels the highlight wraps (an event: its name and its date); default: the selected label
function fitHighlight(){
  if (!CALL || MODE === 'paper') return;
  const ls = (HLL || (SELL ? [SELL] : [])).filter(o => o && o.dt && o.dt.isConnected && o.dt.style.display !== 'none');
  const boxes = [];
  for (const o of ls){
    let bb; try { bb = o.dt.getBBox(); } catch (_){ continue; }
    if (!bb || !(bb.width > 0)) continue;
    boxes.push({o, bb, m: o.dt.getCTM()});
  }
  if (!boxes.length) return;
  const p = 6 / S, ext = [Infinity, Infinity, -Infinity, -Infinity];
  G.hl.textContent = '';
  for (const {o, bb, m} of boxes){
    hlAge(svgEl('rect', {x: bb.x - p, y: bb.y - p, width: bb.width + 2 * p, height: bb.height + 2 * p, rx: 5 / S, class: 'hl-box', transform: o.dt.getAttribute('transform') || ''}, G.hl));
    if (!m) continue;
    [[bb.x, bb.y], [bb.x + bb.width, bb.y], [bb.x, bb.y + bb.height], [bb.x + bb.width, bb.y + bb.height]].forEach(([x, y]) => {
      // getCTM stops at #ovt, whose viewBox is the drawn window (3.20): add the window's corner back (no scale)
      const X = m.a * x + m.c * y + m.e + (WIN ? WIN[0] : 0), Y = m.b * x + m.d * y + m.f + (WIN ? WIN[1] : 0);
      ext[0] = Math.min(ext[0], X - p); ext[1] = Math.min(ext[1], Y - p); ext[2] = Math.max(ext[2], X + p); ext[3] = Math.max(ext[3], Y + p);
    });
  }
  if (isFinite(ext[0])){ CALL.b = ext; placeCallout(); }
}
function paintCallout(){
  const c = $('#callout');
  if (!CALL || !CALL.title){ c.hidden = true; return; }
  c.innerHTML = `<button class="co-main" title="Λεπτομέρειες στην καρτέλα Γεγονότα"><b>${esc(CALL.title)}</b>${CALL.sub ? `<span>${esc(CALL.sub)}</span>` : ''}</button><button class="co-x" title="Καθαρισμός (Esc)" aria-label="Καθαρισμός">×</button>`;
  c.hidden = false;
  c.querySelector('.co-main').onclick = () => { setTab('info'); if (isNarrow()) setSheet('half'); };   // setTab also opens a collapsed panel
  c.querySelector('.co-x').onclick = () => closeSelection();
  placeCallout();
}
function placeCallout(){
  const c = $('#callout');
  if (!CALL || c.hidden) return;
  const [x0, y0, x1, y1] = CALL.b, R = visibleViewRect();     // kept inside the free area (not under the panel or the dock)
  const cx = (x0 + x1) / 2 * S + TX, top = y0 * S + TY - 12;
  const w = c.offsetWidth, h = c.offsetHeight;          // all reads before the writes: one layout, not three
  const rr = isNarrow() ? 64 : 0;                       // phones: keep clear of the right control column (INSETS.r is 0 there)
  const lo = R.x + 8, hi = Math.max(lo, R.x + R.w - rr - w - 8), floor = R.y + R.h - h - 8;   // floor: above the dock / the sheet
  let below = top - h < R.y + 8, t = below ? y1 * S + TY + 14 : top - h;
  if (below && t > floor){ below = false; t = Math.max(R.y + 8, Math.min(top - h, floor)); }   // no room under it either: above, held in the free area
  else if (!below && t > floor) t = Math.max(R.y + 8, floor);                                 // the item itself is under the dock
  let left = clamp(cx - w / 2, lo, hi);
  // desktop: the callout stays clear of the legend at the bottom right (it would paint over it: z-callout > z-chrome)
  const lg = !isNarrow() && $('#legend'), lr = lg && !lg.hidden && lg.getClientRects().length ? lg.getBoundingClientRect() : null;
  if (lr && left + w > lr.left - 8 && t < lr.bottom && t + h > lr.top) left = Math.max(lo, lr.left - 8 - w);
  c.style.left = left + 'px';
  c.classList.toggle('below', below);
  c.style.top = t + 'px';
}

function selectLabel(o, fly = true, opts = {}){
  if (!o) return;
  if (SELL && SELL.el) SELL.el.classList.remove('sel');
  SELL = o;
  if (o.el){ o.el.classList.remove('sel'); void o.el.getBBox(); o.el.classList.add('sel'); o.el.parentNode.appendChild(o.el); }
  setHighlight(o.b, labelText(o), shortModern(o));
  setHash('id=' + o.id);
  if (opts.info !== false) showInfo(() => infoLabel(o), {key: 'l' + o.id});
  refresh();
  if (MODE !== 'paper' && typeof layoutLettering === 'function'){ layoutLettering(); fitHighlight(); }
  if (fly && o.a !== 'main' && typeof FOCUS !== 'undefined' && FOCUS === 'main') focusMap('all', false);   // a name on an inset: show the whole sheet
  if (fly) flyTo(o.b);
}
function shortModern(o){
  const d = o.pk && DOSS[o.pk];
  if (d && d.names && d.names.modern_en && norm(d.names.modern_en) !== norm(o.t)) return d.names.modern_en;
  if (o.place && o.place.modern_name) return o.place.modern_name;
  if (o.hist && o.hist.modern_name && !/^n\/a/.test(o.hist.modern_name)) return o.hist.modern_name;
  if (o.c === 'D' && o.p) return o.p;
  return '';
}
function setHash(h){ history.replaceState(null, '', h ? '#' + h : location.pathname + location.search); }

/* ---------------- base mode ---------------- */
let PAPER_URL = null;
function setMode(m){
  if (!['paper', 'digital', 'blend'].includes(m)) m = 'digital';
  MODE = m; sessionStorage.setItem('bw.mode2', m);
  document.body.dataset.mode = m;
  ov.classList.toggle('dig', m !== 'paper'); ov.classList.toggle('blend', m === 'blend'); ov.classList.toggle('paper', m === 'paper');
  view.classList.toggle('dig', m !== 'paper');
  world.style.setProperty('--scan', m === 'blend' ? SCAN_OP : 1);
  $$('#modeSeg [data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
  $('#optBoxes').checked = m === 'paper';
  if (typeof applyModeLayers === 'function') applyModeLayers();
  if (m === 'paper' && typeof lodRaw === 'function') lodRaw();
  const hint = {paper:'Ο φωτογραφημένος χάρτης τοίχου. Άναψε διανυσματικά επίπεδα παρακάτω για να σχεδιαστούν από πάνω.',
    digital:'Ο χάρτης ξανασχεδιασμένος από τα διανυσματικά επίπεδα και τη μεταγραμμένη γραφή.',
    blend:'Η σάρωση αχνά κάτω από τον ξανασχεδιασμένο χάρτη.'}[m];
  $('#modeHint').textContent = hint;
  $('#scanRow').hidden = m !== 'blend';
  refresh(); render(); settleSoon(true);
  if (typeof buildLegend === 'function') buildLegend();
}
function setScan(v){
  SCAN_OP = +v; localStorage.setItem('bw.scan', SCAN_OP);
  $('#scanOp').value = $('#scanOp2').value = SCAN_OP; $('#scanOut').textContent = Math.round(SCAN_OP * 100) + '%';
  if (MODE === 'blend') world.style.setProperty('--scan', SCAN_OP);
}
async function initPaper(){
  const meta = await getJ('vectors/paper_texture.json', null);
  const im = await imgExists('vectors/paper_texture.jpg');
  let base = [240, 232, 211];
  if (meta && meta.mean_color){
    const mc = meta.mean_color;
    base = Array.isArray(mc) ? mc.slice(0, 3) : hexRGB(mc);
    world.style.backgroundColor = `rgb(${base.join(',')})`;
  }
  PAPER_URL = im ? new URL('vectors/paper_texture.jpg', location.href).href : makePaperTexture(512, base);
  const tile = im ? (meta && meta.tile_px ? meta.tile_px : 1024) : 900;
  world.style.setProperty('--paper-img', `url("${PAPER_URL}")`);
  world.style.setProperty('--paper-size', tile + 'px');
  DATA['vectors/paper_texture.jpg'] = im ? 'loaded' : 'missing';
}

/* ---------------- pan / zoom / tiles ---------------- */
// the area the whole view shows: the sheet + the drawn extensions, or only the main map's rectangle (sheets.js focus)
const mainOnly = () => typeof FOCUS !== 'undefined' && FOCUS === 'main';
function fitBox(){ return mainOnly() ? MAIN_RECT : [0, 0, WORLD_W || META.W, WORLD_H || META.H]; }
// the whole map, framed inside the free area (shell.js INSETS: not under the panel, the sheet or the timeline dock)
function fit(){
  const {x, y, w, h} = visibleViewRect(), [x0, y0, x1, y1] = fitBox(), ww = x1 - x0, wh = y1 - y0;
  S = Math.min(w / ww, h / wh) * .98; TX = x + (w - ww * S) / 2 - x0 * S; TY = y + (h - wh * S) / 2 - y0 * S;
}
// zooming out stops at half the whole map (or, in the Main map view, a little beyond its rectangle), measured on the
// free area (at least half the view, so a tall phone sheet does not let the map shrink to a stamp)
function clampS(s){
  const [x0, y0, x1, y1] = fitBox(), {w, h} = visibleViewRect(), fw = Math.max(w, view.clientWidth * .5), fh = Math.max(h, view.clientHeight * .5);
  // the main map alone (3.17): out to the whole wider map around it (extmap.js), Italy to the Caucasus
  const xr = mainOnly() && typeof EXT !== 'undefined' && EXT.j ? EXT.j.rect : null;
  const mn = xr ? Math.max(view.clientWidth / (xr[2] - xr[0]), view.clientHeight / (xr[3] - xr[1])) : Math.min(fw / (x1 - x0), fh / (y1 - y0)) * (mainOnly() ? .9 : .5);
  return Math.max(mn, Math.min(4, s));
}
function zoomAt(px, py, f){
  const ns = clampS(S * f); f = ns / S;
  TX = px - (px - TX) * f; TY = py - (py - TY) * f; S = ns; render();
}
// the free map area {x, y, w, h} in view px: the part not covered by the panel, the phone sheet or the timeline dock.
// It reads the insets cached by shell.js (no layout reads of the panels: flights call it).
function visibleViewRect(){
  const I = (typeof INSETS !== 'undefined' && INSETS) || {l: 0, t: 0, r: 0, b: 0};
  const vw = view.clientWidth, vh = view.clientHeight;
  return {x: I.l, y: I.t, w: Math.max(160, vw - I.l - I.r), h: Math.max(160, vh - I.t - I.b)};
}
let anim = null, FLYING = false, FLY = null;      // FLY: the running flight's target (shell.js shifts it when the free area changes mid-flight)
function flyTo(b, opts = {}){
  if (!META) return;
  // a place outside the main map brings the whole sheet back
  if (mainOnly() && !opts.keepFocus){ const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
    if (cx < MAIN_RECT[0] || cx > MAIN_RECT[2] || cy < MAIN_RECT[1] || cy > MAIN_RECT[3]) focusMap('all', false); }
  const [x0, y0, x1, y1] = b, {x: rx, y: ry, w: vw, h: vh} = visibleViewRect();
  const pad = opts.pad != null ? opts.pad : 4;
  const ts = opts.scale ? clampS(opts.scale) : opts.keepScale ? S : clampS(Math.min(vw / ((x1 - x0) * pad + 1400), vh / ((y1 - y0) * pad + 1100), opts.maxS || .6));
  const tx = rx + vw / 2 - (x0 + x1) / 2 * ts, ty = ry + vh / 2 - (y0 + y1) / 2 * ts;
  const s0 = S, x0_ = TX, y0_ = TY, t0 = performance.now(), dur = opts.dur || 650, F = FLY = {tx, ty};
  cancelAnimationFrame(anim); FLYING = true;
  const step = now => {
    let k = Math.min(1, (now - t0) / dur); k = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    S = s0 + (ts - s0) * k; TX = x0_ + (F.tx - x0_) * k; TY = y0_ + (F.ty - y0_) * k; render();
    if (k < 1) anim = requestAnimationFrame(step); else { FLYING = false; FLY = null; settleSoon(); }
  };
  anim = requestAnimationFrame(step);
}
function inView(b){
  const vx0 = -TX / S, vy0 = -TY / S, vx1 = vx0 + view.clientWidth / S, vy1 = vy0 + view.clientHeight / S;
  return b[2] > vx0 && b[0] < vx1 && b[3] > vy0 && b[1] < vy1;
}
const tiles = new Map();
let raf = 0, lastS = 0, lastTX = NaN, lastTY = NaN;
// 3.20: #world is a promoted layer only while the view moves (pan, zoom, fly): a pan is then compositor work and a
// zoom scales that raster. At rest the layer is dropped and the map is painted straight into the page at the exact
// scale: a promoted layer the size of the map lost pieces after a jump (Chrome left them unpainted, the backdrop showed
// through, tools/perfcheck.mjs callout / long_pan), and a page paint cannot. RS: the scale the moving layer was rastered at.
let MOVING = false, RS = 0, mvT = 0, rrT = 0, PROMO = false;
function reraster(){
  RS = S; cancelAnimationFrame(rrT);
  winApply();                                // the drawn window follows (memory stays bounded)
  if (!PROMO) return;
  world.style.willChange = 'auto';
  rrT = requestAnimationFrame(() => { rrT = requestAnimationFrame(() => { if (PROMO) world.style.willChange = 'transform'; }); });
}
function moveStart(){
  MOVING = true;
  if (!PROMO){ PROMO = true; RS = S; cancelAnimationFrame(rrT); world.style.willChange = 'transform'; }
  else if (S < RS * .7) reraster();
  clearTimeout(mvT); mvT = setTimeout(moveEnd, 260);
}
function moveEnd(){
  if (FLYING || (typeof drag !== 'undefined' && drag && pts.size)){ clearTimeout(mvT); mvT = setTimeout(moveEnd, 200); return; }
  MOVING = false;
  if (winStale(WIN_M * .5) || Math.abs(Math.log(S / (RS || S))) > .03) winApply();
  PROMO = false; RS = 0; cancelAnimationFrame(rrT); world.style.willChange = 'auto';   // at rest: painted in the page
  if (K_ON && Math.abs(Math.log(K_ON * S)) > .1) setK(1 / S, true);
  // a pan brought names into view that were left out of the last layout (carto.js placeLabels): lay them out now
  if (typeof LAY_AT !== 'undefined' && LAY_AT && Math.abs(Math.log(S / LAY_AT[4])) < .1 && typeof layoutLettering === 'function'){
    const vw = view.clientWidth / S, vh = view.clientHeight / S, x0 = -TX / S, y0 = -TY / S, [a, b, c, d] = LAY_AT;
    if (x0 < a + vw * .25 || y0 < b + vh * .25 || x0 + vw > c - vw * .25 || y0 + vh > d - vh * .25){ layoutLettering(); fitHighlight(); }
  }
}
/* 3.20: the drawn window. Every map SVG (fills #ovf, lines #ov, lettering #ovt, the wider map #ext) covers only the view
   and half a view on each side, not the whole map: its viewBox is that window and it clips to it. A browser rasters
   the visible part of the promoted #world at the scale it was promoted at, so after a big zoom-out the whole map,
   rastered at a close-up scale, could need gigabytes of tiles on a 2x screen; the browser then drew some tiles and left
   the rest empty (lines missing over part of the map on a MacBook). With the window, what can be visible is never more
   than about 2x2 views at the raster scale, whatever the zoom history; and a browser paints only the pieces inside
   the window (the grid cells of chunks.js outside it are skipped). The window moves with the raster (reraster), when the
   view rests (moveEnd), and at once when a pan or zoom-out reaches its edge (draw). */
const WIN_M = .5;                            // margin on each side, in views
let WIN = null, winT = 0, winTrail = 0, VW = 0, VH = 0;
// the view's size, read once per layout change (draw() must not read layout after writing the transform)
const viewSize = () => { VW = view.clientWidth; VH = view.clientHeight; };
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(viewSize).observe(view);
function winRect(){
  if (!VW) viewSize();
  const vw = VW / S, vh = VH / S, x0 = -TX / S, y0 = -TY / S, m = typeof BAKING !== 'undefined' && BAKING ? .02 : WIN_M;   // the bake: just the shot
  return [Math.floor(x0 - vw * m), Math.floor(y0 - vh * m), Math.ceil(x0 + vw * (1 + m)), Math.ceil(y0 + vh * (1 + m))];
}
function winSet(svg, a, b, c, d){
  if (!svg) return;
  if (c <= a || d <= b){ a = b = 0; c = d = 1; }              // nothing of it in the window
  const w = c - a, h = d - b;
  svg.style.left = a + 'px'; svg.style.top = b + 'px';
  svg.setAttribute('width', w); svg.setAttribute('height', h); svg.setAttribute('viewBox', `${a} ${b} ${w} ${h}`);
}
function winApply(){
  winT = performance.now(); clearTimeout(winTrail);
  if (!VW) viewSize();
  if (!META || !S || !VW) return;
  const r = WIN = winRect();
  for (const svg of [G.fill, ov, G.ovt]) winSet(svg, ...r);
  if (G.bg){ const s = G.bg.style; s.left = r[0] + 'px'; s.top = r[1] + 'px'; s.width = (r[2] - r[0]) + 'px'; s.height = (r[3] - r[1]) + 'px';
    s.backgroundPosition = `${-r[0]}px ${-r[1]}px, ${-r[0]}px ${-r[1]}px`; }
  if (typeof EXT !== 'undefined' && EXT.svg && EXT.j){ const R = EXT.j.rect;
    winSet(EXT.svg, Math.max(r[0], R[0]), Math.max(r[1], R[1]), Math.min(r[2], R[2]), Math.min(r[3], R[3])); }
}
// the view (in map px) has reached the window's edge (inner: or comes within that share of a view of it)
function winStale(inner = 0){
  if (!WIN) return true;
  if (!VW) viewSize();
  const vw = VW / S, vh = VH / S, x0 = -TX / S, y0 = -TY / S, mx = vw * inner, my = vh * inner;
  return x0 - mx < WIN[0] || y0 - my < WIN[1] || x0 + vw + mx > WIN[2] || y0 + vh + my > WIN[3];
}
function render(){ if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); }
// --k (1/scale) drives the screen-constant line widths of thousands of SVG nodes: changing it restyles and repaints
// all of them, so while the view moves it is only refreshed in ~20% steps; settle() sets the exact value.
let K_ON = 0;
function setK(k, all){ K_ON = k; const v = k.toFixed(4); ov.style.setProperty('--k', v); if (all && G.ovt) G.ovt.style.setProperty('--k', v); if (typeof EXT !== 'undefined' && EXT.kg) for (const g of EXT.kg) g.style.setProperty('--k', v); }   // #ovt (lettering: sizes set by placeLabels) follows on settle
// the lettering layer keeps the raster scale it had when the gesture began (cheap, slightly soft while zooming in);
// dropping and restoring its layer hint makes the compositor raster it afresh at the settled scale
let crispT = 0;
function crispLetters(){
  if (!G.ovt) return;
  cancelAnimationFrame(crispT);
  const xs = typeof EXT !== 'undefined' && EXT.svg ? EXT.svg : null;     // the map beyond the sheet (extmap.js) too
  G.ovt.style.willChange = 'auto'; if (xs) xs.style.willChange = 'auto';
  crispT = requestAnimationFrame(() => { crispT = requestAnimationFrame(() => { G.ovt.style.willChange = ''; if (xs) xs.style.willChange = ''; }); });
}
/* ---------------- 3.21: the baked digital map ----------------
   The static map (paper ground, land and sea, borders, rivers, coasts, frames, graticule, the names, the wider map
   around the sheet) is drawn once ahead of time into image squares at five zoom levels (tools/bake.mjs, 256 css px
   squares at 2x pixels), plus two close-in levels of the main map (tools/bake_deep.mjs), the way web maps are served:
   the browser only places the squares in view. Live on top: the army routes, fronts, symbols, the playback, the
   highlight, the names that change with date or war (carto.js labLive), and the names' boxes (hover and click). The
   live drawing underneath stays in place unseen (opacity 0: not painted, still clickable). In a state the squares were
   not made for (a layer switched off, a search, a filtered category, an inset view) the map is drawn live as before. */
// two sets of squares: tiles_dig (the map as printed, with the names) and tiles_dig_plain (the map as a timeline period
// shows it: land untinted, no names, for the period's colours to go over with the names live on top)
// and for each, the close-in levels (scale 1 and 2) of the main map: tiles_dig_deep, tiles_dig_plain_deep (bake_deep.mjs)
let BK = null, BKP = null, BKD = null, BKPD = null, BAKED = false, BKPLAIN = false, bkPL = '';
// where the close-in squares are used: the main map (with the whole sheet shown, not where the 1913 inset overlaps it)
const BKD_USE = {main: [3095, 1015, 12950, 11800], all: [3708, 1015, 12950, 11800]};
for (const [dir, set] of [['tiles_dig', m => BK = m], ['tiles_dig_plain', m => BKP = m], ['tiles_dig_deep', m => BKD = m], ['tiles_dig_plain_deep', m => BKPD = m]])
  fetch(dir + '/meta.json', {cache: 'no-cache'}).then(r => r.ok ? r.json() : null).then(m => { if (m && m.levels){ set(m); if (typeof render === 'function' && META) render(); } }).catch(() => {});
function bakeKey(){
  const f = typeof FOCUS !== 'undefined' ? FOCUS : 'all';
  const ls = typeof VL !== 'undefined' ? VL.filter(l => !l.adv && l.g && l.g.parentNode && l.g.parentNode.id === 'g-base').map(l => l.on ? 1 : 0).join('') : '';
  const lt = $('#optLetter') ? +$('#optLetter').checked : 1;
  const cats = Object.keys(onCat).sort().map(k => onCat[k] ? 1 : 0).join(''), areas = Object.keys(onArea).sort().map(k => onArea[k] ? 1 : 0).join('');
  return [f, ls, lt, cats, areas].join('|');
}
// the squares that fit what the map shows now, or null (drawn live)
function bkWant(){
  if (MODE !== 'digital' || query) return null;
  // a timeline period (stages.js) of the main map: the plain squares; of an inset: live
  // 3.24: a battle story (battlestory.js) shows the plain squares too: land untinted for each side's ground, names live
  const bst = document.body.classList.contains('bstory');
  const stg = typeof STG !== 'undefined' && STG.on && STG.cur;
  if (stg && !bst && !ov.classList.contains('stage-main')) return null;
  const plain = !!stg || bst;
  const m = plain ? BKP : BK, f = m && m.focus[typeof FOCUS !== 'undefined' ? FOCUS : 'all'], key = bakeKey();
  if (!f || f.key !== key) return null;
  const d = plain ? BKPD : BKD, dok = d && d.key === key.split('|').slice(1).join('|');
  return {m, f, dir: plain ? 'tiles_dig_plain' : 'tiles_dig', plain, d: dok ? d : null};
}
function bkSet(on, plain = false){
  if (on === BAKED && plain === BKPLAIN) return;
  BAKED = on; BKPLAIN = on && plain;
  view.classList.toggle('baked', on); view.classList.toggle('bkplain', BKPLAIN);
  bkPL = '';
  if (typeof layoutLettering === 'function' && typeof LETTER !== 'undefined' && LETTER.length) layoutLettering();   // baked names off / live names on
  if (typeof fitHighlight === 'function') fitHighlight();
}
// 3.23: the squares are painted onto one canvas the size of the view (#bkcv, under #world) each time the view moves,
// the way web maps draw their tiles. As images inside the moving map layer they depended on Chrome rastering that layer
// in time, and a fast drag or zoom showed bare background for a moment (tools/blankcheck.mjs: up to 30% of the view).
// The canvas shows on every frame whatever squares are decoded, over the coarser levels already there.
const BKC = {cv: null, cx: null, cache: new Map(), raf: 0, tick: 0, cap: 220, drawn: false};
const bkDecode = b => typeof createImageBitmap === 'function' ? createImageBitmap(b) : new Promise((res, rej) => {
  const im = new Image(), u = URL.createObjectURL(b); im.onload = () => { URL.revokeObjectURL(u); res(im); }; im.onerror = rej; im.src = u; });
// a square: decoded (returned), loading, or asked for now
function bkGet(key, url){
  const t = BKC.cache.get(key);
  if (t){ t.used = BKC.tick; return t.bmp; }
  const n = {bmp: null, used: BKC.tick, ac: typeof AbortController === 'function' ? new AbortController() : null, bad: false};
  BKC.cache.set(key, n);
  fetch(url, n.ac ? {signal: n.ac.signal} : {}).then(r => r.ok ? r.blob() : Promise.reject(new Error(r.status))).then(bkDecode)
    .then(bmp => { if (BKC.cache.get(key) !== n){ if (bmp.close) bmp.close(); return; } n.bmp = bmp; n.ac = null; bkPaintSoon(); })
    .catch(() => { n.ac = null; if (BKC.cache.get(key) === n) n.bad = true; });       // a missing square is not asked again
  return null;
}
const bkHas = key => { const t = BKC.cache.get(key); if (t && t.bmp){ t.used = BKC.tick; return t.bmp; } return null; };
function bkPaintSoon(){ if (!BKC.raf) BKC.raf = requestAnimationFrame(() => { BKC.raf = 0; bkDraw(); }); }
function bkDraw(){
  // the map is never drawn live where squares exist, at any zoom (live drawing was more than some machines could paint
  // in time): closer than the finest level the close-in squares, or beyond them the finest level enlarged
  const w = bkWant();
  bkSet(!!w, !!w && w.plain);
  if (!BKC.cv){ const c = BKC.cv = document.createElement('canvas'); c.id = 'bkcv'; c.setAttribute('aria-hidden', 'true');
    view.insertBefore(c, world); BKC.cx = c.getContext('2d'); }
  const cv = BKC.cv, cx = BKC.cx;
  BKC.tick++;
  if (!w){
    if (BKC.drawn){ cx.clearRect(0, 0, cv.width, cv.height); BKC.drawn = false; }
    for (const [k, t] of BKC.cache) if (!t.bmp && t.ac){ t.ac.abort(); BKC.cache.delete(k); }
    return;
  }
  const dpr = Math.min(devicePixelRatio || 1, 2), vwp = view.clientWidth, vhp = view.clientHeight;
  const cw = Math.max(1, Math.round(vwp * dpr)), ch = Math.max(1, Math.round(vhp * dpr));
  if (cv.width !== cw || cv.height !== ch){ cv.width = cw; cv.height = ch; } else cx.clearRect(0, 0, cw, ch);
  BKC.drawn = true;
  const {m, f, dir} = w, levels = m.levels, T = m.tile, fk = typeof FOCUS !== 'undefined' ? FOCUS : 'all', top = levels[levels.length - 1];
  // the level whose scale is nearest the view's (squares shown between 0.71x and 1.41x their size)
  const Lr = Math.round(Math.log2(1 / S)), L = Math.max(levels[0], Math.min(top, Lr));
  const vw = vwp / S, vh = vhp / S, x0 = -TX / S, y0 = -TY / S, k = S * dpr, ox = TX * dpr, oy = TY * dpr;
  // device pixels, rounded: neighbouring squares meet exactly, with no seam
  const sx = v => Math.round(ox + v * k), sy = v => Math.round(oy + v * k);
  const cxm = x0 + vw / 2, cym = y0 + vh / 2;
  // one level over a region: ask for its squares (the whole region, or the view and a quarter of a view around it,
  // nearest the centre first) and paint the ones in view that are decoded
  const level = (lev, rect, keyOf, urlOf, ask, all) => {
    const span = T * 2 ** lev, [r0, r1, r2, r3] = rect;
    const i0 = Math.floor(r0 / span), i1 = Math.ceil(r2 / span) - 1, j0 = Math.floor(r1 / span), j1 = Math.ceil(r3 / span) - 1;
    if (ask){
      let a = i0, b = i1, c = j0, d = j1;
      if (!all){ a = Math.max(i0, Math.floor((x0 - vw * .25) / span)); b = Math.min(i1, Math.floor((x0 + vw * 1.25) / span));
                 c = Math.max(j0, Math.floor((y0 - vh * .25) / span)); d = Math.min(j1, Math.floor((y0 + vh * 1.25) / span)); }
      const list = [];
      for (let j = c; j <= d; j++) for (let i = a; i <= b; i++) list.push([i, j, ((i + .5) * span - cxm) ** 2 + ((j + .5) * span - cym) ** 2]);
      list.sort((p, q) => p[2] - q[2]);
      for (const [i, j] of list) bkGet(keyOf(lev, i, j), urlOf(lev, i, j));
    }
    const pi0 = Math.max(i0, Math.floor(x0 / span)), pi1 = Math.min(i1, Math.floor((x0 + vw) / span));
    const pj0 = Math.max(j0, Math.floor(y0 / span)), pj1 = Math.min(j1, Math.floor((y0 + vh) / span));
    for (let j = pj0; j <= pj1; j++) for (let i = pi0; i <= pi1; i++){
      const bmp = bkHas(keyOf(lev, i, j)); if (!bmp) continue;
      const X = sx(i * span), Y = sy(j * span);
      cx.drawImage(bmp, X, Y, sx((i + 1) * span) - X, sy((j + 1) * span) - Y);
    }
  };
  const clipTo = r => { cx.save(); cx.beginPath(); cx.rect(sx(r[0]), sy(r[1]), sx(r[2]) - sx(r[0]), sy(r[3]) - sy(r[1])); cx.clip(); };
  // the squares are cut to the region they were made for (beyond it: the view's own background, as before)
  const ext = m.ext || 'webp', kN = (l, i, j) => `${dir}/${fk}/${l}/${i}_${j}`, uN = (l, i, j) => `${dir}/${fk}/${l}/${i}_${j}.${ext}`;
  clipTo(f.rect);
  // coarse to fine: the coarsest level is always asked for whole (never a blank while the sharp squares load), the
  // levels between it and the view's are painted where they are still decoded
  for (let l = top; l >= L; l--) level(l, f.rect, kN, uN, l === top || l === L, l === top);
  cx.restore();
  // closer than the finest level: the close-in squares, inside the main map
  const d = w.d, use = d && BKD_USE[fk];
  const LD = d && use && Lr < levels[0] ? Math.max(Math.min(...d.levels), Math.min(Math.max(...d.levels), Lr)) : null;
  if (LD !== null){
    const ddir = dir + '_deep', dext = d.ext || 'webp', kD = (l, i, j) => `${ddir}/${l}/${i}_${j}`, uD = (l, i, j) => `${ddir}/${l}/${i}_${j}.${dext}`;
    clipTo(use);
    for (let l = Math.max(...d.levels); l >= LD; l--) level(l, use, kD, uD, l === LD, false);
    cx.restore();
  }
  // which names this level's squares show: their towns' dots go with them (carto.js updateTowns)
  const PL = LD !== null ? 'd' + LD : fk + L;
  if (BAKED && !BKPLAIN && bkPL !== PL && typeof LETTER !== 'undefined' && LETTER.length){
    bkPL = PL; const set = new Set((LD !== null ? d.placed[LD] : f.placed && f.placed[L]) || []);
    for (const o of LETTER) o.bkPlaced = set.has(o.id);
    if (typeof updateTowns === 'function') updateTowns();
    if (typeof nameHits === 'function') nameHits(2 ** -(LD !== null ? LD : L));   // the names in the squares take the click
  }
  // squares no longer near the view: a load still running is dropped; decoded ones are kept, the most recently used
  // first, up to the cap
  for (const [key, t] of BKC.cache) if (t.used !== BKC.tick && !t.bmp && t.ac){ t.ac.abort(); BKC.cache.delete(key); }
  if (BKC.cache.size > BKC.cap){
    const old = [...BKC.cache].filter(([, t]) => t.used !== BKC.tick).sort((a, b) => a[1].used - b[1].used);
    for (let n = BKC.cache.size - BKC.cap, q = 0; n > 0 && q < old.length; n--, q++){ const [key, t] = old[q]; if (t.bmp && t.bmp.close) t.bmp.close(); BKC.cache.delete(key); }
  }
}
function draw(){
  if (!META) return;
  placeCallout();                            // reads layout before the writes below (no forced restyle)
  // the main map alone (3.17): the view never leaves the wider map drawn around it (extmap.js)
  if (mainOnly() && !(typeof BAKING !== 'undefined' && BAKING) && typeof EXT !== 'undefined' && EXT.j){
    const [a, b, c, d] = EXT.j.rect, vw = view.clientWidth, vh = view.clientHeight;
    if (vw - c * S <= -a * S) TX = clamp(TX, vw - c * S, -a * S);
    if (vh - d * S <= -b * S) TY = clamp(TY, vh - d * S, -b * S);
  }
  world.style.transform = `translate(${TX}px,${TY}px) scale(${S})`;
  // the view reached the window's edge: a pan only moves the window (the raster scale still fits); a zoom-out that
  // left the window re-rasters too. Throttled, with a trailing call so a fast flight never ends on a stale window.
  if (winStale()){
    const go = () => { if (!winStale()) return; if (Math.abs(Math.log(S / (RS || S))) > .03) reraster(); else winApply(); };
    if (performance.now() - winT > 120) go(); else { clearTimeout(winTrail); winTrail = setTimeout(go, 130); }
  }
  if (TX !== lastTX || TY !== lastTY || S !== lastS){ if (lastS) moveStart(); lastTX = TX; lastTY = TY; }
  const k = 1 / S;
  // line widths (--k) restyle thousands of nodes: while the view moves the promoted layer just scales; settle() sets it
  if (!K_ON || (!MOVING && Math.abs(Math.log(k / K_ON)) > .18)) setK(k, !K_ON);
  // a battle's units, towns, fronts and moves (a few hundred nodes) keep their screen size every frame, also mid-zoom
  if (typeof BS !== 'undefined' && BS.g){ const kv = k.toFixed(4); if (BS.kv !== kv){ BS.kv = kv; BS.g.style.setProperty('--k', kv); } }
  if (S !== lastS){ lastS = S; settleSoon(); }
  bkDraw();
  if (MODE === 'digital') return;            // no scan in the digital map
  const top = META.levels.length - 1, T = META.tile;
  let lv = Math.floor(Math.log2(1 / (S * devicePixelRatio)));
  lv = Math.max(0, Math.min(top, lv));
  const need = new Set();
  const want = (L, all) => {
    const f = 2 ** L, info = META.levels[L], span = T * f;
    let i0 = 0, i1 = info.nx - 1, j0 = 0, j1 = info.ny - 1;
    if (!all){
      const vx0 = -TX / S, vy0 = -TY / S, vx1 = vx0 + view.clientWidth / S, vy1 = vy0 + view.clientHeight / S;
      i0 = Math.max(0, Math.floor(vx0 / span)); i1 = Math.min(info.nx - 1, Math.floor(vx1 / span));
      j0 = Math.max(0, Math.floor(vy0 / span)); j1 = Math.min(info.ny - 1, Math.floor(vy1 / span));
    }
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++){
      const key = `${L}/${i}_${j}`; need.add(key);
      if (!tiles.has(key)){
        const im = new Image(); im.decoding = 'async'; im.alt = '';
        im.style.left = i * span + 'px'; im.style.top = j * span + 'px';
        im.style.width = Math.min(T, info.w - i * T) * f + 'px'; im.style.height = Math.min(T, info.h - j * T) * f + 'px';
        im.style.zIndex = top - L;
        im.src = `tiles/${key}.jpg`; tiles.set(key, im); world.insertBefore(im, ov);
      }
    }
  };
  want(top, true); if (top - 1 >= lv) want(Math.max(lv, top - 1), lv >= top - 1);
  if (lv < top - 1) want(lv, false);
  for (const [k, im] of tiles) if (!need.has(k)){ im.remove(); tiles.delete(k); }
}

/* zoom-dependent work (label declutter, symbol visibility) runs once the view settles */
let settleT = 0, ZB = -1, CRISP_S = 0;
function settleSoon(){ clearTimeout(settleT); settleT = setTimeout(settle, 110); }
function settle(){
  if (!META) return;
  if (FLYING){ settleSoon(); return; }       // never re-lay the map in the middle of a flight
  // the line widths (--k) restyle ~7 000 nodes (~50 ms): a step under 5% leaves them, no line visibly changes
  // 3.18: within ~10% of the last layout the line widths and the names keep their sizes (they grow or shrink a little
  // with the map); a bigger zoom, or a view beyond the laid-out area, lays them out again
  if (!K_ON || Math.abs(Math.log(K_ON * S)) > .1) setK(1 / S, true);
  if (typeof updateLod === 'function') updateLod();
  const zb = S < .1 ? 0 : S < .16 ? 1 : S < .26 ? 2 : S < .45 ? 3 : S < .8 ? 4 : 5;
  if (zb !== ZB){ ZB = zb; ov.dataset.z = zb; }
  const la = typeof LAY_AT !== 'undefined' && LAY_AT, vw = view.clientWidth / S, vh = view.clientHeight / S, x0 = -TX / S, y0 = -TY / S;
  const near = la && Math.abs(Math.log(S / la[4])) < .1 && x0 >= la[0] && y0 >= la[1] && x0 + vw <= la[2] && y0 + vh <= la[3];
  if (!near && typeof layoutLettering === 'function') layoutLettering();
  if (typeof updateFronts === 'function') updateFronts();
  if (!near && typeof extLayout === 'function') extLayout();
  fitHighlight();
  zoomOutChip();                             // the dock's "zoom out" goes once the view is back near the whole map
  CRISP_S = S;                               // the sharp repaint now comes with moveEnd (no layer stays promoted)
}

let drag = null, moved = false;
const pts = new Map();
const UI_SEL = '.ctrl, .zoomctl, .modebar, .mapbar, .warbar, .tools, .tools-tab, #legend, #callout, #stagechip, #playbar, .tour-card, #timeline, [data-ui]';
view.addEventListener('pointerdown', e => {
  if (e.target.closest(UI_SEL)) return;
  pts.set(e.pointerId, {x: e.clientX, y: e.clientY});
  drag = {x: e.clientX, y: e.clientY, tx: TX, ty: TY}; moved = false; cancelAnimationFrame(anim); FLYING = false;
});
view.addEventListener('pointermove', e => {
  if (!pts.has(e.pointerId)){ updateCoords(e); return; }
  const prev = pts.get(e.pointerId); pts.set(e.pointerId, {x: e.clientX, y: e.clientY});
  if (pts.size === 2){
    const [a, b] = [...pts.values()], other = [...pts.entries()].find(([k]) => k !== e.pointerId)[1];
    const d0 = Math.hypot(prev.x - other.x, prev.y - other.y), d1 = Math.hypot(a.x - b.x, a.y - b.y);
    const r = view.getBoundingClientRect();
    if (d0 > 0) zoomAt((a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top, d1 / d0); moved = true; return;
  }
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (!moved && Math.abs(dx) + Math.abs(dy) > 4){ moved = true; view.classList.add('drag'); hideTip(); try { view.setPointerCapture(e.pointerId); } catch (_){} }
  if (moved){ TX = drag.tx + dx; TY = drag.ty + dy; render(); }
});
const up = e => { pts.delete(e.pointerId); if (!pts.size){ drag = null; view.classList.remove('drag'); setTimeout(() => moved = false, 0); } else { const p = [...pts.values()][0]; drag = {x: p.x, y: p.y, tx: TX, ty: TY}; } };
view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
view.addEventListener('wheel', e => {
  if (e.target.closest(UI_SEL)) return;                  // popovers, the legend, the story card scroll themselves
  e.preventDefault(); const r = view.getBoundingClientRect();
  const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY, x = e.clientX - r.left, y = e.clientY - r.top;
  // a mouse wheel moves in big notches: glide to the new scale. Trackpads and pinches already send small, smooth steps.
  if (!e.ctrlKey && Math.abs(dy) >= 40) zoomSmooth(x, y, Math.exp(-dy * .0024));
  else { zoomStop(); zoomAt(x, y, Math.exp(-dy * (e.ctrlKey ? .01 : .0018))); }
}, {passive: false});
view.addEventListener('dblclick', e => { if (e.target.closest(UI_SEL)) return; const r = view.getBoundingClientRect(); zoomSmooth(e.clientX - r.left, e.clientY - r.top, 2); });

/* smooth zoom: the scale glides (in log space) to a target; new wheel notches or button presses move the target */
const ZM = {raf: 0, target: 0, px: 0, py: 0, last: 0};
function zoomSmooth(px, py, f){
  if (!ZM.raf) ZM.target = S;
  if (FLYING){ cancelAnimationFrame(anim); FLYING = false; }
  ZM.target = clampS(ZM.target * f); ZM.px = px; ZM.py = py;
  if (!ZM.raf){ ZM.last = performance.now(); ZM.raf = requestAnimationFrame(zoomStep); }
}
function zoomStep(now){
  const dt = Math.min(50, Math.max(1, now - ZM.last)); ZM.last = now;
  const ls = Math.log(S), lt = Math.log(ZM.target), k = 1 - Math.exp(-dt / 75);
  const done = Math.abs(lt - ls) < .003, ns = done ? ZM.target : Math.exp(ls + (lt - ls) * k);
  zoomAt(ZM.px, ZM.py, ns / S);
  ZM.raf = done ? 0 : requestAnimationFrame(zoomStep);
  if (done) settleSoon();
}
function zoomStop(){ if (ZM.raf){ cancelAnimationFrame(ZM.raf); ZM.raf = 0; } }
view.addEventListener('pointerdown', zoomStop, true);
addEventListener('resize', () => { if (typeof shellResize === 'function') shellResize(); render(); placeCallout(); });   // shell.js: keep the centre, refit on a phone ⇄ desktop flip

/* cursor position in degrees (vectors/georef.json), main map only */
let GEOREF = null, hudBase = '';
function px2ll(x, y){
  if (!GEOREF || !GEOREF.coeffs) return null;
  const u = (x - 7500) / 4000, v = (y - 5000) / 4000, t = [1, u, v, u * u, u * v, v * v];
  const f = c => c.reduce((s, k, i) => s + k * t[i], 0);
  return [f(GEOREF.coeffs.lon), f(GEOREF.coeffs.lat)];
}
function ll2px(lon, lat){
  const inv = GEOREF && GEOREF.inverse && GEOREF.inverse.coeffs; if (!inv) return null;
  const u = (lon - 24) / 4, v = (lat - 41) / 4, t = [1, u, v, u * u, u * v, v * v];
  const f = c => c.reduce((s, k, i) => s + k * t[i], 0);
  return [f(inv.px_x), f(inv.px_y)];
}
function inMain(x, y){ return (x > 3095 && x < 11895 && y > 1015 && y < 9109 && !(x < 3800 && y > 4440)) || (x > EXT_BOX[0] && x < EXT_BOX[2] && y >= EXT_BOX[1] && y < EXT_BOX[3]); }
function updateCoords(e){
  if (!META || !GEOREF) return;
  const r = view.getBoundingClientRect(), x = (e.clientX - r.left - TX) / S, y = (e.clientY - r.top - TY) / S;
  const ll = inMain(x, y) ? px2ll(x, y) : null;
  $('#hud').innerHTML = esc(hudBase) + (ll ? ` <span class="ll">${ll[1].toFixed(2)}°N ${ll[0].toFixed(2)}°E</span>` : '');
}
function setHud(t){ hudBase = t; $('#hud').textContent = t; }
// the view never scrolls: focusing or scrolling an element inside it into view (a slider, a popup) must not shift the map
view.addEventListener('scroll', () => { if (view.scrollLeft || view.scrollTop){ view.scrollLeft = 0; view.scrollTop = 0; } });

/* ---------------- zoom buttons and full screen ---------------- */
function zoomCenter(f){
  const {x, y, w, h} = visibleViewRect();
  zoomSmooth(x + w / 2, y + h / 2, f);
}
// the whole map again (the map chosen in Map tools), framed in the free area
// 3.17: a choice that concerns the whole map (a war, a phase, the timeline or the playback, a day, an event with no
// spot on this map) takes a close view back to the whole map; a view already near the whole map stays as it is
function viewHomeIfClose(){
  if (typeof META === 'undefined' || !META || (typeof TOUR !== 'undefined' && TOUR.on)) return;
  const s = S, x = TX, y = TY; fit(); const fs = S; S = s; TX = x; TY = y;
  if (S > fs * 1.25) zoomHome();
}
// 3.19: a day opened from a page keeps the close view; the dock offers the way back (#tlZoomOut, shown while zoomed in)
function viewIsClose(){ if (typeof META === 'undefined' || !META) return false; const s = S, x = TX, y = TY; fit(); const fs = S; S = s; TX = x; TY = y; return S > fs * 1.25; }
function zoomOutChip(on){
  const b = document.getElementById('tlZoomOut'); if (!b) return;
  if (on === undefined) on = !b.hidden && viewIsClose();
  b.hidden = !on;
}
function zoomHome(){ zoomOutChip(false); if (typeof focusMap === 'function') focusMap(typeof FOCUS !== 'undefined' ? FOCUS : 'all', true); else { fit(); render(); settleSoon(); } }
function toggleFullscreen(){
  const d = document;
  if (d.fullscreenElement || d.webkitFullscreenElement) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
  else {
    const r = d.documentElement, req = r.requestFullscreen || r.webkitRequestFullscreen;
    // where full screen is not allowed (some embedded browsers, iPhone Safari), give the map the whole window instead
    const fallback = () => { if (!(d.fullscreenElement || d.webkitFullscreenElement) && typeof setSide === 'function') setSide(document.body.classList.contains('side-off')); };
    if (!req) return fallback();
    try { const p = req.call(r); if (p && p.catch) p.catch(fallback); } catch (e){ return fallback(); }
    setTimeout(fallback, 700);
  }
}
function syncFsBtn(){
  const on = !!(document.fullscreenElement || document.webkitFullscreenElement), b = $('#zfit'); if (!b) return;
  b.title = on ? 'Exit full screen (F)' : 'Full screen (F)';
  b.innerHTML = on ? '<svg viewBox="0 0 20 20"><path d="M7.5 3v4.5H3M12.5 3v4.5H17M7.5 17v-4.5H3M12.5 17v-4.5H17"/></svg>'
                   : '<svg viewBox="0 0 20 20"><path d="M3 7.5V3h4.5M17 7.5V3h-4.5M3 12.5V17h4.5M17 12.5V17h-4.5"/></svg>';
}
$('#zin').onclick = () => zoomCenter(1.6);
$('#zout').onclick = () => zoomCenter(1 / 1.6);
if ($('#zhome')) $('#zhome').onclick = zoomHome;
if ($('#tlZoomOut')) $('#tlZoomOut').onclick = zoomHome;
if ($('#zfit')) $('#zfit').onclick = toggleFullscreen;     // 3.17: the button is gone (F still works)
document.addEventListener('fullscreenchange', () => { syncFsBtn(); setTimeout(() => { render(); if (typeof placeCallout === 'function') placeCallout(); }, 120); });
document.addEventListener('webkitfullscreenchange', syncFsBtn);
document.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target.tagName || '')) || e.target.isContentEditable) return;
  if (e.key === '+' || e.key === '=') zoomCenter(1.6);
  else if (e.key === '-' || e.key === '_') zoomCenter(1 / 1.6);
  else if (e.key === 'f' || e.key === 'F') toggleFullscreen();
  else if (e.key === '0') zoomHome();
});
