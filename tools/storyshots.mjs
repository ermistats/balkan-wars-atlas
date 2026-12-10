// storyshots.mjs (3.23): a screenshot of every step of the battle stories, for review (one PNG per step).
//   node tools/storyshots.mjs [--url http://localhost:8771/] [--out dir] [--only bs_bizani,bs_kresna] [--w 1440] [--h 860]
import {spawn} from 'node:child_process';
import {mkdirSync, writeFileSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const A = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, arr) => (x.startsWith('--') && a.push([x.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]), a), []));
const URL0 = A.url || 'http://localhost:8771/', W = +(A.w || 1440), H = +(A.h || 860);
const OUT = A.out || join(tmpdir(), 'storyshots'); mkdirSync(OUT, {recursive: true});
const CHROME = A.chrome || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9800 + Math.floor(Math.random() * 150);
const prof = join(tmpdir(), 'ss_prof_' + PORT); rmSync(prof, {recursive: true, force: true});
const proc = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${prof}`, '--no-first-run', `--window-size=${W},${H}`, 'about:blank'], {stdio: 'ignore'});
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const wait = new Map();
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; wait.set(i, {res, rej}); ws.send(JSON.stringify({id: i, method, params})); });
const ev = async (expr, timeout = 60000) => {
  const r = await send('Runtime.evaluate', {expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true, timeout});
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 600));
  return r.result.value;
};
(async () => {
  let u = null;
  for (let t = 0; t < 60 && !u; t++){ try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); const p = l.find(x => x.type === 'page'); if (p) u = p.webSocketDebuggerUrl; } catch {} if (!u) await sleep(250); }
  ws = new WebSocket(u); await new Promise(r => ws.onopen = r);
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && wait.has(d.id)){ const w = wait.get(d.id); wait.delete(d.id); d.error ? w.rej(new Error(d.error.message)) : w.res(d.result); } };
  const errors = [];
  ws.addEventListener('message', m => { const d = JSON.parse(m.data); if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description?.slice(0, 300) || 'exception'); });
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {width: W, height: H, deviceScaleFactor: 1, mobile: false});
  await send('Page.navigate', {url: URL0});
  await ev(`for (let i = 0; i < 1500; i++){ if (performance.getEntriesByName('bw:ready').length && TOUR.list.some(t => t.kind === 'battle')) return; await new Promise(r => setTimeout(r, 100)); } throw new Error('no stories: ' + JSON.stringify({T: typeof TOUR, L: typeof TOUR !== 'undefined' && TOUR.list && TOUR.list.length, M: typeof META, bs: typeof bsLoad, href: location.href}));`, 170000);
  await sleep(2500);
  // --sym: the battle symbols added for the stories (not on the print): each one's page, and its story button
  if (A.sym){
    const syms = await ev(`return FEATS.filter(fb => fb.f.properties && fb.f.properties.printed === false && /battles/.test(fb.l.type)).map(fb => fb.id);`);
    const symrep = [];
    for (const fid of syms){
      const r0 = await ev(`const fb = FEATS[${fid}]; const [x, y] = fb.f.geometry.coordinates; flyTo([x - 300, y - 220, x + 300, y + 220]); return 1;`);
      await sleep(1800);
      await ev(`openFeature(FEATS[${fid}]); return 1;`);
      await sleep(1800);
      const info = await ev(`const fb = FEATS[${fid}], b = document.querySelector('#side [data-bsgo]'); return {name: fb.f.properties.name, btn: b ? b.textContent.trim() : null, shown: getComputedStyle(fb.el).display !== 'none' && fb.el.getBoundingClientRect().width > 0};`);
      const r = await send('Page.captureScreenshot', {format: 'png'});
      writeFileSync(join(OUT, `sym_${fid}.png`), Buffer.from(r.data, 'base64'));
      symrep.push(info);
    }
    console.log(JSON.stringify({symrep, errors}));
    if (!A.only){ ws.close(); proc.kill(); process.exit(0); }
  }
  const only = A.only ? String(A.only).split(',') : null;
  const list = await ev(`return TOUR.list.filter(t => t.kind === 'battle').map(t => [t.id, t.steps.length]);`);
  const rep = {};
  for (const [sid, n] of list){
    if (only && !only.includes(sid)) continue;
    rep[sid] = [];
    for (let i = 0; i < n; i++){
      await ev(`if (!TOUR.on || TOUR.cur.id !== '${sid}') startTour('${sid}', ${i}); else goStep(${i}); return 1;`);
      await sleep(3200);
      const info = await ev(`const r = view.getBoundingClientRect(), out = [];
        for (const g of document.querySelectorAll('#g-bs .bs-u, #g-bs .bs-p.on')){ const b = g.getBoundingClientRect(); if (b.right < r.left || b.left > r.right || b.bottom < r.top || b.top > r.bottom) out.push(g.textContent.trim().slice(0, 30)); }
        return {S: +S.toFixed(2), off: out};`);
      const r = await send('Page.captureScreenshot', {format: 'png'});
      const f = `${sid}_${String(i + 1).padStart(2, '0')}.png`;
      writeFileSync(join(OUT, f), Buffer.from(r.data, 'base64'));
      rep[sid].push({step: i + 1, ...info});
      process.stdout.write('.');
    }
    await ev(`exitTour(); return 1;`);
  }
  writeFileSync(join(OUT, 'report.json'), JSON.stringify({rep, errors}, null, 1));
  console.log('\n' + JSON.stringify({rep, errors}));
  ws.close(); proc.kill(); process.exit(0);
})().catch(e => { console.error(e); proc.kill(); process.exit(1); });
