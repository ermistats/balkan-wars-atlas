/* play.js: day-by-day playback of the wars.
   A bar at the bottom of the map (#playbar) with a date slider and Play. As the date moves:
   - each army route grows from its start to its head along the line, timed by its via points' dates (via_dates_os)
     or evenly between its start and end dates, with a pulsing marker at the head while the army is on the move;
   - battle, naval and landing symbols appear when they happen and pulse while they are being fought;
   - the map stage (held areas, front lines, sieges) follows the date;
   - dates printed on the map appear only once they are reached.
   API for other modules: playOpen(), playClose(), playSetDate(os, {play}), playToggle(), PLAYBACK.on */
'use strict';

const PLAYBACK = {on: false, t: 0, date: '', playing: false, speed: 1, raf: 0, last: 0, routes: [], syms: [], evs: [],
  dateLabels: [], shownDates: -1, stageIdx: -1, prevWar: null, stageWasOn: false, g: null, built: false, layT: 0};
// the whole span of the Events list: from the first alliance treaty (Feb 1912) to the last decision on the islands (Jan 1914)
const PB_START = '1912-02-25', PB_END = '1914-02-05';
// the bar covers only the war being played: the First War from the eve of the war to the Treaty of London, the Second
// from the break-up of the League to the last peace treaty; "both wars" covers everything; a story covers its war and all its steps
const PB_SPANS = {'1': ['1912-09-12', '1913-05-20'], '2': ['1913-05-15', '1913-11-16'], all: [PB_START, PB_END]};
const pbAddD = (os, n) => osOf(dayN(os) + n);
function pbWantSpan(){
  let w = typeof WAR !== 'undefined' ? WAR : 'all', steps = [];
  if (typeof TOUR !== 'undefined' && TOUR.on && TOUR.cur){ const tw = String(TOUR.cur.war || 'all'); w = ['1', '2'].includes(tw) ? tw : 'all'; steps = TOUR.cur.steps.map(s => s.date_os).filter(Boolean); }
  let [a, b] = PB_SPANS[w] || PB_SPANS.all;
  steps.forEach(d => { if (d < a) a = pbAddD(d, -3); if (d > b) b = pbAddD(d, 3); });
  return {w, a: dayN(a), b: dayN(b), key: w + a + b};
}
const pbA = () => PLAYBACK.A ?? dayN(PB_START), pbB = () => PLAYBACK.B ?? dayN(PB_END);
const PB_SPEEDS = [0.5, 1, 2, 4];
const PB_DAYS_PER_SEC = 0.6;            // at 1×; quiet stretches with nothing moving run PB_QUIET× faster
const PB_QUIET = 12;
const DAY = 864e5;
const dayN = os => Date.parse(os + 'T00:00:00Z') / DAY;
const osOf = n => new Date(Math.floor(n + 1e-6) * DAY).toISOString().slice(0, 10);
const pbT = x => (LANG === 'el' ? x[1] : x[0]);

async function initPlay(){
  // the launcher sits in the war pill at the top of the map
  const bar = $('#warbar');
  if (bar && !$('#pbLaunch')){
    const b = document.createElement('button');
    b.id = 'pbLaunch'; b.className = 'pb-launch'; b.title = 'Play the wars day by day'; b.setAttribute('aria-label', 'Play the wars day by day');
    b.innerHTML = '<svg viewBox="0 0 20 20"><path d="M6 4l10 6-10 6z"/></svg><span>Play</span>';
    b.onclick = e => { e.stopPropagation(); bar.classList.remove('open'); PLAYBACK.on ? playClose() : playOpen({play: true}); };
    bar.appendChild(b);
  }
  document.addEventListener('keydown', e => {
    if (!PLAYBACK.on || e.target.closest('input, textarea, select, [contenteditable]') || document.body.classList.contains('touring')) return;
    if (e.code === 'Space'){ e.preventDefault(); playToggle(); }
    else if (e.key === 'Escape') playClose();
  });
  PLAYBACK.t = dayN('1912-10-05');
}

/* ---------------- preparing the data ---------------- */
function pbBuild(){
  if (PLAYBACK.built) return;
  PLAYBACK.built = true;
  // routes
  PLAYBACK.routes = FEATS.filter(fb => fb.l.adv && fb.f.geometry && fb.f.geometry.type === 'LineString').map(fb => {
    const p = fb.f.properties;
    const vd = Array.isArray(p.via_dates_os) ? p.via_dates_os : [];
    const cumOf = c => { const cum = [0]; for (let i = 1; i < c.length; i++) cum.push(cum[i - 1] + Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1])); return cum; };
    const viaAnchors = (c, cum) => { const V = []; (p.via || []).forEach((k, i) => {
      const d = vd[i]; if (!d || !/^\d{4}-\d\d-\d\d$/.test(d)) return;
      const s = pbProject(c, cum, pbPlacePt(k, c)); if (s != null) V.push([dayN(d), s]); }); return V.sort((x, y) => x[0] - y[0]); };
    // which way did the army march? the dated via points decide; without them, an arrowhead drawn at the first point means backwards
    let c = fb.f.geometry.coordinates.map(q => [q[0], q[1]]), cum = cumOf(c), V = viaAnchors(c, cum);
    const back = V.length >= 2 && V[V.length - 1][0] > V[0][0] ? V[V.length - 1][1] < V[0][1] : p.arrow === 'start';
    if (back){ c = c.reverse(); cum = cumOf(c); V = viaAnchors(c, cum); }
    const L = cum[cum.length - 1];
    const t0 = p.date_os_start ? dayN(p.date_os_start) : null, t1 = p.date_os_end ? dayN(p.date_os_end) : t0;
    // time → distance anchors: start, each dated via point projected onto the line, end
    const A = [];
    if (t0 != null) A.push([t0, 0]);
    A.push(...V);
    if (t1 != null) A.push([Math.max(t1, t0 ?? t1) + .999, L]);
    A.sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < A.length; i++) A[i][1] = Math.max(A[i][1], A[i - 1][1]);     // never step backwards
    return {fb, p, c, cum, L, back, t0, t1: t1 != null ? t1 + .999 : null, A, el: null, state: '', s: -1};
  });
  // battles, naval actions, landings: when were they fought?
  PLAYBACK.syms = FEATS.filter(fb => ['battles', 'naval_battles', 'landings'].includes(baseType(fb.l.type)) && fb.el).map(fb => {
    const p = fb.f.properties, evs = (p.event_ids || []).map(i => evById[i]).filter(Boolean);
    let a = null, b = null;
    evs.forEach(e => { const s = e.date_os, t = e.date_os_end || e.date_os; if (s && (!a || s < a)) a = s; if (t && (!b || t > b)) b = t; });
    if (!a){ const ds = (p.label_ids || []).map(i => byId[i]).filter(o => o && o.c === 'D').map(o => printedDate(o.t)).filter(Boolean).sort(); if (ds.length){ a = ds[0]; b = ds[ds.length - 1]; } }
    if (!a && p.date_os){ a = p.date_os; b = p.date_os_end || a; }
    return {fb, a: a ? dayN(a) : null, b: b ? dayN(b) + .999 : null, state: ''};
  });
  // dated events for the ticker and the slider ticks
  PLAYBACK.evs = EVENTS.filter(e => e.date_os && e.date_os >= PB_START && e.date_os <= PB_END)
    .map(e => ({e, a: dayN(e.date_os), b: dayN(e.date_os_end || e.date_os) + .999})).sort((x, y) => x.a - y.a);
  // a marker for each event at its place (eventPoints, panel.js), shown while it happens and briefly after
  const symEv = new Set(PLAYBACK.syms.flatMap(x => x.fb.f.properties.event_ids || []));
  PLAYBACK.marks = [];
  const mg = PLAYBACK.evmG = svgEl('g', {class: 'pb-evms'});
  PLAYBACK.evs.forEach(x => {
    if (symEv.has(x.e.id) || typeof eventPoints !== 'function') return;
    eventPoints(x.e).forEach(p => {
      if (!p || !isFinite(p[0])) return;
      const g = svgEl('g', {class: 'sym pb-evm w' + (+x.e.war || 0)}, mg);
      g.style.setProperty('--x', p[0] + 'px'); g.style.setProperty('--y', p[1] + 'px'); g.style.display = 'none';
      svgEl('circle', {r: 14, class: 'ring'}, g); svgEl('circle', {r: 6.5, class: 'dot'}, g);
      g.onclick = () => { if (moved) return; playPause(); openEvent(x.e); };
      g.onmouseenter = ev => tipHTML(`<div class="c">${esc(dateRange(x.e.date_os, x.e.date_os_end))} O.S.</div><div class="t">${esc(evTitle(x.e))}</div>`, ev);
      g.onmousemove = moveTip; g.onmouseleave = hideTip;
      PLAYBACK.marks.push({x, g, state: ''});
    });
  });
  // the printed dates on the map
  PLAYBACK.dateLabels = LABELS.filter(o => (o.c === 'D' || o.c === 'E') && printedDate(o.t)).map(o => dayN(printedDate(o.t))).sort((a, b) => a - b);
  // the drawing group, above the stage overlay and the normal routes, below the symbols
  PLAYBACK.g = svgEl('g', {id: 'g-play'}); ov.insertBefore(PLAYBACK.g, G.sym);
  PLAYBACK.routes.forEach(r => {
    const st = String(r.p.line_style || ''), cls = st === 'naval' ? ' nav' : st.startsWith('dotted') ? ' dot' : r.fb.l.war === 2 ? ' w2' : '';
    const g = svgEl('g', {class: 'pr' + (st === 'naval' ? ' naval' : '')}, PLAYBACK.g);
    const col = r.fb.l.color || armyCol(r.p.army);
    r.caseEl = svgEl('path', {class: 'adv-case' + cls}, g);
    if (cls === ' dot'){ r.rail = svgEl('path', {class: 'adv-rail'}, g); r.rail.style.stroke = col; }
    r.el = svgEl('path', {class: 'adv' + cls + (r.p.printed === false ? ' added' : '')}, g);
    r.el.style.stroke = col;
    if (cls === ' nav'){ r.caseEl.style.strokeOpacity = '.55'; r.el.style.strokeDasharray = 'calc(12px * var(--k)) calc(4px * var(--k)) calc(2.5px * var(--k)) calc(4px * var(--k))'; }
    if (r.p.arrow && r.p.arrow !== 'none') r.el.setAttribute('marker-end', `url(#ah_${r.fb.l.army})`);
    r.hit = svgEl('path', {class: 'adv-hit'}, g); hookFeat(r.hit, r.fb);
    r.head = svgEl('g', {class: 'sym pl-head'}, g);
    r.head.style.setProperty('--hc', col);
    svgEl('circle', {r: 15, class: 'ring'}, r.head); svgEl('circle', {r: 7.5, class: 'dot'}, r.head);
    r.head.onclick = e => { if (!moved) openFeature(r.fb, e); };
    r.head.onmouseenter = e => tipHTML(`<div class="c">${esc(ARMY_NAME[r.p.army] || r.p.army || '')} · ${pbT(['on the move', 'σε κίνηση'])}</div><div class="t">${esc(tx(r.p, 'formation') || featTitle(r.fb))}</div>`, e);
    r.head.onmousemove = moveTip; r.head.onmouseleave = hideTip;
    r.g = g;
  });
  if (PLAYBACK.evmG) PLAYBACK.g.appendChild(PLAYBACK.evmG);      // the event markers above the routes
}
// a place's point on the canvas: its town symbol, else its main-map label, else its coordinates; the one nearest the line wins
function pbPlacePt(k, c){
  const d = DOSS[k]; if (!d) return null;
  const cands = [];
  (d.label_ids || []).forEach(i => { const o = byId[i]; if (!o || o.a !== 'main') return;
    if (o.town && o.town.f.geometry) cands.push(o.town.f.geometry.coordinates);
    else cands.push([(o.b[0] + o.b[2]) / 2, (o.b[1] + o.b[3]) / 2]); });
  if (isFinite(d.lat) && isFinite(d.lon) && typeof ll2px === 'function' && GEOREF){ const q = ll2px(+d.lon, +d.lat); if (q && isFinite(q[0])) cands.push(q); }
  let best = null, bd = Infinity;
  for (const q of cands){ const r = pbNearest(c, q); if (r && r.d < bd){ bd = r.d; best = q; } }
  return best;
}
function pbNearest(c, q){
  let best = null;
  for (let i = 1; i < c.length; i++){
    const [ax, ay] = c[i - 1], [bx, by] = c[i], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
    const u = clamp(((q[0] - ax) * dx + (q[1] - ay) * dy) / L2, 0, 1), x = ax + u * dx, y = ay + u * dy, d = Math.hypot(q[0] - x, q[1] - y);
    if (!best || d < best.d) best = {d, i, u};
  }
  return best;
}
function pbProject(c, cum, q){
  if (!q) return null;
  const r = pbNearest(c, q); if (!r || r.d > 650) return null;
  return cum[r.i - 1] + r.u * (cum[r.i] - cum[r.i - 1]);
}
// distance along a route reached at time t
function pbDist(r, t){
  const A = r.A; if (!A.length) return r.L;
  if (t < A[0][0]) return -1;
  if (t >= A[A.length - 1][0]) return r.L;
  for (let i = 1; i < A.length; i++) if (t < A[i][0]){
    const [ta, sa] = A[i - 1], [tb, sb] = A[i];
    return sa + (sb - sa) * (tb > ta ? (t - ta) / (tb - ta) : 1);
  }
  return r.L;
}
function pbPartial(r, s){
  const c = r.c, cum = r.cum;
  let d = `M${c[0][0].toFixed(1)},${c[0][1].toFixed(1)}`, head = c[0];
  for (let i = 1; i < c.length; i++){
    if (cum[i] <= s){ d += `L${c[i][0].toFixed(1)},${c[i][1].toFixed(1)}`; head = c[i]; continue; }
    const u = (s - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1);
    head = [c[i - 1][0] + (c[i][0] - c[i - 1][0]) * u, c[i - 1][1] + (c[i][1] - c[i - 1][1]) * u];
    d += `L${head[0].toFixed(1)},${head[1].toFixed(1)}`;
    break;
  }
  return {d, head};
}

/* ---------------- open / close ---------------- */
function playOpen(opts = {}){
  if (!FEATS.length) return;
  pbBuild();
  const sp = pbWantSpan(), respan = sp.key !== PLAYBACK.spanKey;
  if (respan){ PLAYBACK.A = sp.a; PLAYBACK.B = sp.b; PLAYBACK.spanKey = sp.key; if (PLAYBACK.t < sp.a || PLAYBACK.t > sp.b + .999) PLAYBACK.t = sp.a; }
  if (PLAYBACK.on && respan){ pbBar(); PLAYBACK.nowKey = ''; }
  if (!PLAYBACK.on){
    if (!opts.date) PLAYBACK.t = pbA();          // a fresh Play starts at the beginning of the war it covers
    PLAYBACK.on = true;
    PLAYBACK.stageWasOn = STG.on;
    document.body.classList.add('playing');
    G.army.style.display = 'none';
    PLAYBACK.g.style.display = '';
    PLAYBACK.stageIdx = -1; PLAYBACK.shownDates = -1;
    pbBar(); PLAYBACK.nowKey = '';
    // the Events tab lists and highlights the day's facts while playing
    if (!document.body.classList.contains('touring') && typeof setTab === 'function' && TAB !== 'events') setTab('events');
  }
  if (opts.date) PLAYBACK.t = clamp(dayN(opts.date), pbA(), pbB());
  pbApply(true);
  if (opts.play) playStart(); else pbPaint();
}
function playClose(){
  if (!PLAYBACK.on) return;
  playPause();
  PLAYBACK.on = false;
  document.body.classList.remove('playing');
  $('#playbar').hidden = true;
  if (PLAYBACK.g) PLAYBACK.g.style.display = 'none';
  G.army.style.display = '';
  PLAYBACK.syms.forEach(x => { x.fb.el.classList.remove('pl-live', 'pl-past'); x.state = ''; });
  if (typeof applyWar === 'function') applyWar();
  if (!PLAYBACK.stageWasOn && typeof stageOff === 'function') stageOff();
  if (typeof layoutLettering === 'function') layoutLettering();
  const l = $('#pbLaunch'); if (l) l.classList.remove('on');
  if (TAB === 'events') renderTimeline();
}
function playSetDate(os, opts = {}){
  if (!os) return;
  playOpen({date: String(os).slice(0, 10), play: !!opts.play});
  if (!opts.play) playPause();
}
function playToggle(){ PLAYBACK.playing ? playPause() : playStart(); }
function playStart(){
  if (!PLAYBACK.on) return playOpen({play: true});
  if (PLAYBACK.t >= pbB()) PLAYBACK.t = pbA();
  PLAYBACK.playing = true; PLAYBACK.last = performance.now();
  cancelAnimationFrame(PLAYBACK.raf); PLAYBACK.raf = requestAnimationFrame(pbTick);
  pbPaint();
}
function playPause(){ PLAYBACK.playing = false; cancelAnimationFrame(PLAYBACK.raf); PLAYBACK.raf = 0; if (PLAYBACK.on) pbPaint(); }
function pbTick(now){
  if (!PLAYBACK.playing) return;
  const dt = Math.min(.1, (now - PLAYBACK.last) / 1000); PLAYBACK.last = now;
  const busy = PLAYBACK.routes.some(r => r.state === 'act') || PLAYBACK.evs.some(x => PLAYBACK.t >= x.a - .5 && PLAYBACK.t <= x.b + .5);
  PLAYBACK.t += dt * PB_DAYS_PER_SEC * PLAYBACK.speed * (busy ? 1 : PB_QUIET);
  if (PLAYBACK.t >= pbB()){ PLAYBACK.t = pbB(); pbApply(); playPause(); return; }
  pbApply();
  PLAYBACK.raf = requestAnimationFrame(pbTick);
}
function pbJump(dir){
  const t = PLAYBACK.t, L = PLAYBACK.evs.filter(v => v.a >= pbA() && v.a <= pbB());
  const x = dir > 0 ? L.find(v => v.a > Math.floor(t) + .5) : [...L].reverse().find(v => v.a < Math.floor(t) - .5);
  if (x){ PLAYBACK.t = x.a + .02; pbApply(true); }
}

/* ---------------- applying a date ---------------- */
function pbApply(force){
  const t = PLAYBACK.t, date = osOf(t);
  const dayChanged = date !== PLAYBACK.date;
  PLAYBACK.date = date;
  // routes
  for (const r of PLAYBACK.routes){
    const s = pbDist(r, t);
    const st = s < 0 ? 'pre' : s >= r.L - .5 && (r.t1 == null || t >= r.t1) ? 'done' : 'act';
    if (st !== r.state){
      r.state = st;
      r.g.style.display = st === 'pre' ? 'none' : '';
      r.g.classList.toggle('pl-act', st === 'act');
      r.g.classList.toggle('pl-done', st === 'done');
    }
    if (st === 'pre') continue;
    const sq = st === 'done' ? r.L : Math.round(s);
    if (sq === r.s && !force) continue;
    r.s = sq;
    const {d, head} = pbPartial(r, sq);
    r.el.setAttribute('d', d); r.caseEl.setAttribute('d', d); r.hit.setAttribute('d', d); if (r.rail) r.rail.setAttribute('d', d);
    r.head.style.setProperty('--x', head[0] + 'px'); r.head.style.setProperty('--y', head[1] + 'px');
  }
  // event markers: pulsing while the event happens, faint for three days after
  for (const m of PLAYBACK.marks || []){
    const st = t < m.x.a ? 'pre' : t <= m.x.b + .5 ? 'live' : t - m.x.b < 3 ? 'past' : 'pre';
    if (st === m.state && !force) continue;
    m.state = st; m.g.style.display = st === 'pre' ? 'none' : '';
    m.g.classList.toggle('live', st === 'live'); m.g.classList.toggle('past', st === 'past');
  }
  // battle symbols
  for (const x of PLAYBACK.syms){
    const st = x.a == null ? 'past' : t < x.a - .5 ? 'pre' : t <= x.b + 1.5 ? 'live' : 'past';
    if (st === x.state && !force) continue;
    x.state = st;
    x.fb.el.style.display = st === 'pre' ? 'none' : '';
    x.fb.el.classList.toggle('pl-live', st === 'live');
    x.fb.el.classList.toggle('pl-past', st === 'past');
  }
  if (dayChanged || force){
    // the stage of the map at this date
    const arr = STG.list.main || [];
    let idx = arr.length ? 0 : -1; arr.forEach((s, i) => { if (s.date_os && s.date_os <= date) idx = i; });   // before the first stage: the pre-war map
    if (idx >= 0 && idx !== PLAYBACK.stageIdx){ PLAYBACK.stageIdx = idx; showStage('main', idx, {fly: false, noHash: true}); }
    // the dates printed on the map
    let n = 0; const D = PLAYBACK.dateLabels; while (n < D.length && D[n] <= t) n++;
    if (n !== PLAYBACK.shownDates){
      PLAYBACK.shownDates = n;
      clearTimeout(PLAYBACK.layT); PLAYBACK.layT = setTimeout(() => { if (typeof layoutLettering === 'function') layoutLettering(); }, PLAYBACK.playing ? 220 : 0);
    }
    pbPaint();
  } else pbSlider();
}
// used by map.js visible(): a printed date shows once it is reached
function playOkLabel(o){
  if (!PLAYBACK.on || (o.c !== 'D' && o.c !== 'E')) return true;
  const d = printedDate(o.t);
  return !d || d <= PLAYBACK.date;
}

/* ---------------- the bar ---------------- */
function pbWarOf(os){
  if (os < '1912-09-17') return pbT(['Before the war · the Balkan League', 'Πριν από τον πόλεμο · η Βαλκανική Συμμαχία']);
  if (os < '1912-09-30') return pbT(['Mobilisation', 'Επιστράτευση']);
  if (os < '1912-11-20') return pbT(['First Balkan War', 'Α΄ Βαλκανικός πόλεμος']);
  if (os < '1913-01-21') return pbT(['Armistice · sieges go on', 'Ανακωχή · οι πολιορκίες συνεχίζονται']);
  if (os < '1913-05-17') return pbT(['First Balkan War · war resumes', 'Α΄ Βαλκανικός πόλεμος · επανέναρξη']);
  if (os < '1913-06-16') return pbT(['Between the wars', 'Μεταξύ των πολέμων']);
  if (os < '1913-07-18') return pbT(['Second Balkan War', 'Β΄ Βαλκανικός πόλεμος']);
  if (os < '1913-08-01') return pbT(['Armistice · Treaty of Bucharest', 'Ανακωχή · Συνθήκη του Βουκουρεστίου']);
  return pbT(['After the wars · the last treaties', 'Μετά τους πολέμους · οι τελευταίες συνθήκες']);
}
const pbPos = n => ((clamp(n, pbA(), pbB()) - pbA()) / (pbB() - pbA()) * 100).toFixed(2) + '%';
function pbBar(){
  const bar = $('#playbar'); bar.hidden = false;
  const a = pbA(), b = pbB();
  // month ticks; the names of every other month only, outside the wars, where the months are thin on events
  const months = []; for (let y = 1912, m = 2; y < 1914 || m <= 2; m++){ if (m > 12){ m = 1; y++; } const os = `${y}-${String(m).padStart(2, '0')}-01`, n = dayN(os);
    if (n <= a || n >= b) continue; const war = os >= '1912-09-01' && os <= '1913-08-01' || b - a < 400;
    months.push([n, war || m % 2 || m === 1 ? (LANG === 'el' ? MON_EL : MON_EN)[m - 1] + (m === 1 ? ' ' + y : '') : '']); }
  const band = (x, y, cls, t) => dayN(y) <= a || dayN(x) >= b ? '' : `<span class="pb-band ${cls}" style="left:${pbPos(dayN(x))};width:calc(${pbPos(dayN(y))} - ${pbPos(dayN(x))})" title="${esc(t)}"></span>`;
  bar.innerHTML = `
    <div class="pb-row">
      <button class="pb-b pb-play" id="pbPlay" title="Play / pause (Space)" aria-label="Play or pause"></button>
      <div class="pb-date"><b id="pbDate"></b><span id="pbSub"></span></div>
      <div class="pb-ctl">
        <button class="pb-b" data-pbj="-1" title="${pbT(['Previous event', 'Προηγούμενο γεγονός'])}" aria-label="Previous event"><svg viewBox="0 0 20 20"><path d="M5 4v12M16 4 8 10l8 6z"/></svg></button>
        <button class="pb-b" data-pbd="-1" title="${pbT(['One day back', 'Μία μέρα πίσω'])}" aria-label="One day back"><svg viewBox="0 0 20 20"><path d="M12.5 4 6.5 10l6 6"/></svg></button>
        <button class="pb-b" data-pbd="1" title="${pbT(['One day forward', 'Μία μέρα μπροστά'])}" aria-label="One day forward"><svg viewBox="0 0 20 20"><path d="m7.5 4 6 6-6 6"/></svg></button>
        <button class="pb-b" data-pbj="1" title="${pbT(['Next event', 'Επόμενο γεγονός'])}" aria-label="Next event"><svg viewBox="0 0 20 20"><path d="M15 4v12M4 4l8 6-8 6z"/></svg></button>
        <button class="pb-b pb-speed" id="pbSpeed" title="${pbT(['Speed', 'Ταχύτητα'])}"></button>
        <button class="pb-b pb-x" id="pbClose" title="${pbT(['Close the playback', 'Κλείσιμο'])}" aria-label="Close the playback"><svg viewBox="0 0 20 20"><path d="m5 5 10 10M15 5 5 15"/></svg></button>
      </div>
    </div>
    <div class="pb-track" id="pbTrack">
      ${band('1912-09-30', '1912-11-20', 'w1', 'First Balkan War')}${band('1912-11-20', '1913-01-21', 'arm', 'Armistice of Çatalca')}${band('1913-01-21', '1913-05-17', 'w1', 'First Balkan War resumes')}${band('1913-06-16', '1913-07-18', 'w2', 'Second Balkan War')}
      <div class="pb-ticks">${PLAYBACK.evs.filter(x => x.a >= a && x.a <= b).map(x => `<i class="w${x.e.war}" style="left:${pbPos(x.a)}"></i>`).join('')}</div>
      <div class="pb-fill" id="pbFill"></div><div class="pb-knob" id="pbKnob"></div>
      <input type="range" id="pbRange" min="${a}" max="${b}" step="0.05" aria-label="Date">
    </div>
    <div class="pb-months">${months.map(([n, t]) => `<span style="left:${pbPos(n)}"${t ? '' : ' class="tk"'}>${t}</span>`).join('')}</div>
    <div class="pb-now" id="pbNow"></div>`;
  $('#pbPlay').onclick = playToggle;
  $('#pbClose').onclick = playClose;
  $('#pbSpeed').onclick = () => { const i = PB_SPEEDS.indexOf(PLAYBACK.speed); PLAYBACK.speed = PB_SPEEDS[(i + 1) % PB_SPEEDS.length]; pbPaint(); };
  bar.querySelectorAll('[data-pbd]').forEach(x => x.onclick = () => { playPause(); PLAYBACK.t = Math.floor(PLAYBACK.t) + +x.dataset.pbd + .02; PLAYBACK.t = clamp(PLAYBACK.t, a, b); pbApply(true); });
  bar.querySelectorAll('[data-pbj]').forEach(x => x.onclick = () => { playPause(); pbJump(+x.dataset.pbj); });
  const rg = $('#pbRange');
  rg.oninput = () => { if (PLAYBACK.playing) playPause(); PLAYBACK.t = +rg.value; pbApply(); };
  const l = $('#pbLaunch'); if (l) l.classList.add('on');
}
function pbSlider(){
  const rg = $('#pbRange'); if (!rg) return;
  if (document.activeElement !== rg) rg.value = PLAYBACK.t;
  const p = pbPos(PLAYBACK.t);
  $('#pbFill').style.width = p; $('#pbKnob').style.left = p;
}
function pbPaint(){
  if (!PLAYBACK.on || !$('#pbPlay')) return;
  const os = PLAYBACK.date || osOf(PLAYBACK.t);
  $('#pbPlay').innerHTML = PLAYBACK.playing ? '<svg viewBox="0 0 20 20"><path d="M6 4h3v12H6zM11 4h3v12h-3z"/></svg>' : '<svg viewBox="0 0 20 20"><path d="M6 4l10 6-10 6z"/></svg>';
  $('#pbPlay').classList.toggle('on', PLAYBACK.playing);
  $('#pbDate').innerHTML = `${esc(fmtD(os, LANG))} <i>O.S.</i>`;
  const moving = PLAYBACK.routes.filter(r => r.state === 'act').length;
  $('#pbSub').textContent = `${fmtD(gregOf(os), LANG)} · ${pbWarOf(os)}${moving ? ' · ' + moving + ' ' + pbT(moving === 1 ? ['army moving', 'στρατός σε κίνηση'] : ['armies moving', 'στρατοί σε κίνηση']) : ''}`;
  $('#pbSpeed').textContent = PLAYBACK.speed + '×';
  pbSlider();
  if (typeof tlSync === 'function') tlSync(os);
  // what is happening today, else what happened last (within a week)
  const t = PLAYBACK.t, now = PLAYBACK.evs.filter(x => t >= x.a && t <= x.b + .02);
  let list = now.slice(-7), ago = false;
  if (!list.length){ const prev = PLAYBACK.evs.filter(x => x.a <= t && t - x.b < 7); list = prev.slice(-1); ago = !!list.length; }
  const key = LANG + (ago ? 'a' : 'n') + list.map(x => x.e.id).join();
  if (key === PLAYBACK.nowKey) return;
  PLAYBACK.nowKey = key;
  $('#pbNow').innerHTML = list.length ? list.map(x => `<button class="pb-ev w${x.e.war}${ago ? ' ago' : ''}" data-pbev="${esc(x.e.id)}"><i></i><b>${esc(evTitle(x.e))}</b>${(LANG === 'el' ? x.e.result_el : x.e.result) ? `<span>${esc(LANG === 'el' ? x.e.result_el : x.e.result)}</span>` : ''}</button>`).join('')
    : `<span class="pb-quiet">${pbT(['No major events on this day', 'Κανένα σημαντικό γεγονός αυτή τη μέρα'])}</span>`;
  $('#pbNow').querySelectorAll('[data-pbev]').forEach(b => b.onclick = () => { playPause(); openEvent(evById[b.dataset.pbev]); });
}
