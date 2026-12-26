// perfcheck.mjs: how smooth the map is, and whether it is ever left unpainted. Emulates a screen (default: a 1000x620
// window at 2x, like a small laptop) with a slowed CPU, runs scenarios in the page, keeps the screenshots Chrome's
// compositor actually produced, and reports the time between frames.
//   node tools/perfcheck.mjs [--url http://localhost:8771/] [--dpr 2] [--cpu 4] [--w 1000] [--h 620] [--out dir] [--headful]
//                            [--only boot,close_pan] [--diff] [--layers]
// --diff: after each scenario force a full repaint and shoot again: what differs was missing or stale on screen.
// --layers: list the compositor's largest surfaces, and why Chrome gave each its own.
// Writes report.json and one PNG per scenario; tools/perfcheck_blank.py measures the unpainted share. Needs serve.py.
import {mkdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {launch, options} from './chrome.mjs';

const A = options();
const url = A.url || 'http://localhost:8771/', dpr = +(A.dpr || 2), cpu = +(A.cpu || 4), W = +(A.w || 1000), H = +(A.h || 620);
const OUT = A.out || join(process.cwd(), 'perfcheck'); mkdirSync(OUT, {recursive: true});

// page-side helpers. Anything the browser leaves unpainted shows the view's own background: make it unmistakable (magenta)
const HELPERS = `
{ const st = document.createElement('style'); st.textContent = '#view{background:#ff00ff !important}'; document.head.appendChild(st); }
window.__pc = {
  w: ms => new Promise(r => setTimeout(r, ms)),
  frames: n => new Promise(r => { let k = 0; const f = () => ++k >= n ? r() : requestAnimationFrame(f); requestAnimationFrame(f); }),
  // the time between frames while fn(i) moves the view each frame
  async run(n, fn){
    const t = []; let last = performance.now();
    for (let i = 0; i < n; i++){ fn(i); await new Promise(r => requestAnimationFrame(r)); const now = performance.now(); t.push(now - last); last = now; }
    t.sort((a, b) => a - b); const q = p => +t[Math.min(t.length - 1, Math.floor(p * t.length))].toFixed(1);
    return {median: q(.5), p90: q(.9), max: +t[t.length - 1].toFixed(1), over50ms: t.filter(x => x > 50).length};
  },
  pan(n = 60, dx = 9, dy = 4){ return this.run(n, i => { const s = i < n / 2 ? 1 : -1; TX += dx * s; TY += dy * s; render(); }); },
  zoom(n, f){ const cx = view.clientWidth / 2, cy = view.clientHeight / 2; return this.run(n, () => zoomAt(cx, cy, f)); },
  async settle(){ await this.w(700); await this.frames(4); },
};
return 1;`;

const SETTLE = `await __pc.settle();`;
const scenarios = [
  ['boot', `${SETTLE} return {S};`],
  ['home_pan', `zoomHome(); ${SETTLE} return await __pc.pan();`],
  ['zoom_in', `const r = await __pc.zoom(45, 1.06); ${SETTLE} return r;`],
  ['close_pan', `return await __pc.pan();`],
  ['zoom_out_fast', `const r = await __pc.zoom(45, .94); await __pc.frames(2); return r;`],
  ['zoom_out_settled', `${SETTLE} return {};`],
  ['battle_then_home', `openEvent(evById.w1_bizani); await __pc.w(1600); zoomAt(view.clientWidth / 2, view.clientHeight / 2, 4); ${SETTLE} zoomHome(); await __pc.w(1400); await __pc.frames(3); return {};`],
  ['zoom_there_and_back', `const cx = view.clientWidth * .45, cy = view.clientHeight * .4; for (let i = 0; i < 60; i++){ zoomAt(cx, cy, i < 30 ? 1.09 : 1 / 1.09); await __pc.frames(1); } await __pc.frames(3); return {};`],
  // the callout sits over the selected name (its box on screen against the name's own box)
  ['callout', `const o = LABELS.find(l => l.t === 'Thessaloniki'); selectLabel(o, true); await __pc.w(1500); ${SETTLE}
    const c = document.querySelector('#callout'), cr = c && !c.hidden ? c.getBoundingClientRect() : null, lr = o.dt ? o.dt.getBoundingClientRect() : null;
    return {calloutCentreFromName: cr && lr ? Math.round((cr.left + cr.width / 2) - (lr.left + lr.width / 2)) : null, calloutGap: cr && lr ? Math.round(lr.top - cr.bottom) : null};`],
  // a long slow pan across several views: the drawn window follows, and nothing may stay blank
  ['long_pan', `const r = await __pc.run(150, () => { TX -= 14; render(); }); await __pc.frames(2); return r;`],
  ['long_pan_settled', `${SETTLE} return {};`],
];

const c = await launch({width: W, height: H, dpr, headful: !!A.headful});
let LAYERS = [];
if (A.layers){
  c.on('LayerTree.layerTreeDidChange', p => { if (p.layers) LAYERS = p.layers; });
  await c.send('DOM.enable'); await c.send('LayerTree.enable');
}
async function layers(){
  const out = [];
  for (const l of LAYERS.filter(l => l.drawsContent).sort((a, b) => b.width * b.height - a.width * a.height).slice(0, 10)){
    let why = [], node = '';
    try { why = (await c.send('LayerTree.compositingReasons', {layerId: l.layerId})).compositingReasonIds || []; } catch {}
    if (l.backendNodeId) try {
      const n = (await c.send('DOM.describeNode', {backendNodeId: l.backendNodeId})).node, a = n.attributes || [], at = k => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : ''; };
      node = n.nodeName + (at('id') && '#' + at('id')) + (at('class') && '.' + at('class').split(' ').join('.'));
    } catch {}
    out.push({w: Math.round(l.width), h: Math.round(l.height), node, why: why.join(','), paints: l.paintCount, mb: +(l.width * l.height * 4 * dpr * dpr / 1e6).toFixed(1)});
  }
  return out;
}
const save = async name => { writeFileSync(join(OUT, name + '.png'), Buffer.from(await c.shot(), 'base64')); return name + '.png'; };
try {
  await c.send('Emulation.setCPUThrottlingRate', {rate: cpu});
  const t0 = Date.now();
  await c.open(url);
  const report = {url, dpr, cpu, size: [W, H], bootMs: Date.now() - t0, results: {}, errors: c.errors};
  await c.ev(HELPERS);
  const only = A.only ? String(A.only).split(',') : null;
  for (const [name, code] of scenarios){
    if (only && !only.includes(name)) continue;
    let r; try { r = await c.ev(code); } catch (e){ r = {error: String(e.message).slice(0, 400)}; }
    // where the map should be painted (the view minus the panels over it), for tools/perfcheck_blank.py
    r.cov = await c.ev(`const v = view.getBoundingClientRect();
      const ui = [...document.querySelectorAll('#side, #timeline, #tlShow, .zoomctl, #zoomctl, #legend, .tools-tab, #tools, #callout, #stagechip, .side-show')]
        .filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden').map(e => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; });
      return {world: [v.left, v.top, v.right, v.bottom], ui, bd: getComputedStyle(view).backgroundColor, S};`);
    r.shot = await save(name);
    if (A.diff){
      await c.ev(`world.style.willChange = 'auto'; for (const e of [ov, G.ovt, G.fill]) e && e.style.setProperty('outline', '1px solid transparent'); await __pc.frames(3);
        world.style.willChange = ''; for (const e of [ov, G.ovt, G.fill]) e && e.style.removeProperty('outline'); await __pc.frames(4);`);
      r.ref = await save(name + '_ref');
    }
    if (A.layers) r.layers = await layers();
    report.results[name] = r;
    const {cov, shot, ref, layers: _, ...said} = r;
    console.log(name.padEnd(20), JSON.stringify(said));
  }
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 1));
  console.log(`start ${report.bootMs} ms, errors: ${c.errors.length ? JSON.stringify(c.errors) : 'none'}, written to ${OUT}`);
} finally { await c.close(); }
