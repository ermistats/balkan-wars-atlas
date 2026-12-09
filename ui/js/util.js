/* util.js: shared helpers, palettes, fonts, data loading, generated paper texture */
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const NS = 'http://www.w3.org/2000/svg';
function svgEl(tag, attrs, parent){
  const e = document.createElementNS(NS, tag);
  if (attrs) for (const k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/ς/g, 'σ').replace(/[΄'’]/g, '');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const isNarrow = () => innerWidth <= 860;

/* ---------- data loading: every file is optional ---------- */
// A 404 is final ("no data yet"). Network errors and half-written JSON (a build may be writing it) are retried.
const DATA = {};                       // url -> 'loaded' | 'missing' | 'invalid'
// 3.19: the UI is Greek. Data values that exist only in English (commanders' names, results, modern place names, roles,
// countries today...) are put in Greek as each file loads, from history/el_terms.json; the files keep the English
// (a value replaced is kept as <field>_en). Geometry is never walked.
const EL_TERMS = fetch('history/el_terms.json', {cache: 'no-cache'}).then(r => r.ok ? r.json() : null).catch(() => null);
function elApply(j, T){
  const F = T.fields || {}, C = Object.entries(T.country_today || {}).sort((a, b) => b[0].length - a[0].length), PT = T.place_type || {};
  const walk = o => {
    if (Array.isArray(o)){ for (const x of o) if (x && typeof x === 'object') walk(x); return; }
    for (const k in o){
      const v = o[k];
      if (k === 'geometry' || k === 'coordinates') continue;
      if (typeof v === 'string'){
        const m = F[k];
        if (m && m[v] && !(k + '_en' in o)){ o[k + '_en'] = v; o[k] = m[v]; }
        else if (k === 'country_today' && C.length){ let s = v; for (const [en, el] of C) s = s.split(en).join(el); if (s !== v){ o.country_today_en = v; o[k] = s; } }
        else if (k === 'type' && PT[v] && o.names) o.type_el = PT[v];
      } else if (v && typeof v === 'object') walk(v);
    }
  };
  walk(j);
}
function getJ(u, dflt, tries = 4){
  // a request that hangs (busy single server, reset connection) is aborted and retried
  const ac = new AbortController(), to = setTimeout(() => ac.abort(), 12000);
  return fetch(u, {cache: 'no-cache', signal: ac.signal}).then(r => {
    if (!r.ok){ DATA[u] = 'missing'; return dflt; }
    return r.json().then(j => EL_TERMS.then(T => { if (T && j && typeof j === 'object' && !/el_terms\.json/.test(u)) { try { elApply(j, T); } catch (e){ console.error(e); } } DATA[u] = 'loaded'; return j; }));
  }).finally(() => clearTimeout(to)).catch(() => {
    if (tries > 1) return sleep(450).then(() => getJ(u, dflt, tries - 1));
    DATA[u] = 'invalid'; return dflt;
  });
}
function imgExists(u){
  return new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = u; });
}

/* ---------- dates ---------- */
const MON_EN = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const MON_EL = ['Ιαν','Φεβ','Μαρ','Απρ','Μαΐ','Ιουν','Ιουλ','Αυγ','Σεπ','Οκτ','Νοε','Δεκ'];
function fmtD(s, lang){
  if (!s) return '';
  const [y, m, d] = String(s).split('-');
  if (!m) return y;
  const M = (lang === 'en' ? MON_EN : MON_EL)[+m - 1] || m;       // 3.19: Greek unless English is asked for
  return (d ? +d + ' ' : '') + M + ' ' + y;
}
function gregOf(os){                   // Old Style -> Gregorian when the data has no Gregorian date
  if (!os || !/^\d{4}-\d\d-\d\d$/.test(os)) return '';
  const y = +os.slice(0, 4), add = y >= 1900 ? 13 : 12;
  const d = new Date(os + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + add);
  return d.toISOString().slice(0, 10);
}
function dateRange(a, b, lang){ return a ? fmtD(a, lang) + (b && b !== a ? ' – ' + fmtD(b, lang) : '') : ''; }
// "5 Oct 1912 (O.S.) · 18 Oct 1912"
function dualDate(os, greg, osEnd, gregEnd){
  if (!os && !greg) return '';
  greg = greg || gregOf(os); gregEnd = gregEnd || (osEnd ? gregOf(osEnd) : '');
  const a = dateRange(os, osEnd), b = dateRange(greg, gregEnd);
  return `<span class="d-os" title="Παλαιό ημερολόγιο (Ιουλιανό) — όπως τυπώθηκε στον χάρτη">${esc(a)} <i>π.η.</i></span><span class="d-sep">·</span><span class="d-ns" title="Νέο (Γρηγοριανό) ημερολόγιο">${esc(b)}</span>`;
}

/* ---------- colours (SPEC2) ---------- */
const CTRL = {
  greece:'#2f5fb3', serbia:'#13917f', bulgaria:'#c9362c', montenegro:'#7d4fb8', romania:'#d89a1c',
  ottoman_empire:'#8a5a2b', albania:'#c06a8c', austria_hungary:'#9a9a8a', russia:'#8f9aa3', italy:'#6f8f4f',
  eastern_rumelia:'#d98a7a', neutral_zone:'#b8b0a0', disputed:'#b8b0a0', crete:'#c9743a'
};
const CTRL_NAME = {
  greece:['Greece','Ελλάς'], serbia:['Serbia','Σερβία'], bulgaria:['Bulgaria','Βουλγαρία'], montenegro:['Montenegro','Μαυροβούνιο'],
  romania:['Romania','Ρουμανία'], ottoman_empire:['Ottoman Empire','Οθωμανική Αυτοκρατορία'], albania:['Albania','Αλβανία'],
  austria_hungary:['Austria-Hungary','Αυστροουγγαρία'], russia:['Russia','Ρωσία'], italy:['Italy','Ιταλία'],
  eastern_rumelia:['Eastern Rumelia','Ανατολική Ρωμυλία'], neutral_zone:['Neutral zone','Ουδέτερη ζώνη'], disputed:['Disputed','Αμφισβητούμενη'],
  crete:['Cretan State','Κρητική Πολιτεία']
};
const ARMY_CTRL = {greek:'greece', serbian:'serbia', bulgarian:'bulgaria', montenegrin:'montenegro', romanian:'romania', turkish:'ottoman_empire', ottoman:'ottoman_empire'};
const ARMY_NAME = {greek:'Έλληνες', serbian:'Σέρβοι', bulgarian:'Βούλγαροι', montenegrin:'Μαυροβούνιοι', romanian:'Ρουμάνοι', turkish:'Οθωμανοί', ottoman:'Οθωμανοί'};
const ARMY_NAME_EL = {greek:'Ελληνικός', serbian:'Σερβικός', bulgarian:'Βουλγαρικός', montenegrin:'Μαυροβουνιακός', romanian:'Ρουμανικός', turkish:'Οθωμανικός', ottoman:'Οθωμανικός'};
const armyCol = a => CTRL[ARMY_CTRL[a]] || '#555';
const CTRL_PAT = [
  [/cretan|κρητικ/, 'crete'],
  [/greec|greek|ελλα|ελλη/, 'greece'], [/serb|σερβ/, 'serbia'], [/bulgar|βουλγ/, 'bulgaria'], [/montenegr|μαυροβ/, 'montenegro'],
  [/rumelia|ρωμυλ/, 'eastern_rumelia'], [/romania|rouman|ρουμαν/, 'romania'], [/ottoman|turk|οθωμ|τουρκ/, 'ottoman_empire'],
  [/albania|αλβαν/, 'albania'], [/austria|αυστρ/, 'austria_hungary'], [/russia|ρωσ/, 'russia'], [/ital|ιταλ/, 'italy'],
  [/neutral|ουδετ/, 'neutral_zone'], [/disput|αμφισβ/, 'disputed']
];
function ctrlKey(...vals){
  for (const v of vals){
    if (!v) continue;
    const s = norm(v);
    if (CTRL[s]) return s;
    for (const [re, k] of CTRL_PAT) if (re.test(s)) return k;
  }
  return null;
}
const ctrlName = (k, lang) => k ? ((CTRL_NAME[k] || [k.replace(/_/g, ' ')])[lang === 'en' ? 0 : 1] || k) : '';
function hexRGB(h){ h = String(h || '#888').replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join(''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) || 0); }
function mix(a, b, t){ const A = hexRGB(a), B = hexRGB(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join(''); }
const PAPER = '#f2ead6';
// tints are lifted to a common lightness so dark controller colours do not swamp the map
function tint(c, t = 0.62){
  const [r, g, b] = hexRGB(c), L = (0.3 * r + 0.59 * g + 0.11 * b) / 255, target = 0.62 + t * 0.3;
  return mix(c, PAPER, L >= target ? t * 0.6 : clamp((target - L) / (0.91 - L), 0, 0.92));
}

/* ---------- fonts (system only, Greek-capable) ---------- */
const F_SERIF = '"Palatino Linotype","Book Antiqua",Palatino,"Sitka Text",Cambria,Georgia,serif';
const F_DISPLAY = '"Sitka Heading","Palatino Linotype","Book Antiqua",Palatino,Cambria,Georgia,serif';
const F_SANS = '"Segoe UI",system-ui,-apple-system,"Noto Sans",Roboto,sans-serif';
const _mc = document.createElement('canvas').getContext('2d');
const _mcache = new Map();
function measureEm(text, f){         // natural advance width in em
  const font = `${f.italic ? 'italic ' : ''}${f.weight || 400} 100px ${f.family}`, key = font + '|' + text;
  let w = _mcache.get(key);
  if (w == null){ _mc.font = font; w = _mc.measureText(text).width / 100; _mcache.set(key, w); }
  return w;
}

/* ---------- generated paper texture (used when vectors/paper_texture.jpg is absent) ---------- */
function makePaperTexture(size = 512, base = [240, 232, 211]){
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d'), img = x.createImageData(size, size), d = img.data;
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const octs = [[4, .34], [8, .24], [16, .16], [32, .11], [64, .08], [128, .07]].map(([n, w]) => {
    const a = new Float32Array(n * n); for (let i = 0; i < a.length; i++) a[i] = rnd(); return {n, w, a};
  });
  const sm = t => t * t * (3 - 2 * t);
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++){
    let v = 0;
    for (const o of octs){                 // tileable value noise: the lattice wraps around
      const u = px / size * o.n, w = py / size * o.n, x0 = Math.floor(u), y0 = Math.floor(w);
      const fx = sm(u - x0), fy = sm(w - y0), x1 = (x0 + 1) % o.n, y1 = (y0 + 1) % o.n, A = o.a, n = o.n;
      const a = A[y0 * n + x0] + (A[y0 * n + x1] - A[y0 * n + x0]) * fx, b = A[y1 * n + x0] + (A[y1 * n + x1] - A[y1 * n + x0]) * fx;
      v += (a + (b - a) * fy) * o.w;
    }
    const g = (rnd() - .5) * 7, k = (v - .5) * 26, i = (py * size + px) * 4;
    d[i] = base[0] + k + g; d[i + 1] = base[1] + k * 1.05 + g; d[i + 2] = base[2] + k * 1.25 + g; d[i + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  // paper fibres, drawn on a 3×3 wrap so the tile stays seamless
  x.lineCap = 'round';
  for (let i = 0; i < 240; i++){
    const x0 = rnd() * size, y0 = rnd() * size, a = rnd() * Math.PI * 2, L = 6 + rnd() * 26, dark = rnd() < .55;
    x.strokeStyle = dark ? `rgba(120,95,60,${.05 + rnd() * .07})` : `rgba(255,252,240,${.10 + rnd() * .12})`;
    x.lineWidth = .5 + rnd() * .8;
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]){
      x.beginPath(); x.moveTo(x0 + ox, y0 + oy);
      x.quadraticCurveTo(x0 + ox + Math.cos(a) * L / 2 + (rnd() - .5) * 6, y0 + oy + Math.sin(a) * L / 2 + (rnd() - .5) * 6, x0 + ox + Math.cos(a) * L, y0 + oy + Math.sin(a) * L);
      x.stroke();
    }
  }
  return c.toDataURL('image/jpeg', .9);
}

/* ---------- small geometry helpers ---------- */
function bboxOf(coords){
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  (function walk(a){ if (typeof a[0] === 'number'){ if (a[0] < x0) x0 = a[0]; if (a[0] > x1) x1 = a[0]; if (a[1] < y0) y0 = a[1]; if (a[1] > y1) y1 = a[1]; } else a.forEach(walk); })(coords);
  return [x0, y0, x1, y1];
}
const ptsD = c => 'M' + c.map(p => p[0] + ',' + p[1]).join('L');
function geomD(g){
  if (!g) return '';
  if (g.type === 'Polygon') return g.coordinates.map(r => ptsD(r) + 'Z').join('');
  if (g.type === 'MultiPolygon') return g.coordinates.map(p => p.map(r => ptsD(r) + 'Z').join('')).join('');
  if (g.type === 'LineString') return ptsD(g.coordinates);
  if (g.type === 'MultiLineString') return g.coordinates.map(ptsD).join('');
  return '';
}
function polyLen(c){ let L = 0; for (let i = 1; i < c.length; i++) L += Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]); return L; }
function resample(c, step){              // points every `step` along a polyline
  const out = [c[0]]; let acc = 0;
  for (let i = 1; i < c.length; i++){
    let [ax, ay] = c[i - 1]; const [bx, by] = c[i]; let seg = Math.hypot(bx - ax, by - ay);
    while (acc + seg >= step){ const t = (step - acc) / seg; ax += (bx - ax) * t; ay += (by - ay) * t; out.push([Math.round(ax), Math.round(ay)]); seg = Math.hypot(bx - ax, by - ay); acc = 0; }
    acc += seg;
  }
  if (out.length < 2 || out[out.length - 1] !== c[c.length - 1]) out.push(c[c.length - 1]);
  return out;
}
