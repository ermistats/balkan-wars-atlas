// blankcheck.mjs (3.23): screenshots taken WHILE the map moves, the way a person moves it (real wheel and drag input,
// a jump to a place, the timeline playing), to catch the brief blank patches a resting screenshot never shows.
// The view's own background is painted magenta, so anything left unpainted is unmistakable.
//   node tools/blankcheck.mjs [--url http://localhost:8771/] [--dpr 2] [--cpu 4] [--w 1440] [--h 800] [--out dir]
// Prints, per action, the magenta share of each mid-motion shot and of the settled view.
import {spawn} from 'node:child_process';
import {mkdirSync, writeFileSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const A = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, arr) => (x.startsWith('--') && a.push([x.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]), a), []));
const URL0 = A.url || 'http://localhost:8771/', DPR = +(A.dpr || 2), CPU = +(A.cpu || 4), W = +(A.w || 1440), H = +(A.h || 800);
const OUT = A.out || join(tmpdir(), 'blankcheck'); mkdirSync(OUT, {recursive: true});
const CHROME = A.chrome || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9300 + Math.floor(Math.random() * 500);
const prof = join(tmpdir(), 'bc_prof_' + PORT); rmSync(prof, {recursive: true, force: true});
const args = [`--remote-debugging-port=${PORT}`, `--user-data-dir=${prof}`, '--no-first-run', '--no-default-browser-check', `--window-size=${W},${H}`, '--disable-extensions', 'about:blank'];
if (!A.headful) args.unshift('--headless=new');
const proc = spawn(CHROME, args, {stdio: 'ignore'});
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const wait = new Map();
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; wait.set(i, {res, rej}); ws.send(JSON.stringify({id: i, method, params})); });
const ev = async (expr, timeout = 60000) => {
  const r = await send('Runtime.evaluate', {expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true, timeout});
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 600));
  return r.result.value;
};
// magenta share of a screenshot, measured in the page (no image library needed in node)
const share = async b64 => ev(`const im = new Image(); im.src = 'data:image/png;base64,${b64}'; await im.decode();
  const w = 360, h = Math.round(360 * im.height / im.width), c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'); x.drawImage(im, 0, 0, w, h); const d = x.getImageData(0, 0, w, h).data; let m = 0;
  for (let k = 0; k < d.length; k += 4) if (d[k] > 200 && d[k + 1] < 70 && d[k + 2] > 200) m++;
  return +(100 * m / (w * h)).toFixed(1);`);
let N = 0;
const shot = async tag => { const r = await send('Page.captureScreenshot', {format: 'png'}); const f = `${String(++N).padStart(3, '0')}_${tag}.png`;
  writeFileSync(join(OUT, f), Buffer.from(r.data, 'base64')); return {f, m: await share(r.data)}; };
const mouse = (type, x, y, extra = {}) => send('Input.dispatchMouseEvent', {type, x, y, button: 'left', ...extra});
const wheel = (x, y, dy) => send('Input.dispatchMouseEvent', {type: 'mouseWheel', x, y, deltaX: 0, deltaY: dy});

// each action: start(), then shots while it runs; `settle` waits and shoots the resting view
const CX = W * .55, CY = H * .5;
const actions = [
  ['wheel_in', async () => { for (let i = 0; i < 24; i++){ await wheel(CX, CY, -60); await sleep(16); } }],
  ['wheel_in_more', async () => { for (let i = 0; i < 24; i++){ await wheel(CX + 80, CY - 40, -60); await sleep(16); } }],
  ['drag_fast', async () => { await mouse('mousePressed', CX, CY, {clickCount: 1}); for (let i = 1; i <= 20; i++){ await mouse('mouseMoved', CX - i * 30, CY - i * 8); await sleep(16); } await mouse('mouseReleased', CX - 600, CY - 160, {clickCount: 1}); }],
  ['drag_back', async () => { await mouse('mousePressed', W * .2, H * .3, {clickCount: 1}); for (let i = 1; i <= 20; i++){ await mouse('mouseMoved', W * .2 + i * 35, H * .3 + i * 12); await sleep(16); } await mouse('mouseReleased', W * .2 + 700, H * .3 + 240, {clickCount: 1}); }],
  ['wheel_out_fast', async () => { for (let i = 0; i < 40; i++){ await wheel(CX, CY, 120); await sleep(16); } }],
  ['fly_bizani', async () => { await ev(`openEvent(evById.w1_bizani); return 1;`); }],
  ['fly_adrianople', async () => { await ev(`openEvent(evById.w1_adrianople_assault); return 1;`); }],
  ['home', async () => { await ev(`zoomHome(); return 1;`); }],
  ['play', async () => { await ev(`const b = document.querySelector('#tlShow, [data-act=timeline]'); if (b) b.click(); await new Promise(r => setTimeout(r, 600)); playStart(); return 1;`); }],
];

(async () => {
  let wsUrl = null;
  for (let t = 0; t < 60 && !wsUrl; t++){ try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); const p = l.find(x => x.type === 'page'); if (p) wsUrl = p.webSocketDebuggerUrl; } catch {} if (!wsUrl) await sleep(250); }
  ws = new WebSocket(wsUrl);
  await new Promise(r => ws.onopen = r);
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && wait.has(d.id)){ const w = wait.get(d.id); wait.delete(d.id); d.error ? w.rej(new Error(d.error.message)) : w.res(d.result); } };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {width: W, height: H, deviceScaleFactor: DPR, mobile: false});
  const errors = [];
  ws.addEventListener('message', m => { const d = JSON.parse(m.data); if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description?.slice(0, 300) || 'exception'); });
  await send('Page.navigate', {url: URL0});
  await ev(`for (let i = 0; i < 400; i++){ if (typeof META !== 'undefined' && META && typeof EVENTS !== 'undefined' && EVENTS.length) return; await new Promise(r => setTimeout(r, 100)); } throw new Error('app did not boot');`, 90000);
  await ev(`const st = document.createElement('style'); st.textContent = '#view, main#view.dig, body[data-focus] #view{background:#ff00ff !important}'; document.head.appendChild(st); await new Promise(r => setTimeout(r, 2500)); return 1;`);
  await send('Emulation.setCPUThrottlingRate', {rate: CPU});
  const rep = {url: URL0, dpr: DPR, cpu: CPU, size: [W, H], boot: await shot('boot'), actions: {}, errors};
  for (const [name, go] of actions){
    const mid = []; let done = false;
    const p = go().then(() => done = true, e => { done = true; mid.push({error: String(e.message).slice(0, 200)}); });
    const t0 = Date.now();
    while ((!done || Date.now() - t0 < 900) && Date.now() - t0 < 6000){ mid.push(await shot(name)); }
    await p;
    await sleep(2500);
    const rest = await shot(name + '_rest');
    rep.actions[name] = {mid: mid.map(x => x.m), worst: Math.max(...mid.map(x => x.m ?? 0)), rest: rest.m, S: await ev(`return +S.toFixed(3);`), baked: await ev(`return BAKED;`)};
    console.log(name.padEnd(16), 'mid', JSON.stringify(rep.actions[name].mid), 'rest', rest.m, 'S', rep.actions[name].S, 'baked', rep.actions[name].baked);
  }
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(rep, null, 1));
  console.log('errors:', errors.length ? errors : 'none');
  ws.close(); proc.kill(); process.exit(0);
})().catch(e => { console.error(e); proc.kill(); process.exit(1); });
