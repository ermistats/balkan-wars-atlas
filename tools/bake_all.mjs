// bake_all.mjs: redraw the map's squares after a change to its drawing, names or data: photograph (tools/bake.mjs, several
// Chromes at once, each every n-th shot), cut (bake_slice.py), then find the squares that came out wrong and take those again.
//   node tools/bake_all.mjs [--sets named,plain] [--n 5] [--url http://localhost:8771/] [--check | --area x0,y0,x1,y1[;…]]
// Each set is two folders: tiles_dig / tiles_dig_plain hold the far levels 5..1 of the whole drawn world, and their _deep
// twins the close levels 0 and -1 (scale 1 and 2) of the main map. --check: only look for bad squares and mend them.
// --area: the drawing changed only inside these map rectangles: redraw just the squares that touch them.
// --n: Chromes at once; each needs up to 2 GB of graphics memory.
import {spawn} from 'node:child_process';
import {readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {options, sleep} from './chrome.mjs';

const A = options();
const N = +(A.n || 5), SETS = String(A.sets || 'named,plain').split(','), ROOT = process.cwd(), T = f => join('tools', f);
const MAIN = '3095,1015,12950,11800';                     // MAIN_RECT in ui/js/map.js
const run = (cmd, args) => new Promise(res => {
  const p = spawn(cmd, args, {cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe']}); let out = '';
  p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d); p.on('exit', code => res({code, out}));
});
const shoot = (dir, opts) => run(process.execPath, [T('bake.mjs'), '--shots', dir, ...opts, ...(A.url ? ['--url', A.url] : [])]);
// n Chromes at a time, started a little apart: each boots the whole app
async function pool(jobs, n){
  const out = []; let k = 0;
  await Promise.all(Array.from({length: Math.min(n, jobs.length)}, async (_, w) => { await sleep(w * 2500); while (k < jobs.length){ const i = k++; out[i] = await jobs[i](); } }));
  return out;
}
async function bake(dir, opts){
  const parts = Array.from({length: N}, (_, k) => `bake_shots_${dir}_${k}`);
  const res = await pool(parts.map((d, k) => () => shoot(d, [...opts, '--part', `${k}/${N}`])), N);
  const bad = res.find(r => r.code); if (bad) throw new Error(`${dir}: a Chrome failed\n` + bad.out.slice(-1500));
  res.forEach(r => r.out.split('\n').filter(l => /not steady/.test(l)).forEach(l => console.log(dir, l.trim())));
  console.log((await run('python', [T('bake_slice.py'), dir, ...parts])).out.trim());
}
// every place is drawn at several zoom levels: bake_check.py lets them vote and lists the squares that differ. Those are
// taken again in small batches, a fresh Chrome for each, and bake_patch.py keeps the better of the two.
async function mend(far, near, FAR, NEAR){
  const list = `bake_suspects_${far}.json`; let last = '';
  for (let round = 1; round <= 3; round++){
    const r = await run('python', [T('bake_check.py'), far, near, '--list', list]);
    if (r.code) throw new Error(r.out);
    const bad = JSON.parse(readFileSync(list, 'utf8'));
    console.log(`${far} round ${round}: ${bad.length} suspects`);
    const ids = JSON.stringify(bad.map(t => t.slice(0, 3)).sort());
    if (!bad.length || ids === last) break;                 // none left, or the last round changed nothing: odd, but drawn so
    last = ids;
    const jobs = [], dirs = [];
    for (const [opts, some] of [[FAR, bad.filter(t => t[0] > 0)], [NEAR, bad.filter(t => t[0] <= 0)]]){
      const n = Math.min(N, Math.ceil(some.length / 3));
      for (let k = 0; k < n; k++){ const d = `bake_fix_${far}_${dirs.length}`; dirs.push(d); jobs.push(() => shoot(d, [...opts, '--only', list, '--part', `${k}/${n}`])); }
    }
    await pool(jobs, N);
    const p = await run('python', [T('bake_patch.py'), far, near, ...dirs]);
    console.log('  ' + p.out.trim().split('\n').pop());
    dirs.forEach(d => rmSync(d, {recursive: true, force: true}));
    if (/^0 squares/.test(p.out)) break;
  }
  rmSync(list, {force: true});
}
const REACH = 60, TILE = 256;                            // map px the coast's water lining reaches past a change; css px a square
function touching(areas, levels, [r0, r1, r2, r3]){
  const out = new Map();
  for (const L of levels) for (const [x0, y0, x1, y1] of areas){
    const span = TILE * 2 ** L, at = (v, lo, hi) => Math.floor(Math.min(Math.max(v, lo), hi - 1) / span);
    for (let i = at(x0 - REACH, r0, r2); i <= at(x1 + REACH, r0, r2); i++)
      for (let j = at(y0 - REACH, r1, r3); j <= at(y1 + REACH, r1, r3); j++) out.set(`${L} ${i} ${j}`, [L, i, j]);
  }
  return [...out.values()];
}
async function redraw(far, near, FAR, NEAR){
  const areas = String(A.area).split(';').map(a => a.split(',').map(Number)), list = `bake_area_${far}.json`, jobs = [], dirs = [];
  const world = JSON.parse(readFileSync(join(far, 'meta.json'), 'utf8')).rect;
  const all = [...touching(areas, [1, 2, 3, 4, 5], world), ...touching(areas, [0, -1], MAIN.split(',').map(Number))];
  writeFileSync(list, JSON.stringify(all));
  for (const opts of [FAR, NEAR]) for (let k = 0; k < N; k++){
    const d = `bake_fix_${far}_${dirs.length}`; dirs.push(d); jobs.push(() => shoot(d, [...opts, '--only', list, '--part', `${k}/${N}`]));
  }
  const bad = (await pool(jobs, N)).find(r => r.code); if (bad) throw new Error(`${far}: a Chrome failed\n` + bad.out.slice(-1500));
  const p = await run('python', [T('bake_patch.py'), far, near, ...dirs, '--put', list]);
  if (p.code) throw new Error(p.out);
  console.log(`${far}: ${all.length} squares touch the area; ${p.out.trim().split('\n').pop()}`);
  dirs.forEach(d => rmSync(d, {recursive: true, force: true})); rmSync(list, {force: true});
}
for (const set of SETS){
  const far = set === 'plain' ? 'tiles_dig_plain' : 'tiles_dig', near = far + '_deep', flag = set === 'plain' ? ['--plain'] : [];
  const FAR = [...flag, '--levels', '1,2,3,4,5'], NEAR = [...flag, '--levels', '0,-1', '--rect', MAIN];
  if (A.area) await redraw(far, near, FAR, NEAR);
  else if (!A.check){ await bake(far, FAR); await bake(near, NEAR); }
  await mend(far, near, FAR, NEAR);
}
