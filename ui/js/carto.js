/* carto.js: vector layers and the cartography of the Digital map (base, towns, symbols, army routes, lettering, legend) */
'use strict';

// data shared by every module (filled in main.js)
let DOSS = {}, LAYOUT = {}, EVENTS = [], evById = {}, PHASES = [], phById = {};

const THEMES = [
  ['physical', 'Physical', 'Φυσικά'], ['political', 'Political', 'Πολιτικά'], ['military', 'Military', 'Στρατιωτικά'],
  ['places', 'Places', 'Οικισμοί'], ['reference', 'Reference', 'Αναφορά'], ['other', 'Other', 'Άλλα']
];
const baseType = layer => String(layer || '').replace(/^(1878|1913)_/, '');
function themeOf(t){
  if (/advance|battle|landing|naval|siege|front|army|fort/.test(t)) return 'military';
  if (/coast|sea|lake|river|mount|relief|marsh|water|island/.test(t)) return 'physical';
  if (/region|border|countr|state|territor/.test(t)) return 'political';
  if (/town|cit|place|village/.test(t)) return 'places';
  if (/grati|frame|grid|neat|legend/.test(t)) return 'reference';
  return 'other';
}
const DRAW_ORDER = {sea: 0, lakes: 2, regions: 1, rivers: 4, coastline: 5, borders: 6, graticule: 7, frame: 8};
// 3.18: the filled layers drawn cut into the grid (chunks.js) in their own SVG #ovf under #ov, in the digital and blend
// views; #ov keeps them whole only for the paper view (where they are outlines over the scan). #ovf has no --k: a zoom
// never restyles its thousands of pieces.
const CHUNK_T = new Set(['sea', 'regions']);
const chunked = l => !l.adv && CHUNK_T.has(baseType(l.type));
// the plain lines (no clicks): cut into the grid as well, in #ov (they need --k), one group per area of the sheet
const CHUNK_L = new Set(['coastline', 'rivers', 'minor_rivers']);
const PAPER_ON = new Set(['battles', 'landings', 'naval_battles']);
const VL = [];                     // vector layers
let FEATS = [];                    // every drawn feature {id, f, l, el, b, ...}
const ROUTES = new Map();
const modeKey = () => MODE === 'paper' ? 'paper' : 'digital';

/* ---------------- loading ---------------- */
async function loadVectors(){
  const sets = [['vectors/', await getJ('vectors/manifest.json', [])], ['insets/', await getJ('insets/manifest.json', [])]];
  const jobs = [];
  for (const [dir, man] of sets) for (const m of (Array.isArray(man) ? man : [])){
    if (!m || !m.file || !/\.(geo)?json$/i.test(m.file)) continue;      // the manifest also lists images (paper texture)
    const lodUrl = LOD_SKIP.test(baseType(m.layer)) || !/\.geojson$/.test(m.file) ? null : (dir === 'vectors/' ? 'vectors/lod/' : 'vectors/lod/insets/') + m.file;
    jobs.push(Promise.all([getJ(dir + m.file, null), lodUrl ? getJ(lodUrl, null) : null]).then(([gj, lod]) => ({dir, m, gj, lod})));
  }
  // 3.24: battle symbols the print lacks, for the battle stories (tools/battle_build.py), drawn in the battles layers
  const added = getJ('history/battle_sites.geojson', null);
  const res = await Promise.all(jobs);
  const xb = await added;
  if (xb && Array.isArray(xb.features)) for (const f of xb.features){
    const r = res.find(q => q.dir === 'vectors/' && baseType(q.m.layer) === (f.properties && f.properties.layer) && q.gj && Array.isArray(q.gj.features));
    if (r && f.geometry){ r.gj.features.push(f); if (r.lod && Array.isArray(r.lod.f)) r.lod.f.push(null); }
  }
  LOD.lv = lodLevel(S);
  for (const {dir, m, gj, lod} of res){
    if (!gj || !Array.isArray(gj.features)) continue;
    attachLod(gj, lod);
    const feats = gj.features.filter(f => f && f.geometry);
    const tag = String(m.inset || m.area || (feats[0] && feats[0].properties && feats[0].properties.inset) || m.file);
    const grp = dir === 'vectors/' ? 'main' : tag.includes('1878') ? '1878' : '1913';
    const type = baseType(m.layer);
    const base = {type, layer: m.layer, geom: m.geom || (feats[0] && feats[0].geometry.type) || '', color: m.color || '#555',
      title: (m.title_en || m.layer).replace(/\s*\((18|19)\d\d inset\)/, ''), title_el: m.title_el || '', dir, grp, theme: themeOf(type)};
    if (type === 'advances'){
      const by = {};
      feats.forEach(f => { const p = f.properties || {}, k = (p.army || 'unknown') + '|' + (p.war || 1); (by[k] = by[k] || []).push(f); });
      Object.entries(by).sort().forEach(([k, fs]) => { const [a, w] = k.split('|');
        VL.push({...base, key: dir + 'adv_' + k, adv: true, army: a, war: +w, color: armyCol(a),
          title: `${ARMY_NAME_EL[a] || a} στρατός`, title_el: `${ARMY_NAME_EL[a] || a} στρατός`, feats: fs,
          onBy: {paper: grp === 'main', digital: true}}); });
    } else {
      VL.push({...base, key: dir + m.layer, feats,
        onBy: {paper: grp === 'main' && PAPER_ON.has(type), digital: !(grp === 'main' && type === 'frame' && false)}});
    }
  }
  // the main map's neat line (not in the data: from the frame given in vectors/REPORT.md)
  if (VL.some(l => l.grp === 'main'))
    VL.push({type: 'frame', layer: 'frame', key: 'main_frame', geom: 'Polygon', color: '#2a231c', title: 'Πλαίσιο', title_el: 'Πλαίσιο', grp: 'main', theme: 'reference',
      feats: [{type: 'Feature', properties: {name: 'Main map frame'}, geometry: {type: 'Polygon', coordinates: [[...MAIN_FRAME, MAIN_FRAME[0]]]}}], onBy: {paper: false, digital: true}});
  VL.forEach(l => l.on = l.onBy[modeKey()]);
  // 3.19: the UI is Greek: every layer shows its Greek title (the English kept as title_en)
  VL.forEach(l => { if (l.title_el && l.title !== l.title_el){ l.title_en = l.title; l.title = l.title_el; } });
  drawVectors();
}

/* ---------------- level of detail ----------------
   vectors/lod/<file> (built by a script from the source files, same feature order) holds each polygon / line simplified
   at 1.4 and 4 canvas px. Zoomed out, where those are under ~0.5 screen px, the paths draw the lighter geometry; the
   full geometry comes back when zooming in (swapped once the view settles). A feature whose bbox no longer matches
   its source (the data was edited after the LOD was built) keeps its full geometry. */
const LOD = {lv: 0, tol: [0, 1.4, 4], reg: []};
const LOD_SKIP = /^(borders|advances|towns|battles|landings|naval_battles|frame|graticule)$/;
function lodLevel(s){ let lv = 0; for (let i = 1; i < LOD.tol.length; i++) if (LOD.tol[i] * s <= .56) lv = i; return lv; }
function attachLod(gj, lod){
  if (!lod || !Array.isArray(lod.f) || lod.f.length !== gj.features.length) return;
  if (Array.isArray(lod.tol)) LOD.tol = [0, ...lod.tol];
  gj.features.forEach((f, i) => {
    const e = lod.f[i];
    if (!f || !f.geometry || !e || !Array.isArray(e.g) || !e.b) return;
    const b = bboxOf(f.geometry.coordinates);
    if (b.every((v, j) => Math.abs(v - e.b[j]) < .01)) f._lod = e.g;
  });
}
function featD(f, lv){
  const c = f._dc || (f._dc = []), L = lv && f._lod && f._lod[lv - 1] ? lv : 0;
  return c[L] ?? (c[L] = geomD(L ? {type: f.geometry.type, coordinates: f._lod[L - 1]} : f.geometry));
}
// the path data of these features at the current level; the element follows later level changes
function lodPath(el, fs){ if (fs.some(f => f._lod)) LOD.reg.push({el, fs}); return fs.map(f => featD(f, LOD.lv)).join(''); }
function updateLod(){
  const lv = lodLevel(S);
  if (lv === LOD.lv) return;
  LOD.lv = lv;
  lodRaw(lv);
  if (typeof chunksLod === 'function') chunksLod(lv);
}
// the whole forms of the cut layers (.raw) show only in the paper view: brought to the level there (setMode), not before
function lodRaw(lv = LOD.lv){
  const paper = MODE === 'paper';
  for (const r of LOD.reg){
    if (r.raw === undefined) r.raw = !!r.el.closest('.raw');
    if (r.raw && !paper){ r.stale = true; continue; }
    if (r.lv === lv) continue;
    r.lv = lv; r.stale = false; r.el.setAttribute('d', r.fs.map(f => featD(f, lv)).join(''));
  }
}

/* ---------------- drawing ---------------- */
function drawVectors(){
  addSymbolDefs();
  const rank = l => l.adv ? 100 : (l.geom === 'Point' ? 200 : (DRAW_ORDER[l.type] ?? 3) + (l.grp === 'main' ? 0 : 20));
  [...VL].sort((a, b) => rank(a) - rank(b)).forEach(l => {
    const parent = l.adv ? G.army : (l.geom === 'Point' ? G.sym : G.base);
    l.g = svgEl('g', {class: `vl t-${l.type} grp-${l.grp} th-${l.theme}`}, parent);
    if (chunked(l) && G.fill){ l.gf = svgEl('g', {class: `vl t-${l.type} grp-${l.grp} th-${l.theme}`}, G.fill); l.gff = svgEl('g', {class: 'fg'}, l.gf); l.g.classList.add('raw'); }
    l.feats.forEach(f => drawFeat(l, f));
    if (!l.adv && CHUNK_L.has(baseType(l.type)) && G.fill && l.feats.length){
      l.g.classList.add('raw'); l.gls = [];
      const by = new Map();
      l.feats.forEach(f => { const a = f.properties.area || 'main'; if (!by.has(a)) by.set(a, []); by.get(a).push(f); });
      let after = l.g;
      for (const fs of by.values()){
        const g = svgEl('g', {class: `vl t-${l.type} grp-${l.grp} th-${l.theme} ck`}); after.after(g); after = g;
        chunkPaths(g, fs, 'line', {class: 'line'});
        fs.forEach(f => { if (f._fb) f._fb.ck = g; }); l.gls.push(g);
      }
    }
  });
  decorate();
  buildRoutes();
  // labels <-> features
  VL.forEach(l => l.feats.forEach(f => (f.properties.label_ids || []).forEach(i => { const o = byId[i]; if (o && f._fb) (o.feats = o.feats || []).push(f._fb); })));
  vshow();
}
function featCtrl(p){
  if (/untinted|uncolou?red/i.test(p.name || '')) return 'neutral_zone';
  return ctrlKey(p.controller, p.country, p.name, p.name_el);
}
function drawFeat(l, f){
  const g = f.geometry, p = f.properties = f.properties || {};
  const fb = {id: FEATS.length, f, l}; FEATS.push(fb); f._fb = fb;
  fb.b = bboxOf(g.coordinates);
  const col = l.adv ? l.color : (p.color || l.color);
  if (g.type === 'Polygon' || g.type === 'MultiPolygon'){
    // the frame's soft shadow: three faint wide strokes instead of a drop-shadow filter over the whole map
    if (l.type === 'frame') [11, 6, 3].forEach(w => svgEl('path', {d: geomD(g), class: 'frame-halo h' + w}, l.g));
    const e = svgEl('path', {class: 'poly', 'fill-rule': 'evenodd'}, l.g);
    e.setAttribute('d', lodPath(e, [f]));
    e.style.setProperty('--c', col);
    let el = e;
    if (l.gff){                                 // the digital views: the same shape cut into the grid (chunks.js)
      el = svgEl('g', {class: 'pc'}, l.gff); el.style.setProperty('--c', col);
      chunkPaths(el, [f], 'fill', {class: 'poly', 'fill-rule': 'evenodd'});
      fb.raw = e;
    }
    if (baseType(l.type) === 'regions'){
      const k = fb.ctrl = featCtrl(p), t = k ? (k === 'neutral_zone' ? '#e8e1cf' : printTint(k, p)) : mix(col, PAPER, .3);
      e.style.setProperty('--tint', t); el.style.setProperty('--tint', t);
      if (k && /^#[0-9a-f]{6}$/i.test(p.color || '') && !PRINT_COL[k]) PRINT_COL[k] = p.color;
      el.onclick = ev => { if (!moved && MODE !== 'paper') openFeature(fb, ev); };
    }
    fb.el = el;
  } else if (g.type === 'LineString' || g.type === 'MultiLineString'){
    const d = geomD(g);
    if (l.adv){
      // naval moves (added, not on the print): a dash-dot line over the sea, in either war
      const st = String(p.line_style || ''), cls = st === 'naval' ? ' nav' : st.startsWith('dotted') ? ' dot' : l.war === 2 ? ' w2' : '';
      fb.case = svgEl('path', {d, class: 'adv-case' + cls}, l.g);
      if (cls === ' nav') fb.case.style.strokeOpacity = '.55';
      // the print's "ladder" (Montenegrin, Romanian): a rail with cross ticks
      if (cls === ' dot'){ fb.rail = svgEl('path', {d, class: 'adv-rail'}, l.g); fb.rail.style.stroke = col; }
      const e = svgEl('path', {d, class: 'adv' + cls + (p.printed === false ? ' added' : '')}, l.g);
      e.style.stroke = col;
      if (cls === ' nav') e.style.strokeDasharray = 'calc(12px * var(--k)) calc(4px * var(--k)) calc(2.5px * var(--k)) calc(4px * var(--k))';
      if (p.arrow === 'end' || p.arrow === 'both') e.setAttribute('marker-end', `url(#ah_${l.army})`);
      if (p.arrow === 'start' || p.arrow === 'both') e.setAttribute('marker-start', `url(#ah_${l.army})`);
      fb.el = e;
      hookFeat(svgEl('path', {d, class: 'adv-hit'}, l.g), fb);
    } else {
      let cls = 'line';
      if (l.type === 'borders'){
        const k = String(p.kind || '');
        cls += /new|sanstefano|treaty/.test(k) ? ' b-new' : /old|constantinople|pre-war|1912/.test(k) ? ' b-old' : /maritime/.test(k) ? ' b-sea' : '';
      }
      const e = svgEl('path', {class: cls}, l.g); e.setAttribute('d', lodPath(e, [f])); e.style.setProperty('--c', col); fb.el = e;
    }
  } else if (g.type === 'Point'){
    const [x, y] = g.coordinates;
    if (l.type === 'towns'){
      const r = fb.rank = townRank(p);
      const e = svgEl('circle', {cx: x, cy: y, class: 'town r' + r}, l.g);
      if (r === 5) svgEl('circle', {cx: x, cy: y, class: 'town-c'}, l.g);
      fb.el = e; hookFeat(e, fb);
      (p.label_ids || []).forEach(i => { const o = byId[i]; if (o && !o.town) o.town = fb; });
    } else {
      const sym = l.type === 'battles' ? 'battle' : l.type === 'naval_battles' ? 'naval' : l.type === 'landings' ? 'landing' : 'generic';
      const e = svgEl('g', {class: 'sym s-' + sym + (p.printed === false ? ' added' : '')}, l.g);
      e.style.setProperty('--x', x + 'px'); e.style.setProperty('--y', y + 'px');
      svgEl('use', {href: '#sym-' + sym}, e);
      fb.el = e; hookFeat(e, fb);
    }
  }
}
// the base (1912) map keeps the hand-coloured tints of the print: orange Greece, pale yellow Ottoman lands, pink Bulgaria …
const PRINT_COL = {};
function printTint(k, p){
  if (p && /^#[0-9a-f]{6}$/i.test(p.color || '') && /1912/.test(p.kind || '')) return mix(p.color, PAPER, .12);
  return PRINT_COL[k] ? mix(PRINT_COL[k], PAPER, .12) : tint(CTRL[k], .58);
}
const printEdge = k => PRINT_COL[k] ? mix(PRINT_COL[k], '#3a2614', .32) : CTRL[k];
function townRank(p){
  if (p.rank != null && isFinite(+p.rank)) return clamp(Math.round(+p.rank), 1, 5);
  const s = String(p.rank || '') + ' ' + String(p.symbol || '') + ' ' + String(p.kind || '');
  if (/double/.test(s)) return 5;
  if (/capital/.test(s)) return 5;
  if (/\bcity|large/.test(s)) return 4;
  if (/village|hamlet/.test(s)) return 1;
  const d = +p.symbol_diam_px || 0;
  return d >= 26 ? 4 : d >= 17 ? 3 : 2;
}
// water lining along the coasts and the colour ribbons along borders: the hand-coloured look of the print
function decorate(){
  for (const grp of ['main', '1878', '1913']){
    const sea = VL.find(l => l.grp === grp && l.type === 'sea');
    if (sea && sea.feats.length && sea.gf){
      // ripples: four strokes along the coast, each its own group at its own opacity (pieces opaque inside: no seams)
      const coast = VL.find(l => l.grp === grp && l.type === 'coastline');
      const cf = coast && coast.feats.length ? coast.feats : sea.feats;
      const rg = svgEl('g', {class: 'ripples'}, sea.gf);
      const ws = [[90, .07], [54, .09], [26, .13], [9, .2]].map(([w, o]) => { const g = svgEl('g', {class: 'rip', 'stroke-width': w}, rg); g.style.setProperty('--o', o); return g; });
      chunkClipped(G.fdefs, 'csea-' + grp, cf, sea.feats, ws);
    } else if (sea && sea.feats.length){
      const id = 'clip-sea-' + grp, cp = svgEl('clipPath', {id}, G.defs);
      const ce = svgEl('path', {'clip-rule': 'evenodd'}, cp); ce.setAttribute('d', lodPath(ce, sea.feats));
      const coast = VL.find(l => l.grp === grp && l.type === 'coastline');
      const cf = coast && coast.feats.length ? coast.feats : sea.feats;
      const rg = svgEl('g', {class: 'ripples', 'clip-path': `url(#${id})`}, sea.g);
      [[90, .07], [54, .09], [26, .13], [9, .2]].forEach(([w, o]) => { const e = svgEl('path', {class: 'rip', 'stroke-width': w, 'stroke-opacity': o}, rg); e.setAttribute('d', lodPath(e, cf)); });
    }
    const reg = VL.find(l => l.grp === grp && l.type === 'regions');
    if (reg && reg.gf){
      const by = {};
      reg.feats.forEach(f => { const k = f._fb && f._fb.ctrl; if (k && k !== 'neutral_zone') (by[k] = by[k] || []).push(f); });
      const rg = svgEl('g', {class: 'ribbons'}, reg.gf);
      Object.entries(by).forEach(([k, fs]) => {
        const g = svgEl('g', {class: 'ribbon', 'stroke-width': grp === 'main' ? 46 : 22}, rg); g.style.stroke = printEdge(k);
        chunkClipped(G.fdefs, `crib-${grp}-${k}`, fs, fs, [g]);
      });
    } else if (reg){
      const by = {};
      reg.feats.forEach(f => { const k = f._fb && f._fb.ctrl; if (k && k !== 'neutral_zone') (by[k] = by[k] || []).push(f); });
      const rg = svgEl('g', {class: 'ribbons'}, reg.g);
      Object.entries(by).forEach(([k, fs]) => {
        const id = `clip-${grp}-${k}`, cp = svgEl('clipPath', {id}, G.defs);
        const ce = svgEl('path', {'clip-rule': 'evenodd'}, cp); ce.setAttribute('d', lodPath(ce, fs));
        const e = svgEl('path', {class: 'ribbon', 'clip-path': `url(#${id})`, 'stroke-width': grp === 'main' ? 46 : 22}, rg);
        e.setAttribute('d', lodPath(e, fs));
        e.style.stroke = printEdge(k);
      });
    }
  }
}
function addSymbolDefs(){
  if ($('#sym-battle')) return;
  let h = '';
  Object.keys(ARMY_CTRL).forEach(a => {
    h += `<marker id="ah_${a}" viewBox="0 0 12 12" refX="5" refY="6" markerWidth="4.2" markerHeight="4.2" orient="auto-start-reverse"><path d="M1,1.2 L11,6 L1,10.8 L3.2,6 z" fill="${armyCol(a)}" stroke="#f7f1e2" stroke-width="1" stroke-linejoin="round"/></marker>`;
  });
  h += `<g id="sym-battle"><circle r="13" fill="#fbf6ea" fill-opacity=".9" stroke="#a3241b" stroke-width="1.2"/><path d="M-7,-7 L7,7 M7,-7 L-7,7 M-9.5,-3.5 L-3.5,-9.5 M3.5,-9.5 L9.5,-3.5" stroke="#a3241b" stroke-width="2.4" stroke-linecap="round" fill="none"/></g>`;
  h += `<g id="sym-naval"><circle r="11" fill="#fbf6ea" stroke="#1f3f79" stroke-width="2.6"/><circle r="3.6" fill="#1f3f79"/></g>`;
  h += `<g id="sym-landing"><circle r="13" fill="#fbf6ea" fill-opacity=".9" stroke="#1f3f79" stroke-width="1.2"/><path d="M0,-6.5 V7.5 M-5,-3 H5 M-8,1.5 Q-7,8.5 0,8 Q7,8.5 8,1.5" stroke="#1f3f79" stroke-width="2" fill="none" stroke-linecap="round"/><circle cy="-8.2" r="2" fill="none" stroke="#1f3f79" stroke-width="1.6"/></g>`;
  h += `<g id="sym-generic"><circle r="7" fill="#fbf6ea" stroke="#3a2f25" stroke-width="2.2"/></g>`;
  h += `<g id="sym-siege"><circle r="10" fill="var(--def,#ddd)" stroke="var(--bes,#555)" stroke-width="4.5" stroke-dasharray="3.2 2.4"/><circle r="3" fill="var(--bes,#555)"/></g>`;
  G.defs.insertAdjacentHTML('beforeend', h);
}

/* ---------------- army routes: whole-route hover ---------------- */
function buildRoutes(){
  const adv = FEATS.filter(fb => fb.l.adv);
  const par = adv.map((_, i) => i), find = i => par[i] === i ? i : (par[i] = find(par[i]));
  const ends = fb => { const g = fb.f.geometry, c = g.type === 'LineString' ? g.coordinates : g.coordinates.flat(); return [c[0], c[c.length - 1]]; };
  const E = adv.map(ends);
  for (let i = 0; i < adv.length; i++) for (let j = i + 1; j < adv.length; j++){
    const a = adv[i], b = adv[j];
    if (a.l !== b.l) continue;
    const ra = a.f.properties.route_id, rb = b.f.properties.route_id;
    let join = ra != null && ra === rb;
    if (!join && ra == null) for (const p of E[i]) for (const q of E[j]) if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 95) join = true;
    if (join) par[find(i)] = find(j);
  }
  ROUTES.clear();
  adv.forEach((fb, i) => { const r = find(i); fb.route = r; if (!ROUTES.has(r)) ROUTES.set(r, []); ROUTES.get(r).push(fb); });
}
function routeHot(fb, on){
  clearRouteHot();
  if (!on || !fb || fb.route == null) return;
  G.army.classList.add('hot');
  ROUTES.get(fb.route).forEach(x => { x.el.classList.add('hot'); if (x.case) x.case.classList.add('hot'); if (x.rail) x.rail.classList.add('hot'); });
}
function clearRouteHot(){ G.army && G.army.classList.remove('hot'); $$('#g-army .hot').forEach(e => e.classList.remove('hot')); }

/* ---------------- feature hover/click ---------------- */
function featTitle(fb){
  const p = fb.f.properties, l = fb.l;
  if (l.adv) return p.name_en || p.name_el ? tx(p, 'name') : `${ARMY_NAME_EL[l.army] || l.army} στρατός · ${l.war === 1 ? 'Α΄' : 'Β΄'} Βαλκανικός Πόλεμος`;
  if (l.type === 'towns'){ const o = (p.label_ids || []).map(i => byId[i]).find(Boolean); return (o ? o.t : p.name) || 'Πόλη'; }
  if (l.type === 'regions'){ const k = fb.ctrl; return k ? ctrlName(k) + (p.kind && /1912/.test(p.kind) ? ' (1912)' : '') : (p.name || 'Περιοχή'); }
  return (p.name ? p.name + ' · ' : '') + l.title;
}
function hookFeat(el, fb){
  el.onmouseenter = e => {
    if (fb.l.adv) routeHot(fb, true);
    const p = fb.f.properties, ls = (p.label_ids || []).map(i => byId[i]).filter(Boolean);
    tipHTML(`<div class="c">${esc(fb.l.title)}${fb.l.adv ? ' · ' + (fb.l.war === 1 ? 'Α΄' : 'Β΄') + ' πόλεμος' : ''}</div><div class="t">${esc(featTitle(fb))}</div>`
      + (ls.length && !fb.l.adv ? '' : ls.length ? `<div class="n">${ls.slice(0, 6).map(o => esc(o.t)).join(' · ')}</div>` : ''), e);
  };
  el.onmousemove = moveTip;
  el.onmouseleave = () => { if (fb.l.adv && !(SELF && SELF.route === fb.route)) clearRouteHot(); hideTip(); };
  el.onclick = e => { if (!moved) openFeature(fb, e); };
}
let SELF = null;                         // selected feature
function openFeature(fb, e){
  const p = fb.f.properties;
  // a town opens its label; a region opens its country
  if (fb.l.type === 'towns'){ const o = (p.label_ids || []).map(i => byId[i]).find(Boolean); if (o) return selectLabel(o, false); }
  if (SELL && SELL.el) SELL.el.classList.remove('sel'); SELL = null;
  SELF = fb;
  if (fb.l.adv) routeHot(fb, true); else clearRouteHot();
  let b = fb.b;
  if (e && (fb.l.adv || fb.l.type === 'regions')){ const r = view.getBoundingClientRect(), x = (e.clientX - r.left - TX) / S, y = (e.clientY - r.top - TY) / S; b = [x - 4, y - 4, x + 4, y + 4]; }
  // a click on an island that is drawn as part of a country opens the island, not the country
  if (fb.l.type === 'regions' && e){ const isl = islandLabelAt(fb.f.geometry, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2); if (isl){ SELF = null; return selectLabel(isl, false); } }
  const pt = fb.l.geom === 'Point' || fb.l.adv || fb.l.type === 'regions';
  // the route or symbol under the cursor is what gets selected: it lights up itself, no extra ring
  setHighlight(fb.l.type === 'regions' ? null : b, featTitle(fb), fb.l.adv ? (p.line_style || '') : '', {point: pt, ring: false});
  if (!fb.l.adv && fb.l.geom === 'Point') pick(fb.el);
  if (fb.l.type === 'regions'){ CALL = {b, title: featTitle(fb), sub: ''}; paintCallout(); }
  flash(fb);
  if (fb.l.type === 'regions' && fb.ctrl && DOSS[fb.ctrl]) showInfo(() => infoPlace(fb.ctrl), {key: 'p' + fb.ctrl});
  else showInfo(() => infoFeature(fb), {key: 'f' + fb.id});
}
function flash(fb){ const e = fb.el; if (!e) return; e.classList.remove('flash'); void e.getBoundingClientRect(); e.classList.add('flash'); }

/* ---------------- layer visibility ---------------- */
const advWarOk = l => !l.adv || typeof WAR === 'undefined' || WAR === 'all' || String(l.war) === WAR;
function vshow(){ VL.forEach(l => { const v = l.on && advWarOk(l) ? '' : 'none'; if (l.g) l.g.style.display = v; if (l.gf) l.gf.style.display = v; (l.gls || []).forEach(g => g.style.display = v); }); if (typeof buildLegend === 'function') buildLegend();  if (typeof bkDraw === 'function' && typeof BAKING !== 'undefined' && !BAKING && typeof META !== 'undefined' && META) bkDraw(); }
function setLayer(l, v){ l.on = v; l.onBy[modeKey()] = v; }
function applyModeLayers(){ VL.forEach(l => l.on = l.onBy[modeKey()]); vshow(); if (typeof syncLayerUI === 'function') syncLayerUI(); }

/* ---------------- lettering (Digital and Blend) ---------------- */
const LSTY = {
  P: {family: F_DISPLAY, fill: '#4a2f1f', weight: 400},
  S: {family: F_SERIF, fill: '#2b5c86', italic: true, weight: 400},
  R: {family: F_SERIF, fill: '#2d6596', italic: true, weight: 400},
  M: {family: F_SERIF, fill: '#7a4c26', italic: true, weight: 400},
  C: {family: F_SERIF, fill: '#211a14', weight: 400},
  I: {family: F_SERIF, fill: '#2b2520', weight: 400},
  D: {family: F_SANS, fill: '#b0281c', weight: 600},
  E: {family: F_SERIF, fill: '#1f3f79', italic: true, weight: 600},
  B: {family: F_SANS, fill: '#6b3d7a', weight: 600},
  L: {family: F_DISPLAY, fill: '#2a221b', weight: 400},
  G: {family: F_SANS, fill: '#7a6f5c', weight: 400},
};
const MINSCR = {5: 13.5, 4: 11.5, 3: 0, 2: 0, 1: 0};     // boosted screen size (px) of important labels
const MAXSCR = {5: 32, 4: 23, 3: 19, 2: 17, 1: 14};      // cap when zoomed far in
const HIDE_BELOW = 7.2;
const TOWN_MIN = {5: 13.5, 4: 11.5, 3: 10, 2: 9, 1: 8.5};   // screen px floor for town names
const ISLE_MIN = {5: 13, 4: 11.5, 3: 10.5, 2: 9.5, 1: 9};    // …and for island names (an island outranks its villages)
const LETTER = [];
const inBox = (b, B) => b[0] >= B[0] && b[1] >= B[1] && b[2] <= B[2] + 40 && b[3] <= B[3] + 40;

function fbRank(o, fs){
  let r;
  switch (o.c){
    case 'P': r = fs >= 150 ? 5 : fs >= 85 ? 4 : 3; break;
    case 'S': r = fs >= 105 ? 5 : fs >= 70 ? 4 : /^Λ\.|ΛΙΜΝ/.test(o.t) ? 2 : 3; break;
    case 'C': r = o.town ? Math.min(o.town.rank, 5) : fs >= 70 ? 3 : 2; if (o.town && o.town.rank <= 2 && fs >= 60) r = 3; break;
    case 'M': case 'I': r = fs >= 70 ? 3 : 2; break;
    case 'R': r = fs >= 70 ? 3 : 2; break;
    case 'E': r = 3; break;
    case 'L': r = fs >= 200 ? 5 : fs >= 90 ? 3 : 1; break;
    default: r = 1;
  }
  const d = o.pk && DOSS[o.pk];
  if (d && d.importance && o.a === 'main') r = Math.max(r, Math.min(5, +d.importance));
  if (o.a === 'inset1878' || o.a === 'inset1913') r = Math.min(r, 3);
  return r;
}
function splitLines(t, n){
  if (n === 1) return [t];
  const words = t.split(/(?<=[\s-])/).map(s => s).filter(Boolean);
  if (words.length < n) return null;
  // balance by characters
  let best = null;
  const total = t.length;
  const rec = (i, k, acc) => {
    if (k === 1){ const ln = acc.concat([words.slice(i).join('').trim()]); const m = Math.max(...ln.map(s => s.length)); if (!best || m < best.m) best = {m, ln}; return; }
    for (let j = i + 1; j <= words.length - k + 1; j++) rec(j, k - 1, acc.concat([words.slice(i, j).join('').trim()]));
  };
  rec(0, n, []);
  return best && best.m < total ? best.ln : null;
}
function specFromBox(o){
  const [x0, y0, x1, y1] = o.b, w = Math.max(4, x1 - x0), h = Math.max(4, y1 - y0), t = o.t.replace(/\s+/g, ' ').trim();
  const st = LSTY[o.c] || LSTY.C;
  const upper = t === t.toUpperCase() && /[A-ZΑ-Ω]/.test(t);
  const capR = upper ? .70 : .96;
  let best = null;
  for (const n of [1, 2, 3]){
    const lines = splitLines(t, n); if (!lines) continue;
    const wEm = Math.max(...lines.map(s => measureEm(s, st)));
    const fsW = w / wEm, fsH = h / (capR + (n - 1) * 1.15);
    const fs = Math.min(fsW, fsH), score = fs * (n === 1 ? 1 : n === 2 ? .86 : .74);
    if (!best || score > best.score) best = {lines, wEm, fs, score};
  }
  if (!best) return null;
  let {lines, fs} = best, ls = 0;
  const chars = Math.max(...lines.map(s => s.length));
  if ((o.c === 'P' || (o.c === 'S' && upper) || (o.c === 'L' && fs > 120)) && upper && chars > 2){
    const fsH = h / (capR + (lines.length - 1) * 1.15);
    const lsMin = o.c === 'P' ? .2 : .12;
    fs = Math.min(fsH * .9, w / (best.wEm + lsMin * (chars - 1)));
    ls = clamp((w / fs - best.wEm) / (chars - 1), lsMin, 1.4);
  }
  return {x: (x0 + x1) / 2, y: (y0 + y1) / 2, angle: 0, fs, lines, ls, gap: 1.15, anchor: 'middle', upper};
}
function specFromLayout(o, L){
  const st = L.style || {};
  const sp = specFromBox(o) || {x: 0, y: 0, lines: [o.t], ls: 0, gap: 1.15};
  if (L.font_px) sp.fs = L.font_px / (st.case === 'mixed' ? .68 : .70);
  if (Array.isArray(L.lines) && L.lines.length) sp.lines = L.lines;
  if (L.letter_spacing_px != null) sp.ls = Math.max(0, L.letter_spacing_px / sp.fs);
  if (L.line_gap_px) sp.gap = Math.max(1, (Math.max(L.line_gap_px, L.font_px || 0) + (L.line_gap_px < (L.font_px || 0) ? L.font_px * .45 : 0)) / sp.fs);
  if (Array.isArray(L.anchor)){ sp.x = L.anchor[0]; sp.y = L.anchor[1]; }
  let a = +L.angle || 0; if (a > 100) a -= 180; if (a < -100) a += 180; sp.angle = a;
  // only the geometry is taken from the print; the typeface follows the category styles (serif caps, blue italics …)
  if (o.c === 'L' && st.weight === 'bold' && (L.rank || 0) >= 5) sp.weight = 600;
  if (L.rank) sp.rank = clamp(+L.rank, 1, 5);
  if (Array.isArray(L.path) && L.path.length >= 2){
    let pts = L.path.map(p => [+p[0], +p[1]]);
    const dx = pts[pts.length - 1][0] - pts[0][0], dy = pts[pts.length - 1][1] - pts[0][1];
    if (dx < 0 && Math.abs(dx) > Math.abs(dy) * .25) pts = pts.reverse();      // never upside down
    sp.path = pts; sp.pathLen = polyLen(pts);
  }
  return sp;
}
function extendPath(pts, by){
  const a = pts[0], b = pts[1], y = pts[pts.length - 1], z = pts[pts.length - 2];
  const u = (p, q) => { const L = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1; return [(p[0] - q[0]) / L, (p[1] - q[1]) / L]; };
  const s = u(a, b), e = u(y, z);
  return [[a[0] + s[0] * by, a[1] + s[1] * by], ...pts, [y[0] + e[0] * by, y[1] + e[1] * by]];
}
function buildLettering(){
  G.text.textContent = ''; LETTER.length = 0;
  for (const o of LABELS){
    o.dt = null;
    if (!o.t || o.c === 'Y' || o.c === 'H' || o.t.length > 90) continue;
    if (o.a === 'main' && !o.extra && inBox(o.b, LEGEND_BOX)) continue;     // the floating legend replaces the printed one
    const L = LAYOUT[o.id];
    const tall = (o.b[3] - o.b[1]) > 1.8 * (o.b[2] - o.b[0]) && o.t.length > 3;
    const sp = L && !(tall && !L.path && !+L.angle && !(L.lines && L.lines.length > 1)) ? specFromLayout(o, L) : specFromBox(o);
    if (!sp || !(sp.fs > 0)) continue;
    const st = LSTY[o.c] || LSTY.C;
    sp.family = sp.family || st.family; sp.italic = sp.italic ?? !!st.italic; sp.weight = sp.weight || st.weight;
    sp.rank = o.c === 'C' ? Math.max(sp.rank || 0, fbRank(o, sp.fs)) : sp.rank || fbRank(o, sp.fs);
    if (o.c === 'C' && sp.rank >= 5) sp.weight = 600;
    sp.wEm = Math.max(...sp.lines.map(s => measureEm(s, sp) + sp.ls * s.length));
    // a town name grows away from its dot, as on the print
    if (!sp.path && o.town && !sp.angle){
      const [tx] = o.town.f.geometry.coordinates, [x0, , x1] = o.b;
      if (tx < x0 + (x1 - x0) * .15){ sp.anchor = 'start'; sp.x = x0; }
      else if (tx > x1 - (x1 - x0) * .15){ sp.anchor = 'end'; sp.x = x1; }
    }
    const t = svgEl('text', {class: `lt c${o.c} r${sp.rank}${sp.italic ? ' it' : ''} a-${o.a}`}, G.text);
    t.style.fontFamily = sp.family; if (sp.weight !== 400) t.style.fontWeight = sp.weight;
    if (sp.ls) t.style.letterSpacing = sp.ls.toFixed(3) + 'em';
    if (sp.path){
      const id = 'lp' + o.id;
      svgEl('path', {id, d: ptsD(extendPath(sp.path, sp.pathLen * .7).map(p => [Math.round(p[0]), Math.round(p[1])]))}, G.defs);
      const tp = svgEl('textPath', {href: '#' + id, startOffset: '50%', 'text-anchor': 'middle'}, t);
      tp.textContent = sp.lines.join(' ');
      t.setAttribute('dominant-baseline', 'central');
      sp.pb = bboxOf(sp.path);
    } else {
      t.setAttribute('transform', `translate(${sp.x.toFixed(1)} ${sp.y.toFixed(1)})${sp.angle ? ` rotate(${sp.angle})` : ''}`);
      t.setAttribute('text-anchor', sp.anchor);
      const n = sp.lines.length;
      sp.lines.forEach((ln, i) => {
        const ts = svgEl('tspan', {x: 0, dy: (i === 0 ? (-(n - 1) / 2 * sp.gap + .34) : sp.gap).toFixed(3) + 'em'}, t);
        if (sp.ls && sp.anchor === 'middle') ts.setAttribute('dx', (sp.ls / 2).toFixed(3) + 'em');
        ts.textContent = ln;
      });
    }
    sp.imp = (o.pk && DOSS[o.pk] && +DOSS[o.pk].importance) || 0;
    o.ls = sp; o.dt = t; o.dfs = 0; LETTER.push(o);
    t.onmouseenter = e => showTip(o, e); t.onmousemove = moveTip; t.onmouseleave = hideTip;
    t.onclick = () => { if (!moved) selectLabel(o, false); };
  }
  layoutLettering();
}
// greedy declutter in screen space: important labels first, then whatever still fits
function layoutLettering(){
  if (!LETTER.length) return;
  if (typeof bkDraw === 'function' && !BAKING) bkDraw();     // 3.21: a state the squares were not made for draws live
  const show = MODE !== 'paper' && $('#optLetter').checked;
  G.text.style.display = show ? '' : 'none';
  if (show) placeLabels();
  updateTowns();
}
// 3.17: a new font size makes the browser lay the glyphs out again (~0.2 ms a name, 150–200 ms for the whole map on
// each zoom). Names well outside the view (more than half a screen beyond it) are left as they are and laid out when the
// view comes to them (map.js moveEnd), so a close view only lays out the names around it.
let LAY_AT = null;
// 3.21 baked map (map.js BK): names whose showing depends on the date or the war (printed dates, events, war-tagged
// names) are drawn live over the baked squares; every other name is in the squares. BAKE_RECT: the bake lays the
// names out over a whole region at once (tools/bake.mjs), so squares shot separately agree at their edges.
let BAKE_RECT = null, BAKING = false, BAKE_NONAMES = false;
function labLive(o){
  if (o._live === undefined){ const w = typeof labelWar === 'function' ? labelWar(o) : null; o._live = o.c === 'D' || o.c === 'E' || (w != null && w !== 0); }
  return o._live;
}
function placeLabels(){
  const s = S, cand = [], bk = typeof BAKED !== 'undefined' && BAKED && !BKPLAIN;   // the plain squares carry no names
  const vw = view.clientWidth / s, vh = view.clientHeight / s;
  let vx0 = -TX / s - vw * .5, vy0 = -TY / s - vh * .5, vx1 = vx0 + vw * 2, vy1 = vy0 + vh * 2;
  if (BAKE_RECT) [vx0, vy0, vx1, vy1] = BAKE_RECT;
  LAY_AT = [vx0, vy0, vx1, vy1, s, bk];
  const hl = typeof HLL !== 'undefined' && HLL ? HLL : [];
  for (const o of LETTER){
    const sp = o.ls;
    if (BAKING && (BAKE_NONAMES || labLive(o))){ lwPut(o, false); o.placed = false; continue; }
    // baked view: a baked name is drawn only when selected or highlighted, and then unseen (its box is measured for
    // the highlight; the squares show the name itself)
    const ghost = bk && !labLive(o);
    if (o.dt.classList.contains('bk-ghost') !== ghost) o.dt.classList.toggle('bk-ghost', ghost);
    if (ghost && o !== SELL && !hl.includes(o)){ lwPut(o, false); o.placed = !!o.bkPlaced; continue; }   // placed as in the squares
    if (o !== SELL && (o.b[2] < vx0 || o.b[0] > vx1 || o.b[3] < vy0 || o.b[1] > vy1)){ o.offView = true; continue; }
    o.offView = false;
    if (!visible(o)){ lwPut(o, false); o.placed = false; continue; }
    let scr = labScr(o, s);
    if (scr < HIDE_BELOW && o !== SELL){ lwPut(o, false); o.placed = false; continue; }
    cand.push({o, scr, pri: (o === SELL ? 1e6 : 0) + sp.rank * 100 + (o.c === 'I' ? 60 : 0) + Math.min(scr, 40) + sp.imp * 4});
  }
  cand.sort((a, b) => b.pri - a.pri);
  // big spaced names (countries, regions, seas) are printed across the towns, as on the paper map:
  // they only make room for each other, never hide a town name
  const cell = 90, grid = new Map(), soft = new Map(), pad = 2.5;
  const keys = b => { const out = []; for (let i = Math.floor(b[0] / cell); i <= Math.floor(b[2] / cell); i++) for (let j = Math.floor(b[1] / cell); j <= Math.floor(b[3] / cell); j++) out.push(i + ',' + j); return out; };
  const hits = (g, ks, b) => { for (const k of ks){ const arr = g.get(k); if (arr) for (const q of arr) if (q[0] < b[2] && q[2] > b[0] && q[1] < b[3] && q[3] > b[1]) return true; } return false; };
  for (const c of cand){
    const {o} = c, sp = o.ls;
    const isSoft = isSpread(o), g = isSoft ? soft : grid;
    // an island's name steps down a size or two rather than vanish next to a mainland town
    let scr = c.scr, fe, b, ks, hit;
    for (let tries = o.c === 'I' ? 3 : 1; tries-- > 0; scr *= .86){
      fe = scr / s;
      b = labelBox(sp, fe).map(v => v * s);
      b[0] -= pad; b[1] -= pad; b[2] += pad; b[3] += pad;
      ks = keys(b);
      hit = o !== SELL && hits(g, ks, b);
      if (!hit && o !== SELL){ const cb = b.map(v => v / s); if (!boxInSheet(o, [cb[0], cb[1], cb[2], cb[3]])) hit = true; }
      if (!hit || scr * .86 < HIDE_BELOW) break;
    }
    // zoomed out, a small town on an island shows only if the island's own name made it
    if (!hit && o.c === 'C' && sp.rank <= 3 && s < .25 && o !== SELL){ const isl = isleOf(o); if (isl && !isl.placed) hit = true; }
    if (hit){ lwPut(o, false); o.placed = false; continue; }
    ks.forEach(k => { let a = g.get(k); if (!a) g.set(k, a = []); a.push(b); });
    o.placed = true; lwPut(o, true, fe);
  }
  lwStart();
}
// 3.18: the names' new sizes reach the page in slices, nearest the middle of the view first (and the selected name at
// once): a new font size makes the browser lay a name out again, and all of them in one frame was the long pause after
// each zoom (several hundred ms on a slow laptop). Hidden names cost nothing and go in the first slice.
const LW = {q: [], raf: 0, n: 110};
function lwPut(o, on, fe){ LW.q.push([o, on, fe]); }
function lwApply([o, on, fe]){
  if (!on){ if (o.dt.style.display !== 'none') o.dt.style.display = 'none'; return; }
  if (o.dt.style.display) o.dt.style.display = '';
  if (Math.abs(fe - o.dfs) > o.dfs * .015){ o.dfs = fe; o.dt.style.fontSize = fe.toFixed(1) + 'px'; o.dt.style.strokeWidth = (fe * .2).toFixed(1) + 'px'; }
}
function lwStart(){
  cancelAnimationFrame(LW.raf);
  const q = LW.q; LW.q = [];
  const cx = (view.clientWidth / 2 - TX) / S, cy = (view.clientHeight / 2 - TY) / S, d = o => o === SELL ? -1 : Math.hypot((o.b[0] + o.b[2]) / 2 - cx, (o.b[1] + o.b[3]) / 2 - cy);
  const off = q.filter(w => !w[1]), on = q.filter(w => w[1]).map(w => [d(w[0]), w]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  off.forEach(lwApply);
  let i = 0;
  const step = () => { const e = Math.min(on.length, i + LW.n); for (; i < e; i++) lwApply(on[i]); if (i < on.length) LW.raf = requestAnimationFrame(step); };
  step();
}
// the island a town stands on (its dot inside a small piece of a country polygon), as that island's label; else null
function isleOf(o){
  if (o._isle !== undefined) return o._isle;
  o._isle = null;
  const d = o.town && o.town.f.geometry.coordinates;
  if (d) for (const fb of FEATS){
    if (fb.l.type !== 'regions' || !fb.b || d[0] < fb.b[0] || d[0] > fb.b[2] || d[1] < fb.b[1] || d[1] > fb.b[3]) continue;
    const isl = islandLabelAt(fb.f.geometry, d[0], d[1]);
    if (isl){ o._isle = isl; break; }
  }
  return o._isle;
}
function isSpread(o){
  const sp = o.ls;
  if (o.c === 'P') return true;
  if (o.c === 'S') return sp.upper !== false && (sp.ls > .15 || sp.rank >= 4 || !!sp.path);
  return false;
}
function labelBox(sp, fe){
  if (sp.path){
    const [x0, y0, x1, y1] = sp.pb, grow = Math.max(0, sp.wEm * fe - sp.pathLen) / 2, r = fe * .6 + grow * .7;
    return [x0 - r, y0 - r, x1 + r, y1 + r];
  }
  const W = sp.wEm * fe, H = (sp.lines.length - 1) * sp.gap * fe + fe * .85;
  const lx0 = sp.anchor === 'start' ? 0 : sp.anchor === 'end' ? -W : -W / 2, lx1 = lx0 + W;
  if (!sp.angle) return [sp.x + lx0, sp.y - H / 2, sp.x + lx1, sp.y + H / 2];
  const a = sp.angle * Math.PI / 180, c = Math.cos(a), si = Math.sin(a);
  const pts = [[lx0, -H / 2], [lx1, -H / 2], [lx1, H / 2], [lx0, H / 2]].map(([x, y]) => [sp.x + x * c - y * si, sp.y + x * si + y * c]);
  return [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1])), Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))];
}
// a name's screen size (px) at the scale s, before the declutter (placeLabels, and so also the baked squares)
function labScr(o, s){
  const sp = o.ls; let scr = sp.fs * s;
  // every town name gets a readable minimum size; the declutter then keeps the ones that fit,
  // so towns stay spread evenly at every zoom (Greece's small print no longer vanishes first)
  const boost = (o.c === 'C' ? TOWN_MIN[sp.rank] : o.c === 'I' ? ISLE_MIN[sp.rank] : 0) || MINSCR[sp.rank] || 0;
  if (scr < boost) scr = sp.path ? Math.min(boost, scr * 2.2) : boost;
  return Math.min(scr, MAXSCR[sp.rank] || 16, o.c === 'C' || o.c === 'D' ? (o.c === 'C' ? 21 : 13) : 99);
}
// 3.25 baked map: the names are pictures in the squares, so a click on one fell through to the land under it. Each name
// the squares show gets an unseen shape of the name's size as baked at this level (scale s = 2^-L), in #g-nhit under the
// symbols and the town dots (perf.css): a click on the name opens it, a battle symbol on a name still opens the battle.
function nameHits(s){
  if (!G.nhit) return;
  const pad = 2 / s;
  for (const o of LETTER){
    const sp = o.ls;
    if (!o.bkPlaced || !sp){ if (o.hit) o.hit.style.display = 'none'; continue; }
    const fe = labScr(o, s) / s;
    if (!o.hit){
      o.hit = svgEl(sp.path ? 'path' : 'rect', {class: 'nhit' + (sp.path ? ' p' : '')}, G.nhit);
      if (!sp.path) o.hit.setAttribute('transform', `translate(${sp.x.toFixed(1)} ${sp.y.toFixed(1)})${sp.angle ? ` rotate(${sp.angle})` : ''}`);
      o.hit.onmouseenter = e => showTip(o, e); o.hit.onmousemove = moveTip; o.hit.onmouseleave = hideTip;
      o.hit.onclick = () => { if (!moved) selectLabel(o, false); };
    }
    if (sp.path){
      // the name is centred on its curve; longer than the curve, it runs on past both ends
      const ext = Math.max(0, sp.wEm * fe - sp.pathLen) / 2;
      o.hit.setAttribute('d', ptsD((ext ? extendPath(sp.path, ext) : sp.path).map(p => [Math.round(p[0]), Math.round(p[1])])));
      o.hit.style.strokeWidth = (fe * .95 + 2 * pad).toFixed(1);
    } else {
      const W = sp.wEm * fe, H = (sp.lines.length - 1) * sp.gap * fe + fe * .85;
      const lx0 = sp.anchor === 'start' ? 0 : sp.anchor === 'end' ? -W : -W / 2;
      o.hit.setAttribute('x', (lx0 - pad).toFixed(1)); o.hit.setAttribute('y', (-H / 2 - pad).toFixed(1));
      o.hit.setAttribute('width', (W + 2 * pad).toFixed(1)); o.hit.setAttribute('height', (H + 2 * pad).toFixed(1));
    }
    o.hit.style.display = '';
  }
}
// town symbols follow the lettering: a dot without its name is clutter at low zoom
function updateTowns(){
  const dig = MODE !== 'paper' && $('#optLetter').checked;
  for (const fb of FEATS){
    if (fb.l.type !== 'towns') continue;
    const o = (fb.f.properties.label_ids || []).map(i => byId[i]).find(x => x && x.dt);
    let v = true;
    if (dig) v = fb.rank >= 4 || S >= .5 || (o ? o.placed : S >= .3);
    else v = fb.rank >= 4 || S >= .14 || fb.l.grp === 'main';
    fb.el.style.display = v ? '' : 'none';
  }
}

/* ---------------- legend ---------------- */
function lineSwatch(col, kind, arrow = true, op = 1){
  const da = kind === 'w2' ? 'stroke-dasharray="6 3.5"' : kind === 'nav' ? 'stroke-dasharray="7 2.5 1.5 2.5" stroke-opacity=".9"' : '';
  if (op !== 1) return lineSwatch(col, kind, arrow).replace('<svg class="lsw"', `<svg class="lsw" style="opacity:${op}"`);
  const L = arrow ? 30 : 38;
  if (kind === 'dot') return `<svg class="lsw" viewBox="0 0 40 12" width="40" height="12"><path d="M2 6H${L}" stroke="#f7f1e2" stroke-width="6" stroke-linecap="round"/><path d="M2 6H${L}" stroke="${col}" stroke-width="1"/><path d="M3 6H${L}" stroke="${col}" stroke-width="3.2" stroke-linecap="round" stroke-dasharray="0.01 5"/>${arrow ? `<path d="M29 1.5 39 6 29 10.5 31.5 6z" fill="${col}"/>` : ''}</svg>`;
  return `<svg class="lsw" viewBox="0 0 40 12" width="40" height="12"><path d="M2 6H${arrow ? 30 : 38}" stroke="#f7f1e2" stroke-width="6" stroke-linecap="round"/><path d="M2 6H${arrow ? 30 : 38}" stroke="${col}" stroke-width="3" stroke-linecap="round" ${da}/>${arrow ? `<path d="M29 1.5 39 6 29 10.5 31.5 6z" fill="${col}"/>` : ''}</svg>`;
}
function symSwatch(id, extra = ''){ return `<svg class="lsw sym" viewBox="-15 -15 30 30" width="22" height="22" ${extra}><use href="#sym-${id}"/></svg>`; }
function buildLegend(){
  const el = $('#legend');
  const dig = MODE !== 'paper', rows = [];
  const sec = (t, items, cls) => { if (items.length) rows.push(`<div class="lg-s${cls ? ' ' + cls : ''}"><div class="lg-st">${t}</div>${items.join('')}</div>`); };
  const it = (sw, t, sub) => `<div class="lg-i">${sw}<span>${esc(t)}${sub && sub !== t ? `<i>${esc(sub)}</i>` : ''}</span></div>`;
  const on = t => VL.some(l => l.on && l.type === t);
  // stage overlay
  if (typeof STG !== 'undefined' && STG.on && STG.cur){
    const fc = STG.cur.fc, kinds = new Set((fc.features || []).map(f => f.properties && f.properties.kind));
    const ctrls = [...new Set((fc.features || []).filter(f => f.properties && f.properties.kind === 'control').map(f => ctrlKey(f.properties.controller)).filter(Boolean))];
    sec('Στιγμιότυπο · ' + esc(STG.cur.s.title_el || STG.cur.s.title_en || ''), [
      ...ctrls.map(k => it(`<span class="sq" style="background:${tint(CTRL[k], .35)};border-color:${CTRL[k]}"></span>`, ctrlName(k))),
      kinds.has('change') ? it(`<span class="sq hatch"></span>`, 'Άλλαξε χέρια', 'από το προηγούμενο στιγμιότυπο') : '',
      kinds.has('front') ? it(`<svg class="lsw" viewBox="0 0 40 12" width="40" height="12"><path d="M2 8H38" stroke="#6d1a12" stroke-width="2.4"/><path d="M6 8l3-5 3 5M18 8l3-5 3 5M30 8l3-5 3 5" fill="#6d1a12"/></svg>`, 'Γραμμή μετώπου') : '',
      kinds.has('siege') ? it(symSwatch('siege', 'style="--def:#eee;--bes:#6d1a12"'), 'Πολιορκία') : '',
      kinds.has('line') ? it(`<svg class="lsw" viewBox="0 0 40 12" width="40" height="12"><path d="M2 6H38" stroke="#1d1a17" stroke-width="2.2" stroke-dasharray="8 3 2 3"/></svg>`, 'Γραμμή συνθήκης') : ''
    ].filter(Boolean), 'stg');
  }
  // armies by war
  for (const w of [1, 2]){
    const ls = VL.filter(l => l.adv && l.on && l.war === w && l.grp === 'main' && advWarOk(l));
    sec(w === 1 ? 'Α΄ Βαλκανικός Πόλεμος' : 'Β΄ Βαλκανικός Πόλεμος',
      ls.map(l => { const dot = l.feats.some(f => String(f.properties.line_style || '').startsWith('dotted'));
        // a layer with no printed line at all (e.g. Bulgarian moves of the 2nd war, Ottoman moves of the 1st): fainter swatch, flagged
        const added = l.feats.every(f => f.properties.printed === false);
        return it(lineSwatch(l.color, dot ? 'dot' : w === 2 ? 'w2' : '', true, added ? .78 : 1), l.title,
          added ? `${l.title_el} · όχι στο έντυπο` : l.title_el); }));
  }
  const navOn = VL.some(l => l.adv && l.on && l.grp === 'main' && advWarOk(l) && l.feats.some(f => f.properties.line_style === 'naval'));
  sec('Επιχειρήσεις', [
    navOn ? it(lineSwatch('#3a4660', 'nav'), 'Ναυτική κίνηση (όχι στο έντυπο)', 'Ναυτική κίνηση') : '',
    on('battles') ? it(symSwatch('battle'), 'Κυριότερη μάχη', 'Κυριώτεραι μάχαι') : '',
    on('naval_battles') ? it(symSwatch('naval'), 'Ναυμαχία', 'Ναυμαχία') : '',
    on('landings') ? it(symSwatch('landing'), 'Απόβαση', 'Απόβασις') : ''
  ].filter(Boolean));
  if (dig){
    const tw = on('towns') ? [
      it(`<svg class="lsw" viewBox="-8 -8 16 16" width="16" height="16"><circle r="6" fill="#f6efdc" stroke="#2a231c" stroke-width="1.8"/><circle r="2.4" fill="#2a231c"/></svg>`, 'Πρωτεύουσα'),
      it(`<svg class="lsw" viewBox="-8 -8 16 16" width="16" height="16"><circle r="4.6" fill="#2a231c" stroke="#f6efdc" stroke-width="1.2"/></svg>`, 'Πόλη'),
      it(`<svg class="lsw" viewBox="-8 -8 16 16" width="16" height="16"><circle r="3" fill="#2a231c" stroke="#f6efdc" stroke-width="1"/></svg>`, 'Κωμόπολη')
    ] : [];
    const reg = !STG.on && on('regions') ? [...new Set(VL.filter(l => l.type === 'regions' && l.on && l.grp === 'main').flatMap(l => l.feats.map(f => f._fb && f._fb.ctrl)).filter(k => k && k !== 'neutral_zone'))]
      .map(k => it(`<span class="sq" style="background:${printTint(k)};border-color:${printEdge(k)}"></span>`, ctrlName(k) + ' (1912)')) : [];
    sec('Χάρτης', [...tw,
      on('borders') ? it(`<svg class="lsw" viewBox="0 0 40 12" width="40" height="12"><path d="M2 6H38" stroke="#4a3b30" stroke-width="1.8" stroke-dasharray="7 3 1.5 3"/></svg>`, 'Σύνορα του 1912') : '',
      on('rivers') ? it(`<svg class="lsw" viewBox="0 0 40 12" width="40" height="12"><path d="M2 8C12 2 22 10 38 4" stroke="#3f78a6" stroke-width="1.6" fill="none"/></svg>`, 'Ποταμός') : '',
      ...reg].filter(Boolean));
  }
  // bottom right above the timeline dock (desktop), a pill at the top left (phone); its header folds it to one line.
  // Folded or open: a click in this visit wins; else the stored choice (bw.legend) and the room it would take (lgAuto)
  el.hidden = !rows.length;
  // the automatic state is settled once the app has booted (the map and the dock exist); after that a rebuild (a new
  // stage, the war) keeps the legend folded or open as it is
  el.classList.toggle('min', el.dataset.user ? el.dataset.user === 'min' : el.dataset.lgFix ? el.classList.contains('min') : lgAuto());
  if (!el.dataset.lgFix && lgBooted()) el.dataset.lgFix = '1';
  el.innerHTML = `<button class="lg-h" title="Εμφάνιση ή απόκρυψη του υπομνήματος"><b>Υπόμνημα</b><svg viewBox="0 0 20 20"><path d="m5 12.5 5-5 5 5"/></svg></button><div class="lg-b">${rows.join('')}</div>`;
  el.querySelector('.lg-h').onclick = () => {
    const m = el.classList.toggle('min'); el.dataset.user = m ? 'min' : 'open'; localStorage.setItem('bw.legend', m ? 'min' : '');
    if (typeof shellInsets === 'function') shellInsets({recenter: true});     // the free area may count the open legend
  };
  // the automatic state is chosen once, at the first build: sliding the panel, a story or the playback never fold or
  // open it. Only a lack of room (desktop: under 280 px above the dock) folds it, and it opens again when the room
  // comes back, unless the reader chose in this visit
  if (!el.dataset.lgInit){
    el.dataset.lgInit = '1';
    const re = () => {
      if (el.dataset.user || el.hidden) return;
      if (!el.dataset.lgFix){ el.classList.toggle('min', lgAuto()); if (lgBooted()) el.dataset.lgFix = '1'; return; }
      if (typeof isNarrow === 'function' && isNarrow()) return;
      const I = typeof INSETS !== 'undefined' && INSETS ? INSETS : {b: 12}, room = innerHeight - Math.max(12, I.b) - 236 >= 280;
      if (!room && !el.classList.contains('min')){ el.classList.add('min'); el.dataset.auto = 'room'; }
      else if (room && el.dataset.auto === 'room'){ el.classList.remove('min'); delete el.dataset.auto; }
    };
    document.addEventListener('insets', re);
  }
}
// the legend's automatic state (true = folded): 3.17, always folded when the map opens; its header opens it
const lgBooted = () => typeof META !== 'undefined' && !!META && !!$('#playbar') && $('#playbar').childElementCount > 0;
const lgAuto = () => true;

/* ---------------- islands inside a country polygon ---------------- */
// Small islands (Kastellorizo, Lesbos, the Cyclades…) are pieces of their country's region polygon. A click on such
// a piece finds the island's own name: the nearest island label (class I) to that piece.
function pipRing(r, x, y){
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++){
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function islandLabelAt(g, x, y){
  if (!g) return null;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  for (const poly of polys){
    const ring = poly[0];
    if (!ring || !pipRing(ring, x, y)) continue;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [a, b] of ring){ if (a < x0) x0 = a; if (a > x1) x1 = a; if (b < y0) y0 = b; if (b > y1) y1 = b; }
    const size = Math.max(x1 - x0, y1 - y0);
    if (size > 900) return null;                        // mainland, or a big island with a region of its own
    let best = null, bd = Infinity;
    for (const o of LABELS){
      if (o.c !== 'I' || !o.b || (o.a && o.a !== 'main')) continue;
      const dx = Math.max(o.b[0] - x1, 0, x0 - o.b[2]), dy = Math.max(o.b[1] - y1, 0, y0 - o.b[3]), d = Math.hypot(dx, dy);
      if (d < bd){ bd = d; best = o; }
    }
    return best && bd <= Math.max(160, size) ? best : null;
  }
  return null;
}
