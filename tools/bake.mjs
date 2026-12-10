// bake.mjs (3.21): draw the static digital map once into image squares, the way web maps are served.
// Chrome (headless) opens the app, hides the interface and everything drawn live (routes, symbols, fronts, playback,
// names that change with date or war), lays the names out over a whole region at each zoom level, and photographs the
// map in 3x3-square shots at 2x pixels. tools/bake_slice.py cuts the shots into squares and writes tiles_dig/.
//   node tools/bake.mjs [--url http://localhost:8771/] [--focus main,all] [--levels 1,2,3,4,5]
// Needs serve.py running and Chrome installed. Re-run after any change to the map's drawing or data.
import {spawn, spawnSync} from 'node:child_process';
import {mkdirSync, writeFileSync, readFileSync, existsSync, mkdtempSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const A = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, arr) => (x.startsWith('--') && a.push([x.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]), a), []));
const URL0 = A.url || 'http://localhost:8771/';
const FOCI = (A.focus || 'main,all').split(','), LEVELS = (A.levels || '1,2,3,4,5').split(',').map(Number);
const TILE = 256, PER = 3, VIEW = TILE * PER, DPR = 2;   // a 768 css px shot: headless Chrome draws its layers only inside a window of that size at 2x
// --plain: the squares for the timeline's periods (tiles_dig_plain): the land untinted as a period shows it, no names
const PLAIN = !!A.plain;
// --rect a,b,c,d: only that region (the close-in levels cover the main map only); --part k/n: every n-th shot from the
// k-th, so n Chromes share one level; --shots <dir>: where the shots go; --noslice: leave the cutting to tools/bake_deep.mjs
const RECT = A.rect ? String(A.rect).split(',').map(Number) : null;
const [PK, PN] = A.part ? String(A.part).split('/').map(Number) : [0, 1];
// --only <suspects.json>: re-shoot only the shots holding these squares ([L, i, j], from tools/bake_check.py)
const ONLY = A.only ? JSON.parse(readFileSync(A.only, 'utf8')).map(t => t.slice(0, 3)) : null;
const ROOT = process.cwd(), SHOTS = join(ROOT, A.shots || (PLAIN ? 'tiles_dig_shots_plain' : 'tiles_dig_shots'));
// --keep: add to the shots of an earlier run (one view per run keeps each Chrome short-lived); otherwise start afresh
let PREV = null;
if (A.keep && existsSync(join(SHOTS, 'shots.json'))) PREV = JSON.parse(readFileSync(join(SHOTS, 'shots.json'), 'utf8'));
else { rmSync(SHOTS, {recursive: true, force: true}); }
mkdirSync(SHOTS, {recursive: true});
const CHROME = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find(p => p && existsSync(p));
if (!CHROME){ console.error('Chrome not found (set CHROME)'); process.exit(2); }
const PORT = 9800 + Math.floor(Math.random() * 150);
const prof = mkdtempSync(join(tmpdir(), 'bake-'));
const proc = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${prof}`, '--no-first-run', '--no-default-browser-check',
  '--disable-extensions', '--hide-scrollbars', `--window-size=${VIEW * DPR},${VIEW * DPR}`, 'about:blank'], {stdio: 'ignore'});
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const wait = new Map();
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; wait.set(i, {res, rej}); ws.send(JSON.stringify({id: i, method, params})); });
const ev = async (expr, timeout = 120000) => {
  const r = await send('Runtime.evaluate', {expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true, timeout});
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 800));
  return r.result.value;
};

const PREP = `
const st = document.createElement('style'); st.id = 'bake-css';
st.textContent = \`
  #side, #timeline, #tlShow, .zoomctl, #zoomctl, #legend, .tools-tab, #tools, #callout, .mapbar, #stagechip, #playbar, .modebar,
  .warbar, .ctrl, [data-ui], #tip, .tip, .tour-card, .side-show, #toast, .toast { display:none !important }
  #view { position:fixed !important; left:0 !important; top:0 !important; right:auto !important; bottom:auto !important;
          width:${VIEW}px !important; height:${VIEW}px !important; margin:0 !important; border-radius:0 !important }
  #g-stage, #g-army, #g-sym, #g-play, #g-hl, #g-boxes, #g-texts, #g-offb, #veil, .veil, .hl-box, .hl-ring, #btiles, #bkcv { display:none !important }
  #world { will-change:auto !important }
\`;
document.head.appendChild(st);
BK = BKP = null; bkSet(false); BAKING = true; BAKE_NONAMES = ${PLAIN}; LW.n = 1e7;
if (typeof closeSelection === 'function') try { closeSelection(); } catch (_){}
window.__w = ms => new Promise(r => setTimeout(r, ms));
window.__f = n => new Promise(r => { let k = 0; const f = () => ++k >= n ? r() : requestAnimationFrame(f); requestAnimationFrame(f); });
return 1;`;

(async () => {
  for (let t = 0; t < 80 && !ws; t++){
    try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); const p = l.find(x => x.type === 'page'); if (p){ ws = new WebSocket(p.webSocketDebuggerUrl); } } catch {}
    if (!ws) await sleep(250);
  }
  await new Promise(r => ws.onopen = r);
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && wait.has(d.id)){ const w = wait.get(d.id); wait.delete(d.id); d.error ? w.rej(new Error(d.error.message)) : w.res(d.result); } };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {width: VIEW, height: VIEW, deviceScaleFactor: DPR, mobile: false});
  await send('Page.navigate', {url: URL0});
  await ev(`for (let i = 0; i < 600; i++){ if (typeof META !== 'undefined' && META && typeof LETTER !== 'undefined' && LETTER.length && document.querySelector('#ovf path')) return; await new Promise(r => setTimeout(r, 100)); } throw new Error('app did not boot');`);
  await sleep(2500);
  await ev(PREP);
  const meta = {levels: LEVELS, tile: TILE, dpr: DPR, ext: 'webp', focus: {}, shots: []};
  if (PREV){ for (const [k, v] of Object.entries(PREV.focus)) if (!FOCI.includes(k)) meta.focus[k] = v; meta.shots = PREV.shots.filter(x => !FOCI.includes(x.focus)); }
  for (const F of FOCI){
    const info = await ev(`focusMap(${JSON.stringify(F)}, false); await __w(1200); FLYING = false;
      if (typeof closeSelection === 'function') try { closeSelection(); } catch (_){}
      if (${PLAIN}) ov.classList.add('stage-main');
      const rect = ${JSON.stringify(RECT)} || (FOCUS === 'main' && EXT.j ? EXT.j.rect.slice() : [0, 0, WORLD_W, WORLD_H]);
      return {focus: FOCUS, rect, key: bakeKey()};`);
    if (info.focus !== F){ console.error('focus', F, 'not available, got', info.focus); continue; }
    meta.focus[F] = {rect: info.rect, key: info.key};
    console.log(`focus ${F}: rect ${info.rect.join(',')}  key ${info.key}`);
    for (const L of LEVELS){
      if (ONLY && !ONLY.some(t => t[0] === L)) continue;
      const s = 2 ** -L, span = TILE / s, [r0, r1, r2, r3] = info.rect;
      const i0 = Math.floor(r0 / span), i1 = Math.ceil(r2 / span) - 1, j0 = Math.floor(r1 / span), j1 = Math.ceil(r3 / span) - 1;
      // lay out everything at this scale over the whole region (names agree across shots)
      const placed = await ev(`S = ${s}; TX = ${-i0 * span * s}; TY = ${-j0 * span * s}; BAKE_RECT = ${JSON.stringify(info.rect)}; LAY_AT = null; K_ON = 0;
        draw(); FLYING = false; settle(); if (typeof extLayout === 'function') extLayout(true); await __w(400); await __f(3);
        return LETTER.filter(o => o.placed && !labLive(o)).map(o => o.id);`);
      // the names placed at this level: the app shows a town's dot only with its name (carto.js updateTowns)
      (meta.focus[F].placed = meta.focus[F].placed || {})[L] = placed;
      await ev(`await __w(1500); await __f(4); return 1;`);   // let the layout's paint finish before the first shot
      let n = 0, k = -1;
      for (let j = j0; j <= j1; j += PER) for (let i = i0; i <= i1; i += PER){
        if (++k % PN !== PK) continue;
        if (ONLY && !ONLY.some(([l, a, b]) => l === L && a >= i && a < i + PER && b >= j && b < j + PER)) continue;
        await ev(`TX = ${-i * span * s}; TY = ${-j * span * s}; draw(); viewSize(); winApply(); await __w(300); clearTimeout(mvT); moveEnd(); await __f(2);
          // a full repaint of every map surface: Chrome keeps a part's old paint area after a move and leaves what lies
          // beyond it unpainted; touching each surface's style makes it paint afresh over the whole view
          const els = [G.bg, G.fill, ov, G.ovt, EXT.svg].filter(Boolean);
          els.forEach(e => e.style.setProperty('outline', '1px solid transparent')); await __f(2);
          els.forEach(e => e.style.removeProperty('outline')); await __f(3); await __w(120); await __f(2); return 1;`);
        if (A.debug) console.log(JSON.stringify(await ev(`return {S, TX, TY, VW, VH, WIN, cw: view.clientWidth, ch: view.clientHeight, vr: view.getBoundingClientRect().toJSON(), wr: world.getBoundingClientRect().toJSON(), bg: [G.bg.style.left, G.bg.style.top, G.bg.style.width, G.bg.style.height], ovf: [G.fill.style.left, G.fill.style.top, G.fill.getAttribute('width'), G.fill.getAttribute('viewBox')], iw: innerWidth, ih: innerHeight};`)));
        // Chrome paints a detailed view in pieces over several frames: shoot until two shots a moment apart agree
        const cap = async () => { for (let k = 0; ; k++){ try { return (await send('Page.captureScreenshot', {format: 'png', clip: {x: 0, y: 0, width: VIEW, height: VIEW, scale: 1}, captureBeyondViewport: false})).data; } catch (e){ if (k >= 4) throw e; await sleep(1500); } } };
        let r = {data: await cap()}, tries = 0;
        for (; tries < 25; tries++){ await sleep(500); const d = await cap(); if (d === r.data) break; r.data = d; }
        if (tries >= 25) console.log('    not steady:', F, L, i, j);
        // a shot of bare paper (taken while Chrome was still busy, e.g. the first after a level's name layout, so two
        // empty frames agreed): measured in the page, shot again after a fresh paint and a longer wait
        for (let again = 0; again < 4; again++){
          const sd = await ev(`const im = new Image(); im.src = 'data:image/png;base64,${r.data}'; await im.decode();
            const c = document.createElement('canvas'); c.width = c.height = 96; const x = c.getContext('2d'); x.drawImage(im, 0, 0, 96, 96);
            const d = x.getImageData(0, 0, 96, 96).data; let a = 0, b = 0, n = 0;
            for (let k = 0; k < d.length; k += 4){ const v = d[k] * .3 + d[k + 1] * .59 + d[k + 2] * .11; a += v; b += v * v; n++; }
            return Math.sqrt(Math.max(0, b / n - (a / n) ** 2));`);
          if (sd > 2.5) break;
          if (again === 3){ console.log('    flat, kept:', F, L, i, j); break; }
          await ev(`draw(); viewSize(); winApply(); await __w(1500 * ${again + 1}); clearTimeout(mvT); moveEnd(); await __f(3);
            const els = [G.bg, G.fill, ov, G.ovt, EXT.svg].filter(Boolean);
            els.forEach(e => e.style.setProperty('outline', '1px solid transparent')); await __f(2);
            els.forEach(e => e.style.removeProperty('outline')); await __f(4); await __w(400); return 1;`);
          r.data = await cap();
          for (tries = 0; tries < 25; tries++){ await sleep(600); const d = await cap(); if (d === r.data) break; r.data = d; }
        }
        const name = `${F}_${L}_${i}_${j}.png`;
        writeFileSync(join(SHOTS, name), Buffer.from(r.data, 'base64'));
        meta.shots.push({file: name, focus: F, L, i, j, ni: Math.min(PER, i1 - i + 1), nj: Math.min(PER, j1 - j + 1)});
        n++;
      }
      console.log(`  level ${L} (scale ${s}): tiles ${i1 - i0 + 1}x${j1 - j0 + 1}, ${n} shots`);
    }
  }
  writeFileSync(join(SHOTS, 'shots.json'), JSON.stringify(meta, null, 1));
  ws.close(); proc.kill();
  if (A.noslice) process.exit(0);
  const py = spawnSync('python', [join(ROOT, 'tools', 'bake_slice.py'), SHOTS, join(ROOT, A.out || (PLAIN ? 'tiles_dig_plain' : 'tiles_dig'))], {stdio: 'inherit'});
  process.exit(py.status || 0);
})().catch(e => { console.error(e); try { proc.kill(); } catch {} process.exit(1); });
