/* underlay.js (3.17): a low-resolution picture of the whole digital map, kept behind the live map (#under, under #world).
   While the view moves, the browser paints the live map in tiles; on a large or Retina screen it can fall behind and a
   tile not painted yet shows whatever is behind the map. With this picture behind it, such a gap shows the same map,
   only softer, for the moment until the tile is painted (the way map apps keep a coarser zoom level behind).
   The picture is the live SVG itself (#ov, and the wider map #ext in the Main map view), without the lettering, drawn
   into two canvases in small slices when the browser is idle; it is drawn again ~1.5 s after the map changes (a stage,
   a date, a selection), never while the view moves. A canvas is a finished picture: moving and scaling it costs the
   graphics card nothing to paint. Only in the digital map (the scan of the print is a picture already). */
let UNDER = null;
const UL_SC = .08;                          // canvas pixels per map pixel (the home view shows ~.06–.1 device px per map px)
const UL_EXT = [-5800, -7200, 32000, 22900]; // the wider map's extent (extmap.js), in map pixels
const UL_K = 5;                             // line widths as at a middle zoom (the live map sets them for each zoom)
// left out of the picture: the lettering, the symbols and the playback's moving marks (they keep one size on screen
// whatever the zoom, so a fixed picture of them would be the wrong size), and the wider map's town dots
const UL_SKIP = 'text,#g-sym,#g-play,.x-towns,.x-town';

function underlayInit(){
  if (UNDER || typeof ov === 'undefined' || typeof world === 'undefined') return;
  const box = document.createElement('div'); box.id = 'under';
  const cOv = document.createElement('canvas'), cExt = document.createElement('canvas');
  const vb = ov.viewBox.baseVal;
  cOv.width = Math.round(vb.width * UL_SC); cOv.height = Math.round(vb.height * UL_SC);
  cExt.width = Math.round(UL_EXT[2] * UL_SC); cExt.height = Math.round(UL_EXT[3] * UL_SC);
  cExt.style.left = UL_EXT[0] * UL_SC + 'px'; cExt.style.top = UL_EXT[1] * UL_SC + 'px';
  box.append(cOv, cExt);
  world.parentNode.insertBefore(box, world);
  UNDER = {box, cOv, cExt, css: null, gen: 0, extDone: false, ovDone: false, t: 0};
  new MutationObserver(ms => {
    // --k on the roots (setK after a zoom) changes only line widths: not worth drawing again
    // and changes inside the parts left out of the picture
    if (ms.every(m => m.type === 'attributes' && m.attributeName === 'style' && (m.target === ov || m.target.id === 'ext') ||
                      m.target.closest && m.target.closest('#g-sym,#g-play'))) return;
    underlayDirty();
  }).observe(ov, {attributes: true, childList: true, subtree: true, characterData: false});
  underlayPlace();
  underlayDirty(300);
}
function underlayDirty(ms = 1500){
  if (!UNDER) return;
  UNDER.gen++; clearTimeout(UNDER.t);
  UNDER.t = setTimeout(underlayRender, ms);
}
// keep it under the live map: the same translate and scale as #world (map.js draw())
function underlayPlace(){
  if (!UNDER) return;
  const on = MODE === 'digital' && UNDER.ovDone;
  UNDER.box.style.display = on ? '' : 'none';
  UNDER.cExt.style.display = FOCUS === 'main' && UNDER.extDone ? '' : 'none';
  if (on) UNDER.box.style.transform = `translate(${TX}px,${TY}px) scale(${S / UL_SC})`;
}
const ulIdle = () => new Promise(r => (window.requestIdleCallback ? requestIdleCallback(r, {timeout: 600}) : setTimeout(r, 30)));
async function ulQuiet(gen){        // wait for an idle moment with the view at rest; false if a newer drawing was asked for
  do { await ulIdle(); if (gen !== UNDER.gen) return false; } while (typeof MOVING !== 'undefined' && MOVING || typeof FLYING !== 'undefined' && FLYING);
  return true;
}
function ulImage(svg){
  const c = svg.cloneNode(true);
  c.querySelectorAll(UL_SKIP).forEach(e => e.remove());
  c.removeAttribute('style'); c.style.setProperty('--k', UL_K);
  c.setAttribute('width', svg.viewBox.baseVal.width); c.setAttribute('height', svg.viewBox.baseVal.height);
  const st = document.createElementNS('http://www.w3.org/2000/svg', 'style'); st.textContent = UNDER.css; c.insertBefore(st, c.firstChild);
  if (svg === ov && G.defs && !ov.contains(G.defs)) c.appendChild(G.defs.cloneNode(true));
  const img = new Image();
  img.src = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(c)], {type: 'image/svg+xml'}));
  return img.decode().then(() => img, () => null).finally(() => URL.revokeObjectURL(img.src));
}
// draw an SVG picture into a canvas in horizontal slices, one per idle moment
async function ulDraw(img, cv, gen){
  const off = document.createElement('canvas'); off.width = cv.width; off.height = cv.height;
  const ctx = off.getContext('2d'), N = 6, sh = img.naturalHeight || img.height, sw = img.naturalWidth || img.width;
  for (let i = 0; i < N; i++){
    if (!await ulQuiet(gen)) return false;
    const y0 = Math.floor(sh * i / N), y1 = Math.floor(sh * (i + 1) / N);
    ctx.drawImage(img, 0, y0, sw, y1 - y0, 0, y0 * UL_SC, off.width, (y1 - y0) * UL_SC);
  }
  if (!await ulQuiet(gen)) return false;
  const c = cv.getContext('2d'); c.clearRect(0, 0, cv.width, cv.height); c.drawImage(off, 0, 0);
  return true;
}
async function underlayRender(){
  const gen = UNDER.gen;
  if (MODE !== 'digital'){ underlayPlace(); return; }
  if (!await ulQuiet(gen)) return;
  if (!UNDER.css){
    try { UNDER.css = (await Promise.all([...document.querySelectorAll('link[rel=stylesheet]')].map(l => fetch(l.href).then(r => r.text())))).join('\n'); }
    catch (_){ return; }
  }
  const ext = document.getElementById('ext');
  if (!UNDER.extDone && ext){
    if (!await ulQuiet(gen)) return;
    const img = await ulImage(ext);
    if (img && await ulDraw(img, UNDER.cExt, gen)) UNDER.extDone = true;
    else if (gen !== UNDER.gen) return;
  }
  if (!await ulQuiet(gen)) return;
  const img = await ulImage(ov);
  if (img && await ulDraw(img, UNDER.cOv, gen)){ UNDER.ovDone = true; underlayPlace(); }
}
