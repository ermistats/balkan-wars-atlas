/* play.js: the timeline dock (#timeline > #playbar) and the day-by-day playback of the wars.
   The dock is always there along the bottom of the map (a strip above the sheet on phones). Idle it shows the span of
   the chosen war: the phases as bands, the events as clustered marks, the map snapshots as diamonds, a rail to scrub,
   the war switch (#warbar, war.js) and the Events list button (the drawer, stages.js renderTimeline). Pressing play or
   touching the rail starts the playback (PLAYBACK.on: the map shows one day). As the date moves:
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
  PLAYBACK.t = dayN('1912-10-05');
  const bar = $('#playbar'); if (!bar) return;
  pbBuild();                       // the dock needs the dated events; the drawing groups stay hidden until a playback starts
  pbBar();
  bar.hidden = false;
  pbWire(bar);
  // 3.19: the Χρονολόγιο button opens the timeline as the other ways in do: the panel folds away, the Events list opens
  const sh = $('#tlShow'); if (sh) sh.onclick = () => { tlDock(true); if (!isNarrow() && typeof setSide === 'function') setSide(false); if (typeof tlOpenList === 'function') tlOpenList(true); };
  // Esc closes the dock's own layers first (popover, war menu, drawer): window capture, registered before tours.js
  addEventListener('keydown', tlEscCapture, true);
  document.addEventListener('keydown', e => {
    if (!PLAYBACK.on || (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]') && !(e.key === 'Escape' && e.target.type === 'range')) || document.body.classList.contains('touring')) return;
    if (e.code === 'Space'){ e.preventDefault(); playToggle(); }
    else if (e.key === 'Escape' && !TL.escTools && !TL.escTour){ playClose(); e.preventDefault(); }   // Map tools or a story took this Esc; the panel's Esc waits for the next one
  });
  // the track's marks are laid out in pixels: a new width lays them out again (never per frame)
  if (typeof ResizeObserver === 'function'){
    let w0 = 0, raf = 0;
    // the bar and the marks lane: on phones the lane changes width between the idle and playing strip
    const ro = new ResizeObserver(() => { const m = $('#tlMarks'), w = bar.clientWidth + ':' + (m ? m.clientWidth : 0); if (w === w0) return; w0 = w;
      cancelAnimationFrame(raf); raf = requestAnimationFrame(() => tlBuildTrack()); });
    ro.observe(bar); TL.ro = ro; if ($('#tlMarks')) ro.observe($('#tlMarks'));
  }
}
// Esc, capture phase: the topmost layer of the dock closes, and only then is the key used up
function tlEscCapture(e){
  if (e.key !== 'Escape') return;
  TL.escTools = document.body.classList.contains('tools-on'); TL.escTour = document.body.classList.contains('touring');
  const t = e.target;
  if (t && t.id === 'evSearch' && t.value) return;            // the search box clears itself first (stages.js)
  const dd = $('#tlFronts'), wb = $('#warbar');
  let done = true;
  if (TL.listOpen && dd && !dd.hidden){ dd.hidden = true; $('#tlFrontBtn').setAttribute('aria-expanded', 'false'); }
  else if (!$('#tlPop').hidden) tlPopClose();
  else if (wb && wb.classList.contains('open')) wb.classList.remove('open');
  else if (TL.listOpen) tlOpenList(false);
  else done = false;
  if (!done) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const a = document.activeElement; if (a && a.closest && a.closest('#timeline')) a.blur();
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
      g.onmouseenter = ev => tipHTML(`<div class="c">${esc(dateRange(x.e.date_os, x.e.date_os_end))} π.η.</div><div class="t">${esc(evTitle(x.e))}</div>`, ev);
      g.onmousemove = moveTip; g.onmouseleave = hideTip;
      PLAYBACK.marks.push({x, g, state: ''});
    });
  });
  // the printed dates on the map
  PLAYBACK.dateLabels = LABELS.filter(o => (o.c === 'D' || o.c === 'E') && printedDate(o.t)).map(o => dayN(printedDate(o.t))).sort((a, b) => a - b);
  // the drawing group, above the stage overlay and the normal routes, below the symbols
  PLAYBACK.g = svgEl('g', {id: 'g-play'}); ov.insertBefore(PLAYBACK.g, G.sym);
  PLAYBACK.g.style.display = PLAYBACK.on ? '' : 'none';         // built at boot for the dock: shown only while playing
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

/* ---------------- the dock shown or hidden ---------------- */
// 3.17: the map opens without the dock (body.tl-off); the Χρονολόγιο button on the map (#tlShow) brings it up, the
// chevron at the end of its row hides it again (closing a playback and the Events drawer first). A playback, the
// Events drawer or a story bring it up on their own.
const tlDockOn = () => !document.body.classList.contains('tl-off');
function tlDock(open){
  const on = tlDockOn();
  if (open === undefined) open = !on;
  if (!!open === on) return;
  if (!open){ if (PLAYBACK.on) playClose(); if (TL.listOpen) tlOpenList(false); tlPopClose(); const wb = $('#warbar'); if (wb) wb.classList.remove('open'); }
  document.body.classList.toggle('tl-off', !open);
  if (open) requestAnimationFrame(() => { tlBuildTrack(true); if (PLAYBACK.on) pbPaint(); else pbIdlePaint(); });   // the lane had no width while hidden
  else { const b = $('#tlShow'); if (b && document.activeElement && document.activeElement.closest && document.activeElement.closest('#timeline')) b.focus(); }
}

/* ---------------- open / close ---------------- */
function playOpen(opts = {}){
  if (!FEATS.length) return;
  tlDock(true);
  pbBuild();
  const sp = pbWantSpan(), respan = sp.key !== PLAYBACK.spanKey;
  if (respan){ PLAYBACK.A = sp.a; PLAYBACK.B = sp.b; PLAYBACK.spanKey = sp.key; if (PLAYBACK.t < sp.a || PLAYBACK.t > sp.b + .999) PLAYBACK.t = sp.a; }
  const was = PLAYBACK.on;
  if (!PLAYBACK.on){
    if (!opts.date) PLAYBACK.t = pbA();          // a fresh Play starts at the beginning of the war it covers
    PLAYBACK.on = true;
    PLAYBACK.stageWasOn = STG.on;
    document.body.classList.add('playing');
    G.army.style.display = 'none';
    PLAYBACK.g.style.display = '';
    PLAYBACK.stageIdx = -1; PLAYBACK.shownDates = -1;
    PLAYBACK.nowKey = '';
  }
  // the dock is the same DOM idle and playing (CSS shows the playing controls): it is rebuilt only for a new span,
  // so a drag on the rail that starts the playback keeps going
  if (respan || !$('#pbPlay')){ pbBar(); PLAYBACK.nowKey = ''; }
  else if (!was) tlDockState();
  if (opts.date) PLAYBACK.t = clamp(dayN(opts.date), pbA(), pbB());
  pbApply(true);
  if (opts.play) playStart(); else pbPaint();
}
function playClose(){
  if (typeof zoomOutChip === "function") zoomOutChip(false);
  if (!PLAYBACK.on) return;
  playPause();
  PLAYBACK.on = false;
  document.body.classList.remove('playing');
  if (PLAYBACK.g) PLAYBACK.g.style.display = 'none';
  G.army.style.display = '';
  PLAYBACK.syms.forEach(x => { x.fb.el.classList.remove('pl-live', 'pl-past'); x.state = ''; });
  if (typeof applyWar === 'function') applyWar();
  if (!PLAYBACK.stageWasOn && typeof stageOff === 'function') stageOff();
  if (typeof layoutLettering === 'function') layoutLettering();
  pbBar();                                       // the dock stays: idle again, over the span of the war chosen
  if (TL.listOpen) renderTimeline();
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
function playPause(){ PLAYBACK.playing = false; PLAYBACK.holdUntil = 0; document.body.classList.toggle('pb-hold', false); cancelAnimationFrame(PLAYBACK.raf); PLAYBACK.raf = 0; if (PLAYBACK.on) pbPaint(); }
// 3.17: the playback stops for a moment on each day that starts an event (longer for a day with several), so its row
// in the Events list can open with a short description (stages.js tlSync); the pause is shorter at a higher speed
const PB_HOLD_MS = 2400, PB_HOLD_MORE = 1100, PB_HOLD_MAX = 6000;
function pbTick(now){
  if (!PLAYBACK.playing) return;
  const dt = Math.min(.1, (now - PLAYBACK.last) / 1000); PLAYBACK.last = now;
  if (PLAYBACK.holdUntil){
    if (now < PLAYBACK.holdUntil){ PLAYBACK.raf = requestAnimationFrame(pbTick); return; }
    PLAYBACK.holdUntil = 0; document.body.classList.toggle('pb-hold', false);
  }
  // slow while an army moves; an event no longer slows the days it lasts (its first day gets the pause instead)
  const busy = PLAYBACK.routes.some(r => r.state === 'act');
  const t0 = PLAYBACK.t, t1 = t0 + dt * PB_DAYS_PER_SEC * PLAYBACK.speed * (busy ? 1 : PB_QUIET);
  // the first event day reached in this step (not the day just held): stop on it
  const x = PLAYBACK.evs.find(v => v.a >= t0 - 1e-6 && v.a <= t1 && v.a >= pbA() && v.a <= pbB() && Math.floor(v.a) !== PLAYBACK.holdDay);
  if (x){
    const n = PLAYBACK.evs.filter(v => Math.floor(v.a) === Math.floor(x.a)).length;
    PLAYBACK.t = x.a + .02; PLAYBACK.holdDay = Math.floor(x.a);
    PLAYBACK.holdUntil = now + Math.min(PB_HOLD_MAX, PB_HOLD_MS + PB_HOLD_MORE * (n - 1)) / PLAYBACK.speed;
    document.body.classList.toggle('pb-hold', true);
    pbApply();
    PLAYBACK.raf = requestAnimationFrame(pbTick);
    return;
  }
  PLAYBACK.t = t1;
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
const PB_IC = {
  play: '<svg class="i-play" viewBox="0 0 20 20"><path d="M6 4l10 6-10 6z"/></svg>',
  pause: '<svg class="i-pause" viewBox="0 0 20 20"><path d="M6 4h3v12H6zM11 4h3v12h-3z"/></svg>',
  list: '<svg viewBox="0 0 20 20"><path d="M7.5 5.5h9M7.5 10h9M7.5 14.5h9M3.6 5.5h.1M3.6 10h.1M3.6 14.5h.1"/></svg>',
  find: '<svg viewBox="0 0 20 20"><circle cx="8.5" cy="8.5" r="5.5"/><path d="m13 13 4.5 4.5"/></svg>'
};
// a span in months: "Σεπ 1912 – Μαΐ 1913"
function pbMonSpan(a, b){
  const M = LANG === 'el' ? MON_EL : MON_EN, [y1, m1] = a.split('-'), [y2, m2] = b.split('-');
  if (y1 !== y2) return `${M[+m1 - 1]} ${y1} – ${M[+m2 - 1]} ${y2}`;
  return m1 === m2 ? `${M[+m1 - 1]} ${y1}` : `${M[+m1 - 1]} – ${M[+m2 - 1]} ${y2}`;
}
// the phases (history/phases.json): which one holds a day, its war, its short and long names
const tlPhOf = os => PHASES.find(p => (!p.date_os_start || os >= p.date_os_start) && (!p.date_os_end || os <= p.date_os_end)) || null;
const tlPhWar = p => +p.war === 1 || +p.war === 2 ? +p.war : 0;
// war 0 (before, between and after the wars): Φ(άση)·7, so no band reads as a bare number
const tlPhShort = p => (tlPhWar(p) === 1 ? 'Α΄·' : tlPhWar(p) === 2 ? 'Β΄·' : T2('Ph·', 'Φ·')) + (p.order ?? '');
const tlPhKick = p => (tlPhWar(p) === 1 ? 'Α΄ · ' : tlPhWar(p) === 2 ? 'Β΄ · ' : '') + T2('Phase', 'Φάση') + ' ' + (p.order ?? '');

// The dock's body: built for a span (the war chosen, or a story's span) and the language; idle and playing share it
// (body.playing shows the playing controls, the knob and the playhead), so starting a playback never rebuilds it.
function pbBar(){
  const bar = $('#playbar'); if (!bar) return;
  bar.hidden = false;
  if (!PLAYBACK.on){ const sp = pbWantSpan(); PLAYBACK.A = sp.a; PLAYBACK.B = sp.b; PLAYBACK.spanKey = sp.key; }
  const a = pbA(), b = pbB();
  // month ticks; the names of every other month only, outside the wars, where the months are thin on events
  const months = []; for (let y = 1912, m = 2; y < 1914 || m <= 2; m++){ if (m > 12){ m = 1; y++; } const os = `${y}-${String(m).padStart(2, '0')}-01`, n = dayN(os);
    if (n <= a || n >= b) continue; const war = os >= '1912-09-01' && os <= '1913-08-01' || b - a < 400;
    months.push([n, war || m % 2 || m === 1 ? (LANG === 'el' ? MON_EL : MON_EN)[m - 1] + (m === 1 ? ' ' + y : '') : '']); }
  const wb = $('#warbar'); if (wb) wb.remove();                 // kept across the rebuild (war.js wired it)
  const find = T2('Search events', 'Αναζήτηση γεγονότων');
  bar.innerHTML = `
    <div class="tl-row">
      <button class="pb-b pb-play" id="pbPlay" type="button" title="Αναπαραγωγή / παύση (Space)" aria-label="Αναπαραγωγή ή παύση">${PB_IC.play}${PB_IC.pause}</button>
      <div class="pb-date"><b id="pbDate"><span id="pbDay"></span> <i>π.η.</i></b><span id="pbSub"></span></div>
      <div class="tl-phase" id="tlPhase" hidden><span></span><b></b></div>
      <div class="pb-now" id="pbNow"></div>
      <span class="tl-sp"></span>
      <div class="pb-ctl">
        <button class="pb-b" type="button" data-pbj="-1" title="${pbT(['Προηγούμενο γεγονός', 'Προηγούμενο γεγονός'])}" aria-label="Προηγούμενο γεγονός"><svg viewBox="0 0 20 20"><path d="M5 4v12M16 4 8 10l8 6z"/></svg></button>
        <button class="pb-b" type="button" data-pbd="-1" title="${pbT(['Μία μέρα πίσω', 'Μία μέρα πίσω'])}" aria-label="Μία μέρα πίσω"><svg viewBox="0 0 20 20"><path d="M12.5 4 6.5 10l6 6"/></svg></button>
        <button class="pb-b" type="button" data-pbd="1" title="${pbT(['Μία μέρα μπροστά', 'Μία μέρα μπροστά'])}" aria-label="Μία μέρα μπροστά"><svg viewBox="0 0 20 20"><path d="m7.5 4 6 6-6 6"/></svg></button>
        <button class="pb-b" type="button" data-pbj="1" title="${pbT(['Επόμενο γεγονός', 'Επόμενο γεγονός'])}" aria-label="Επόμενο γεγονός"><svg viewBox="0 0 20 20"><path d="M15 4v12M4 4l8 6-8 6z"/></svg></button>
        <button class="pb-b pb-speed" type="button" id="pbSpeed" title="${pbT(['Speed', 'Ταχύτητα'])}"></button>
        <button class="pb-b pb-x" type="button" id="pbClose" title="${pbT(['Κλείσιμο της αναπαραγωγής', 'Κλείσιμο'])}" aria-label="Κλείσιμο της αναπαραγωγής"><svg viewBox="0 0 20 20"><path d="m5 5 10 10M15 5 5 15"/></svg></button>
      </div>
      <button class="tl-listb" id="tlListBtn" type="button" aria-controls="pane-events" aria-expanded="false">${PB_IC.list}<span>${esc(TAB_NAME.events)}</span><em id="tlListN"></em></button>
      <button class="pb-b tl-find" id="tlFind" type="button" title="${esc(find)}" aria-label="${esc(find)}">${PB_IC.find}</button>
      <button class="pb-b tl-hide" id="tlHide" type="button" title="${T2('Hide the timeline', 'Απόκρυψη του χρονολογίου')}" aria-label="${T2('Hide the timeline', 'Απόκρυψη του χρονολογίου')}"><svg viewBox="0 0 20 20"><path d="m5 8 5 5 5-5"/></svg></button>
    </div>
    <div class="pb-track tl-track" id="pbTrack">
      <button class="tl-edge" type="button" data-tledge="-1" title="${T2('Earlier', 'Νωρίτερα')}" hidden></button>
      <button class="tl-edge" type="button" data-tledge="1" title="${T2('Later', 'Αργότερα')}" hidden></button>
      <div class="tl-in">
        <div class="tl-lane tl-bands" id="tlBands"></div>
        <div class="tl-lane tl-marks" id="tlMarks"></div>
        <div class="tl-scrub">
          <div class="tl-rail"><div class="pb-fill" id="pbFill"></div></div>
          <div class="pb-months">${months.map(([n, t]) => `<span style="left:${pbPos(n)}"${t ? '' : ' class="tk"'}>${t}</span>`).join('')}</div>
          <div class="pb-knob" id="pbKnob"></div>
          <input type="range" id="pbRange" min="${a}" max="${b}" step="0.05" aria-label="Ημερομηνία">
        </div>
        <div class="tl-head" id="tlHead"></div>
      </div>
    </div>`;
  if (wb) $('#tlListBtn').before(wb);
  const rg = $('#pbRange');
  rg.value = PLAYBACK.on ? PLAYBACK.t : a;
  // idle, a touch on the rail starts the playback at that day, paused; the same drag then scrubs on
  rg.oninput = () => {
    const v = +rg.value;
    if (!PLAYBACK.on){ playOpen({date: osOf(v)}); PLAYBACK.t = v; pbApply(); return; }
    if (PLAYBACK.playing) playPause();
    PLAYBACK.t = v; pbApply();
  };
  PLAYBACK.el = {rg, fill: $('#pbFill'), knob: $('#pbKnob'), head: $('#tlHead')};
  PLAYBACK.nowKey = ''; PLAYBACK.phKey = null; TL.trackKey = '';
  if (TL.ro) TL.ro.observe($('#tlMarks'));                    // the lane is new after a rebuild
  tlBuildTrack(true);
  tlDockState();
}
// idle ⇄ playing: only paint (the DOM is the same)
function tlDockState(){
  if (PLAYBACK.on) pbPaint(); else pbIdlePaint();
  tlSyncListBtn();
}
// the delegated handlers of the dock (bound once: #playbar is rebuilt inside, never replaced)
function pbWire(bar){
  bar.addEventListener('click', e => {
    // phone: a tap in the marks lane between two marks takes the nearest one (within a bin and a half)
    const lane = isNarrow() && !e.target.closest('button') && e.target.closest('#tlMarks');
    if (lane && TL.cl && TL.cl.length){
      const x = e.clientX - lane.getBoundingClientRect().left, near = Math.max(24, (parseFloat(lane.style.getPropertyValue('--bw')) || 16) * 1.5);
      let best = -1, bd = Infinity; TL.cl.forEach((c, i) => { const d = Math.abs(c.x - x); if (d < bd){ bd = d; best = i; } });
      if (best >= 0 && bd <= near){ const c = TL.cl[best]; return c.evs.length === 1 ? tlOpenEvent(c.evs[0]) : tlPopToggle('c', best, c.el); }
      return;
    }
    const t = e.target.closest('button'); if (!t || !bar.contains(t) || t.closest('#warbar')) return;
    const d = t.dataset;
    if (t.id === 'pbPlay'){ const keep = !$('#tlZoomOut').hidden; if (!PLAYBACK.playing && !keep && typeof viewHomeIfClose === 'function') viewHomeIfClose(); return PLAYBACK.on ? playToggle() : playOpen({play: true}); }
    if (t.id === 'pbClose') return playClose();
    if (t.id === 'pbSpeed'){ const i = PB_SPEEDS.indexOf(PLAYBACK.speed); PLAYBACK.speed = PB_SPEEDS[(i + 1) % PB_SPEEDS.length]; return pbPaint(); }
    if (t.id === 'tlListBtn') return tlOpenList();
    if (t.id === 'tlFind') return tlFind();
    if (t.id === 'tlHide') return tlDock(false);
    if (d.pbd){ playPause(); PLAYBACK.t = clamp(Math.floor(PLAYBACK.t) + +d.pbd + .02, pbA(), pbB()); return pbApply(true); }
    if (d.pbj){ playPause(); return pbJump(+d.pbj); }
    if (d.pbev) return tlOpenEvent(evById[d.pbev]);
    if (d.tlc != null){ const c = (TL.cl || [])[+d.tlc]; if (!c) return; return c.evs.length === 1 ? tlOpenEvent(c.evs[0]) : tlPopToggle('c', +d.tlc, t); }
    if (d.tledge) return tlPopToggle('e', +d.tledge, t);
    if (d.tlph) return tlPopToggle('ph', d.tlph, t);
    if (d.tlstage){ const s = STG.byId[d.tlstage]; if (!s) return; const i = STG.list[s.area].indexOf(s);
      return STG.on && STG.area === s.area && STG.idx === i ? stageOff() : showStage(s.area, i); }
  });
  // mouse only: a cluster previews its events after 150 ms; a band names its phase in the readout (idle)
  bar.addEventListener('pointerover', e => {
    if (e.pointerType !== 'mouse') return;
    const c = e.target.closest('.tl-c, .tl-band, .tl-edge'); if (!c) return;
    if (c.classList.contains('tl-band')){ if (!PLAYBACK.on) tlPhaseShow(phById[c.dataset.tlph]); return; }
    clearTimeout(TL.outT);
    if (TL.pop && TL.pop.pinned) return;
    clearTimeout(TL.hovT);
    TL.hovT = setTimeout(() => {
      if ((TL.pop && TL.pop.pinned) || !c.isConnected || !c.matches(':hover')) return;
      if (c.dataset.tlc != null) tlPopOpen('c', +c.dataset.tlc, c, false); else tlPopOpen('e', +c.dataset.tledge, c, false);
    }, 150);
  });
  bar.addEventListener('pointerout', e => {
    if (e.pointerType !== 'mouse') return;
    const c = e.target.closest('.tl-c, .tl-band, .tl-edge'); if (!c || (e.relatedTarget && c.contains(e.relatedTarget))) return;
    if (c.classList.contains('tl-band')){ if (!PLAYBACK.on) tlPhaseShow(null); return; }
    clearTimeout(TL.hovT); tlPopHoverOut();
  });
}

/* ---------------- the track: phase bands, map snapshots, event clusters ---------------- */
// rebuilt for a new span, width, language or filter only (never per frame, never per day)
function tlBuildTrack(force){
  const bands = $('#tlBands'), marks = $('#tlMarks'); if (!bands || !marks) return;
  const W = marks.clientWidth;
  if (!W){ TL.trackKey = ''; return; }                          // hidden (phone, full sheet): built when it shows again
  const key = [PLAYBACK.spanKey, Math.round(W), TL.q, TL.army, TL.verd, TL.front, LANG].join('|');
  if (!force && key === TL.trackKey) return;
  TL.trackKey = key;
  const a = pbA(), b = pbB(), span = (b - a) || 1, pct = x => (x * 100).toFixed(3) + '%';
  // lane A: the phases, coloured by war; their short name when there is room, the title too when there is more
  bands.innerHTML = PHASES.map(p => {
    const s = p.date_os_start ? dayN(p.date_os_start) : a, e = p.date_os_end ? dayN(p.date_os_end) + 1 : b + 1;
    if (e <= a || s >= b) return '';
    const x0 = (Math.max(s, a) - a) / span, x1 = (Math.min(e, b) - a) / span, px = (x1 - x0) * W, t = stageTxt(p, 'title');
    const lab = '';      // 3.14: the bands carry no text (their name shows in the head on hover and while playing)
    return `<button class="tl-band w${tlPhWar(p)}" type="button" data-tlph="${esc(p.id)}" style="left:${pct(x0)};width:${pct(x1 - x0)}" aria-label="${esc(tlPhKick(p) + ' · ' + t)}">${lab ? `<span>${lab}</span>` : ''}</button>`;
  }).join('') + (STG.list.main || []).map(s => {
    if (!s.date_os) return ''; const n = dayN(s.date_os); if (n < a || n > b) return '';
    return `<button class="tl-stg" type="button" data-tlstage="${esc(s.id)}" style="left:${pbPos(n)}" title="${esc(T2('Map snapshot', 'Ο χάρτης') + ' · ' + fmtD(s.date_os, LANG) + ' · ' + stageTxt(s, 'title'))}"></button>`;
  }).join('');
  // lane B: the events that pass the drawer's filters, bucketed by pixel; those outside the span go to the end buckets
  const pre = [], post = [], ins = [];
  for (const e of EVENTS){
    if (!e.date_os || !tlPass(e) || (TL.front !== 'all' && tlFront(e) !== TL.front)) continue;
    const n = dayN(e.date_os);
    if (n < a) pre.push(e); else if (n > b + .999) post.push(e); else ins.push({e, n, x: (n - a) / span * W});
  }
  const byDate = (p, q) => p.date_os.localeCompare(q.date_os) || String(p.date_os_end || '').localeCompare(String(q.date_os_end || ''));
  ins.sort((p, q) => p.n - q.n || byDate(p.e, q.e)); pre.sort(byDate); post.sort(byDate);
  // the end buckets ("‹ 11", "55 ›") sit in the track's side padding and reach into the lane: the marks keep clear of them
  // (a mark at the very edge moves in by a few pixels; measured once per rebuild, never per frame)
  const hot = tlFiltered();      // a search or a filter: results outside the span stand out at the ends
  const edge = (d, L) => { const x = $(`#pbTrack [data-tledge="${d}"]`); if (!x) return 0; x.hidden = !L.length || !hot;      // 3.14: only when a search or filter has results outside the span x.textContent = d < 0 ? `‹ ${L.length}` : `${L.length} ›`; x.classList.toggle('hot', hot && !!L.length);
    if (!L.length || !x.offsetWidth) return 0; const pad = parseFloat(getComputedStyle($('#pbTrack'))[d < 0 ? 'paddingLeft' : 'paddingRight']) || 0;
    return Math.max(0, x.offsetWidth - pad + 15); };   // + half the widest mark (12) + 3 px of air
  const lo = edge(-1, pre), hi = W - edge(1, post);
  if (hi > lo) ins.forEach(it => { it.x = clamp(it.x, lo, hi); });
  // desktop: pixel buckets (12 px), then neighbours whose marks would overlap are merged. Phone: fixed bins of about
  // 16 px across the strip, one mark (with its count) per bin that holds events, so each is a fair touch target and a
  // dense month never swallows its neighbours
  const narrow = isNarrow(), bucket = 6, wOf = () => 6;      // 3.14: thin bars (a histogram), not badges
  const nb = Math.max(1, Math.floor(W / 16)), bw = W / nb;
  const CL = []; let c = null;
  const add = (c, it) => { c.evs.push(it.e); c.xs += it.x; c.b = Math.max(c.b, dayN(it.e.date_os_end || it.e.date_os)); c.w[tlWarOf(it.e)]++; c.x = c.xs / c.evs.length; };
  if (narrow){
    const B = [];
    for (const it of ins){ const i = clamp(Math.floor(it.x / bw), 0, nb - 1); if (!B[i]) B[i] = {x0: it.x, xs: 0, evs: [], a: it.n, b: it.n, w: [0, 0, 0]}; add(B[i], it); }
    B.forEach((c, i) => { if (c){ c.x = (i + .5) * bw; CL.push(c); } });
    marks.style.setProperty('--bw', bw.toFixed(2) + 'px');
  } else for (const it of ins){
    if (!c || it.x - c.x0 > bucket){ c = {x0: it.x, xs: 0, evs: [], a: it.n, b: it.n, w: [0, 0, 0]}; CL.push(c); }
    add(c, it);
  }
  for (let i = 1; i < CL.length && !narrow; i++){
    const p = CL[i - 1], q = CL[i];
    if (q.x - p.x >= (wOf(p) + wOf(q)) / 2 + 2) continue;
    p.evs.push(...q.evs); p.xs += q.xs; p.b = Math.max(p.b, q.b); p.w = p.w.map((v, j) => v + q.w[j]); p.x = p.xs / p.evs.length;
    CL.splice(i, 1); i = Math.max(0, i - 2);
  }
  CL.forEach(c => { c.war = c.w[2] > c.w[1] ? 2 : 1; c.now = false; c.sel = false; });
  const rng = ins.filter(it => it.e.date_os_end && it.e.date_os_end > it.e.date_os).map(it => {
    const x1 = (Math.min(dayN(it.e.date_os_end) + 1, b) - a) / span * W;
    return `<i class="tl-rng w${tlWarOf(it.e)}" style="left:${pct(it.x / W)};width:${pct(Math.max(2, x1 - it.x) / W)}"></i>`;
  }).join('');
  marks.innerHTML = rng + CL.map((c, i) => {
    const one = c.evs.length === 1, e = c.evs[0], k = one ? tlKind(e) : '';
    const lab = one ? `${fmtD(e.date_os, LANG)} · ${evTitle(e)}` : `${c.evs.length} ${T2('events', 'γεγονότα')} · ${dateRange(c.evs[0].date_os, c.evs[c.evs.length - 1].date_os, LANG)}`;
    const nc = c.evs.length >= 10 ? 4 : c.evs.length >= 4 ? 3 : c.evs.length >= 2 ? 2 : 1;
    return `<button class="tl-c n${nc} w${c.war}${one ? ' k-' + k : ' multi'}" type="button" data-tlc="${i}" style="left:${pct(c.x / W)}" aria-label="${esc(lab)}">${one ? TL_ICON[k] : `<b>${c.evs.length}</b>`}</button>`;
  }).join('');
  const els = marks.querySelectorAll('.tl-c'); CL.forEach((c, i) => c.el = els[i]);
  TL.cl = CL; TL.pre = pre; TL.post = post; TL.dockN = ins.length;
  if (TL.pop && TL.pop.kind !== 'ph') tlPopClose();            // its cluster is gone
  tlStageMarks(); tlNowMarks(); tlMarkSel();
  if (!PLAYBACK.on) pbIdlePaint();
}
// the shown day's cluster (class toggles only: pbPaint runs this once per day)
function tlNowMarks(){
  const on = PLAYBACK.on, t = Math.floor(PLAYBACK.t);
  for (const c of TL.cl || []){ const now = on && t >= c.a && t <= c.b; if (now !== c.now){ c.now = now; c.el && c.el.classList.toggle('now', now); } }
}
function tlMarkSel(){
  for (const c of TL.cl || []){ const s = !!TL.sel && c.evs.some(e => e.id === TL.sel); if (s !== c.sel){ c.sel = s; c.el && c.el.classList.toggle('sel', s); } }
}
function tlStageMarks(){
  const cur = STG.on && STG.cur ? STG.cur.s.id : '';
  $$('#tlBands .tl-stg').forEach(b => b.classList.toggle('on', b.dataset.tlstage === cur));
}
// the phase readout: the shown day's phase while playing, the hovered band's when idle
function tlPhaseShow(p){
  const el = $('#tlPhase'); if (!el) return;
  const key = p ? p.id + LANG : '';
  if (key === PLAYBACK.phKey) return;
  PLAYBACK.phKey = key; el.hidden = !p;
  if (!p) return;
  el.className = 'tl-phase w' + tlPhWar(p);
  el.children[0].textContent = tlPhKick(p); el.children[1].textContent = stageTxt(p, 'title');
}

function pbSlider(){
  const E = PLAYBACK.el; if (!E || !E.rg.isConnected) return;
  if (document.activeElement !== E.rg) E.rg.value = PLAYBACK.t;
  const p = pbPos(PLAYBACK.t);
  E.fill.style.width = p; E.knob.style.left = p; E.head.style.left = p;
}
// idle: the span of the war and what it holds
function pbIdlePaint(){
  if (PLAYBACK.on || !$('#pbPlay')) return;
  const a = osOf(pbA()), b = osOf(pbB());
  $('#pbPlay').classList.remove('on');
  $('#pbDay').textContent = pbMonSpan(a, b);
  $('#pbDate').removeAttribute('title');
  pbIdleSub();
  tlPhaseShow(null); tlNowMarks();
}
// idle subline: "123 γεγονότα · 9 φάσεις", the same count as the Events button (the drawer's list); stages.js
// tlSyncListBtn calls it again whenever the button's count changes (war switch, filters)
function pbIdleSub(){
  const el = $('#pbSub'); if (PLAYBACK.on || !el) return;
  const a = osOf(pbA()), b = osOf(pbB());
  const m = PHASES.filter(p => (!p.date_os_start || p.date_os_start <= b) && (!p.date_os_end || p.date_os_end >= a)).length;
  const n = typeof tlListEvents === 'function' && EVENTS.length ? tlListEvents().length : (TL.dockN || 0);
  // a search looks through both wars (the drawer's head and count line say so too)
  el.textContent = `${n} ${T2('events', 'γεγονότα')} · ${TL.q ? T2('both wars', 'και οι δύο πόλεμοι') : `${m} ${T2('phases', 'φάσεις')}`}`;
}
// once per day while playing: text and class toggles (the day's event chips change only when the events change)
function pbPaint(){
  if (!PLAYBACK.on || !$('#pbPlay')) return;
  const os = PLAYBACK.date || osOf(PLAYBACK.t);
  $('#pbPlay').classList.toggle('on', PLAYBACK.playing);
  $('#pbDay').textContent = fmtD(os, LANG);
  const moving = PLAYBACK.routes.filter(r => r.state === 'act').length;
  // the subline: the Gregorian date and the armies on the move (the war switch names the war; the period of the war is
  // the date's tooltip and the phase readout's kicker)
  $('#pbSub').textContent = `${fmtD(gregOf(os), LANG)}${moving ? ' · ' + moving + ' ' + pbT(moving === 1 ? ['army moving', 'στρατός σε κίνηση'] : ['armies moving', 'στρατοί σε κίνηση']) : ''}`;
  const pd = $('#pbDate'); if (pd) pd.title = pbWarOf(os);
  $('#pbSpeed').textContent = PLAYBACK.speed + '×';
  pbSlider();
  tlPhaseShow(tlPhOf(os));
  tlNowMarks();
  if (typeof tlSync === 'function') tlSync(os);
  // what is happening today, else what happened last (within a week)
  const t = PLAYBACK.t, now = PLAYBACK.evs.filter(x => t >= x.a && t <= x.b + .02);
  let list = now.slice(-7), ago = false;
  if (!list.length){ const prev = PLAYBACK.evs.filter(x => x.a <= t && t - x.b < 7); list = prev.slice(-1); ago = !!list.length; }
  const key = LANG + (ago ? 'a' : 'n') + list.map(x => x.e.id).join();
  if (key === PLAYBACK.nowKey) return;
  PLAYBACK.nowKey = key;
  $('#pbNow').innerHTML = list.length ? list.map(x => `<button class="pb-ev w${x.e.war}${ago ? ' ago' : ''}" type="button" data-pbev="${esc(x.e.id)}"><i></i><b>${esc(evTitle(x.e))}</b>${(LANG === 'el' ? x.e.result_el : x.e.result) ? `<span>${esc(LANG === 'el' ? x.e.result_el : x.e.result)}</span>` : ''}</button>`).join('')
    : `<span class="pb-quiet">${pbT(['No major events on this day', 'Κανένα σημαντικό γεγονός αυτή τη μέρα'])}</span>`;
}
