/* chunks.js (3.18): the map's big shapes cut into a grid, so the browser paints only what lies where it paints.
   A browser paints a layer in small tiles, and for each tile it walks every shape that touches it, whole. The sea, the
   land colours, the colour bands along the borders and the coastal ripples were single shapes of tens of thousands of
   points (and the bands and ripples were clipped by shapes as large as a country or the sea), so every tile walked all of
   them: tens of millions of steps for one repaint of the view. Cut into cells of CH map px, each tile meets only the
   few pieces inside it. The look does not change:
   - a filled shape becomes one piece per cell; the pieces overlap by a hair and are drawn opaque inside a group that
     carries the shape's opacity, so a cut never shows (no seam, no darker overlap);
   - a stroked line (ripples, bands, the wider map's coast) becomes one piece per cell, the same way;
   - a line drawn through a clip (ripples clipped to the sea, bands clipped to their country) is clipped per cell by the
     pieces of the clip shape in that cell and the 8 around it, which reach well past where the stroke can go.
   Cutting is the classic Sutherland–Hodgman clip, done by halving the cell range (each point is handled once per
   halving, about 8 times for the whole map). Pieces follow the level of detail (carto.js updateLod). */
'use strict';

const CH = 1024;                               // cell size, map px
const CHUNKS = [];                             // the chunked drawings, kept in step with LOD.lv

// clip a ring (closed polygon, without its repeated first point) to the half-plane p[ax] <= c (lo) or >= c
function chClipRing(r, ax, c, lo){
  const out = [], n = r.length;
  if (!n) return out;
  let p = r[n - 1], pin = lo ? p[ax] <= c : p[ax] >= c;
  for (let i = 0; i < n; i++){
    const q = r[i], qin = lo ? q[ax] <= c : q[ax] >= c;
    if (qin !== pin){
      const t = (c - p[ax]) / (q[ax] - p[ax]);
      out.push(ax ? [p[0] + t * (q[0] - p[0]), c] : [c, p[1] + t * (q[1] - p[1])]);
    }
    if (qin) out.push(q);
    p = q; pin = qin;
  }
  return out;
}
// clip a polyline to the half-plane: the pieces that lie in it
function chClipLine(l, ax, c, lo){
  const out = []; let cur = null;
  for (let i = 0; i < l.length; i++){
    const q = l[i], qin = lo ? q[ax] <= c : q[ax] >= c;
    if (i){
      const p = l[i - 1], pin = lo ? p[ax] <= c : p[ax] >= c;
      if (pin !== qin){
        const t = (c - p[ax]) / (q[ax] - p[ax]), o = ax ? [p[0] + t * (q[0] - p[0]), c] : [c, p[1] + t * (q[1] - p[1])];
        if (pin){ cur.push(o); out.push(cur); cur = null; } else cur = [o];
      }
    }
    if (qin) (cur || (cur = [])).push(q);
  }
  if (cur) out.push(cur);
  return out.filter(x => x.length > 1);
}
// cut one ring / polyline into the cells [c0..c1] × [r0..r1] by halving the range; emit(col, row, piece)
function chSplit(it, line, c0, c1, r0, r1, pad, emit){
  let ax, cut, a0, a1, b0, b1;
  if (c1 > c0){ ax = 0; const m = (c0 + c1 + 1) >> 1; cut = m * CH; a0 = [c0, m - 1, r0, r1]; b0 = [m, c1, r0, r1]; }
  else if (r1 > r0){ ax = 1; const m = (r0 + r1 + 1) >> 1; cut = m * CH; a0 = [c0, c1, r0, m - 1]; b0 = [c0, c1, m, r1]; }
  else { emit(c0, r0, it); return; }
  for (const [lo, rg, c] of [[true, a0, cut + pad], [false, b0, cut - pad]]){
    if (line) for (const p of chClipLine(it, ax, c, lo)) chSplit(p, true, rg[0], rg[1], rg[2], rg[3], pad, emit);
    else { const p = chClipRing(it, ax, c, lo); if (p.length >= 3) chSplit(p, false, rg[0], rg[1], rg[2], rg[3], pad, emit); }
  }
}
function chCut(it, line, pad, emit){
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of it){ if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
  chSplit(it, line, Math.floor(x0 / CH), Math.floor(x1 / CH), Math.floor(y0 / CH), Math.floor(y1 / CH), pad, emit);
}
const chRound = v => Math.round(v * 10) / 10;
const chD = (pts, close) => 'M' + pts.map(p => chRound(p[0]) + ',' + chRound(p[1])).join('L') + (close ? 'Z' : '');
// a feature's rings (fill) or lines (stroke) at a level of detail (same choice as carto.js featD)
function chGeom(f, lv){
  const L = lv && f._lod && f._lod[lv - 1] ? lv : 0, t = f.geometry.type, c = L ? f._lod[L - 1] : f.geometry.coordinates;
  if (t === 'Polygon') return {rings: c};
  if (t === 'MultiPolygon') return {rings: c.flat()};
  if (t === 'LineString') return {lines: [c]};
  if (t === 'MultiLineString') return {lines: c};
  return {};
}
const chOpen = r => r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : r;
// the pieces per cell ("col_row" -> path data) of some features: 'fill' cuts their rings, 'line' their lines (or the
// outlines of polygons); cached per feature list and level
const CH_CACHE = new WeakMap();
function chunkD(fs, lv, mode, pad){
  let c = CH_CACHE.get(fs); if (!c) CH_CACHE.set(fs, c = {});
  if (!fs.some(f => f._lod)) lv = 0;            // one geometry for every level
  const key = lv + mode + pad;
  if (c[key]) return c[key];
  const m = new Map(), add = (cx, cy, d) => { const k = cx + '_' + cy; m.set(k, (m.get(k) || '') + d); };
  for (const f of fs){
    const g = chGeom(f, lv);
    if (mode === 'fill') (g.rings || []).forEach(r => chCut(chOpen(r), false, pad, (cx, cy, p) => add(cx, cy, chD(p, true))));
    else {
      (g.lines || []).forEach(l => chCut(l, true, pad, (cx, cy, p) => add(cx, cy, chD(p))));
      (g.rings || []).forEach(r => { const o = chOpen(r); chCut([...o, o[0]], true, pad, (cx, cy, p) => add(cx, cy, chD(p))); });
    }
  }
  return c[key] = m;
}
// a plain path string (M/L/Z, absolute: vectors/ext_world.json) as a feature, so it can be cut the same way
function chFeatFromD(d, closed){
  const parts = d.split('M').filter(Boolean).map(s => s.replace(/Z\s*$/i, '').split('L').map(p => p.trim().split(/[\s,]+/).map(Number)));
  return closed ? {geometry: {type: 'MultiPolygon', coordinates: parts.map(r => [r])}} : {geometry: {type: 'MultiLineString', coordinates: parts}};
}

// one path per cell inside `parent`, from the features `fs`; kept in step with the level of detail
function chunkPaths(parent, fs, mode, attrs, pad = .6){
  const o = {fs, warm: lv => chunkD(fs, lv, mode, pad), set(lv){
    const m = chunkD(fs, lv, mode, pad);
    for (const [k, e] of o.els) if (!m.has(k)) e.setAttribute('d', '');
    for (const [k, d] of m){ let e = o.els.get(k); if (!e){ e = svgEl('path', attrs, parent); o.els.set(k, e); } e.setAttribute('d', d); }
  }, els: new Map()};
  o.set(typeof LOD !== 'undefined' ? LOD.lv : 0); CHUNKS.push(o); return o;
}
// lines through a clip, per cell: in each target group (one per stroke style), one <g clip-path> per cell with the
// cell's piece of the lines; the clip is the clip features' pieces in that cell and the 8 around it
function chunkClipped(defs, id, lineFs, clipFs, targets, pad = .6){
  const clips = new Map(), cells = targets.map(() => new Map());
  const o = {warm: lv => { chunkD(lineFs, lv, 'line', pad); chunkD(clipFs, lv, 'fill', 0); }, set(lv){
    const L = chunkD(lineFs, lv, 'line', pad), F = chunkD(clipFs, lv, 'fill', 0);
    for (const [k, cp] of clips) if (!L.has(k)) cp.firstChild.setAttribute('d', '');
    for (const [k, d] of L){
      let cp = clips.get(k);
      if (!cp){ cp = svgEl('clipPath', {id: `${id}-${k}`}, defs); svgEl('path', {'clip-rule': 'evenodd'}, cp); clips.set(k, cp); }
      const [cx, cy] = k.split('_').map(Number); let cd = '';
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) cd += F.get((cx + i) + '_' + (cy + j)) || '';
      cp.firstChild.setAttribute('d', cd);
      targets.forEach((t, n) => {
        let p = cells[n].get(k);
        if (!p){ const g = svgEl('g', {'clip-path': `url(#${id}-${k})`}, t); p = svgEl('path', null, g); cells[n].set(k, p); CH_CLIPPED.push({g, cx, cy, on: true}); }
        p.setAttribute('d', d);
      });
    }
    for (let n = 0; n < targets.length; n++) for (const [k, p] of cells[n]) if (!L.has(k)) p.setAttribute('d', '');
  }};
  o.set(typeof LOD !== 'undefined' ? LOD.lv : 0); CHUNKS.push(o); return o;
}
// Chrome gives every clipped cell a mask layer as large as the view, also for a cell far outside it: 250 cells took 2 GB
// and tiles went missing. Only the cells that reach into the drawn window (map.js WIN) are left on.
const CH_CLIPPED = [], CH_REACH = 100;         // a stroke reaches less than this beyond its cell (map px)
function chunksCull([x0, y0, x1, y1]){
  for (const c of CH_CLIPPED){
    const X = c.cx * CH, Y = c.cy * CH, on = X - CH_REACH < x1 && X + CH + CH_REACH > x0 && Y - CH_REACH < y1 && Y + CH + CH_REACH > y0;
    if (on !== c.on){ c.on = on; c.g.style.display = on ? '' : 'none'; }
  }
}
function chunksLod(lv){ for (const o of CHUNKS) o.set(lv); }
// cut every level of detail ahead, a few drawings per idle moment, so a zoom to a new level finds its pieces ready
function chunksWarm(){
  if (typeof LOD === 'undefined' || !LOD.tol) return;
  const jobs = [];
  for (let lv = 0; lv < LOD.tol.length; lv++) for (const o of CHUNKS) jobs.push([o, lv]);
  const idle = window.requestIdleCallback || (f => setTimeout(() => f({timeRemaining: () => 8}), 40));
  const run = dl => { while (jobs.length && dl.timeRemaining() > 3){ const [o, lv] = jobs.shift(); o.warm(lv); } if (jobs.length) idle(run, {timeout: 2000}); };
  idle(run, {timeout: 2000});
}
