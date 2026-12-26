// bake.mjs: photograph the static map once into image squares, the way web maps are served.
// Chrome (headless) opens the app, hides the interface and everything drawn live (routes, symbols, fronts, playback,
// names that change with date or war), lays the names out over the whole region at each zoom level, and takes the map in
// 3x3-square shots at 2x pixels. tools/bake_slice.py cuts the shots into squares. tools/bake_all.mjs runs all of it.
//   node tools/bake.mjs --shots <dir> [--url http://localhost:8771/] [--levels 1,2,3,4,5] [--rect x0,y0,x1,y1]
//                       [--plain] [--part k/n] [--only suspects.json]
// Level L is drawn at scale 2^-L. Needs serve.py running and Chrome installed.
import {mkdirSync, writeFileSync, readFileSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {launch, options, sleep} from './chrome.mjs';

const A = options();
const URL0 = A.url || 'http://localhost:8771/';
const LEVELS = (A.levels || '1,2,3,4,5').split(',').map(Number);
const TILE = 256, PER = 3, VIEW = TILE * PER, DPR = 2;   // a 768 css px shot: headless Chrome draws its layers only inside a window of that size at 2x
// --plain: the squares for the timeline's periods and the battle stories (tiles_dig_plain): land untinted, no names
const PLAIN = !!A.plain;
// --rect: only that region (default: the whole drawn world); --part k/n: every n-th shot from the k-th, so n Chromes
// share the work
const RECT = A.rect ? String(A.rect).split(',').map(Number) : null;
const [PK, PN] = A.part ? String(A.part).split('/').map(Number) : [0, 1];
// --only <suspects.json>: re-shoot only the shots holding these squares ([L, i, j], from tools/bake_check.py)
const ONLY = A.only ? JSON.parse(readFileSync(A.only, 'utf8')).map(t => t.slice(0, 3)) : null;
const ROOT = process.cwd(), SHOTS = join(ROOT, A.shots || 'bake_shots');
rmSync(SHOTS, {recursive: true, force: true});
mkdirSync(SHOTS, {recursive: true});
// Chrome draws only as many raster tiles as its graphics memory budget allows and leaves the rest out without a word
// (a sea or a country without its colour); at the far levels the many clipped pieces need more than the default
const c = await launch({width: VIEW, height: VIEW, dpr: DPR, args: [`--window-size=${VIEW * DPR},${VIEW * DPR}`, '--force-gpu-mem-available-mb=8192']}), {ev} = c;

const PREP = `
const st = document.createElement('style'); st.id = 'bake-css';
st.textContent = \`
  #side, #timeline, #tlShow, .zoomctl, #zoomctl, #legend, .tools-tab, #tools, #callout, #stagechip, #playbar,
  .warbar, .ctrl, #tip, .tour-card, .side-show { display:none !important }
  #view { position:fixed !important; left:0 !important; top:0 !important; right:auto !important; bottom:auto !important;
          width:${VIEW}px !important; height:${VIEW}px !important; margin:0 !important; border-radius:0 !important }
  #g-stage, #g-army, #g-sym, #g-play, #g-hl, #g-nhit, .hl-box, .hl-ring, #bkcv { display:none !important }
  #world { will-change:auto !important }
\`;
document.head.appendChild(st);
BK = BKP = null; bkSet(false); BAKING = true; BAKE_NONAMES = ${PLAIN}; LW.n = 1e7;
if (typeof closeSelection === 'function') try { closeSelection(); } catch (_){}
window.__w = ms => new Promise(r => setTimeout(r, ms));
window.__f = n => new Promise(r => { let k = 0; const f = () => ++k >= n ? r() : requestAnimationFrame(f); requestAnimationFrame(f); });
return 1;`;

try {
  await c.open(URL0, `META && LETTER.length && document.querySelector('#ovf path')`);
  await sleep(2500);
  await ev(PREP);
  const info = await ev(`fit(); render(); await __w(1200); FLYING = false;
    if (${PLAIN}) ov.classList.add('stage');
    return {rect: ${JSON.stringify(RECT)} || (EXT.j ? EXT.j.rect.slice() : [0, 0, WORLD_W, WORLD_H]), key: bakeKey()};`);
  // placed: the names at each level; the app shows a town's dot only with its name (carto.js updateTowns)
  const meta = {levels: LEVELS, tile: TILE, dpr: DPR, ext: 'webp', rect: info.rect, key: info.key, placed: {}, shots: []};
  console.log(`rect ${info.rect.join(',')}  key ${info.key}`);
  for (const L of LEVELS){
    if (ONLY && !ONLY.some(t => t[0] === L)) continue;
    const s = 2 ** -L, span = TILE / s, [r0, r1, r2, r3] = info.rect;
    const i0 = Math.floor(r0 / span), i1 = Math.ceil(r2 / span) - 1, j0 = Math.floor(r1 / span), j1 = Math.ceil(r3 / span) - 1;
    // lay out everything at this scale over the whole region (names agree across shots)
    const placed = await ev(`S = ${s}; TX = ${-i0 * span * s}; TY = ${-j0 * span * s}; BAKE_RECT = ${JSON.stringify(info.rect)}; LAY_AT = null; K_ON = 0;
      draw(); FLYING = false; settle(); if (typeof extLayout === 'function') extLayout(true); await __w(400); await __f(3);
      return LETTER.filter(o => o.placed && !labLive(o)).map(o => o.id);`);
    meta.placed[L] = placed;
    await ev(`await __w(1500); await __f(4); return 1;`);   // let the layout's paint finish before the first shot
    let n = 0, k = -1;
    for (let j = j0; j <= j1; j += PER) for (let i = i0; i <= i1; i += PER){
      if (++k % PN !== PK) continue;
      if (ONLY && !ONLY.some(([l, a, b]) => l === L && a >= i && a < i + PER && b >= j && b < j + PER)) continue;
      await ev(`TX = ${-i * span * s}; TY = ${-j * span * s}; draw(); viewSize(); winApply(); await __w(300); clearTimeout(mvT); moveEnd(); await __f(2);
        await __w(120); await __f(2); return 1;`);
      // Chrome paints a detailed view in pieces over several frames: shoot until two shots a moment apart agree
      const cap = async () => { for (let k = 0; ; k++){ try { return await c.shot({clip: {x: 0, y: 0, width: VIEW, height: VIEW, scale: 1}, captureBeyondViewport: false}); } catch (e){ if (k >= 4) throw e; await sleep(1500); } } };
      let r = {data: await cap()}, tries = 0;
      for (; tries < 25; tries++){ await sleep(500); const d = await cap(); if (d === r.data) break; r.data = d; }
      if (tries >= 25) console.log('    not steady:', L, i, j);
      const name = `${L}_${i}_${j}.png`;
      writeFileSync(join(SHOTS, name), Buffer.from(r.data, 'base64'));
      meta.shots.push({file: name, L, i, j, ni: Math.min(PER, i1 - i + 1), nj: Math.min(PER, j1 - j + 1)});
      n++;
    }
    console.log(`  level ${L} (scale ${s}): tiles ${i1 - i0 + 1}x${j1 - j0 + 1}, ${n} shots`);
  }
  writeFileSync(join(SHOTS, 'shots.json'), JSON.stringify(meta, null, 1));
} catch (e){
  console.error(e); process.exitCode = 1;
} finally {
  await c.close();
}
process.exit();
