// bake_deep.mjs (3.22): the close-in levels of the baked map (scale 1 and 2) for the main map, shot by several Chromes
// at once (each takes every n-th shot), then cut into tiles_dig_deep/ (or tiles_dig_plain_deep/ with --plain).
//   node tools/bake_deep.mjs [--plain] [--levels 0,-1] [--n 8] [--url http://localhost:8771/]
// The app (map.js bkDraw) uses these squares inside the main map when the view is closer than the finest level of
// tiles_dig/; elsewhere it shows the finest level, enlarged.
import {spawn, spawnSync} from 'node:child_process';
import {join} from 'node:path';

const A = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, arr) => (x.startsWith('--') && a.push([x.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]), a), []));
const N = +(A.n || 8), LEVELS = String(A.levels || '0,-1'), PLAIN = !!A.plain;
const RECT = '3095,1015,12950,11800';                     // the main map (sheets.js SHEETS.main.bbox = MAIN_RECT)
const ROOT = process.cwd(), tag = PLAIN ? 'plain_deep' : 'deep';
const dirs = [];
const runs = Array.from({length: N}, (_, k) => new Promise(res => {
  const shots = `tiles_dig_shots_${tag}_${k}`; dirs.push(shots);
  const args = [join(ROOT, 'tools', 'bake.mjs'), '--focus', 'main', '--rect', RECT, '--levels', LEVELS, '--part', `${k}/${N}`, '--shots', shots, '--noslice'];
  if (PLAIN) args.push('--plain');
  if (A.url) args.push('--url', A.url);
  // start them a little apart: each boots the whole app
  setTimeout(() => {
    const p = spawn(process.execPath, args, {cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe']});
    let out = '';
    p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d);
    p.on('exit', code => { console.log(`part ${k}/${N} exit ${code}` + (code ? '\n' + out.slice(-1500) : '')); res(code); });
  }, k * 4000);
}));
const codes = await Promise.all(runs);
if (codes.some(c => c)) { console.error('a part failed: not cut'); process.exit(1); }
const py = spawnSync('python', [join(ROOT, 'tools', 'bake_deep_slice.py'), join(ROOT, PLAIN ? 'tiles_dig_plain_deep' : 'tiles_dig_deep'), ...dirs.map(d => join(ROOT, d))], {stdio: 'inherit'});
process.exit(py.status || 0);
