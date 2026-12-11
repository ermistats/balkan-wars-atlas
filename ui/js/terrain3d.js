/* terrain3d.js (3.27): a battle story over the ground in 3D. The story card's «3Δ» button lays the battlefield on
   its real relief: an elevation grid (history/terrain/<story>.png, tools/terrain_build.py: open Terrain Tiles, laid
   out on the map's own pixels through the story's own fit) as a WebGL mesh, draped with the map's plain squares, with
   each step's ground, fronts and moves painted onto it. The units, towns and places stand on the ground as the 2D
   symbols do (an SVG layer over the canvas, each symbol on a short stem from its point on the ground, fainter where a
   ridge hides it), glide from step to step, and open their card when clicked (bsunit.js). The camera orbits: drag to
   move, right-drag (or two fingers) to turn and tilt, wheel or pinch to zoom; buttons do the same. */
'use strict';

const T3 = {on: false, gl: null, wrap: null, cv: null, svg: null, ui: null, idx: null, cache: new Map(), cur: null, story: null,
  cam: {x: 0, y: 0, dist: 1000, yaw: 0, pitch: .72}, exag: 2, dirty: true, raf: 0, fly: null, units: new Map(), ovAnim: 0,
  P: null, V: null, M: null, vw: 1, vh: 1};
const T3_FOV = 36 * Math.PI / 180;

/* ---------------- small matrix helpers (column-major, as GL wants) ---------------- */
const m4 = {
  mul(a, b){ const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++){ let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; },
  persp(f, asp, n, fa){ const t = 1 / Math.tan(f / 2), o = new Float32Array(16); o[0] = t / asp; o[5] = t; o[10] = (fa + n) / (n - fa); o[11] = -1; o[14] = 2 * fa * n / (n - fa); return o; },
  look(e, c, u){
    let zx = e[0] - c[0], zy = e[1] - c[1], zz = e[2] - c[2], l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
    let xx = u[1] * zz - u[2] * zy, xy = u[2] * zx - u[0] * zz, xz = u[0] * zy - u[1] * zx; l = Math.hypot(xx, xy, xz); xx /= l; xy /= l; xz /= l;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    return new Float32Array([xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0, -(xx * e[0] + xy * e[1] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]), -(zx * e[0] + zy * e[1] + zz * e[2]), 1]);
  },
  xf(m, x, y, z){ return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14], m[3] * x + m[7] * y + m[11] * z + m[15]]; }
};

/* ---------------- the card's button ---------------- */
function t3Btn(){
  return `<button class="tc-3d${T3.on ? ' on' : ''}" data-tact="t3" title="${T3.on ? 'Πίσω στον επίπεδο χάρτη' : 'Το πεδίο της μάχης σε τρεις διαστάσεις, με το πραγματικό ανάγλυφο'}" aria-pressed="${T3.on}">3Δ</button>`;
}
// a short message over the map (the 3D view could not open)
function t3Toast(msg){
  const d = document.createElement('div'); d.className = 't3-toast'; d.setAttribute('role', 'status'); d.textContent = msg;
  view.appendChild(d); setTimeout(() => d.remove(), 4200);
}
async function t3Toggle(){ if (T3.on) t3Off(); else await t3On(); }

/* ---------------- data ---------------- */
async function t3Index(){
  if (!T3.idx) T3.idx = await getJ('history/terrain/index.json', {});
  return T3.idx;
}
async function t3Ground(id){
  const sid = id.replace(/^bs_/, '');
  if (T3.cache.has(sid)) return T3.cache.get(sid);
  const idx = await t3Index(), m = idx[sid]; if (!m) return null;
  const blob = await fetch(`history/terrain/${sid}.png`, {cache: 'no-cache'}).then(r => r.ok ? r.blob() : Promise.reject(new Error(r.status)));
  const bmp = await createImageBitmap(blob, {colorSpaceConversion: 'none', premultiplyAlpha: 'none'});
  const c = document.createElement('canvas'); c.width = m.nx; c.height = m.ny;
  const cx = c.getContext('2d', {willReadFrequently: true}); cx.drawImage(bmp, 0, 0);
  const px = cx.getImageData(0, 0, m.nx, m.ny).data, H = new Float32Array(m.nx * m.ny);
  for (let i = 0; i < H.length; i++) H[i] = (px[i * 4] * 256 + px[i * 4 + 1]) / 4 - 500;
  const g = {sid, ...m, H, W: m.rect[2] - m.rect[0], Hh: m.rect[3] - m.rect[1], ox: (m.rect[0] + m.rect[2]) / 2, oy: (m.rect[1] + m.rect[3]) / 2};
  T3.cache.set(sid, g);
  return g;
}
// the ground's height under a map point, in metres
function t3H(g, x, y){
  const fx = clamp((x - g.rect[0]) / g.W * (g.nx - 1), 0, g.nx - 1.001), fy = clamp((y - g.rect[1]) / g.Hh * (g.ny - 1), 0, g.ny - 1.001);
  const i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j, H = g.H, n = g.nx;
  return H[j * n + i] * (1 - tx) * (1 - ty) + H[j * n + i + 1] * tx * (1 - ty) + H[(j + 1) * n + i] * (1 - tx) * ty + H[(j + 1) * n + i + 1] * tx * ty;
}
// a map point to the scene (x east, y north, z up; map px, heights exaggerated)
const t3W = (g, x, y, h) => [x - g.ox, -(y - g.oy), (h == null ? t3H(g, x, y) : h) / g.mpp * T3.exag];

/* ---------------- GL ---------------- */
const T3_VS = `#version 300 es
in vec3 aP; in vec2 aG; in vec2 aU;
uniform mat4 uM; uniform float uE;
out vec2 vU; out vec3 vN; out float vD;
void main(){ gl_Position = uM * vec4(aP.xy, aP.z * uE, 1.0); vU = aU; vN = normalize(vec3(-aG.x * uE, -aG.y * uE, 1.0)); vD = gl_Position.w; }`;
const T3_FS = `#version 300 es
precision highp float;
in vec2 vU; in vec3 vN; in float vD;
uniform sampler2D uB; uniform sampler2D uO; uniform vec3 uL; uniform vec2 uF; uniform vec3 uFc; uniform int uWall;
uniform sampler2D uDB; uniform sampler2D uDO; uniform vec4 uDR; uniform float uDon;
out vec4 o;
void main(){
  vec3 n = normalize(vN);
  float lam = clamp(dot(n, uL), 0.0, 1.0);
  vec3 c;
  if (uWall == 1){ c = vec3(0.47, 0.40, 0.31) * (0.72 + 0.28 * abs(n.x)); }
  else {
    vec3 b = texture(uB, vU).rgb; vec4 ov = texture(uO, vU);
    // the sharp drawing of the part in view, faded in from its edges
    vec2 d = (vU - uDR.xy) / (uDR.zw - uDR.xy);
    float e = min(min(d.x, 1.0 - d.x), min(d.y, 1.0 - d.y)), w = uDon * smoothstep(0.0, 0.035, e);
    vec2 dc = clamp(d, 0.0, 1.0);
    b = mix(b, texture(uDB, dc).rgb, w); ov = mix(ov, texture(uDO, dc), w);
    c = mix(b, ov.rgb, ov.a) * (0.60 + 0.52 * lam);
  }
  float f = smoothstep(uF.x, uF.y, vD);
  o = vec4(mix(c, uFc, f * 0.55), 1.0);
}`;
function t3GL(){
  if (T3.gl) return T3.gl;
  const gl = T3.cv.getContext('webgl2', {antialias: true, alpha: true, premultipliedAlpha: true});
  if (!gl) return null;
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
  const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, T3_VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, T3_FS)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  T3.prog = p; T3.loc = {};
  for (const n of ['aP', 'aG', 'aU']) T3.loc[n] = gl.getAttribLocation(p, n);
  for (const n of ['uM', 'uE', 'uB', 'uO', 'uL', 'uF', 'uFc', 'uWall', 'uDB', 'uDO', 'uDR', 'uDon']) T3.loc[n] = gl.getUniformLocation(p, n);
  T3.aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  T3.gl = gl;
  return gl;
}
// the mesh: the grid of heights (positions in map px about the region's middle, the slope for the light), and walls
// down to a base all round, so the ground reads as a block (a model of the battlefield)
function t3Mesh(g){
  const gl = T3.gl, nx = g.nx, ny = g.ny, sx = g.W / (nx - 1), sy = g.Hh / (ny - 1), k = 1 / g.mpp;
  const N = nx * ny, P = new Float32Array(N * 3), D = new Float32Array(N * 2), U = new Float32Array(N * 2), H = g.H;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++){
    const o = j * nx + i;
    P[o * 3] = g.rect[0] + i * sx - g.ox; P[o * 3 + 1] = -(g.rect[1] + j * sy - g.oy); P[o * 3 + 2] = H[o] * k;
    const hl = H[j * nx + Math.max(0, i - 1)], hr = H[j * nx + Math.min(nx - 1, i + 1)], hu = H[Math.max(0, j - 1) * nx + i], hd = H[Math.min(ny - 1, j + 1) * nx + i];
    D[o * 2] = (hr - hl) * k / (sx * ((i > 0) + (i < nx - 1))); D[o * 2 + 1] = (hu - hd) * k / (sy * ((j > 0) + (j < ny - 1)));
    U[o * 2] = i / (nx - 1); U[o * 2 + 1] = j / (ny - 1);
  }
  const I = new Uint32Array((nx - 1) * (ny - 1) * 6); let q = 0;
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++){ const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1; I[q++] = a; I[q++] = c; I[q++] = b; I[q++] = b; I[q++] = c; I[q++] = d; }
  // the walls: each edge's points, and the same at the base (a little below the lowest ground)
  const base = (g.min - Math.max(60, (g.max - g.min) * .12)) * k, edge = [];
  for (let i = 0; i < nx; i++) edge.push(i);                                    // north
  for (let j = 1; j < ny; j++) edge.push(j * nx + nx - 1);                      // east
  for (let i = nx - 2; i >= 0; i--) edge.push((ny - 1) * nx + i);               // south
  for (let j = ny - 2; j >= 0; j--) edge.push(j * nx);                          // west
  const WP = new Float32Array(edge.length * 2 * 3), WD = new Float32Array(edge.length * 2 * 2), WU = new Float32Array(edge.length * 2 * 2), WI = [];
  edge.forEach((o, n) => {
    for (let s = 0; s < 2; s++){ const v = n * 2 + s; WP[v * 3] = P[o * 3]; WP[v * 3 + 1] = P[o * 3 + 1]; WP[v * 3 + 2] = s ? base / 1 : P[o * 3 + 2]; }
    // a wall's slope stands in for its facing: east/west walls lit by x, north/south less
    const side = n < nx ? [0, 1e3] : n < nx + ny - 1 ? [-1e3, 0] : n < 2 * nx + ny - 2 ? [0, -1e3] : [1e3, 0];
    WD.set(side, n * 4); WD.set(side, n * 4 + 2);
    if (n){ const a = (n - 1) * 2, b = n * 2; WI.push(a, a + 1, b, b, a + 1, b + 1); }
  });
  const buf = (d, t = gl.ARRAY_BUFFER) => { const b = gl.createBuffer(); gl.bindBuffer(t, b); gl.bufferData(t, d, gl.STATIC_DRAW); return b; };
  const vao = (p, d, u, idx) => {
    const v = gl.createVertexArray(); gl.bindVertexArray(v);
    const at = (loc, b, n) => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 0, 0); };
    at(T3.loc.aP, buf(p), 3); at(T3.loc.aG, buf(d), 2); at(T3.loc.aU, buf(u), 2);
    buf(idx, gl.ELEMENT_ARRAY_BUFFER); gl.bindVertexArray(null); return v;
  };
  if (g.gl) for (const v of [g.gl.vT, g.gl.vW]) gl.deleteVertexArray(v);
  g.gl = {vT: vao(P, D, U, I), nT: I.length, vW: vao(WP, WD, WU, new Uint32Array(WI)), nW: WI.length, base: base};
}

/* ---------------- the drape: the map's plain squares, then the step's ground, fronts and moves ---------------- */
function t3TexSize(g){
  const max = Math.min(4096, T3.gl.getParameter(T3.gl.MAX_TEXTURE_SIZE));
  const tw = g.W >= g.Hh ? max : Math.round(max * g.W / g.Hh), th = g.W >= g.Hh ? Math.round(max * g.Hh / g.W) : max;
  return [tw, th];
}
async function t3Base(g){
  if (g.baseTex) return g.baseTex;
  const gl = T3.gl, [tw, th] = t3TexSize(g), sc = tw / g.W;
  const c = document.createElement('canvas'); c.width = tw; c.height = th;
  const cx = c.getContext('2d'); cx.fillStyle = '#efe7d2'; cx.fillRect(0, 0, tw, th);
  // the level whose squares come nearest the texture's own resolution (a square: 256·2^L map px in 512 image px)
  const fk = typeof FOCUS !== 'undefined' && BKP && BKP.focus[FOCUS] ? FOCUS : 'main';
  const deep = BKPD && BKD_USE[fk] && g.rect[0] >= BKD_USE[fk][0] && g.rect[1] >= BKD_USE[fk][1] && g.rect[2] <= BKD_USE[fk][2] && g.rect[3] <= BKD_USE[fk][3];
  let L = Math.round(1 - Math.log2(sc)); L = clamp(L, deep ? 0 : 1, 5);
  const span = 256 * 2 ** L, dir = L <= 0 ? `tiles_dig_plain_deep/${L}` : `tiles_dig_plain/${fk}/${L}`, ext = (L <= 0 ? BKPD : BKP) && ((L <= 0 ? BKPD : BKP).ext || 'webp');
  const i0 = Math.floor(g.rect[0] / span), i1 = Math.floor(g.rect[2] / span), j0 = Math.floor(g.rect[1] / span), j1 = Math.floor(g.rect[3] / span);
  const jobs = [];
  // one more try for a square the server dropped
  const get = u => fetch(u).catch(() => new Promise(r => setTimeout(r, 400)).then(() => fetch(u)));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) jobs.push(get(`${dir}/${i}_${j}.${ext || 'webp'}`).then(r => r.ok ? r.blob() : null).then(b => b && createImageBitmap(b)).then(bmp => {
    if (!bmp) return;
    const X = (i * span - g.rect[0]) * sc, Y = (j * span - g.rect[1]) * sc;
    cx.drawImage(bmp, X, Y, span * sc + .5, span * sc + .5); if (bmp.close) bmp.close();
  }).catch(() => {}));
  await Promise.all(jobs);
  g.baseTex = t3Tex(c, true);
  return g.baseTex;
}
function t3Tex(c, mip){
  const gl = T3.gl, t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  if (mip){ gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); }
  else gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  if (T3.aniso) gl.texParameterf(gl.TEXTURE_2D, T3.aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(T3.aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  return t;
}
/* ---------------- the sharp drawing of the part in view (3.29) ----------------
   The whole field's drape is one texture (at most 4096 px a side: 1.7–7 px per map px), soft from close by. Once the
   camera rests, the part it sees is drawn again at the sharpness the view wants (up to 12 px per map px): the map's
   deepest plain squares, then its rivers, lakes and coast over them as the map's own lines (at the squares' own widths,
   so the two agree and only the edges sharpen), and the step's fronts and moves. The shader fades it in over the
   whole-field drape; while the camera moves the last one stays (it is tied to the ground, not to the view). */
const T3_SQ = new Map();                       // decoded squares (promises), the most recently used last
function t3Square(u){
  if (T3_SQ.has(u)){ const p = T3_SQ.get(u); T3_SQ.delete(u); T3_SQ.set(u, p); return p; }
  const get = () => fetch(u).then(r => r.ok ? r.blob() : null);
  const p = get().catch(() => new Promise(r => setTimeout(r, 400)).then(get)).then(b => b && createImageBitmap(b)).catch(() => null);
  T3_SQ.set(u, p);
  p.then(b => { if (!b) T3_SQ.delete(u); });
  while (T3_SQ.size > 220){ const [k] = T3_SQ.keys(); T3_SQ.delete(k); }
  return p;
}
// the map's rivers, lakes and coast as it draws them (map px), read once from its own layers
function t3Lines(){
  if (T3.lines) return T3.lines;
  const out = [], add = (sel, kind) => {
    for (const p of ov.querySelectorAll(sel)){
      const d = p.getAttribute('d'), n = d && d.match(/-?\d+(?:\.\d+)?/g); if (!n) continue;
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (let k = 0; k + 1 < n.length; k += 2){ const x = +n[k], y = +n[k + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      out.push({kind, d, b: [x0, y0, x1, y1], p: null});
    }
  };
  add('.t-lakes.grp-main path', 'lake'); add('.t-coastline.grp-main.raw path', 'coast');
  add('.t-minor_rivers.grp-main.raw path', 'minor'); add('.t-rivers.grp-main.raw path', 'river');
  return (T3.lines = out);
}
// as the plain squares draw them (the map at its deepest zoom, the groups' opacity laid on the paper): css px wide at
// the square's own scale, so map px = css · 2^L
const T3_LS = {lake: {w: 4, s: '#4f7f95', f: '#b5ced2'}, coast: {w: 4.4, s: '#3e6a82'}, minor: {w: 4.8, s: '#628fb1'}, river: {w: 6, s: '#5082aa'}};
// where the camera's rays through the free part of the view meet the ground (at the target's height): the map
// rectangle it sees, and the point at the bottom middle (the nearest ground)
function t3VisRect(g){
  const V = T3.V, P = T3.P, e = T3.eye, c = T3.cam; if (!V) return null;
  const R = visibleViewRect(), zt = t3H(g, c.x, c.y) / g.mpp * T3.exag, far = c.dist * 4;
  const hit = (sx, sy) => {
    const u = (sx / T3.vw * 2 - 1 + P[8]) / P[0], v = (1 - sy / T3.vh * 2 + P[9]) / P[5];
    const dx = V[0] * u + V[1] * v - V[2], dy = V[4] * u + V[5] * v - V[6], dz = V[8] * u + V[9] * v - V[10], l = Math.hypot(dx, dy, dz);
    let t = dz < -1e-6 ? (zt - e[2]) / dz : far / l; if (t * l > far) t = far / l;
    return [e[0] + dx * t + g.ox, -(e[1] + dy * t) + g.oy];
  };
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (let a = 0; a <= 6; a++) for (let b = 0; b <= 4; b++){
    const [x, y] = hit(R.x + R.w * a / 6, R.y + R.h * b / 4);
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const m = Math.max(x1 - x0, y1 - y0) * .04;
  return {r: [x0 - m, y0 - m, x1 + m, y1 + m], near: hit(R.x + R.w / 2, R.y + R.h * .92)};
}
// the paper's own colour in a drawn part (the median of its paper-like pixels), to paper over a line with
function t3PaperOf(c){
  const k = document.createElement('canvas'); k.width = k.height = 48;
  const x = k.getContext('2d', {willReadFrequently: true}); x.drawImage(c, 0, 0, 48, 48);
  const d = x.getImageData(0, 0, 48, 48).data, R = [], G = [], B = [];
  for (let i = 0; i < d.length; i += 4) if (d[i] > 175 && d[i + 1] > 165 && d[i + 2] > 135 && d[i] - d[i + 2] < 60 && d[i] >= d[i + 2]){ R.push(d[i]); G.push(d[i + 1]); B.push(d[i + 2]); }
  if (R.length < 40) return null;
  const med = a => a.sort((p, q) => p - q)[a.length >> 1];
  return `rgb(${med(R)},${med(G)},${med(B)})`;
}
function t3DetFree(g){
  const d = g && g.det; if (!d) return;
  if (d.baseTex) T3.gl.deleteTexture(d.baseTex); if (d.ovTex) T3.gl.deleteTexture(d.ovTex);
  g.det = null;
}
async function t3Detail(){
  const g = T3.cur, gl = T3.gl; if (!T3.on || !g || !gl || !T3.V || !g.baseTex) return;
  const dpr = Math.min(devicePixelRatio || 1, 2), base = t3TexSize(g)[0] / g.W;
  // the view's own sharpness near the middle: screen px per map px, a little more for the nearer ground
  const want = Math.min(16, T3.vh / 2 * T3.P[5] / T3.cam.dist * 1.3 * dpr);
  if (want < base * 1.3){ if (g.det){ t3DetFree(g); T3.dirty = true; t3Kick(); } return; }
  const vis = t3VisRect(g); if (!vis) return;
  const r = vis.r, small = matchMedia('(pointer: coarse)').matches, MAX = Math.min(small ? 2048 : 4096, gl.getParameter(gl.MAX_TEXTURE_SIZE)), lim = MAX / want;
  // more ground in view than that sharpness can cover: the part between the target and the nearest ground
  const cxm = (T3.cam.x + vis.near[0]) / 2, cym = (T3.cam.y + vis.near[1]) / 2;
  if (r[2] - r[0] > lim){ const m = clamp(cxm, r[0] + lim / 2, r[2] - lim / 2); r[0] = m - lim / 2; r[2] = m + lim / 2; }
  if (r[3] - r[1] > lim){ const m = clamp(cym, r[1] + lim / 2, r[3] - lim / 2); r[1] = m - lim / 2; r[3] = m + lim / 2; }
  r[0] = Math.floor(Math.max(r[0], g.rect[0])); r[1] = Math.floor(Math.max(r[1], g.rect[1]));
  r[2] = Math.ceil(Math.min(r[2], g.rect[2])); r[3] = Math.ceil(Math.min(r[3], g.rect[3]));
  const rw = r[2] - r[0], rh = r[3] - r[1]; if (rw < 4 || rh < 4) return;
  const sc = Math.min(want, MAX / rw, MAX / rh);
  if (sc < base * 1.3){ if (g.det){ t3DetFree(g); T3.dirty = true; t3Kick(); } return; }
  const o = g.det;
  if (o && o.rect[0] <= r[0] && o.rect[1] <= r[1] && o.rect[2] >= r[2] && o.rect[3] >= r[3] && o.sc >= sc * .75) return;
  const gen = T3.detGen = (T3.detGen || 0) + 1;
  // the squares: the deepest level whose sharpness reaches this one
  const fk = typeof FOCUS !== 'undefined' && BKP && BKP.focus[FOCUS] ? FOCUS : 'main';
  const deep = BKPD && BKD_USE[fk] && r[0] >= BKD_USE[fk][0] && r[1] >= BKD_USE[fk][1] && r[2] <= BKD_USE[fk][2] && r[3] <= BKD_USE[fk][3];
  const L = clamp(Math.round(1 - Math.log2(sc)), deep ? -1 : 1, 5), span = 256 * 2 ** L;
  const dir = L <= 0 ? `tiles_dig_plain_deep/${L}` : `tiles_dig_plain/${fk}/${L}`, ext = ((L <= 0 ? BKPD : BKP) || {}).ext || 'webp';
  const W = Math.ceil(rw * sc), H = Math.ceil(rh * sc), c = document.createElement('canvas'); c.width = W; c.height = H;
  const cx = c.getContext('2d'); cx.fillStyle = '#efe7d2'; cx.fillRect(0, 0, W, H); cx.imageSmoothingQuality = 'high';
  const jobs = [];
  for (let j = Math.floor(r[1] / span); j <= Math.floor(r[3] / span); j++) for (let i = Math.floor(r[0] / span); i <= Math.floor(r[2] / span); i++)
    jobs.push(t3Square(`${dir}/${i}_${j}.${ext}`).then(b => ({b, i, j})));
  const sq = await Promise.all(jobs);
  if (gen !== T3.detGen || T3.cur !== g || !T3.on) return;
  for (const {b, i, j} of sq) if (b) try { cx.drawImage(b, (i * span - r[0]) * sc, (j * span - r[1]) * sc, span * sc + .6, span * sc + .6); } catch (_){}
  // the lines, sharp, over the squares' own (only where the squares are the map's deepest: their widths are known).
  // The rivers grow no wider than the map draws them on the screen: the squares' broader river is papered over first.
  if (L <= 0){
    const ppm = sc / dpr, paper = t3PaperOf(c);
    cx.save(); cx.setTransform(sc, 0, 0, sc, -r[0] * sc, -r[1] * sc); cx.lineCap = 'round'; cx.lineJoin = 'round';
    const lines = t3Lines().filter(l => { const b = l.b, w = T3_LS[l.kind].w * 2 ** L; return !(b[2] < r[0] - w || b[0] > r[2] + w || b[3] < r[1] - w || b[1] > r[3] + w); });
    const path = l => l.p || (l.p = new Path2D(l.d));
    const thin = l => { const w = T3_LS[l.kind].w * 2 ** L; return T3_LS[l.kind].f || l.kind === 'coast' ? w : clamp(T3_LS[l.kind].w / ppm, w * .2, w); };
    if (paper) for (const l of lines){
      const w = T3_LS[l.kind].w * 2 ** L; if (thin(l) >= w) continue;
      cx.strokeStyle = paper; cx.lineWidth = w + 1.3; cx.stroke(path(l));
    }
    for (const kind of ['lake', 'coast', 'minor', 'river']) for (const l of lines) if (l.kind === kind){
      const st = T3_LS[kind];
      if (st.f){ cx.fillStyle = st.f; cx.fill(path(l)); }
      cx.strokeStyle = st.s; cx.lineWidth = thin(l); cx.stroke(path(l));
    }
    cx.restore();
  }
  // the step's drawing for the same part (at most 2048 px a side, 1536 on touch screens: it is redrawn as moves draw on)
  const om = small || (typeof TOUCH !== 'undefined' && TOUCH.on) ? 1536 : 2048, osc = Math.min(sc, om / rw, om / rh);
  const ovc = document.createElement('canvas'); ovc.width = Math.ceil(rw * osc); ovc.height = Math.ceil(rh * osc);
  const a = T3.ovArgs && T3.ovArgs[0] === BS.story && T3.ovArgs[1] === BS.idx ? T3.ovArgs : [BS.story, BS.idx, 1];
  if (a[0]) t3OvPaint(ovc, r, osc, a[0], a[1], a[2]);
  t3DetFree(g);
  g.det = {rect: r, sc, osc, ovc, baseTex: t3Tex(c, true), ovTex: t3Tex(ovc, false)};
  T3.dirty = true; t3Kick();
}
// the step's own drawing on the ground, in the same colours and forms as the flat map (the moves drawn on over a second)
function t3Overlay(t, i, prog = 1){
  const g = T3.cur, gl = T3.gl; if (!g || !gl) return;
  const [tw0, th0] = t3TexSize(g), tw = Math.round(tw0 / 2), th = Math.round(th0 / 2);
  if (!T3.ovc){ T3.ovc = document.createElement('canvas'); }
  const c = T3.ovc; if (c.width !== tw || c.height !== th){ c.width = tw; c.height = th; }
  t3OvPaint(c, g.rect, tw / g.W, t, i, prog);
  if (!g.ovTex){ g.ovTex = t3Tex(c, false); }
  else { gl.bindTexture(gl.TEXTURE_2D, g.ovTex); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); }
  const d = g.det;
  if (d && d.ovc){
    t3OvPaint(d.ovc, d.rect, d.osc, t, i, prog);
    gl.bindTexture(gl.TEXTURE_2D, d.ovTex); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, d.ovc);
  }
  T3.ovArgs = [t, i, prog];
  T3.dirty = true; t3Kick();
}
// the step's drawing into a canvas that covers the map rectangle r at sc canvas px per map px
function t3OvPaint(c, r, sc, t, i, prog){
  const s = t.steps[i], cx = c.getContext('2d');
  cx.setTransform(1, 0, 0, 1, 0, 0); cx.clearRect(0, 0, c.width, c.height);
  cx.save(); cx.setTransform(sc, 0, 0, sc, -r[0] * sc, -r[1] * sc);
  // sizes: as the flat map draws them at the step's own scale
  const ts = typeof bsScaleFor === 'function' ? bsScaleFor(s) : 1, px = v => v / ts;
  const z = s._z; if (z && z.img && z.img.complete) cx.drawImage(z.img, z.x, z.y, z.w, z.h);
  else if (z && z.url){ const im = new Image(); im.onload = () => { z.img = im; if (T3.on && BS.story === t && BS.idx === i) t3Overlay(t, i, prog); }; im.src = z.url; }
  cx.lineCap = 'round'; cx.lineJoin = 'round';
  for (const l of s.lines || []){
    const p = new Path2D(bsCurve(l.pts)), col = bsSide(l.side);
    cx.setLineDash([]); cx.strokeStyle = 'rgba(251,246,234,.8)'; cx.lineWidth = px(l.kind === 'fortified' ? 10 : 7); cx.stroke(p);
    cx.strokeStyle = col; cx.lineWidth = px(l.kind === 'fortified' ? 6 : l.kind === 'trench' ? 2.2 : 3);
    cx.setLineDash(l.kind === 'fortified' ? [px(2.5), px(4)] : l.kind === 'siege' ? [px(10), px(5)] : l.kind === 'trench' ? [px(5), px(3)] : []);
    cx.stroke(p);
  }
  cx.setLineDash([]);
  // the open unit's trail: its place in each step so far (bsunit.js draws the same on the flat map)
  if (BU.id && !BU.id.startsWith('w:')){
    const tr = [];
    for (let k = 0; k <= i; k++){ const u = (t.steps[k].units || []).find(q => q.id === BU.id); if (u){ const p = tr[tr.length - 1]; if (!p || Math.hypot(p[0] - u.xy[0], p[1] - u.xy[1]) > .5) tr.push(u.xy); } }
    const u = s.units.find(q => q.id === BU.id);
    if (tr.length > 1 && u){
      cx.strokeStyle = bsSide(u.side); cx.lineWidth = px(2.6); cx.setLineDash([px(6), px(4)]);
      cx.beginPath(); tr.forEach((p, n) => n ? cx.lineTo(p[0], p[1]) : cx.moveTo(p[0], p[1])); cx.stroke(); cx.setLineDash([]);
      for (const p of tr.slice(0, -1)){ cx.beginPath(); cx.arc(p[0], p[1], px(3.4), 0, 2 * Math.PI); cx.fillStyle = '#fbf6ea'; cx.fill(); cx.lineWidth = px(1.8); cx.stroke(); }
    }
  }
  (s.moves || []).forEach((m, k) => {
    const d = (.25 + k * .18) / 1.5, f = clamp((prog * 1.6 - d) / .7, 0, 1); if (f <= 0) return;
    const col = bsSide(m.side), att = m.kind === 'attack', dash = m.kind === 'withdrawal' || m.kind === 'feint';
    const uid = BU.id && !BU.id.startsWith('w:') ? BU.id : null, sel = uid && m.unit === uid, dim = uid && !sel;
    cx.globalAlpha = dim ? .35 : 1;
    // the path cut to the share drawn so far
    const pts = m.pts; let len = 0; for (let q = 1; q < pts.length; q++) len += Math.hypot(pts[q][0] - pts[q - 1][0], pts[q][1] - pts[q - 1][1]);
    const p = new Path2D(bsCurve(pts));
    cx.setLineDash(dash ? [px(9), px(6)] : [len * 1.3 * f, len * 4]);
    cx.strokeStyle = 'rgba(251,246,234,.85)'; cx.lineWidth = px(att ? 11 : 9); cx.stroke(p);
    cx.strokeStyle = col; cx.lineWidth = px(att ? 6.5 : 4.5); cx.stroke(p);
    cx.setLineDash([]);
    if (f >= 1){
      const e = pts[pts.length - 1], a = bsEndAngle(pts) * Math.PI / 180, k2 = px(att ? 1.25 : 1);
      cx.save(); cx.translate(e[0], e[1]); cx.rotate(a); cx.scale(k2, k2);
      cx.beginPath(); cx.moveTo(4, 0); cx.lineTo(-11, -8.5); cx.lineTo(-7, 0); cx.lineTo(-11, 8.5); cx.closePath();
      cx.fillStyle = col; cx.fill(); cx.lineWidth = 1.6; cx.strokeStyle = '#fbf6ea'; cx.stroke(); cx.restore();
    }
  });
  cx.globalAlpha = 1;
  cx.restore();
}
function t3OverlayAnim(t, i){
  cancelAnimationFrame(T3.ovAnim);
  const t0 = performance.now(), dur = 1500;
  const go = now => { const p = Math.min(1, (now - t0) / dur); t3Overlay(t, i, p); if (p < 1 && T3.on) T3.ovAnim = requestAnimationFrame(go); };
  T3.ovAnim = requestAnimationFrame(go);
}

/* ---------------- on / off ---------------- */
async function t3On(){
  const t = BS.story; if (!t) return;
  if (!T3.wrap){
    const w = T3.wrap = document.createElement('div'); w.id = 't3'; w.dataset.ui = '';
    w.innerHTML = `<canvas id="t3cv"></canvas><svg id="t3svg" xmlns="http://www.w3.org/2000/svg"></svg>
      <div class="t3-ctl" role="toolbar" aria-label="Έλεγχος της τρισδιάστατης όψης">
        <button data-t3="in" title="Πιο κοντά" aria-label="Πιο κοντά"><svg viewBox="0 0 20 20"><path d="M10 4v12M4 10h12"/></svg></button>
        <button data-t3="out" title="Πιο μακριά" aria-label="Πιο μακριά"><svg viewBox="0 0 20 20"><path d="M4 10h12"/></svg></button>
        <button data-t3="rl" title="Περιστροφή αριστερά" aria-label="Περιστροφή αριστερά"><svg viewBox="0 0 20 20"><path d="M6 6.5A5.5 5.5 0 1 1 4.6 12"/><path d="M6 2.8v3.9h3.9"/></svg></button>
        <button data-t3="rr" title="Περιστροφή δεξιά" aria-label="Περιστροφή δεξιά"><svg viewBox="0 0 20 20"><path d="M14 6.5A5.5 5.5 0 1 0 15.4 12"/><path d="M14 2.8v3.9h-3.9"/></svg></button>
        <button data-t3="up" title="Πιο κάθετη ματιά" aria-label="Πιο κάθετη ματιά"><svg viewBox="0 0 20 20"><path d="M5 12.5 10 7.5l5 5"/></svg></button>
        <button data-t3="dn" title="Πιο πλάγια ματιά" aria-label="Πιο πλάγια ματιά"><svg viewBox="0 0 20 20"><path d="M5 7.5 10 12.5l5-5"/></svg></button>
        <button data-t3="north" class="t3-n" title="Ο βορράς επάνω" aria-label="Ο βορράς επάνω"><svg viewBox="0 0 20 20"><path class="t3-nn" d="M10 3.5 13 10h-6z"/><path d="M10 16.5 7 10h6z"/></svg></button>
        <button data-t3="ex" class="t3-ex" title="Κάθετη υπερβολή του ανάγλυφου" aria-label="Κάθετη υπερβολή"><b>×2</b></button>
        <button data-t3="off" class="t3-off" title="Πίσω στον επίπεδο χάρτη" aria-label="Πίσω στον επίπεδο χάρτη"><b>2Δ</b></button>
      </div>
      <div class="t3-hint" hidden></div><div class="t3-load" hidden>Φόρτωση του ανάγλυφου…</div>`;
    T3.cv = w.querySelector('#t3cv'); T3.svg = w.querySelector('#t3svg'); T3.ui = w.querySelector('.t3-ctl');
    t3Wire(w);
  }
  if (!t3GL()){ t3Toast('Αυτή η συσκευή ή ο φυλλομετρητής δεν υποστηρίζει την τρισδιάστατη όψη (WebGL 2).'); return; }
  view.appendChild(T3.wrap);
  T3.on = true; document.body.classList.add('t3on');
  if (BU.id) BU.anchor = () => { const o = T3.units.get(BU.id); return o && o.box && o.el && o.el.style.display !== 'none' ? o.box : null; };
  T3.wrap.querySelector('.t3-load').hidden = false;
  if (typeof paintTourCard === 'function') paintTourCard();
  try { await t3Story(t, BS.idx, true); }
  catch (e){ console.error(e); T3.wrap.querySelector('.t3-load').hidden = true; t3Off(); t3Toast('Το ανάγλυφο δεν φορτώθηκε. Δοκίμασε ξανά.'); return; }
  T3.wrap.querySelector('.t3-load').hidden = true;
  if (!localStorage.getItem('bw.t3hint')){
    const h = T3.wrap.querySelector('.t3-hint');
    h.textContent = typeof TOUCH !== 'undefined' && TOUCH.on ? 'Ένα δάχτυλο: μετακίνηση · δύο δάχτυλα: ζουμ, περιστροφή και κλίση' : 'Σύρε για μετακίνηση · δεξί κλικ και σύρσιμο για περιστροφή και κλίση · ροδέλα για ζουμ';
    h.hidden = false; setTimeout(() => { h.hidden = true; }, 6000);
    try { localStorage.setItem('bw.t3hint', '1'); } catch (_){}
  }
}
function t3Off(){
  if (!T3.on) return;
  T3.on = false; document.body.classList.remove('t3on');
  cancelAnimationFrame(T3.raf); T3.raf = 0; cancelAnimationFrame(T3.ovAnim);
  if (T3.wrap) T3.wrap.remove();
  T3.units.clear(); if (T3.svg) T3.svg.textContent = '';
  if (BU.id && BU.id.startsWith('w:')) buClose();          // a fortification's card has no place on the flat map
  if (typeof W3 !== 'undefined'){ W3.items = []; W3.n = 0; W3.story = null; W3.hover = -1; }
  BU.anchor = null;
  if (typeof paintTourCard === 'function' && typeof TOUR !== 'undefined' && TOUR.on) paintTourCard();
  if (BU.id && typeof buPaint === 'function') buPaint();
  if (typeof render === 'function') render();
}
// a story (or a step of it) in 3D: the ground of the story, then the step
async function t3Story(t, i, fly){
  const g = await t3Ground(t.id);
  if (!T3.on) return;
  if (!g){ t3Off(); t3Toast('Για αυτή τη μάχη δεν υπάρχει ακόμη ανάγλυφο.'); return; }
  if (T3.cur !== g){
    if (T3.cur) t3DetFree(T3.cur);
    T3.cur = g; T3.story = t;
    if (!g.gl) t3Mesh(g);
    T3.camSig = null;
    await t3Base(g);
    T3.units.clear(); T3.svg.textContent = '';
  }
  t3Step(t, i, fly);
}
function t3Step(t, i, fly = true){
  if (!T3.on) return;
  if (!T3.cur || T3.story !== t){ T3.story = t; t3Story(t, i, true); return; }
  const s = t.steps[i];
  if (s._z === undefined){ try { s._z = bsZones(s); } catch (e){ s._z = null; } }
  t3OverlayAnim(t, i);
  t3UnitsStep(t, i);
  if (typeof w3Step === 'function') w3Step(t, i);
  if (fly && s.frame) t3FlyTo(s.frame);
  T3.dirty = true; t3Kick();
}

/* ---------------- camera ---------------- */
function t3Fit(f){
  const R = visibleViewRect(), asp = R.w / R.h, w = Math.max(f[2] - f[0], 80) * 1.12, h = Math.max(f[3] - f[1], 60) * 1.12;
  // the frame seen from the camera's tilt: its depth looks shorter
  const hv = h * (.45 + .55 * Math.sin(T3.cam.pitch));
  return Math.max(w / asp, hv) / (2 * Math.tan(T3_FOV / 2)) * 1.05;
}
function t3FlyTo(f){
  const c = T3.cam, to = {x: (f[0] + f[2]) / 2, y: (f[1] + f[3]) / 2, dist: t3Fit(f)};
  T3.fly = {from: {x: c.x, y: c.y, dist: c.dist}, to, t0: performance.now(), dur: T3.camSet ? 1100 : 0};
  T3.camSet = true; t3Kick();
}
function t3Clamp(){
  const g = T3.cur, c = T3.cam; if (!g) return;
  c.x = clamp(c.x, g.rect[0], g.rect[2]); c.y = clamp(c.y, g.rect[1], g.rect[3]);
  c.pitch = clamp(c.pitch, .32, 1.52); c.dist = clamp(c.dist, 40, Math.max(g.W, g.Hh) * 2.2);
}
function t3Matrices(){
  const g = T3.cur, c = T3.cam, vw = T3.vw, vh = T3.vh;
  const tz = t3H(g, c.x, c.y) / g.mpp * T3.exag, tg = [c.x - g.ox, -(c.y - g.oy), tz];
  const e = [tg[0] - Math.sin(c.yaw) * Math.cos(c.pitch) * c.dist, tg[1] - Math.cos(c.yaw) * Math.cos(c.pitch) * c.dist, tg[2] + Math.sin(c.pitch) * c.dist];
  const P = m4.persp(T3_FOV, vw / vh, Math.max(1, c.dist / 200), c.dist * 8 + Math.max(g.W, g.Hh) * 3);
  // the target in the middle of the free area (not under the panel or the card)
  const R = visibleViewRect(), sx = (R.x + R.w / 2) / vw * 2 - 1, sy = -((R.y + R.h / 2) / vh * 2 - 1);
  P[8] -= sx; P[9] -= sy;
  T3.V = m4.look(e, tg, [0, 0, 1]); T3.P = P; T3.M = m4.mul(P, T3.V); T3.eye = e;
}
// a scene point on the screen (css px in the view), with its depth; null behind the camera
function t3Scr(p){
  const v = m4.xf(T3.M, p[0], p[1], p[2]); if (v[3] <= .1) return null;
  return {x: (v[0] / v[3] + 1) / 2 * T3.vw, y: (1 - v[1] / v[3]) / 2 * T3.vh, d: v[3]};
}
// is a scene point hidden by the ground in front of it?
function t3Hidden(p){
  const g = T3.cur, e = T3.eye;
  for (let k = 1; k < 28; k++){
    const f = k / 28, x = e[0] + (p[0] - e[0]) * f, y = e[1] + (p[1] - e[1]) * f, z = e[2] + (p[2] - e[2]) * f;
    if (z < t3H(g, x + g.ox, -y + g.oy) / g.mpp * T3.exag - 2) return true;
  }
  return false;
}

/* ---------------- drawing ---------------- */
function t3Kick(){ if (!T3.raf && T3.on) T3.raf = requestAnimationFrame(t3Frame); }
function t3Frame(now){
  T3.raf = 0; if (!T3.on || !T3.cur) return;
  let more = false;
  if (T3.fly){
    const f = T3.fly, p = f.dur ? Math.min(1, (now - f.t0) / f.dur) : 1, e = p < .5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2;
    T3.cam.x = f.from.x + (f.to.x - f.from.x) * e; T3.cam.y = f.from.y + (f.to.y - f.from.y) * e;
    T3.cam.dist = Math.exp(Math.log(f.from.dist) + (Math.log(f.to.dist) - Math.log(f.from.dist)) * e);
    if (p >= 1) T3.fly = null; else more = true;
    T3.dirty = true;
  }
  if (T3.units.size && [...T3.units.values()].some(u => u.t0 && now - u.t0 < 1000)){ more = true; T3.dirty = true; }
  if (T3.dirty){ T3.dirty = false; t3Draw(now); }
  if (more) t3Kick();
  const c = T3.cam, sig = [c.x, c.y, c.dist, c.yaw, c.pitch, T3.exag, T3.vw, T3.vh].map(v => v.toFixed(2)).join();
  if (sig !== T3.camSig){ T3.camSig = sig; clearTimeout(T3.detT); T3.detT = setTimeout(t3Detail, 260); }
}
function t3Draw(now){
  const gl = T3.gl, g = T3.cur, cv = T3.cv, dpr = Math.min(devicePixelRatio || 1, 2);
  const vw = view.clientWidth, vh = view.clientHeight;
  if (cv.width !== Math.round(vw * dpr) || cv.height !== Math.round(vh * dpr)){ cv.width = Math.round(vw * dpr); cv.height = Math.round(vh * dpr); }
  T3.vw = vw; T3.vh = vh;
  t3Clamp(); t3Matrices();
  gl.viewport(0, 0, cv.width, cv.height);
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
  gl.useProgram(T3.prog);
  gl.uniformMatrix4fv(T3.loc.uM, false, T3.M);
  gl.uniform1f(T3.loc.uE, T3.exag);
  const L = [-.55, .55, .63], ll = Math.hypot(...L); gl.uniform3f(T3.loc.uL, L[0] / ll, L[1] / ll, L[2] / ll);
  gl.uniform2f(T3.loc.uF, T3.cam.dist * .9, T3.cam.dist * 3.2); gl.uniform3f(T3.loc.uFc, .93, .92, .88);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, g.baseTex); gl.uniform1i(T3.loc.uB, 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, g.ovTex || g.baseTex); gl.uniform1i(T3.loc.uO, 1);
  const d = g.det && g.det.baseTex ? g.det : null;
  gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, d ? d.baseTex : g.baseTex); gl.uniform1i(T3.loc.uDB, 3);
  gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, d ? d.ovTex : (g.ovTex || g.baseTex)); gl.uniform1i(T3.loc.uDO, 4);
  if (d) gl.uniform4f(T3.loc.uDR, (d.rect[0] - g.rect[0]) / g.W, (d.rect[1] - g.rect[1]) / g.Hh, (d.rect[2] - g.rect[0]) / g.W, (d.rect[3] - g.rect[1]) / g.Hh);
  else gl.uniform4f(T3.loc.uDR, 0, 0, 1, 1);
  gl.uniform1f(T3.loc.uDon, d ? 1 : 0);
  gl.activeTexture(gl.TEXTURE0);
  gl.uniform1i(T3.loc.uWall, 0);
  gl.bindVertexArray(g.gl.vT); gl.drawElements(gl.TRIANGLES, g.gl.nT, gl.UNSIGNED_INT, 0);
  gl.uniform1i(T3.loc.uWall, 1);
  gl.bindVertexArray(g.gl.vW); gl.drawElements(gl.TRIANGLES, g.gl.nW, gl.UNSIGNED_INT, 0);
  gl.bindVertexArray(null);
  if (typeof w3Draw === 'function') w3Draw();             // the fortifications (works3d.js)
  t3Units(now);
  const n = T3.wrap.querySelector('.t3-nn'); if (n) n.parentNode.style.transform = `rotate(${(-T3.cam.yaw * 180 / Math.PI).toFixed(1)}deg)`;
}

/* ---------------- the units, towns and places over the ground ---------------- */
function t3UnitsStep(t, i){
  const s = t.steps[i], now = performance.now(), keep = new Set();
  for (const u of s.units || []){
    const key = u.id || (u.side + ':' + u.name_el); keep.add(key);
    const o = T3.units.get(key);
    if (o){ const cur = t3UPos(o, now); o.from = cur; o.to = u.xy; o.t0 = now; o.u = u; o.out = false; }
    else T3.units.set(key, {u, from: u.xy, to: u.xy, t0: now, fresh: true});
  }
  for (const [k, o] of T3.units) if (!keep.has(k)){ if (o.el) o.el.remove(); T3.units.delete(k); }
  // the towns and the places the step uses
  const used = new Set(s.hot || []), near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < .5;
  for (const p of t.places || []) if ((s.units || []).some(u => near(u.xy, p.xy)) || (s.moves || []).some(m => m.pts.some(q => near(q, p.xy)))) used.add(p.id);
  T3.towns = typeof bsTownsFor === 'function' ? bsTownsFor(t, s) : [];
  const tw = new Set(T3.towns.map(o => o.pid).filter(Boolean));
  T3.places = (t.places || []).filter(p => used.has(p.id) && !tw.has(p.id) && !p.town && !/^(river|sea|lake)$/.test(p.kind || ''));
  T3.hot = (s.hot || []).map(id => (t.places || []).find(p => p.id === id)).filter(Boolean);
  T3.lab = null;
}
function t3UPos(o, now){
  if (!o.t0 || now - o.t0 >= 1000) return o.to;
  const p = (now - o.t0) / 1000, e = p < .5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
  return [o.from[0] + (o.to[0] - o.from[0]) * e, o.from[1] + (o.to[1] - o.from[1]) * e];
}
function t3Units(now = performance.now()){
  const svg = T3.svg, g = T3.cur; if (!svg || !g || !T3.M) return;
  if (!T3.lab){
    svg.textContent = '';
    T3.lab = {towns: svgEl('g', {class: 't3-towns'}, svg), places: svgEl('g', {class: 't3-places'}, svg), works: svgEl('g', {class: 't3-works'}, svg), hot: svgEl('g', {class: 't3-hot'}, svg), units: svgEl('g', {class: 't3-units'}, svg)};
    for (const o of T3.units.values()) o.el = null;
  }
  const Lb = T3.lab;
  // towns: a dot on the ground, the name beside it
  Lb.towns.textContent = '';
  for (const o of T3.towns || []){
    const sp = t3Scr(t3W(g, o.xy[0], o.xy[1])); if (!sp) continue;
    const e = svgEl('g', {class: `t3-t r${o.rank}${t3Hidden(t3W(g, o.xy[0], o.xy[1])) ? ' hid' : ''}`, transform: `translate(${sp.x.toFixed(1)},${sp.y.toFixed(1)})`}, Lb.towns);
    svgEl('circle', {class: 'bs-tm', r: o.rank >= 4 ? 5.2 : 4.2}, e);
    svgEl('text', {class: 'bs-tl', x: 9, y: -6}, e).textContent = o.name;
  }
  Lb.places.textContent = '';
  for (const p of T3.places || []){
    const w = t3W(g, p.xy[0], p.xy[1]), sp = t3Scr(w); if (!sp) continue;
    const e = svgEl('g', {class: `t3-p${t3Hidden(w) ? ' hid' : ''}`, transform: `translate(${sp.x.toFixed(1)},${sp.y.toFixed(1)})`}, Lb.places);
    if (p.kind === 'hill' || p.kind === 'mountain') svgEl('path', {class: 'bs-pm', d: 'M-4.5,3 L0,-4 L4.5,3 Z'}, e); else svgEl('circle', {class: 'bs-pm', r: 2.6}, e);
    svgEl('text', {class: 'bs-pl', x: 7, y: 3.5}, e).textContent = p.name_el;
  }
  Lb.hot.textContent = '';
  for (const p of T3.hot || []){
    const sp = t3Scr(t3W(g, p.xy[0], p.xy[1])); if (!sp) continue;
    const e = svgEl('g', {class: 'bs-h', transform: `translate(${sp.x.toFixed(1)},${sp.y.toFixed(1)}) scale(1 .55)`}, Lb.hot);
    svgEl('circle', {class: 'bs-hw', r: 22}, e); svgEl('circle', {class: 'bs-hw w2', r: 22}, e);
  }
  // the units: nearest last (on top); each on a stem over its point, raised a step when it would cover a nearer one
  const list = [];
  for (const [k, o] of T3.units){
    const xy = t3UPos(o, now), w = t3W(g, xy[0], xy[1]), sp = t3Scr(w);
    if (!sp){ if (o.el) o.el.style.display = 'none'; continue; }
    list.push({k, o, sp, hid: t3Hidden(w)});
  }
  list.sort((a, b) => a.sp.d - b.sp.d);
  const boxes = [], ref = T3.cam.dist;
  for (const it of list){
    const sc = clamp(Math.pow(ref / it.sp.d, .35), .8, 1);   // the nearer never grow past their normal size
    let lift = 30;
    for (let n = 0; n < 4; n++){
      const b = {x0: it.sp.x - 17 * sc, x1: it.sp.x + 17 * sc, y0: it.sp.y - (lift + 12) * sc, y1: it.sp.y - (lift - 12) * sc};
      if (!boxes.some(q => b.x0 < q.x1 && b.x1 > q.x0 && b.y0 < q.y1 && b.y1 > q.y0)){ boxes.push(b); break; }
      lift += 22; if (n === 3) boxes.push(b);
    }
    it.sc = sc; it.lift = lift;
  }
  for (let n = list.length - 1; n >= 0; n--){            // the farthest first: the nearest are drawn over them
    const {k, o, sp, hid, sc, lift} = list[n], u = o.u;
    if (!o.el || o.sig !== [u.type, u.echelon, u.status, u.name_el, u.side].join('|')){
      if (o.el) o.el.remove();
      o.sig = [u.type, u.echelon, u.status, u.name_el, u.side].join('|');
      o.el = svgEl('g', {class: `t3-u bs-u st-${u.status || 'x'} t-${u.type || 'infantry'}`, style: `--c:${bsSide(u.side)}`});
      o.el.dataset.t3u = k;
      const stem = svgEl('g', {class: 't3-stem'}, o.el);
      svgEl('line', {x1: 0, y1: 0, x2: 0, y2: -30}, stem); svgEl('ellipse', {class: 't3-foot', rx: 5, ry: 2.4}, stem);
      const sym = svgEl('g', {class: 't3-sym'}, o.el); bsUnitSym(sym, u);
      for (const x of sym.querySelectorAll('.bs-ld')) x.remove();
      // the tap area stops above the stem's foot, so the fortification under a garrison stays clickable
      const hit = sym.querySelector('.bs-hit'); if (hit) hit.setAttribute('height', 40);
    }
    if (Lb.units.lastChild !== o.el) Lb.units.appendChild(o.el);
    o.el.style.display = '';
    o.el.setAttribute('transform', `translate(${sp.x.toFixed(1)},${sp.y.toFixed(1)})`);
    o.el.querySelector('.t3-stem line').setAttribute('y2', (-lift * sc + 10 * sc).toFixed(1));
    o.el.querySelector('.t3-sym').setAttribute('transform', `translate(0,${(-lift * sc).toFixed(1)}) scale(${sc.toFixed(3)})`);
    o.el.classList.toggle('hid', hid);
    o.el.classList.toggle('sel', BU.id === k);
    o.el.classList.toggle('dim', !!BU.id && !BU.id.startsWith('w:') && BU.id !== k);
    if (o.fresh){ o.fresh = false; o.el.classList.add('in'); requestAnimationFrame(() => requestAnimationFrame(() => o.el && o.el.classList.remove('in'))); }
    o.box = {x0: sp.x - 18 * sc, x1: sp.x + 18 * sc, y0: sp.y - (lift + 13) * sc, y1: sp.y - (lift - 13) * sc};
  }
  // the fortifications' names, where the units leave room
  if (typeof w3Labels === 'function') w3Labels(Lb.works, boxes.slice());
}

/* ---------------- input ---------------- */
function t3Wire(w){
  const c = T3.cam, ptr = new Map();
  let drag = null, movedT = false;
  const ground = () => 2 * T3.cam.dist * Math.tan(T3_FOV / 2) / Math.max(1, T3.vh);    // map px per screen px at the target
  const pan = (dx, dy) => {
    const k = ground(), cy = Math.cos(c.yaw), sy = Math.sin(c.yaw), f = 1 / Math.max(.45, Math.sin(c.pitch));
    // screen right = (cos yaw, -sin yaw) on the ground (scene x east, y north); screen up = (sin yaw, cos yaw)
    const ex = -dx * k * cy + dy * k * f * sy, ny = dx * k * sy + dy * k * f * cy;
    c.x += ex; c.y -= ny;
  };
  w.addEventListener('contextmenu', e => e.preventDefault());
  w.addEventListener('pointerdown', e => {
    if (e.target.closest('.t3-ctl, .t3-u')) return;
    w.setPointerCapture(e.pointerId);
    ptr.set(e.pointerId, {x: e.clientX, y: e.clientY});
    drag = {x: e.clientX, y: e.clientY, rot: e.button === 2 || e.ctrlKey || e.shiftKey || e.altKey}; movedT = false; T3.fly = null;
  });
  w.addEventListener('pointermove', e => {
    if (!ptr.has(e.pointerId)){
      // the pointer over a fortification: it lights up, and says what it is
      if (e.pointerType !== 'mouse' || typeof w3Pick !== 'function' || e.target.closest('.t3-ctl, .t3-u')) return;
      const r = w.getBoundingClientRect(), n = w3Pick(e.clientX - r.left, e.clientY - r.top);
      if (n !== W3.hover){ W3.hover = n; w.style.cursor = n >= 0 ? 'pointer' : ''; w.title = n >= 0 ? W3.items[n].w.name_el : ''; T3.dirty = true; t3Kick(); }
      return;
    }
    const prev = ptr.get(e.pointerId); ptr.set(e.pointerId, {x: e.clientX, y: e.clientY});
    const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
    if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 4) movedT = true;
    if (ptr.size === 2){
      // two fingers: pinch to zoom, twist to turn, move both up or down to tilt
      const cur = ptr.get(e.pointerId), o = [...ptr.entries()].find(([k]) => k !== e.pointerId)[1];
      const d0 = Math.hypot(prev.x - o.x, prev.y - o.y), d1 = Math.hypot(cur.x - o.x, cur.y - o.y);
      const a0 = Math.atan2(prev.y - o.y, prev.x - o.x), a1 = Math.atan2(cur.y - o.y, cur.x - o.x);
      if (d0 > 0 && d1 > 0) c.dist /= d1 / d0;
      let da = a1 - a0; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
      c.yaw -= da; c.pitch += dy / 2 * .006;
    } else if (drag.rot){ c.yaw -= dx * .006; c.pitch += dy * .006; }
    else pan(dx, dy);
    T3.dirty = true; t3Kick();
  });
  const up = e => { ptr.delete(e.pointerId); if (!ptr.size) drag = null; else { const p = [...ptr.values()][0]; drag = {x: p.x, y: p.y, rot: false}; } };
  w.addEventListener('pointerup', up); w.addEventListener('pointercancel', up);
  w.addEventListener('wheel', e => {
    e.preventDefault();
    const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    c.dist *= Math.exp(dy * (e.ctrlKey ? .01 : .0016)); T3.fly = null; T3.dirty = true; t3Kick();
  }, {passive: false});
  // a unit: its card (the click is not a drag)
  w.addEventListener('click', e => {
    if (movedT) return;
    const u = e.target.closest('.t3-u');
    if (!u){
      if (typeof w3Pick !== 'function' || e.target.closest('.t3-ctl')) return;
      const lb = e.target.closest('.t3-w'), r = w.getBoundingClientRect();
      const n = lb ? +lb.dataset.t3w : w3Pick(e.clientX - r.left, e.clientY - r.top);
      if (n >= 0){ e.stopPropagation(); w3Open(n); }
      else if (BU.id && BU.id.startsWith('w:')) buClose();
      return;
    }
    e.stopPropagation();
    const k = u.dataset.t3u;
    if (BU.id === k){ buClose(); return; }
    BU.anchor = () => { const o = T3.units.get(BU.id); return o && o.box && o.el && o.el.style.display !== 'none' ? o.box : null; };
    buOpen(k); t3Units();
  });
  T3.ui.addEventListener('click', e => {
    const b = e.target.closest('[data-t3]'); if (!b) return;
    e.stopPropagation();
    const a = b.dataset.t3;
    if (a === 'in') t3Ease({dist: c.dist / 1.5});
    else if (a === 'out') t3Ease({dist: c.dist * 1.5});
    else if (a === 'rl') t3Ease({yaw: c.yaw + Math.PI / 6});
    else if (a === 'rr') t3Ease({yaw: c.yaw - Math.PI / 6});
    else if (a === 'up') t3Ease({pitch: Math.min(1.52, c.pitch + .18)});
    else if (a === 'dn') t3Ease({pitch: Math.max(.32, c.pitch - .18)});
    else if (a === 'north') t3Ease({yaw: Math.round(c.yaw / (2 * Math.PI)) * 2 * Math.PI, pitch: .72});
    else if (a === 'ex'){ T3.exag = T3.exag >= 3 ? 1 : T3.exag + 1; b.querySelector('b').textContent = '×' + T3.exag; T3.dirty = true; t3Kick(); }
    else if (a === 'off') t3Off();
  });
  for (const ev of ['pointerdown', 'pointerup']) T3.ui.addEventListener(ev, e => e.stopPropagation());
  addEventListener('resize', () => { if (T3.on){ T3.dirty = true; t3Kick(); } });
  document.addEventListener('insets', () => { if (T3.on){ T3.dirty = true; t3Kick(); } });
}
// the buttons glide the camera
function t3Ease(to){
  const c = T3.cam, from = {dist: c.dist, yaw: c.yaw, pitch: c.pitch}, t0 = performance.now();
  cancelAnimationFrame(T3.ease);
  const go = now => {
    const p = Math.min(1, (now - t0) / 380), e = 1 - (1 - p) ** 3;
    for (const k in to) c[k] = k === 'dist' ? Math.exp(Math.log(from.dist) + (Math.log(to.dist) - Math.log(from.dist)) * e) : from[k] + (to[k] - from[k]) * e;
    T3.dirty = true; t3Kick();
    if (p < 1) T3.ease = requestAnimationFrame(go);
  };
  T3.ease = requestAnimationFrame(go);
}
