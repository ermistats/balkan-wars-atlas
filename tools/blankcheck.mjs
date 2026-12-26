// blankcheck.mjs: screenshots taken WHILE the map moves, the way a person moves it (real wheel and drag input,
// a jump to a place, the timeline playing), to catch the brief blank patches a resting screenshot never shows.
// The view's own background is painted magenta, so anything left unpainted is unmistakable.
//   node tools/blankcheck.mjs [--url http://localhost:8771/] [--dpr 2] [--cpu 4] [--w 1440] [--h 800] [--out dir]
// Prints, per action, the unpainted share (%) of each shot taken in motion and of the settled view; exit code 1 when any
// is over 1%.
import {mkdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {launch, options, sleep} from './chrome.mjs';

const A = options();
const URL0 = A.url || 'http://localhost:8771/', DPR = +(A.dpr || 2), CPU = +(A.cpu || 4), W = +(A.w || 1440), H = +(A.h || 800);
const OUT = A.out || join(tmpdir(), 'blankcheck'); mkdirSync(OUT, {recursive: true});
const c = await launch({width: W, height: H, dpr: DPR, headful: !!A.headful}), {send, ev, errors} = c;
// magenta share of a screenshot, measured in the page (no image library needed in node)
const share = async b64 => ev(`const im = new Image(); im.src = 'data:image/png;base64,${b64}'; await im.decode();
  const w = 360, h = Math.round(360 * im.height / im.width), c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'); x.drawImage(im, 0, 0, w, h); const d = x.getImageData(0, 0, w, h).data; let m = 0;
  for (let k = 0; k < d.length; k += 4) if (d[k] > 200 && d[k + 1] < 70 && d[k + 2] > 200) m++;
  return +(100 * m / (w * h)).toFixed(1);`);
let N = 0;
const shot = async tag => { const png = await c.shot(), f = `${String(++N).padStart(3, '0')}_${tag}.png`;
  writeFileSync(join(OUT, f), Buffer.from(png, 'base64')); return {f, m: await share(png)}; };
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

let worst = 0;
try {
  await c.open(URL0);
  await ev(`const st = document.createElement('style'); st.textContent = '#view{background:#ff00ff !important}'; document.head.appendChild(st); await new Promise(r => setTimeout(r, 2500));`);
  await send('Emulation.setCPUThrottlingRate', {rate: CPU});
  const rep = {url: URL0, dpr: DPR, cpu: CPU, size: [W, H], boot: await shot('boot'), actions: {}, errors};
  for (const [name, go] of actions){
    const mid = []; let done = false;
    const p = go().then(() => done = true, e => { done = true; mid.push({error: String(e.message).slice(0, 200)}); });
    const t0 = Date.now();
    while ((!done || Date.now() - t0 < 900) && Date.now() - t0 < 6000) mid.push(await shot(name));
    await p;
    await sleep(2500);
    const rest = await shot(name + '_rest');
    const r = rep.actions[name] = {mid: mid.map(x => x.m), worst: Math.max(...mid.map(x => x.m ?? 0)), rest: rest.m, S: await ev(`return +S.toFixed(3);`), baked: await ev(`return BAKED;`)};
    worst = Math.max(worst, r.worst, r.rest);
    console.log(name.padEnd(16), 'moving', JSON.stringify(r.mid), 'at rest', r.rest, 'scale', r.S, 'squares', r.baked);
  }
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(rep, null, 1));
  console.log(`worst ${worst}% unpainted, errors:`, errors.length ? errors : 'none');
} finally { await c.close(); }
process.exitCode = worst > 1 || errors.length ? 1 : 0;
