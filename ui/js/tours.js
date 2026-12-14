/* tours.js: guided story tours (history/tours.json). The Stories tab lists the tours; a running tour shows a story
   card (desktop: at the top of the floating panel, #tourSlot; phone: floating over the map above the timeline strip),
   flies the camera to each moment inside the free map area (visibleViewRect), sets the day-by-day playback to its date
   (play.js, when present) or shows the nearest map stage, and highlights the step's army routes and places with a soft pulse.
   Deep link: #tour=<id>&step=<n> (n counts from 1). Keys while a tour runs: ← → step, Esc exits. */
'use strict';

const TOUR = {list: [], byId: {}, cur: null, idx: 0, on: false, auto: false, deadline: 0, raf: 0, hold: false,
  flyT: 0, saved: null, g: null, card: null, lastKey: ''};
const TOUR_AUTO_MS = 9000;
const TOUR_UI = {
  en: {stories: 'Stories', intro: 'Short narrated tours of the wars. The map flies to each moment, the armies move to that day, and a card tells the story.',
    start: 'Start', resume: 'Resume', steps: 'steps', min: 'min', next: 'Next', back: 'Back', finish: 'Finish', exit: 'Exit',
    auto: 'Auto-play', step: 'Step', of: 'of', more: 'Read more', w1: 'First Balkan War', w2: 'Second Balkan War', wall: 'Both wars',
    none: 'No tours yet (history/tours.json).', exitT: 'Exit the tour (Esc)', keys: '← → to step · Esc to exit', running: 'Now playing',
    mainH: 'Start here: the two wars', mainB: 'Main story', moreSubs: 'More stories', evs: 'events, day by day', playSub: 'The whole war on the timeline, with every event as it happens'},
  el: {stories: 'Ιστορικό', intro: 'Σύντομες αφηγημένες περιηγήσεις στους πολέμους. Ο χάρτης πετά σε κάθε στιγμή, οι στρατοί κινούνται στη μέρα εκείνη και μια κάρτα αφηγείται την ιστορία.',
    start: 'Έναρξη', resume: 'Συνέχεια', steps: 'βήματα', min: 'λεπτά', next: 'Επόμενο', back: 'Πίσω', finish: 'Τέλος', exit: 'Έξοδος',
    auto: 'Αυτόματα', step: 'Βήμα', of: 'από', more: 'Περισσότερα', w1: 'Α΄ Βαλκανικός Πόλεμος', w2: 'Β΄ Βαλκανικός Πόλεμος', wall: 'Και οι δύο πόλεμοι',
    none: 'Δεν υπάρχουν ακόμη περιηγήσεις.', exitT: 'Έξοδος από την περιήγηση (Esc)', keys: '← → για βήματα · Esc για έξοδο', running: 'Σε εξέλιξη',
    mainH: 'Ξεκίνα εδώ: οι δύο πόλεμοι', mainB: 'Κύρια ιστορία', moreSubs: 'Περισσότερες ιστορίες', evs: 'γεγονότα, μέρα με τη μέρα', playSub: 'Όλος ο πόλεμος στο χρονολόγιο, κάθε γεγονός τη στιγμή που συμβαίνει'}
};
const tu = k => (TOUR_UI[LANG] || TOUR_UI.en)[k] || TOUR_UI.en[k] || k;
const tourWarName = w => String(w) === '1' ? tu('w1') : String(w) === '2' ? tu('w2') : tu('wall');

async function initTours(){
  const j = await getJ('history/tours.json', null);
  const arr = Array.isArray(j) ? j : j && Array.isArray(j.tours) ? j.tours : [];
  TOUR.list = arr.filter(t => t && t.id && Array.isArray(t.steps) && t.steps.length);
  // 3.23: the battle stories (battlestory.js) run in the same player: the map at the battlefield, the units drawn
  if (typeof bsLoad === 'function') TOUR.list.push(...await bsLoad());
  TOUR.list.forEach(t => TOUR.byId[t.id] = t);
  // language switch in the History tab: repaint the card and the list
  const ls = $('#langSeg'); if (ls) ls.addEventListener('click', () => setTimeout(tourRepaint, 0));
  addEventListener('keydown', tourKey, true);
  ['pointerdown', 'wheel'].forEach(ev => $('#view').addEventListener(ev, e => { if (TOUR.on && !(TOUR.card && TOUR.card.contains(e.target))) tourPoke(); }, {passive: true}));
  if (TOUR_TAB_ON()) renderTours();
  const q = new URLSearchParams(location.hash.replace(/^#/, ''));
  if (q.get('tour')) tourFromHash(q.get('tour'), q.get('step'));
}
const TOUR_TAB_ON = () => typeof TAB !== 'undefined' && TAB === 'tours';
// #tour=<id>&step=<n>
function tourFromHash(id, step){
  const t = TOUR.byId[id]; if (!t) return;
  const i = clamp((parseInt(step, 10) || 1) - 1, 0, t.steps.length - 1);
  if (TOUR.on && TOUR.cur === t && TOUR.idx === i) return;
  startTour(id, i);
}

/* ---------------- the Stories tab ---------------- */
function renderTours(){
  const el = $('#toursBody'); if (!el) return;
  if (!TOUR.list.length){ el.innerHTML = `<p class="hint pad">${esc(tu('none'))}</p>`; return; }
  // the main story of each war first (tours.json "main", else the war's first tour), then the others grouped by war
  const TL_ = TOUR.list.filter(t => t.kind !== 'battle'), BL_ = TOUR.list.filter(t => t.kind === 'battle');
  const wars = [...new Set(TL_.map(t => String(t.war || 'all')))];
  const mains = wars.map(w => TL_.find(t => String(t.war || 'all') === w && t.main) || TL_.find(t => String(t.war || 'all') === w));
  const play = '<svg viewBox="0 0 20 20"><path d="M7 4.5 13.5 10 7 15.5z"/></svg>';
  const meta = t => `<b>${t.steps.length}</b> ${esc(tu('steps'))} · ~${t.minutes || Math.max(2, Math.round(t.steps.length * .6))} ${esc(tu('min'))}`;
  const liveTxt = t => `${esc(tu('running'))} · ${TOUR.idx + 1}/${t.steps.length}`;
  // one tick per step; while this story runs, the steps already seen are filled
  const ticks = (t, live) => `<div class="tr-steps" aria-hidden="true">${t.steps.map((x, k) => `<i${live && k < TOUR.idx ? ' class="done"' : live && k === TOUR.idx ? ' class="on"' : ''}></i>`).join('')}</div>`;
  let h = `<header class="tr-head"><div><h2>${esc(tu('stories'))}</h2><p>${esc(tu('intro'))}</p></div></header>
    <div class="tr-sech">${esc(tu('mainH'))}</div><div class="tr-list">`;
  for (const t of mains){
    const w = String(t.war || 'all');
    // 3.17: a war's main story plays the war itself, day by day, with its Events list open beside the map (tourPlayWar)
    if (w === '1' || w === '2'){
      const live = typeof PLAYBACK !== 'undefined' && PLAYBACK.on && WAR === w, n = typeof EVENTS !== 'undefined' ? EVENTS.filter(e => e.date_os && tlWarOf(e) === +w).length : 0;
      h += `<article class="tr-card tr-main w${esc(w)}${live ? ' live' : ''}" data-tour="${esc(t.id)}">
      <div class="tr-band"><span class="tr-war">${esc(tourWarName(w))}</span>${live ? `<span class="tr-live">${esc(tu('running'))}</span>` : `<span class="tr-badge">${esc(tu('mainB'))}</span>`}</div>
      <h3>${esc(tu('w' + w))}</h3>
      <div class="tr-sub">${esc(tu('playSub'))}</div>
      <p class="tr-cover">${esc(tx(t, 'cover'))}</p>
      <div class="tr-foot"><span class="tr-meta"><b>${n}</b> ${esc(tu('evs'))}</span>
        <button class="tr-go" data-tplay="${esc(w)}">${esc(live ? tu('resume') : tu('start'))}${play}</button></div>
    </article>`;
      continue;
    }
    const live = TOUR.on && TOUR.cur === t;
    h += `<article class="tr-card tr-main w${esc(w)}${live ? ' live' : ''}" data-tour="${esc(t.id)}">
      <div class="tr-band"><span class="tr-war">${esc(tourWarName(w))}</span>${live ? `<span class="tr-live">${liveTxt(t)}</span>` : `<span class="tr-badge">${esc(tu('mainB'))}</span>`}</div>
      <h3>${esc(tx(t, 'title'))}</h3>
      ${tx(t, 'subtitle') ? `<div class="tr-sub">${esc(tx(t, 'subtitle'))}</div>` : ''}
      <p class="tr-cover">${esc(tx(t, 'cover'))}</p>
      ${ticks(t, live)}
      <div class="tr-foot"><span class="tr-meta">${meta(t)}</span>
        <button class="tr-go" data-tgo="${esc(t.id)}">${esc(live ? tu('resume') : tu('start'))}${play}</button></div>
    </article>`;
  }
  h += '</div>';
  if (BL_.length && typeof bsListHTML === 'function') h += bsListHTML(BL_, liveTxt, meta);
  for (const w of wars){
    const subs = TL_.filter(t => String(t.war || 'all') === w && !mains.includes(t));
    if (!subs.length) continue;
    h += `<div class="tr-sech w${esc(w)}"><i></i>${esc(tourWarName(w))} · ${esc(tu('moreSubs'))}<em>${subs.length}</em></div><ol class="tr-subs">`;
    for (const t of subs){
      const live = TOUR.on && TOUR.cur === t;
      h += `<li class="tr-row w${esc(w)}${live ? ' live' : ''}" data-tour="${esc(t.id)}" title="${esc(tx(t, 'cover'))}">
        <span class="tr-rt"><b>${esc(tx(t, 'title'))}</b>${tx(t, 'subtitle') ? `<em>${esc(tx(t, 'subtitle'))}</em>` : ''}<i>${live ? liveTxt(t) : meta(t)}</i></span>
        <button class="tr-rgo" data-tgo="${esc(t.id)}" aria-label="${esc((live ? tu('resume') : tu('start')) + ': ' + tx(t, 'title'))}">${play}</button></li>`;
    }
    h += '</ol>';
  }
  el.innerHTML = h;
  el.querySelectorAll('[data-tgo]').forEach(b => b.onclick = e => { e.stopPropagation(); const t = TOUR.byId[b.dataset.tgo]; startTour(t.id, TOUR.on && TOUR.cur === t ? TOUR.idx : 0); });
  el.querySelectorAll('[data-tplay]').forEach(b => b.onclick = e => { e.stopPropagation(); tourPlayWar(b.dataset.tplay); });
  el.querySelectorAll('.tr-card, .tr-row').forEach(c => c.onclick = e => { if (!e.target.closest('button,a')) c.querySelector('[data-tgo], [data-tplay]').click(); });
  el.querySelectorAll('[data-tlang]').forEach(b => b.onclick = () => { setLang(b.dataset.tlang); tourRepaint(); });
}
// a war's main story: the war played day by day from its first day, the panel slides away and the Events list opens
// in its place, following the day (stages.js tlSync); each event's row opens as it comes (play.js pbHold)
function tourPlayWar(w){
  if (typeof playOpen !== 'function') return;
  if (TOUR.on) exitTour();
  if (typeof clearSelection === 'function') clearSelection();
  if (typeof openTools === 'function') openTools(false);
  const resume = PLAYBACK.on && WAR === String(w);
  if (typeof WAR !== 'undefined' && WAR !== String(w)) setWar(String(w));
  if (typeof TL !== 'undefined'){ TL.q = ''; TL.qRaw = ''; TL.army = null; TL.verd = ''; TL.front = 'all'; TL.war = +w; }
  if (isNarrow()){ if (typeof setSheet === 'function') setSheet('peek'); }
  else if (typeof setSide === 'function') setSide(false);
  if (resume) playStart(); else { if (PLAYBACK.on) playClose(); playOpen({play: true}); }
  tlOpenList(true);
  if (TOUR_TAB_ON()) renderTours();
}
function tourRepaint(){ if (TOUR_TAB_ON()) renderTours(); if (TOUR.on) paintTourCard(); }

/* ---------------- running a tour ---------------- */
function startTour(id, idx = 0){
  const t = TOUR.byId[id]; if (!t) return;
  if (!TOUR.on){
    TOUR.saved = {war: typeof WAR !== 'undefined' ? WAR : 'all',
      playWasOn: typeof PLAYBACK !== 'undefined' && !!PLAYBACK.on,
      stageWasOn: typeof STG !== 'undefined' && !!STG.on,
      sideOff: document.body.classList.contains('side-off'), tlOff: document.body.classList.contains('tl-off')};
    if (typeof openTools === 'function') openTools(false);
    if (typeof clearSelection === 'function') clearSelection();
    // an old page does not hang under the story card (desktop: the card sits at the top of the panel, which opens;
    // phones: the card floats over the map and the peeked sheet shows the Stories list, not an unrelated page)
    if (typeof TAB !== 'undefined' && TAB === 'info' && typeof setTab === 'function') setTab('tours');
    if (!isNarrow() && TOUR.saved.sideOff && typeof setSide === 'function') setSide(true);
  }
  TOUR.cur = t; TOUR.on = true; TOUR.lastKey = '';
  if (typeof visitTour === 'function') visitTour(t);
  document.body.classList.add('touring');
  if (isNarrow() && typeof setSheet === 'function') setSheet('peek');
  ensureTourCard();
  tourMount();
  goStep(idx);
  if (isNarrow() && typeof setSheet === 'function' && $('#side').dataset.sheet !== 'peek') setSheet('peek');
  if (TOUR_TAB_ON()) renderTours();
}
function exitTour(){
  if (!TOUR.on) return;
  const sv = TOUR.saved || {};
  TOUR.on = false; TOUR.auto = false; stopAutoTimer(); clearTimeout(TOUR.flyT);
  tourClearMarks();
  if (typeof bsClear === 'function') bsClear();
  if (typeof setHighlight === 'function') setHighlight(null);
  if (typeof playClose === 'function' && !sv.playWasOn && typeof PLAYBACK !== 'undefined' && PLAYBACK.on) try { playClose(); } catch (err){ console.error(err); }
  if (!sv.stageWasOn && typeof STG !== 'undefined' && STG.on && typeof stageOff === 'function') stageOff();
  if (sv.war && typeof setWar === 'function' && WAR !== sv.war) setWar(sv.war);
  if (sv.tlOff && typeof tlDock === 'function') tlDock(false);      // the dock was hidden before the story: hidden again
  if (TOUR.card){ TOUR.card.remove(); TOUR.card = null; }
  const slot = $('#tourSlot'); if (slot) slot.hidden = true;
  document.body.classList.remove('touring');
  if (sv.sideOff && !isNarrow() && typeof setSide === 'function') setSide(false);
  if (/^#tour=/.test(location.hash)) setHash('');
  TOUR.cur = null; TOUR.saved = null; TOUR.lastBottom = null;
  if (TOUR_TAB_ON()) renderTours();
}
function goStep(i){
  const t = TOUR.cur; if (!t) return;
  i = clamp(i, 0, t.steps.length - 1);
  TOUR.idx = i;
  const s = t.steps[i], key = t.id + ':' + i;
  const first = TOUR.lastKey !== key; TOUR.lastKey = key;
  if (first) TOUR.stepT = performance.now();
  setHash(`tour=${encodeURIComponent(t.id)}&step=${i + 1}`);
  // the map on that day: playback when present (it shows both wars by date), else the step's war + the nearest stage
  const w = String(s.war || t.war || 'all');
  if (typeof setWar === 'function' && WAR !== (['1', '2'].includes(w) ? w : 'all')) setWar(w);
  if (t.kind === 'battle'){
    if (typeof bsStep === 'function') bsStep(t, i);
  } else if (s.date_os && typeof playSetDate === 'function'){
    try { playSetDate(s.date_os); } catch (err){ console.error(err); }
  } else {
    const st = tourStage(s);
    if (st && typeof showStage === 'function'){ const arr = STG.list[st.area] || []; showStage(st.area, arr.indexOf(st), {fly: false, noHash: true}).then(() => { if (TOUR.on) setHash(`tour=${encodeURIComponent(t.id)}&step=${TOUR.idx + 1}`); }); }
  }
  tourMark(s);
  paintTourCard();
  if (first) tourFly(s);
  // the step's page opens only on request ("Περισσότερα →") or a click on the map: the card is the story
  if (TOUR_TAB_ON()) renderTours();
  if (TOUR.auto){ if (i >= t.steps.length - 1) setAuto(false); else armAuto(); }
}
const tourNext = () => { if (!TOUR.cur) return; if (TOUR.idx >= TOUR.cur.steps.length - 1) exitTour(); else goStep(TOUR.idx + 1); };
const tourPrev = () => { if (TOUR.cur && TOUR.idx > 0) goStep(TOUR.idx - 1); };
function tourStage(s){
  if (typeof STG === 'undefined' || !STG.loaded) return null;
  if (s.stage_id && STG.byId[s.stage_id]) return STG.byId[s.stage_id];
  if (!s.date_os) return null;
  const arr = (STG.list.main || []).filter(x => x.date_os && x.date_os <= s.date_os);
  return arr.length ? arr[arr.length - 1] : (STG.list.main || [])[0] || null;
}

/* ---------------- where a step is on the map ---------------- */
function tourPlacePt(k){
  const d = DOSS[k]; if (!d) return null;
  if (d.lat != null && d.lon != null && typeof ll2px === 'function'){ const p = ll2px(+d.lon, +d.lat); if (p && inMain(p[0], p[1])) return p; }
  const o = typeof primaryLabel === 'function' ? primaryLabel(d) : null;
  return o ? [(o.b[0] + o.b[2]) / 2, (o.b[1] + o.b[3]) / 2] : null;
}
function tourEventPt(id){
  const e = evById[id]; if (!e) return null;
  if (Array.isArray(e.xy) && e.xy.length === 2) return e.xy;
  if (e.lat != null && e.lon != null && typeof ll2px === 'function'){ const p = ll2px(+e.lon, +e.lat); if (p) return p; }
  const k = e.place_key || (e.place_keys || [])[0];
  return k ? tourPlacePt(k) : null;
}
const tourRouteFeats = id => (typeof FEATS !== 'undefined' ? FEATS : []).filter(fb => fb.l.adv && fb.f.properties.route_id === id);
// the points to pulse and the box to frame
function tourGeo(s){
  const f = s.focus || {}, pts = [], boxes = [];
  (f.place_keys || []).forEach(k => { const p = tourPlacePt(k); if (p) pts.push(p); });
  (f.event_ids || (f.event_id ? [f.event_id] : [])).forEach(id => { const p = tourEventPt(id); if (p) pts.push(p); });
  (f.lonlat || []).forEach(([lon, lat]) => { const p = typeof ll2px === 'function' && ll2px(+lon, +lat); if (p) pts.push(p); });
  if (Array.isArray(f.box) && f.box.length === 4) boxes.push(f.box);
  if (f.routes !== false && (f.with_routes || (!pts.length && !boxes.length))) (s.route_ids || []).forEach(id => tourRouteFeats(id).forEach(fb => boxes.push(fb.b)));
  if (!pts.length && !boxes.length){
    const p = (s.event_id && tourEventPt(s.event_id)) || (s.place_key && tourPlacePt(s.place_key)); if (p) pts.push(p);
  }
  let b = null;
  for (const [x, y] of pts) b = b ? [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)] : [x, y, x, y];
  for (const q of boxes) b = b ? [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[2]), Math.max(b[3], q[3])] : [...q];
  return {pts, b};
}

/* ---------------- camera ---------------- */
// the part of the view the panel, the timeline dock (shell's free area, visibleViewRect) and, on a phone, the floating
// story card leave free, in view pixels
function tourFreeRect(){
  const vr = visibleViewRect();
  let x0 = vr.x, y0 = vr.y + 12, x1 = vr.x + vr.w, y1 = vr.y + vr.h;
  if (isNarrow() && TOUR.card && TOUR.card.parentNode === view){
    const c = TOUR.card.getBoundingClientRect(), v = view.getBoundingClientRect();
    if (c.height) y1 = Math.min(y1, c.top - v.top - 8);
  }
  if (y1 - y0 < 120) y0 = Math.max(0, y1 - 120);
  return {x0, y0, x1: Math.max(x0 + 160, x1), y1, w: view.clientWidth, h: view.clientHeight};
}
function tourFly(s){
  const {b} = tourGeo(s); if (!b || !META) return;
  clearTimeout(TOUR.flyT);
  const f = s.focus || {}, minW = f.min_w || 1700, minH = f.min_h || 1250;
  let [x0, y0, x1, y1] = b;
  if (x1 - x0 < minW){ const c = (x0 + x1) / 2; x0 = c - minW / 2; x1 = c + minW / 2; }
  if (y1 - y0 < minH){ const c = (y0 + y1) / 2; y0 = c - minH / 2; y1 = c + minH / 2; }
  const fr = tourFreeRect(), fw = fr.x1 - fr.x0, fh = fr.y1 - fr.y0, pad = 1.18;
  const ts = clampS(Math.min(fw / ((x1 - x0) * pad), fh / ((y1 - y0) * pad), f.max_s || .42));
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  // flyTo centres the box in the free area (visibleViewRect): shift it so it lands in the middle of the part the card leaves
  const vr = visibleViewRect(), mx0 = vr.x + vr.w / 2, my0 = vr.y + vr.h / 2;
  const tcx = cx + (mx0 - (fr.x0 + fr.x1) / 2) / ts, tcy = cy + (my0 - (fr.y0 + fr.y1) / 2) / ts;
  const target = [tcx - 1, tcy - 1, tcx + 1, tcy + 1];
  // long hops: pull back first so the reader sees where the story moves (measured from the free area's centre)
  const vx = (mx0 - TX) / S, vy = (my0 - TY) / S, dist = Math.hypot(tcx - vx, tcy - vy) * Math.min(S, ts);
  if (dist > Math.max(fr.w, fr.h) * 1.1 && S > ts * .7){
    const ms = clampS(Math.min(S, ts) * .55), mx = (vx + tcx) / 2, my = (vy + tcy) / 2;
    flyTo([mx - 1, my - 1, mx + 1, my + 1], {scale: ms, dur: 700});
    TOUR.flyT = setTimeout(() => { if (TOUR.on) flyTo(target, {scale: ts, dur: 1100}); }, 720);
  } else flyTo(target, {scale: ts, dur: 1300});
}

/* ---------------- highlight: routes + a soft pulse on the places ---------------- */
function tourClearMarks(){
  $$('#g-army .tour-hot, #g-play .tour-hot').forEach(e => e.classList.remove('tour-hot'));
  const pg = $('#g-play'); if (pg) pg.classList.remove('tour-dim');
  if (typeof clearRouteHot === 'function') clearRouteHot();
  if (TOUR.g) TOUR.g.textContent = '';
}
function tourMark(s){
  tourClearMarks();
  const ids = s.route_ids || [];
  let any = false, lay = false;
  ids.forEach(id => tourRouteFeats(id).forEach(fb => {
    if (!fb.l.on){ setLayer(fb.l, true); lay = true; }
    const r = typeof ROUTES !== 'undefined' && fb.route != null ? ROUTES.get(fb.route) : null;
    (r || [fb]).forEach(x => [x.el, x.case, x.rail].forEach(e => e && e.classList.add('hot', 'tour-hot')));
    any = true;
  }));
  if (lay){ vshow(); if (typeof syncLayerUI === 'function') syncLayerUI(); }
  if (any && G.army) G.army.classList.add('hot');
  // during playback the routes are drawn by play.js (#g-play): mark those too
  if (typeof PLAYBACK !== 'undefined' && PLAYBACK.on && Array.isArray(PLAYBACK.routes) && ids.length){
    let n = 0;
    PLAYBACK.routes.forEach(r => { const p = r.fb && r.fb.f.properties; if (p && ids.includes(p.route_id) && r.el && r.el.parentNode){ r.el.parentNode.classList.add('tour-hot'); n++; } });
    if (n && PLAYBACK.g) PLAYBACK.g.classList.add('tour-dim');
  }
  // pulse rings
  if (!TOUR.g && G.ovt) TOUR.g = svgEl('g', {id: 'g-tour'}, G.ovt);
  if (!TOUR.g) return;
  const {pts} = tourGeo(s);
  const main = (s.event_id && tourEventPt(s.event_id)) || (s.place_key && tourPlacePt(s.place_key));
  const all = main && !pts.some(p => Math.hypot(p[0] - main[0], p[1] - main[1]) < 30) ? [main, ...pts] : pts;
  all.slice(0, 8).forEach((p, i) => {
    const g = svgEl('g', {class: 'tp' + (i === 0 ? ' tp-main' : '')}, TOUR.g);
    g.style.setProperty('--x', p[0] + 'px'); g.style.setProperty('--y', p[1] + 'px');
    g.style.animationDelay = (i * .25) + 's';
    svgEl('circle', {class: 'tp-halo', r: 1}, g); svgEl('circle', {class: 'tp-wave', r: 1}, g); svgEl('circle', {class: 'tp-dot', r: 1}, g);
  });
}

/* ---------------- the story card ---------------- */
function ensureTourCard(){
  if (TOUR.card) return TOUR.card;
  const c = document.createElement('section');
  c.className = 'tour-card'; c.setAttribute('role', 'dialog'); c.setAttribute('aria-live', 'polite');
  TOUR.card = c;
  tourMount();
  c.addEventListener('click', e => {
    const b = e.target.closest('[data-tact]'); if (!b) return;
    const a = b.dataset.tact;
    if (a === 'next') tourNext();
    else if (a === 'prev') tourPrev();
    else if (a === 'exit') exitTour();
    else if (a === 'auto') setAuto(!TOUR.auto);
    else if (a === 't3' && typeof t3Toggle === 'function') t3Toggle();
    else if (a === 'dot') goStep(+b.dataset.i);
    else if (a === 'lang'){ setLang(b.dataset.l); tourRepaint(); }
    else if (a === 'more'){ const s = TOUR.cur.steps[TOUR.idx], eid = s.event_id || s.more_event; if (eid && evById[eid]) showInfo(() => infoEvent(evById[eid]), {key: 'e' + eid}); else if (s.place_key) showInfo(() => infoPlace(s.place_key), {key: 'p' + s.place_key}); if (isNarrow()) setSheet('half'); }
    else if (a === 'fold'){
      // the reader's own choice; it also lifts an automatic fold (tourLayout) until the sheet is back at its peek
      if (c.classList.contains('autofold')){ c.classList.remove('autofold'); TOUR.foldOff = true; }
      else c.classList.toggle('folded');
      tourLayout();
    }
  });
  // the reader is busy with the card: hold the auto-play
  c.addEventListener('pointerenter', () => { TOUR.hold = true; c.classList.add('held'); });
  c.addEventListener('pointerleave', () => { TOUR.hold = false; c.classList.remove('held'); if (TOUR.auto) armAuto(); });
  // links inside the text open their page; keep the card
  c.addEventListener('click', e => { if (e.target.closest('[data-xk]')) tourPoke(); }, true);
  // the free area changed (panel, sheet, dock, window): the card follows; crossing the phone breakpoint moves it
  if (!TOUR.insetsOn){ TOUR.insetsOn = true; document.addEventListener('insets', () => { if (TOUR.on){ tourMount(); tourLayout(); } }); }
  return c;
}
// desktop: the card sits at the top of the panel (#tourSlot); phone: it floats over the map (#view), above the strip
function tourMount(){
  const c = TOUR.card; if (!c) return;
  const slot = $('#tourSlot'), narrow = isNarrow() || !slot, host = narrow ? view : slot;
  if (c.parentNode !== host){
    host.appendChild(c);
    c.style.bottom = c.style.maxHeight = c.style.top = '';
    TOUR.lastBottom = null;
  }
  if (slot) slot.hidden = narrow;
}
function paintTourCard(){
  const t = TOUR.cur, c = TOUR.card; if (!t || !c) return;
  const i = TOUR.idx, s = t.steps[i], n = t.steps.length, last = i === n - 1;
  const w = String(s.war || t.war || 'all');
  const date = s.date_os ? dualDate(s.date_os, s.date_greg, s.date_os_end) : '';
  const more = (s.event_id && evById[s.event_id]) || (s.place_key && DOSS[s.place_key]) || (s.more_event && evById[s.more_event]);
  const dots = t.steps.map((x, k) => `<button class="td${k === i ? ' on' : k < i ? ' done' : ''}" data-tact="dot" data-i="${k}" title="${esc(tx(x, 'title'))}" aria-label="${esc(tu('step'))} ${k + 1}"></button>`).join('');
  c.className = `tour-card w${w}${TOUR.auto ? ' auto' : ''}${['folded', 'autofold', 'tc-side', 'tc-off'].filter(k => c.classList.contains(k)).map(k => ' ' + k).join('')}${c.classList.contains('held') ? ' held' : ''}`;
  c.innerHTML = `
    <header class="tc-h">
      <div class="tc-k"><span class="tc-tour">${esc(tx(t, 'title'))}</span><span class="tc-n">${esc(tu('step'))} ${i + 1} ${esc(tu('of'))} ${n}</span></div>
      <div class="tc-tools">
        ${t.kind === 'battle' && typeof t3Btn === 'function' ? t3Btn() : ''}
        <button class="tc-fold" data-tact="fold" title="Σύμπτυξη" aria-label="Σύμπτυξη"><svg viewBox="0 0 20 20"><path d="m5 8 5 5 5-5"/></svg></button>
        <button class="tc-x" data-tact="exit" title="${esc(tu('exitT'))}" aria-label="${esc(tu('exit'))}"><svg viewBox="0 0 20 20"><path d="m5 5 10 10M15 5 5 15"/></svg></button>
      </div>
    </header>
    <div class="tc-body">
      <div class="tc-date">${date}${t.kind === 'battle' && (s.time || s.time_el) ? `<span class="tc-time">${esc(s.time || s.time_el)}</span>` : ''}</div>
      ${t.kind === 'battle' && typeof bsSidesHTML === 'function' ? bsSidesHTML(t, i) : ''}
      <h2 class="tc-t">${esc(tx(s, 'title'))}</h2>
      <p class="tc-p">${typeof lk === 'function' ? lk(tx(s, 'text')) : esc(tx(s, 'text'))}</p>
    </div>
    ${more ? `<div class="tc-morerow"><button class="tc-more" data-tact="more">${esc(tu('more'))} →</button></div>` : ''}
    <div class="tc-dots" role="tablist">${dots}</div>
    <footer class="tc-f">
      <button class="tc-b tc-prev" data-tact="prev" ${i === 0 ? 'disabled' : ''}><svg viewBox="0 0 20 20"><path d="M12.5 4.5 7 10l5.5 5.5"/></svg>${esc(tu('back'))}</button>
      <button class="tc-auto${TOUR.auto ? ' on' : ''}" data-tact="auto" title="${esc(tu('auto'))} (~9 s)" aria-pressed="${TOUR.auto}">
        <svg class="tc-ring" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><circle class="tc-prog" cx="12" cy="12" r="10"/></svg>
        <svg class="tc-ico" viewBox="0 0 20 20">${TOUR.auto ? '<path d="M7.5 5.5v9M12.5 5.5v9"/>' : '<path d="M7.5 5.5 14 10l-6.5 4.5z"/>'}</svg>
        <span>${esc(tu('auto'))}</span></button>
      <button class="tc-b tc-next" data-tact="next">${esc(last ? tu('finish') : tu('next'))}<svg viewBox="0 0 20 20"><path d="M7.5 4.5 13 10l-5.5 5.5"/></svg></button>
    </footer>
    <div class="tc-keys">${esc(tu('keys'))}</div>`;
  // centre the current dot inside its own row only (scrollIntoView would also scroll the page when the card runs long)
  const on = c.querySelector('.td.on'), dr = c.querySelector('.tc-dots');
  if (on && dr && dr.scrollWidth > dr.clientWidth) dr.scrollLeft = on.offsetLeft - dr.offsetLeft - (dr.clientWidth - on.offsetWidth) / 2;
  tourLayout();
}
// phones: the card floats just above the timeline strip and the sheet (the free area's bottom edge), full width below
// the right control column (Map tools, zoom). When that leaves too little room (the sheet at half or full) it moves
// beside the column (.tc-side, up to just below the legend pill) and folds to its header and buttons (.autofold) until
// the sheet is back at its peek; with no room at all (a full sheet) it steps away (.tc-off). Desktop: it is part of
// the panel and needs no placing.
function tourLayout(){
  const c = TOUR.card; if (!c) return;
  if (isNarrow() && c.parentNode === view){
    const vr = visibleViewRect(), vh = view.clientHeight, vtop = view.getBoundingClientRect().top;
    const bottom = Math.round(vh - (vr.y + vr.h) + 8), floor = vh - bottom;
    const zc = $('#zoomctl'), zr = zc && zc.getClientRects().length ? zc.getBoundingClientRect() : null;
    const colTop = Math.round((zr ? zr.bottom - vtop : 218) + 8);    // below the zoom column (58 + 4 × 40 + 8)
    const sideTop = 58;                                               // below the legend pill (10 + 40 + 8)
    const peek = ($('#side') && $('#side').dataset.sheet) === 'peek';
    if (peek) TOUR.foldOff = false;
    const roomy = floor - colTop >= 200;
    const side = !roomy, room = floor - (side ? sideTop : colTop);
    c.classList.toggle('tc-side', side);
    c.classList.toggle('autofold', side && !TOUR.foldOff && !c.classList.contains('folded'));
    c.classList.toggle('tc-off', room < 110);
    c.style.bottom = bottom + 'px'; c.style.maxHeight = Math.max(110, room) + 'px'; c.style.top = '';
    // the sheet or the strip moved just after the step began: frame the step again for the new free area
    if (TOUR.lastBottom != null && Math.abs(bottom - TOUR.lastBottom) > 40 && performance.now() - (TOUR.stepT || 0) < 2500 && TOUR.cur){ clearTimeout(TOUR.reflyT); TOUR.reflyT = setTimeout(() => { if (TOUR.on) tourFly(TOUR.cur.steps[TOUR.idx]); }, 320); }
    TOUR.lastBottom = bottom;
  } else { c.style.bottom = c.style.maxHeight = c.style.top = ''; c.classList.remove('tc-side', 'autofold', 'tc-off'); }
  tourFade();
}
// the story text scrolls when the card is short: a fade at the bottom edge shows there is more (never a line cut flat)
function tourFade(){
  const b = TOUR.card && TOUR.card.querySelector('.tc-body'); if (!b) return;
  const f = () => b.classList.toggle('tc-ovf', b.scrollHeight - b.clientHeight - b.scrollTop > 2);
  if (!b.dataset.fade){
    b.dataset.fade = '1'; b.addEventListener('scroll', f, {passive: true});
    if (typeof ResizeObserver === 'function') new ResizeObserver(f).observe(b);   // the page opening under it, a sheet snap
  }
  requestAnimationFrame(f);
}

/* ---------------- auto-play ---------------- */
function setAuto(v){
  TOUR.auto = !!v;
  if (TOUR.auto && TOUR.cur && TOUR.idx >= TOUR.cur.steps.length - 1) goStep(0);
  if (TOUR.auto) armAuto(); else stopAutoTimer();
  paintTourCard();
}
function armAuto(){
  TOUR.deadline = performance.now() + TOUR_AUTO_MS;
  clearInterval(TOUR.raf);
  // a timer, not animation frames: it keeps time in a background tab too; the ring eases between ticks (tours.css)
  TOUR.raf = setInterval(() => {
    if (!TOUR.on || !TOUR.auto){ stopAutoTimer(); return; }
    const now = performance.now();
    if (TOUR.hold || (typeof pts !== 'undefined' && pts.size)) TOUR.deadline = now + TOUR_AUTO_MS;   // the reader is busy: wait
    const left = TOUR.deadline - now, p = TOUR.card && TOUR.card.querySelector('.tc-prog');
    if (p) p.style.strokeDashoffset = String(62.83 * clamp(left / TOUR_AUTO_MS, 0, 1));
    if (left <= 0){ stopAutoTimer(); tourNext(); }
  }, 120);
}
function stopAutoTimer(){ clearInterval(TOUR.raf); TOUR.raf = 0; }
function tourPoke(){ if (TOUR.auto) TOUR.deadline = performance.now() + TOUR_AUTO_MS; }

/* ---------------- keys ---------------- */
function tourKey(e){
  if (!TOUR.on) return;
  if (e.target && e.target.matches && e.target.matches('input,select,textarea') && e.key !== 'Escape') return;
  if (e.key === 'ArrowRight'){ e.preventDefault(); e.stopPropagation(); tourPoke(); tourNext(); }
  else if (e.key === 'ArrowLeft'){ e.preventDefault(); e.stopPropagation(); tourPoke(); tourPrev(); }
  else if (e.key === 'Escape'){
    // the timeline's popover, war menu or Events drawer sits over the map: it closes first (its own capture handler)
    const tlOpen = ($('#tlPop') && !$('#tlPop').hidden) || $('#warbar.open') || (typeof TL !== 'undefined' && TL.listOpen) || ($('#pane-events') && !$('#pane-events').hidden);
    if (!tlOpen){ exitTour(); e.preventDefault(); }              // the panel's Esc leaves the page alone this time
  }
  else tourPoke();
}
