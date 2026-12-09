// perfcheck.mjs (3.20): drive Chrome through the DevTools protocol to check the map the way a user's machine shows it.
// Emulates a screen (default: a 1000x620 window at 2x, like a MacBook) and a slower CPU, runs scenarios in the page,
// saves the screenshots Chrome's compositor actually produced, and reports frame times.
//   node tools/perfcheck.mjs [--url http://localhost:8771/] [--dpr 2] [--cpu 4] [--w 1000] [--h 620] [--out dir] [--headful]
// Needs the dev server running (serve.py) and Chrome installed. Nothing is downloaded.
import {spawn} from 'node:child_process';
import {mkdirSync, writeFileSync, existsSync, mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const A = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, arr) => (x.startsWith('--') && a.push([x.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]), a), []));
const URL0 = A.url || 'http://localhost:8771/', DPR = +(A.dpr || 2), CPU = +(A.cpu || 4), W = +(A.w || 1000), H = +(A.h || 620);
const OUT = A.out || join(process.cwd(), 'perfcheck'); mkdirSync(OUT, {recursive: true});
const CHROME = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find(p => p && existsSync(p));
if (!CHROME) { console.error('Chrome not found (set CHROME)'); process.exit(2); }
const PORT = 9300 + Math.floor(Math.random() * 500);
const prof = mkdtempSync(join(tmpdir(), 'perfcheck-'));
const args = [`--remote-debugging-port=${PORT}`, `--user-data-dir=${prof}`, '--no-first-run', '--no-default-browser-check', `--window-size=${W},${H}`, '--disable-extensions', 'about:blank'];
if (!A.headful) args.unshift('--headless=new');
const proc = spawn(CHROME, args, {stdio: 'ignore'});
const sleep = ms => new Promise(r => setTimeout(r, ms));

let ws, id = 0; const wait = new Map();
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; wait.set(i, {res, rej}); ws.send(JSON.stringify({id: i, method, params})); });
async function connect(){
  for (let t = 0; t < 60; t++){
    try { const r = await fetch(`http://127.0.0.1:${PORT}/json/list`); const l = await r.json(); const p = l.find(x => x.type === 'page'); if (p) return p.webSocketDebuggerUrl; } catch {}
    await sleep(250);
  }
  throw new Error('no Chrome target');
}
const ev = async (expr, timeout = 60000) => {
  const r = await send('Runtime.evaluate', {expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true, timeout});
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 600));
  return r.result.value;
};
const shot = async name => { const r = await send('Page.captureScreenshot', {format: 'png'}); writeFileSync(join(OUT, name + '.png'), Buffer.from(r.data, 'base64')); return name + '.png'; };

// page-side helpers, installed once per load
const HELPERS = `
// anything the browser leaves unpainted shows the view's own background: make it unmistakable (magenta)
{ const st = document.createElement('style'); st.textContent = '#view, main#view.dig, body[data-focus] #view{background:#ff00ff !important}'; document.head.appendChild(st); }
window.__pc = {
  w: ms => new Promise(r => setTimeout(r, ms)),
  frames: n => new Promise(r => { let k = 0; const f = () => ++k >= n ? r() : requestAnimationFrame(f); requestAnimationFrame(f); }),
  // rAF intervals while fn(i) moves the view each frame
  async run(n, fn){ const t = []; let last = performance.now(); for (let i = 0; i < n; i++){ fn(i); await new Promise(r => requestAnimationFrame(r)); const now = performance.now(); t.push(now - last); last = now; }
    t.sort((a, b) => a - b); const q = p => +t[Math.min(t.length - 1, Math.floor(p * t.length))].toFixed(1);
    return {med: q(.5), p90: q(.9), max: +t[t.length - 1].toFixed(1), jank: t.filter(x => x > 50).length}; },
  pan(n = 60, dx = 9, dy = 4){ return this.run(n, i => { const s = i < n / 2 ? 1 : -1; TX += dx * s; TY += dy * s; render(); }); },
  zoomOut(n = 40){ const cx = view.clientWidth / 2, cy = view.clientHeight / 2; return this.run(n, () => zoomAt(cx, cy, .94)); },
  zoomIn(n = 40){ const cx = view.clientWidth / 2, cy = view.clientHeight / 2; return this.run(n, () => zoomAt(cx, cy, 1.06)); },
  async settle(){ await this.w(700); await this.frames(4); },
};`;

const scenarios = [
  ['boot', `await __pc.settle(); return {S, mode: MODE};`],
  ['whole_pan', `zoomHome(); await __pc.settle(); return await __pc.pan();`],
  ['zoomin_deep', `const r = await __pc.zoomIn(45); await __pc.settle(); return {...r, S};`],
  ['close_pan', `return await __pc.pan();`],
  ['zoomout_fast', `const r = await __pc.zoomOut(45); await __pc.frames(2); return {...r, S};`],
  ['zoomout_settled', `await __pc.settle(); return {S, win: typeof WIN !== 'undefined' && WIN};`],
  ['battle_then_home', `openEvent(evById.w1_bizani); await __pc.w(1600); zoomAt(view.clientWidth / 2, view.clientHeight / 2, 4); await __pc.settle(); zoomHome(); await __pc.w(1400); await __pc.frames(3); return {S};`],
  ['main_focus', `if (typeof focusMap === 'function') focusMap('main', true); await __pc.settle(); return {S};`],
  ['main_zoom_roundtrip', `const cx = view.clientWidth * .45, cy = view.clientHeight * .4; for (let i = 0; i < 30; i++){ zoomAt(cx, cy, 1.09); await __pc.frames(1); } await __pc.settle(); for (let i = 0; i < 30; i++){ zoomAt(cx, cy, 1 / 1.09); await __pc.frames(1); } await __pc.frames(3); return {S};`],
  ['main_roundtrip_settled', `await __pc.settle(); return {S};`],
  // the callout sits over the selected name (its box in screen px vs the name's own box)
  ['callout', `const o = LABELS.find(l => l.c === 'C' && /Θεσσαλον/.test(l.t || l.text || '')) || LABELS.find(l => l.c === 'C' && l.dt);
    selectLabel(o, true); await __pc.w(1500); await __pc.settle();
    const c = document.querySelector('#callout'), cr = c && !c.hidden ? c.getBoundingClientRect() : null, lr = o.dt ? o.dt.getBoundingClientRect() : null;
    const dx = cr && lr ? Math.round((cr.left + cr.width / 2) - (lr.left + lr.width / 2)) : null;
    return {label: o.t || o.text, S, calloutCenterVsLabel: dx, calloutBottomVsLabelTop: cr && lr ? Math.round(lr.top - cr.bottom) : null};`],
  ['callout_wait3s', `await __pc.w(3000); await __pc.frames(5); return {S};`],
  // a long slow pan across several views (the window follows; nothing may stay blank)
  ['long_pan', `const r = await __pc.run(150, () => { TX -= 14; render(); }); await __pc.frames(2); return {...r, win: WIN && WIN.slice()};`],
  ['long_pan_settled', `await __pc.settle(); return {S};`],
  ['long_pan_wait3s', `await __pc.w(3000); await __pc.frames(5); return {S, focus: document.body.dataset.focus, wc: world.style.willChange};`],
  ['paper', `setMode('paper'); await __pc.settle(); return await __pc.pan(40);`],
  ['digital_again', `setMode('digital'); await __pc.settle(); return await __pc.pan(40);`],
];

// --probe: why the lines vanish on a zoom-out (paint vs raster vs DOM)
if (A.probe) scenarios.splice(0, scenarios.length,
  ['p_boot', `await __pc.settle(); return {S};`],
  ['p_deep', `await __pc.zoomIn(45); await __pc.settle(); return {S, wc: world.style.willChange};`],
  ['p_out', `await __pc.zoomOut(45); await __pc.frames(2); const r = document.querySelector('#ov .t-borders path, #ov .t-borders .line'); return {S, MOVING, wc: world.style.willChange, border: r ? [getComputedStyle(r).display, getComputedStyle(r).visibility, (r.getAttribute('d') || '').length] : null};`],
  ['p_out_ovtouch', `ov.style.outline = '1px solid transparent'; await __pc.frames(2); return {S};`],
  ['p_out_wcauto', `world.style.willChange = 'auto'; await __pc.frames(3); return {S};`],
  ['p_out_wcback', `world.style.willChange = ''; await __pc.frames(3); return {S};`]);

// --bisect: at a view that came out blank, switch parts of the map off one at a time
if (A.bisect){
  const go = `S = 0.1967; TX = -1736; TY = -407; render(); await __pc.settle(); await __pc.w(600); await __pc.frames(3);`;
  const t = (name, on, off) => [name, `${on}; ${go} const r = {S}; ${off}; return r;`];
  scenarios.splice(0, scenarios.length,
    ['b_base', `${go} return {S};`],
    t('b_noshadow', `world.style.boxShadow = 'none'`, `world.style.boxShadow = ''`),
    t('b_noovf', `G.fill.style.display = 'none'`, `G.fill.style.display = ''`),
    t('b_noov', `ov.style.display = 'none'`, `ov.style.display = ''`),
    t('b_noovt', `G.ovt.style.display = 'none'`, `G.ovt.style.display = ''`),
    t('b_nowc', `document.styleSheets[0].insertRule('#world{will-change:auto !important}', 0)`, `document.styleSheets[0].deleteRule(0)`),
    t('b_nobg', `world.style.background = 'none'`, `world.style.background = ''`),
    ['b_base2', `${go} return {S};`]);
}

// --pan: only the long pans (after a jump to Thessaloniki, and at the whole-map scale), shot mid-motion
if (A.pan){
  const sel = `const o = LABELS.find(l => l.c === 'C' && /Θεσσαλον/.test(l.t || '')); selectLabel(o, true); await __pc.w(1500); await __pc.settle();`;
  scenarios.splice(0, scenarios.length,
    ['p_boot', `await __pc.settle(); return {S};`],
    ['p_whole_long', `const r = await __pc.run(150, () => { TX -= 6; render(); }); await __pc.frames(2); return r;`],
    ['p_whole_settled', `await __pc.settle(); return {S};`],
    ['p_select', `${sel} return {S};`],
    ['p_long', `const r = await __pc.run(150, () => { TX -= 14; render(); }); await __pc.frames(2); return r;`],
    ['p_long_settled', `await __pc.settle(); return {S};`],
    ['p_short', `const r = await __pc.run(30, () => { TX += 10; render(); }); await __pc.frames(2); return r;`]);
}

// --bisect2: get into the stuck state (an inset label selected), then switch things off one by one (cumulative)
if (A.bisect2){
  const W = `await __pc.w(2500); await __pc.frames(5);`;
  scenarios.splice(0, scenarios.length,
    ['c0_boot', `await __pc.settle(); return {S};`],
    ['c1_select', `const o = LABELS.find(l => l.c === 'C' && /Θεσσαλον/.test(l.t || '')); selectLabel(o, true); await __pc.w(1500); await __pc.settle(); ${W} return {S, area: o.a};`],
    ['c2_no_offb', `document.querySelectorAll('#g-offb').forEach(e => e.style.display = 'none'); ${W} return {n: document.querySelectorAll('#g-offb *').length};`],
    ['c3_no_hl', `G.hl.style.display = 'none'; ${W} return {};`],
    ['c4_no_veil', `document.querySelectorAll('.veil').forEach(e => e.style.display = 'none'); ${W} return {n: document.querySelectorAll('.veil').length};`],
    ['c5_no_callout', `const c = document.querySelector('#callout'); if (c) c.hidden = true; ${W} return {};`],
    ['c6_no_wc', `world.style.willChange = 'auto'; ${W} return {};`],
    ['c7_no_ovt', `G.ovt.style.display = 'none'; ${W} return {};`],
    ['c8_no_ov', `ov.style.display = 'none'; ${W} return {};`],
    ['c9_no_ovf', `G.fill.style.display = 'none'; ${W} return {};`],
    ['c10_no_ext', `if (EXT.svg) EXT.svg.style.display = 'none'; ${W} return {};`]);
}

(async () => {
  const wsUrl = await connect();
  ws = new WebSocket(wsUrl);
  await new Promise(r => ws.onopen = r);
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && wait.has(d.id)){ const w = wait.get(d.id); wait.delete(d.id); d.error ? w.rej(new Error(d.error.message)) : w.res(d.result); } };
  await send('Page.enable'); await send('Runtime.enable');
  // the compositor's layers (--layers): which parts of the page Chrome rasters as separate surfaces, and how big
  let LAYERS = [];
  if (A.layers){ ws.addEventListener('message', m => { const d = JSON.parse(m.data); if (d.method === 'LayerTree.layerTreeDidChange' && d.params.layers) LAYERS = d.params.layers; });
    await send('DOM.enable'); await send('LayerTree.enable'); }
  globalThis.__layers = async () => { const big = LAYERS.filter(l => l.drawsContent).sort((a, b) => b.width * b.height - a.width * a.height).slice(0, 10);
    const out = []; for (const l of big){ let why = []; try { why = (await send('LayerTree.compositingReasons', {layerId: l.layerId})).compositingReasonIds || []; } catch {}
      let node = '';
      if (l.backendNodeId){ try { const dn = (await send('DOM.describeNode', {backendNodeId: l.backendNodeId})).node; node = dn.nodeName + (dn.attributes ? (() => { const a = dn.attributes; const i = a.indexOf('id'), c = a.indexOf('class'); return (i >= 0 ? '#' + a[i + 1] : '') + (c >= 0 ? '.' + String(a[c + 1]).split(' ').join('.') : ''); })() : ''); } catch {} }
      out.push({w: Math.round(l.width), h: Math.round(l.height), node, why: why.join(','), paints: l.paintCount, mb: +(l.width * l.height * 4 * DPR * DPR / 1e6).toFixed(1)}); } return out; };
  await send('Emulation.setDeviceMetricsOverride', {width: W, height: H, deviceScaleFactor: DPR, mobile: false});
  await send('Emulation.setCPUThrottlingRate', {rate: CPU});
  const errors = [];
  ws.addEventListener('message', m => { const d = JSON.parse(m.data); if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description?.slice(0, 300) || 'exception'); if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args.map(a => a.value || a.description).join(' ').slice(0, 300)); });
  const t0 = Date.now();
  await send('Page.navigate', {url: URL0});
  await ev(`for (let i = 0; i < 400; i++){ if (typeof META !== 'undefined' && META && typeof EVENTS !== 'undefined' && EVENTS.length && document.querySelector('#ovf path')) return; await new Promise(r => setTimeout(r, 100)); } throw new Error('app did not boot');`, 90000);
  const bootMs = Date.now() - t0;
  await ev(HELPERS + ' return 1;');
  const report = {url: URL0, dpr: DPR, cpu: CPU, size: [W, H], bootMs, results: {}, errors};
  for (const [name, code] of scenarios){
    try { report.results[name] = await ev(code, 120000); } catch (e) { report.results[name] = {error: String(e.message).slice(0, 400)}; }
    // where the map should be painted on screen (the world, clipped to the view, minus the panels over it), for the
    // blank check in tools/perfcheck_blank.py
    try { report.results[name].cov = await ev(`const r = view.getBoundingClientRect(), W = WORLD_W * S, H = WORLD_H * S;
      const world = [Math.max(r.left, r.left + TX), Math.max(r.top, r.top + TY), Math.min(r.right, r.left + TX + W), Math.min(r.bottom, r.top + TY + H)];
      const ui = [...document.querySelectorAll('#side, #timeline, #tlShow, .zoomctl, #zoomctl, #legend, .tools-tab, #tools, #callout, .mapbar, #stagechip, #mview')]
        .filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden').map(e => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; });
      return {world, ui, bd: getComputedStyle(view).backgroundColor, S, WIN: typeof WIN !== 'undefined' ? WIN : null};`); } catch (e) { report.results[name].cov = {error: String(e.message).slice(0, 200)}; }
    report.results[name].shot = await shot(name);
    // --diff: force a full repaint of the map (drop its layer, repaint every SVG) and shoot again; what differs was
    // missing or stale on screen (tools/perfcheck_blank.py compares the two)
    if (A.diff){
      await ev(`world.style.willChange = 'auto'; for (const e of [ov, G.ovt, G.fill]) e && e.style.setProperty('outline', '1px solid transparent'); await __pc.frames(3);
        world.style.willChange = ''; for (const e of [ov, G.ovt, G.fill]) e && e.style.removeProperty('outline'); await __pc.frames(4); return 1;`);
      report.results[name].ref = await shot(name + '_ref');
    }
    if (A.layers) report.results[name].layers = await __layers();
    process.stdout.write('.');
  }
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 1));
  console.log('\n' + JSON.stringify(report, null, 1));
  ws.close(); proc.kill();
  process.exit(0);
})().catch(e => { console.error(e); proc.kill(); process.exit(1); });
