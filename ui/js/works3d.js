/* works3d.js (3.28): the fortifications of a battle story, standing on the ground of the 3D view (terrain3d.js). The
   forts, redoubts, batteries, castles, blockhouses, towers and barracks are small models in their real plan shape
   (history/battle_stories/works/<story>.json, researched; tools/battle_build.py lays them on the map: place, size,
   facing), and the trench lines, walls, wire, harbour booms and minefields run along their real routes; the step's
   own fortified lines and trenches rise from the ground the same way. Each step shows each work as it then was: not
   yet built, held by its side (a flag in that side's colour), taken (the taker's flag), damaged, destroyed (low and
   dark) or abandoned (no flag). A click on a work opens its card (bsunit.js): what it was, how it was built and
   armed, and what became of it, step by step.
   The models keep a readable size: a fort is drawn at its real size when the camera is close, and never smaller
   than a set share of the view (the shader takes the larger), so a ring of forts reads from afar too. The ground's
   heights go to the shader as a texture, and each corner of a model sits on the ground under it, on the same
   triangles as the terrain mesh, so no wall floats or sinks. */
'use strict';

const W3 = {prog: null, loc: null, vao: null, vbo: null, n: 0, items: [], hover: -1, story: null, idx: -1};
const W3_KIND = {fort: 'Οχυρό', redoubt: 'Οχύρωμα πεδίου', battery: 'Πυροβολείο', blockhouse: 'Φυλάκιο', castle: 'Κάστρο', tower: 'Πύργος',
  barracks: 'Στρατώνας', trench: 'Χαρακώματα', wall: 'Τείχος', wire: 'Συρματοπλέγματα', boom: 'Φράγμα λιμανιού', mines: 'Ναρκοπέδιο',
  fortified: 'Οχυρωμένη γραμμή'};
const W3_MAT = {earth: 'χωμάτινο', stone: 'πέτρινο', concrete: 'από σκυρόδεμα', mixed: 'μικτής κατασκευής'};
const W3_STATE = {captured: 'Καταλήφθηκε', destroyed: 'Καταστράφηκε', abandoned: 'Εγκαταλείφθηκε', damaged: 'Υπέστη ζημιές', built: 'Κατασκευάστηκε'};
const W3_COL = {earth: [.60, .51, .36], stone: [.70, .67, .60], concrete: [.77, .76, .72], mixed: [.67, .61, .50]};
const W3_FLOOR = [.72, .66, .52], W3_ROOF = [.58, .34, .25], W3_IRON = [.23, .23, .23];
// real widths of the line works, in metres (drawn no thinner than the story's own line width, W3.lw)
const W3_LW = {trench: 8, wall: 4, wire: 10, boom: 6, mines: 12, fortified: 14};

const W3_VS = `#version 300 es
in vec2 aC; in vec3 aL; in vec3 aN; in vec3 aS; in vec3 aK; in float aI;
uniform mat4 uM; uniform float uE; uniform float uK;
uniform highp sampler2D uH; uniform vec4 uR; uniform vec2 uO; uniform vec2 uG;
out vec3 vK; out vec3 vN; out float vD; flat out int vI;
// the ground's height (metres) under a scene point, on the terrain mesh's own triangles
float hAt(vec2 p){
  vec2 m = vec2(p.x + uO.x, -p.y + uO.y);
  vec2 f = clamp((m - uR.xy) / uR.zw * (uG - 1.0), vec2(0.0), uG - 1.001);
  ivec2 i = ivec2(floor(f)); vec2 t = f - vec2(i);
  float a = texelFetch(uH, i, 0).r, b = texelFetch(uH, i + ivec2(1, 0), 0).r;
  float c = texelFetch(uH, i + ivec2(0, 1), 0).r, d = texelFetch(uH, i + ivec2(1, 1), 0).r;
  return t.x + t.y <= 1.0 ? a + (b - a) * t.x + (c - a) * t.y : d + (c - d) * (1.0 - t.x) + (b - d) * (1.0 - t.y);
}
void main(){
  float s = aS.x;
  float ca = cos(aS.y), sa = sin(aS.y);
  vec2 p = aC + vec2(aL.x * ca - aL.y * sa, aL.x * sa + aL.y * ca) * s;
  gl_Position = uM * vec4(p, hAt(p) * uK * uE + aL.z * s, 1.0);
  vN = vec3(aN.x * ca - aN.y * sa, aN.x * sa + aN.y * ca, aN.z);
  vK = aK; vD = gl_Position.w; vI = int(aI + 0.5);
}`;
const W3_FS = `#version 300 es
precision highp float;
in vec3 vK; in vec3 vN; in float vD; flat in int vI;
uniform vec3 uL; uniform vec2 uF; uniform vec3 uFc; uniform int uHi; uniform int uSel;
out vec4 o;
void main(){
  vec3 n = normalize(vN);
  float d = dot(n, uL);
  vec3 c = vK * (0.56 + 0.52 * max(d, 0.0) + 0.14 * max(-d, 0.0));
  if (vI == uSel) c = mix(c, vec3(1.0, 0.93, 0.62), 0.38);
  else if (vI == uHi) c = mix(c, vec3(1.0, 0.97, 0.86), 0.26);
  float f = smoothstep(uF.x, uF.y, vD);
  o = vec4(mix(c, uFc, f * 0.55), 1.0);
}`;

function w3GL(){
  const gl = T3.gl; if (!gl) return null;
  if (W3.prog) return gl;
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
  const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, W3_VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, W3_FS)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  W3.prog = p; W3.loc = {};
  for (const n of ['aC', 'aL', 'aN', 'aS', 'aK', 'aI']) W3.loc[n] = gl.getAttribLocation(p, n);
  for (const n of ['uM', 'uE', 'uK', 'uH', 'uR', 'uO', 'uG', 'uL', 'uF', 'uFc', 'uHi', 'uSel']) W3.loc[n] = gl.getUniformLocation(p, n);
  W3.vao = gl.createVertexArray(); W3.vbo = gl.createBuffer();
  gl.bindVertexArray(W3.vao); gl.bindBuffer(gl.ARRAY_BUFFER, W3.vbo);
  const F = 15 * 4; let off = 0;
  for (const [n, k] of [['aC', 2], ['aL', 3], ['aN', 3], ['aS', 3], ['aK', 3], ['aI', 1]]){
    gl.enableVertexAttribArray(W3.loc[n]); gl.vertexAttribPointer(W3.loc[n], k, gl.FLOAT, false, F, off); off += k * 4;
  }
  gl.bindVertexArray(null);
  return gl;
}
// the ground's heights as a texture (one float a point), for the shader
function w3HTex(g){
  if (g.hTex) return g.hTex;
  const gl = T3.gl, t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, g.nx, g.ny, 0, gl.RED, gl.FLOAT, g.H);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  g.hTex = t;
  return t;
}

/* ---------------- geometry: triangles, each corner [local x, y, z] about the work's point ---------------- */
function w3Builder(){
  const V = [];
  let C = [0, 0], S = [1, 0, 0], K = [1, 1, 1], I = 0;
  const put = (l, n) => V.push(C[0], C[1], l[0], l[1], l[2], n[0], n[1], n[2], S[0], S[1], S[2], K[0], K[1], K[2], I);
  const norm = (a, b, c) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx], l = Math.hypot(...n) || 1;
    return [n[0] / l, n[1] / l, n[2] / l];
  };
  const tri = (a, b, c) => { const n = norm(a, b, c); put(a, n); put(b, n); put(c, n); };
  const quad = (a, b, c, d) => { tri(a, b, c); tri(a, c, d); };
  const B = {
    V, at(c, s, k, i){ C = c; S = s; K = k; I = i; return B; }, col(k){ K = k; return B; }, tri, quad,
    // a box: centre (x, y), size (w, d), from z0 to z1, turned a (radians)
    box(x, y, w, d, z0, z1, a = 0){
      const ca = Math.cos(a), sa = Math.sin(a), P = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([u, v]) => [x + u * ca - v * sa, y + u * sa + v * ca]);
      for (let k = 0; k < 4; k++){ const p = P[k], q = P[(k + 1) % 4]; quad([p[0], p[1], z0], [q[0], q[1], z0], [q[0], q[1], z1], [p[0], p[1], z1]); }
      quad([P[0][0], P[0][1], z1], [P[1][0], P[1][1], z1], [P[2][0], P[2][1], z1], [P[3][0], P[3][1], z1]);
      return P;
    },
    // a roof over a box: a pyramid, or a ridge along its width
    roof(x, y, w, d, z0, h, ridge, a = 0){
      const ca = Math.cos(a), sa = Math.sin(a), r = (u, v, z) => [x + u * ca - v * sa, y + u * sa + v * ca, z];
      const c = [r(-w / 2, -d / 2, z0), r(w / 2, -d / 2, z0), r(w / 2, d / 2, z0), r(-w / 2, d / 2, z0)];
      if (!ridge){ const t = r(0, 0, z0 + h); for (let k = 0; k < 4; k++) tri(c[k], c[(k + 1) % 4], t); return; }
      const e0 = r(-w / 2, 0, z0 + h), e1 = r(w / 2, 0, z0 + h);
      quad(c[0], c[1], e1, e0); quad(c[2], c[3], e0, e1); tri(c[1], c[2], e1); tri(c[3], c[0], e0);
    },
    // a wall along a line of points (closed or open): width w, from below the ground to h, the outer face sloping
    // in by `slope` of the width
    ring(P, closed, w, h, slope = 0){
      const n = P.length, off = k => {
        const p = P[k], a = P[closed ? (k - 1 + n) % n : Math.max(0, k - 1)], b = P[closed ? (k + 1) % n : Math.min(n - 1, k + 1)];
        let t1 = [p[0] - a[0], p[1] - a[1]], t2 = [b[0] - p[0], b[1] - p[1]];
        const l1 = Math.hypot(...t1) || 1, l2 = Math.hypot(...t2) || 1; t1 = [t1[0] / l1, t1[1] / l1]; t2 = [t2[0] / l2, t2[1] / l2];
        if (!closed && k === 0) t1 = t2; if (!closed && k === n - 1) t2 = t1;
        const m = [-(t1[1] + t2[1]), t1[0] + t2[0]], ml = Math.hypot(...m) || 1, nn = [m[0] / ml, m[1] / ml];
        const cosh = Math.max(.35, nn[0] * -t1[1] + nn[1] * t1[0]);
        return [nn[0] / cosh, nn[1] / cosh];
      };
      const O = P.map((_, k) => off(k)), z0 = -.06;
      const L = k => [P[k][0] + O[k][0] * w / 2, P[k][1] + O[k][1] * w / 2], R = k => [P[k][0] - O[k][0] * w / 2, P[k][1] - O[k][1] * w / 2];
      const Lt = k => [P[k][0] + O[k][0] * w * (.5 - slope), P[k][1] + O[k][1] * w * (.5 - slope)];
      const segs = closed ? n : n - 1;
      for (let s = 0; s < segs; s++){
        const a = s, b = (s + 1) % n;
        quad([...L(b), z0], [...L(a), z0], [...Lt(a), h], [...Lt(b), h]);              // the outer face (left of the way round)
        quad([...R(a), z0], [...R(b), z0], [...R(b), h], [...R(a), h]);                // the inner face
        quad([...Lt(a), h], [...R(a), h], [...R(b), h], [...Lt(b), h]);                // the top
      }
      if (!closed) for (const k of [0, n - 1]){
        const e = [[...L(k), z0], [...R(k), z0], [...R(k), h], [...Lt(k), h]];
        if (k === 0) quad(e[1], e[0], e[3], e[2]); else quad(...e);
      }
    },
    // a floor inside a closed line of points (a fan from the middle)
    floor(P, z){ const c = [P.reduce((s, p) => s + p[0], 0) / P.length, P.reduce((s, p) => s + p[1], 0) / P.length, z]; for (let k = 0; k < P.length; k++){ const p = P[k], q = P[(k + 1) % P.length]; tri([p[0], p[1], z], [q[0], q[1], z], c); } },
    // a flagpole and its flag in the holder's colour
    flag(x, y, h, col){
      const k0 = K; K = [.32, .29, .25]; B.box(x, y, .022, .022, -.02, h);
      K = col; B.box(x + .085, y, .15, .012, h - .1, h); K = k0;
    }
  };
  return B;
}
// a small hash of an id, for the castles' irregular plans
const w3Hash = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) / 4294967295; };
// the plan of a point work: a line of points in units of its size (front: +y), closed or not
function w3Plan(shape, id){
  const circ = (n, r, a0 = 90) => Array.from({length: n}, (_, k) => { const a = (a0 + k * 360 / n) * Math.PI / 180; return [r * Math.cos(a), r * Math.sin(a)]; });
  switch (shape){
    case 'star': {
      const P = [];
      for (let k = 0; k < 5; k++){
        const a = 90 + k * 72;
        for (const [da, r] of [[-19, .33], [-12, .42], [0, .5], [12, .42], [19, .33]]){ const t = (a + da) * Math.PI / 180; P.push([r * Math.cos(t), r * Math.sin(t)]); }
      }
      return {P, closed: true};
    }
    case 'lunette': return {P: [[-.5, -.32], [-.5, .08], [0, .5], [.5, .08], [.5, -.32]], closed: false};
    case 'redan': return {P: [[-.5, -.36], [0, .5], [.5, -.36]], closed: false};
    case 'round': return {P: circ(18, .5), closed: true};
    case 'square': return {P: [[-.36, -.36], [.36, -.36], [.36, .36], [-.36, .36]], closed: true};
    case 'rect': return {P: [[-.5, -.3], [.5, -.3], [.5, .3], [-.5, .3]], closed: true};
    case 'crescent': return {P: Array.from({length: 9}, (_, k) => { const a = (25 + k * 130 / 8) * Math.PI / 180; return [.5 * Math.cos(a), .5 * Math.sin(a) - .22]; }), closed: false};
    case 'irregular': {
      const h = w3Hash(id);
      return {P: Array.from({length: 8}, (_, k) => { const a = (90 + k * 45 + (w3Hash(id + k) - .5) * 18) * Math.PI / 180, r = .5 * (.72 + .28 * w3Hash(id + ':' + k + h)); return [r * Math.cos(a), r * Math.sin(a)]; }), closed: true};
    }
    default: return {P: circ(5, .5), closed: true};                        // polygon: a pentagon, a salient to the front
  }
}
const w3Rgb = css => {
  const c = document.createElement('canvas').getContext('2d'); c.fillStyle = css || '#777'; const h = c.fillStyle;
  if (h[0] === '#') return [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16) / 255);
  const m = h.match(/[\d.]+/g) || [119, 119, 119]; return m.slice(0, 3).map(v => +v / 255);
};
const w3Dark = (k, f) => k.map(v => v * f);

// a work in a step: shown, and as what
function w3State(w, i){
  if (i < (w.from || 0)) return null;
  let st = 'held', holder = w.side || '', last = null;
  for (const f of w.fate || []){
    if (f.i > i || f.state === 'built') continue;
    last = f;
    if (f.state === 'captured'){ st = 'held'; holder = f.by || holder; }
    else st = f.state;
    if (f.state === 'abandoned' && f.by) holder = '';
  }
  return {st, holder, last};
}

/* ---------------- a step's works ---------------- */
// each work's one drawn size on the ground (scene units), the same at every zoom: its real size, or more where the
// works stand apart, up to the most that keeps it clear of its nearest neighbour (≈ 0.7 of the gap), and no more than
// 1.2% of the field's width. The line works take a share of the middle size as their least width.
function w3Fixed(t, g){
  if (W3.fsFor === t && W3.fsG === g) return W3.fs;
  const pts = (t.works || []).filter(w => w.xy), cap = g.W * .012, fs = new Map();
  for (const w of pts){
    let nn = Infinity;
    for (const v of pts) if (v !== w){ const d = Math.hypot(v.xy[0] - w.xy[0], v.xy[1] - w.xy[1]); if (d > .01 && d < nn) nn = d; }
    fs.set(w.id, Math.max(w.size || 2, Math.min(cap, nn * .72)));
  }
  const a = [...fs.values()].sort((p, q) => p - q);
  W3.lw = Math.max(.5, (a.length ? a[a.length >> 1] : cap * .5) * .15);
  W3.fs = fs; W3.fsFor = t; W3.fsG = g;
  return fs;
}
function w3Step(t, i){
  if (!T3.on || !T3.cur || !w3GL()) return;
  const g = T3.cur, B = w3Builder(), items = [], mpp = g.mpp;
  w3Fixed(t, g);
  const sc = p => [p[0] - g.ox, -(p[1] - g.oy)];
  // the point works
  for (const w of t.works || []){
    const s = w3State(w, i); if (!s) continue;
    const id = items.length; items.push({w, s});
    if (!w.xy) continue;
    const mat = W3_COL[w.material] || W3_COL[w.kind === 'castle' || w.kind === 'tower' ? 'stone' : 'earth'];
    const ruin = s.st === 'destroyed', hk = ruin ? .4 : 1;
    const base = w3Dark(mat, ruin ? .5 : s.st === 'damaged' ? .82 : s.st === 'abandoned' ? .92 : 1);
    const flagCol = s.holder && !ruin && s.st !== 'abandoned' ? w3Rgb(bsSide(s.holder)) : null;
    B.at(sc(w.xy), [w3Size(w), -(w.rot || 0) * Math.PI / 180, 0], base, id);
    const k = w.kind;
    if (k === 'blockhouse' || k === 'tower' || k === 'barracks'){
      const [bw, bd, bh] = k === 'tower' ? [.34, .34, .72] : k === 'barracks' ? [1, .38, .24] : [.6, .6, .32];
      B.box(0, 0, bw, bd, -.05, bh * hk);
      if (!ruin){ B.col(w3Dark(W3_ROOF, s.st === 'damaged' ? .8 : 1)); B.roof(0, 0, bw * 1.08, bd * 1.08, bh, k === 'tower' ? .22 : .16, k === 'barracks'); }
      if (flagCol) B.flag(0, 0, (k === 'tower' ? .72 + .22 : bh + .16) + .26, flagCol);
      continue;
    }
    const {P, closed} = w3Plan(w.shape, w.id);
    const [ww, wh, slope] = k === 'castle' ? [.07, .2, 0] : k === 'battery' ? [.12, .1, .35] : k === 'redoubt' ? [.13, .12, .35] : [.12, .15, .3];
    if (k !== 'castle'){ const D = P.map(p => [p[0] * 1.16, p[1] * 1.16 + (closed ? 0 : -.02)]); B.col(w3Dark([.34, .28, .21], ruin ? .8 : 1)); B.ring(D, closed, .09, .014); B.col(base); }
    B.ring(P, closed, ww, wh * hk, slope);
    if (closed){ B.col(w3Dark(W3_FLOOR, ruin ? .6 : 1)); B.floor(P, .012); B.col(base); }
    if (k === 'castle' && !ruin){
      for (const p of P) B.box(p[0], p[1], .1, .1, -.05, .27);
      B.box(0, .02, .2, .17, -.05, .34);
      B.col(w3Dark(W3_ROOF, .9)); B.roof(0, .02, .22, .19, .34, .1, false); B.col(base);
    }
    if (k === 'fort' && !ruin){ B.col(w3Dark(W3_COL.concrete, .92)); B.box(0, -.02, .3, .13, -.05, .085); B.col(base); }
    if (k === 'battery' && !ruin){
      B.col(W3_IRON);
      for (const a of [52, 76, 104, 128]){ const r = a * Math.PI / 180, x = .3 * Math.cos(r), y = .3 * Math.sin(r) - .22; B.box(x, y, .07, .07, -.02, .05); B.box(x + .07 * Math.cos(r), y + .07 * Math.sin(r), .11, .022, .035, .055, r); }
      B.col(base);
    }
    if (flagCol) B.flag(0, k === 'battery' ? -.25 : 0, k === 'castle' ? .62 : .42, flagCol);
  }
  // the line works, and the step's own fortified lines and trenches: a ridge along the route
  const lines = [];
  for (let n = 0; n < items.length; n++){ const {w, s} = items[n]; if (w.pts) lines.push({pts: w.pts, kind: w.kind, side: s.holder || w.side, ruin: s.st === 'destroyed', id: n}); }
  for (const l of t.steps[i].lines || []) if (l.kind === 'fortified' || l.kind === 'trench') lines.push({pts: l.pts, kind: l.kind, side: l.side, id: -1});
  for (const l of lines) w3Line(B, g, l, mpp);
  W3.items = items; W3.story = t; W3.idx = i;
  const gl = T3.gl, V = new Float32Array(B.V);
  gl.bindBuffer(gl.ARRAY_BUFFER, W3.vbo); gl.bufferData(gl.ARRAY_BUFFER, V, gl.DYNAMIC_DRAW);
  W3.n = V.length / 15;
  T3.dirty = true; t3Kick();
}
// a line work: its route resampled to the ground's own spacing; a cross-section by kind, drawn along it
function w3Line(B, g, l, mpp){
  const step = Math.max(1, g.W / (g.nx - 1)), Q = [];
  for (let k = 0; k < l.pts.length; k++){
    const p = l.pts[k];
    if (k){ const a = l.pts[k - 1], d = Math.hypot(p[0] - a[0], p[1] - a[1]), n = Math.ceil(d / step); for (let s = 1; s < n; s++) Q.push([a[0] + (p[0] - a[0]) * s / n, a[1] + (p[1] - a[1]) * s / n]); }
    Q.push(p);
  }
  if (Q.length < 2) return;
  const P = Q.map(p => [p[0] - g.ox, -(p[1] - g.oy)]);
  // each point's turn: local +x is the left of the way along
  const ang = P.map((p, k) => {
    const a = P[Math.max(0, k - 1)], b = P[Math.min(P.length - 1, k + 1)], tx = b[0] - a[0], ty = b[1] - a[1];
    return Math.atan2(tx, -ty);
  });
  const sideK = l.side ? w3Rgb(bsSide(l.side)) : [.5, .45, .4], earth = W3_COL.earth;
  const mix = (a, b, f) => a.map((v, k) => v * (1 - f) + b[k] * f);
  let X, K, dash = 0;
  switch (l.kind){
    case 'wall': X = [[-.3, -.08], [-.3, 1], [.3, 1], [.3, -.08]]; K = W3_COL.stone; break;
    case 'wire': X = [[-.1, -.05], [-.06, .42], [.06, .42], [.1, -.05]]; K = [.27, .26, .24]; break;
    case 'boom': X = [[-.25, -.05], [-.2, .16], [.2, .16], [.25, -.05]]; K = [.32, .23, .15]; dash = 0; break;
    case 'mines': X = [[-.3, -.05], [-.22, .22], [.22, .22], [.3, -.05]]; K = [.2, .2, .22]; dash = 1; break;
    case 'fortified': X = [[-.5, -.06], [-.28, .5], [.28, .5], [.5, -.06]]; K = mix(earth, sideK, .38); break;
    default: X = [[-.5, -.06], [-.3, .42], [.3, .42], [.5, -.06]]; K = mix(earth, sideK, .3);       // a trench's parapet
  }
  if (l.ruin) K = w3Dark(K, .55);
  const W = Math.max((W3_LW[l.kind] || 8) / mpp, W3.lw || 0);
  const cx = X.reduce((s, q) => s + q[0], 0) / X.length, cz = X.reduce((s, q) => s + q[1], 0) / X.length;
  const V = B.V, put = (k, x, z, n) => V.push(P[k][0], P[k][1], x, 0, z, n[0], n[1], n[2], W, ang[k], 1, K[0], K[1], K[2], l.id);
  const fn = (a, b) => { let n = [-(b[1] - a[1]), 0, b[0] - a[0]]; const m = [(a[0] + b[0]) / 2 - cx, 0, (a[1] + b[1]) / 2 - cz]; if (n[0] * m[0] + n[2] * m[2] < 0) n = [-n[0], 0, -n[2]]; const ln = Math.hypot(...n) || 1; return [n[0] / ln, 0, n[2] / ln]; };
  const nseg = P.length - 1, every = dash ? Math.max(1, Math.round(nseg / 24)) : 0;
  for (let s = 0; s < nseg; s++){
    if (dash && Math.floor(s / every) % 2) continue;
    for (let e = 0; e < X.length - 1; e++){
      const a = X[e], b = X[e + 1], n = fn(a, b);
      put(s, a[0], a[1], n); put(s + 1, a[0], a[1], n); put(s + 1, b[0], b[1], n);
      put(s, a[0], a[1], n); put(s + 1, b[0], b[1], n); put(s, b[0], b[1], n);
    }
  }
  // the dark trench behind a parapet
  if (l.kind === 'trench' || l.kind === 'fortified'){
    const D = [.24, .2, .16], q = (k, x, z) => V.push(P[k][0], P[k][1], x, 0, z, 0, 0, 1, W, ang[k], 1, D[0], D[1], D[2], l.id);
    for (let s = 0; s < nseg; s++){ q(s, -1.05, .03); q(s + 1, -1.05, .03); q(s + 1, -.55, .03); q(s, -1.05, .03); q(s + 1, -.55, .03); q(s, -.55, .03); }
  }
}

/* ---------------- drawing ---------------- */
function w3Draw(){
  const gl = T3.gl, g = T3.cur; if (!W3.prog || !W3.n || !g || W3.story !== BS.story) return;
  gl.useProgram(W3.prog);
  gl.uniformMatrix4fv(W3.loc.uM, false, T3.M);
  gl.uniform1f(W3.loc.uE, T3.exag); gl.uniform1f(W3.loc.uK, 1 / g.mpp);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, w3HTex(g)); gl.uniform1i(W3.loc.uH, 2);
  gl.uniform4f(W3.loc.uR, g.rect[0], g.rect[1], g.W, g.Hh); gl.uniform2f(W3.loc.uO, g.ox, g.oy); gl.uniform2f(W3.loc.uG, g.nx, g.ny);
  const L = [-.55, .55, .63], ll = Math.hypot(...L); gl.uniform3f(W3.loc.uL, L[0] / ll, L[1] / ll, L[2] / ll);
  gl.uniform2f(W3.loc.uF, T3.cam.dist * .9, T3.cam.dist * 3.2); gl.uniform3f(W3.loc.uFc, .93, .92, .88);
  const sel = BU.id && BU.id.startsWith('w:') ? W3.items.findIndex(x => 'w:' + x.w.id === BU.id) : -1;
  gl.uniform1i(W3.loc.uHi, W3.hover); gl.uniform1i(W3.loc.uSel, sel);
  gl.bindVertexArray(W3.vao); gl.drawArrays(gl.TRIANGLES, 0, W3.n); gl.bindVertexArray(null);
}

/* ---------------- finding a work under the pointer, and its labels ---------------- */
// the drawn size (scene units) of a point work now, and its footprint on screen
function w3Size(w){ return (W3.fs && W3.fs.get(w.id)) || w.size || 2; }
function w3ScreenBox(it){
  const g = T3.cur, w = it.w;
  if (w.xy){
    const c = t3Scr(t3W(g, w.xy[0], w.xy[1])); if (!c) return null;
    const r = w3Size(w) / 2, e = t3Scr(t3W(g, w.xy[0] + r, w.xy[1])), n = t3Scr(t3W(g, w.xy[0], w.xy[1] - r));
    const rr = Math.max(9, e ? Math.hypot(e.x - c.x, e.y - c.y) : 0, n ? Math.hypot(n.x - c.x, n.y - c.y) : 0);
    return {x: c.x, y: c.y, r: rr, d: c.d};
  }
  return null;
}
function w3Pick(x, y){
  if (!T3.on || !W3.items.length) return -1;
  const g = T3.cur; let best = -1, bd = 1e9;
  W3.items.forEach((it, n) => {
    const w = it.w;
    if (w.xy){ const b = w3ScreenBox(it); if (!b) return; const d = Math.hypot(x - b.x, y - b.y); if (d < b.r * 1.05 && d / b.r < bd){ bd = d / b.r; best = n; } return; }
    // a line work: near any piece of its route
    let prev = null;
    for (const p of w.pts){
      const s = t3Scr(t3W(g, p[0], p[1]));
      if (s && prev){
        const vx = s.x - prev.x, vy = s.y - prev.y, l2 = vx * vx + vy * vy || 1, f = clamp(((x - prev.x) * vx + (y - prev.y) * vy) / l2, 0, 1);
        const d = Math.hypot(x - prev.x - vx * f, y - prev.y - vy * f);
        if (d < 9 && 1 + d / 9 < bd){ bd = 1 + d / 9; best = n; }
      }
      prev = s;
    }
  });
  return best;
}
// the names of the larger works, where there is room (after the units have taken theirs)
function w3Labels(layer, boxes){
  const g = T3.cur; if (!layer || !g || W3.story !== BS.story) return;
  layer.textContent = '';
  const list = [];
  W3.items.forEach((it, n) => {
    const w = it.w; if (!w.xy || !/^(fort|castle|redoubt|battery)$/.test(w.kind)) return;
    // named once it is drawn large enough on the screen
    const b = w3ScreenBox(it); if (!b || b.r < 15) return;
    const st = BS.story && BS.story.steps[BS.idx];
    if (st && (st.units || []).some(u => Math.hypot(u.xy[0] - w.xy[0], u.xy[1] - w.xy[1]) < Math.max(1.5, w3Size(w) * .6))) return;
    list.push({it, n, b});
  });
  list.sort((a, b) => a.b.d - b.b.d);
  const R = visibleViewRect();
  for (const {it, n, b} of list){
    const w = it.w, y = b.y + b.r * .55 + 12, tw = Math.min(150, w.name_el.length * 6.2 + 8);
    const box = {x0: b.x - tw / 2, x1: b.x + tw / 2, y0: y - 10, y1: y + 4};
    if (box.x0 < R.x || box.x1 > R.x + R.w || box.y0 < R.y || box.y1 > R.y + R.h) continue;
    if (boxes.some(q => box.x0 < q.x1 && box.x1 > q.x0 && box.y0 < q.y1 && box.y1 > q.y0)) continue;
    boxes.push(box);
    const e = svgEl('g', {class: `t3-w s-${it.s.st}${t3Hidden(t3W(g, w.xy[0], w.xy[1])) ? ' hid' : ''}`, transform: `translate(${b.x.toFixed(1)},${y.toFixed(1)})`}, layer);
    e.dataset.t3w = n;
    svgEl('text', {class: 't3-wl', 'text-anchor': 'middle'}, e).textContent = w.name_el;
  }
}
// a work's card: anchored to its place on screen
function w3Open(n){
  const it = W3.items[n]; if (!it) return;
  const id = 'w:' + it.w.id;
  if (BU.id === id){ buClose(); return; }
  BU.anchor = () => { const k = W3.items.findIndex(x => 'w:' + x.w.id === BU.id); if (k < 0) return null; const b = w3ScreenBox(W3.items[k]) || w3LineBox(W3.items[k]); return b ? {x0: b.x - b.r, x1: b.x + b.r, y0: b.y - b.r, y1: b.y + b.r} : null; };
  buOpen(id);
  T3.dirty = true; t3Kick();
}
// a line work's middle on screen
function w3LineBox(it){
  const w = it.w, g = T3.cur; if (!w.pts) return null;
  const p = w.pts[Math.floor(w.pts.length / 2)], s = t3Scr(t3W(g, p[0], p[1]));
  return s ? {x: s.x, y: s.y, r: 12, d: s.d} : null;
}

/* ---------------- the card (bsunit.js shows it) ---------------- */
function w3Find(t, wid){ return (t.works || []).find(w => w.id === wid); }
function w3HTML(t, i, wid){
  const w = w3Find(t, wid); if (!w) return '';
  const s = w3State(w, i); if (!s) return '';
  const kind = W3_KIND[w.kind] || '', mat = W3_MAT[w.material];
  const sub = [mat && w.xy ? `${kind} ${mat}` : kind, w.side ? `κατασκευή: ${buSideName(t, w.side)}` : ''].filter(Boolean).join(' · ');
  const chips = [], now = s.last && s.last.i === i;
  if (s.holder && s.st !== 'destroyed' && s.st !== 'abandoned') chips.push(`<span class="uc-st st-holding" style="--c:${armyCol(s.holder) || '#666'}">Στα χέρια: ${esc(buSideName(t, s.holder))}</span>`);
  if (now) chips.push(`<span class="uc-new">${esc(W3_STATE[s.last.state])}${s.last.by && s.last.state !== 'damaged' ? ' · ' + esc(buSideName(t, s.last.by)) : ''} σε αυτό το βήμα</span>`);
  else if (s.st !== 'held') chips.push(`<span class="uc-st st-${s.st === 'destroyed' ? 'routed' : 'withdrawing'}">${esc(W3_STATE[s.st] || '')}</span>`);
  if ((w.from || 0) === i && i > 0) chips.push('<span class="uc-new">Νέο έργο σε αυτό το βήμα</span>');
  const row = (k, v) => v ? `<dt>${k}</dt><dd>${esc(v)}</dd>` : '';
  const dl = row('Κατασκευή', w.built_el) + row('Οπλισμός', w.guns_el) + row('Φρουρά', w.garrison_el);
  const fate = (w.fate || []).map(f => `<li><button class="wf-s${f.i === i ? ' on' : ''}" data-uc="go" data-i="${f.i}">Βήμα ${f.i + 1}</button><b>${esc(W3_STATE[f.state] || '')}${f.by && f.state !== 'built' ? ' · ' + esc(buSideName(t, f.by)) : ''}</b>${f.note_el ? `<span>${esc(f.note_el)}</span>` : ''}</li>`).join('');
  return `<header class="uc-h"><svg class="uc-sym uc-wk" viewBox="-21 -19 42 34" aria-hidden="true">${w3Glyph(w)}</svg>
      <div class="uc-tt"><b>${esc(w.name_el)}</b><span>${esc(sub)}</span></div>
      <button class="uc-x" data-uc="x" title="Κλείσιμο" aria-label="Κλείσιμο"><svg viewBox="0 0 20 20"><path d="m5 5 10 10M15 5 5 15"/></svg></button></header>
    <div class="uc-body" style="--c:${armyCol(s.holder || w.side) || '#666'}">
      ${chips.length ? `<div class="uc-chips">${chips.join('')}</div>` : ''}
      ${dl ? `<dl class="uc-dl">${dl}</dl>` : ''}
      ${w.desc_el ? `<section class="uc-sec"><h4>Στη μάχη</h4><p class="uc-role">${esc(w.desc_el)}</p></section>` : ''}
      ${fate ? `<section class="uc-sec"><h4>Η τύχη του</h4><ol class="wf">${fate}</ol></section>` : ''}
      ${w.approx ? '<p class="uc-note">Η θέση και το σχήμα είναι κατά προσέγγιση.</p>' : ''}
    </div>`;
}
// a small plan of the work for the card's head
function w3Glyph(w){
  if (w.pts) return '<path class="wg-l" d="M-15 6 L-8 -2 L0 4 L8 -4 L15 3"/>';
  if (/^(blockhouse|tower|barracks)$/.test(w.kind)) return '<path class="wg" d="M-8 8V-2L0-9 8-2V8Z"/>';
  const {P, closed} = w3Plan(w.shape, w.id);
  return `<path class="wg" d="M${P.map(p => `${(p[0] * 30).toFixed(1)} ${(-p[1] * 30).toFixed(1)}`).join(' L')}${closed ? 'Z' : ''}"/>`;
}
