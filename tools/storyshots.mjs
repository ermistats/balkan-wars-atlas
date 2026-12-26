// storyshots.mjs: a screenshot of every step of the battle stories, for review (one PNG per step), with the units and
// places that fall outside the view.
//   node tools/storyshots.mjs [--url http://localhost:8771/] [--out dir] [--only bs_bizani,bs_kresna] [--w 1440] [--h 860] [--3d]
import {mkdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {launch, options, sleep} from './chrome.mjs';

const A = options();
const OUT = A.out || join(tmpdir(), 'storyshots'); mkdirSync(OUT, {recursive: true});
const c = await launch({width: +(A.w || 1440), height: +(A.h || 860)}), {ev, errors} = c, rep = {};
try {
  await c.open(A.url || 'http://localhost:8771/', `performance.getEntriesByName('bw:ready').length && TOUR.list.some(t => t.kind === 'battle')`);
  await sleep(1500);
  const only = A.only ? String(A.only).split(',') : null;
  for (const [sid, n] of await ev(`return TOUR.list.filter(t => t.kind === 'battle').map(t => [t.id, t.steps.length]);`)){
    if (only && !only.includes(sid)) continue;
    rep[sid] = [];
    for (let i = 0; i < n; i++){
      await ev(`if (!TOUR.on || TOUR.cur.id !== '${sid}') startTour('${sid}', ${i}); else goStep(${i});`);
      if (A['3d'] && !i) await ev(`await new Promise(r => setTimeout(r, 1500)); await t3On();`);
      await sleep(3200);
      const info = await ev(`const r = view.getBoundingClientRect(), out = [];
        for (const g of document.querySelectorAll('#g-bs .bs-u, #g-bs .bs-p.on')){ const b = g.getBoundingClientRect(); if (b.right < r.left || b.left > r.right || b.bottom < r.top || b.top > r.bottom) out.push(g.textContent.trim().slice(0, 30)); }
        return {S: +S.toFixed(2), off: out};`);
      writeFileSync(join(OUT, `${sid}_${String(i + 1).padStart(2, '0')}.png`), Buffer.from(await c.shot(), 'base64'));
      rep[sid].push({step: i + 1, ...info});
    }
    await ev(`exitTour();`);
    console.log(sid, `${n} steps`, JSON.stringify(rep[sid].filter(s => s.off.length).map(s => [s.step, s.off])));
  }
  writeFileSync(join(OUT, 'report.json'), JSON.stringify({rep, errors}, null, 1));
  console.log('errors:', errors.length ? errors : 'none', '· written to', OUT);
} finally { await c.close(); }
process.exitCode = errors.length ? 1 : 0;
