/* perfhud.js (3.17): an opt-in measurement mode, on with ?perf in the address. It records, while you use the map:
   the time between frames (how smooth it is), the long frames and what they spent their time on (script, style and
   layout, the rest is painting), and the time of the map's own heavy functions. A small box at the top shows it, and
   every 4 s a summary goes to the server (serve.py POST /perf → perf_log.jsonl), so it can be read on the computer that
   serves the map. Without ?perf this file does nothing. */
(function(){
  if (!/[?&]perf\b/.test(location.search)) return;
  const P = {frames: [], long: [], fn: {}, loaf: [], t0: performance.now(), n: 0};
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:50%;top:6px;transform:translateX(-50%);z-index:99999;background:rgba(20,20,20,.82);color:#fff;font:11.5px/1.35 ui-monospace,Menlo,monospace;padding:5px 9px;border-radius:7px;pointer-events:none;white-space:pre';
  document.addEventListener('DOMContentLoaded', () => document.body.appendChild(box));
  // frame intervals
  let last = performance.now();
  const tick = now => { const dt = now - last; last = now; if (document.visibilityState === 'visible') P.frames.push([dt, typeof MOVING !== 'undefined' && MOVING ? 1 : 0]); requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  // long animation frames (Chrome): where a slow frame went
  try {
    new PerformanceObserver(l => l.getEntries().forEach(e => {
      const scr = (e.scripts || []).reduce((a, s) => a + s.duration, 0);
      const sl = e.styleAndLayoutStart ? e.startTime + e.duration - e.styleAndLayoutStart : 0;
      P.loaf.push({d: Math.round(e.duration), script: Math.round(scr), styleLayout: Math.round(sl), block: Math.round(e.blockingDuration || 0),
        top: [...(e.scripts || [])].sort((a, b) => b.duration - a.duration).slice(0, 2).map(s => `${s.invoker || ''} ${s.sourceFunctionName || ''} ${Math.round(s.duration)}`)});
    })).observe({type: 'long-animation-frame', buffered: false});
  } catch (_){}
  try { new PerformanceObserver(l => l.getEntries().forEach(e => P.long.push(Math.round(e.duration)))).observe({type: 'longtask', buffered: false}); } catch (_){}
  // the map's heavy functions
  const wrap = name => {
    const f = window[name]; if (typeof f !== 'function' || f._perf) return;
    const w = function(){ const t = performance.now(); try { return f.apply(this, arguments); } finally { const d = performance.now() - t; const r = P.fn[name] || (P.fn[name] = {n: 0, ms: 0, max: 0}); r.n++; r.ms += d; r.max = Math.max(r.max, d); } };
    w._perf = true; window[name] = w;
  };
  const NAMES = ['draw', 'settle', 'layoutLettering', 'placeLabels', 'setK', 'extLayout', 'updateLod', 'updateFronts', 'fitHighlight', 'moveEnd', 'reraster', 'paintInfo', 'refresh', 'layoutTowns', 'updateTowns', 'pbPaint', 'renderTimeline'];
  const hook = () => NAMES.forEach(wrap);
  window.addEventListener('load', () => setTimeout(hook, 1500));
  const pct = (a, p) => a.length ? a[Math.min(a.length - 1, Math.floor(a.length * p))] : 0;
  function report(){
    const fr = P.frames.splice(0), mv = fr.filter(f => f[1]).map(f => f[0]).sort((a, b) => a - b), all = fr.map(f => f[0]).sort((a, b) => a - b);
    const loaf = P.loaf.splice(0), long = P.long.splice(0), fn = P.fn; P.fn = {};
    const sum = {
      t: Math.round((performance.now() - P.t0) / 1000), ua: navigator.userAgent.replace(/^Mozilla\/5\.0 /, '').slice(0, 120), dpr: devicePixelRatio,
      vw: innerWidth, vh: innerHeight, S: typeof S !== 'undefined' ? +S.toFixed(4) : null, focus: typeof FOCUS !== 'undefined' ? FOCUS : '', mode: typeof MODE !== 'undefined' ? MODE : '',
      frames: all.length, med: +pct(all, .5).toFixed(1), p90: +pct(all, .9).toFixed(1), max: +(all[all.length - 1] || 0).toFixed(1),
      movingFrames: mv.length, movingMed: +pct(mv, .5).toFixed(1), movingP90: +pct(mv, .9).toFixed(1), over50: all.filter(x => x > 50).length,
      long: long.slice(0, 12), loaf: loaf.sort((a, b) => b.d - a.d).slice(0, 6),
      fn: Object.fromEntries(Object.entries(fn).map(([k, v]) => [k, {n: v.n, ms: Math.round(v.ms), max: Math.round(v.max)}]))
    };
    if (sum.frames > 3){
      try { navigator.sendBeacon('perf', new Blob([JSON.stringify(sum)], {type: 'application/json'})); } catch (_){}
      P.n++;
      box.textContent = `perf #${P.n}  frames ${sum.frames}  median ${sum.med} ms  p90 ${sum.p90}  max ${sum.max}  >50ms ${sum.over50}\n` +
        `moving: ${sum.movingFrames} frames, median ${sum.movingMed} p90 ${sum.movingP90}   S ${sum.S}  dpr ${sum.dpr}`;
    }
  }
  setInterval(report, 4000);
})();
