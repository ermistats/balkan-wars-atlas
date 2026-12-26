/* main.js: boot: load every (optional) data file, link the history to the labels, build the UI, follow #hash links */
'use strict';

(async function boot(){
  setHud('Loading…');
  const [l, ev, pl, lh, doss, phases, layout, georef] = await Promise.all([
    getJ('labels.json', null),
    getJ('history/events.json', []), getJ('history/places.json', []), getJ('history/label_history.json', {}),
    getJ('history/dossiers.json', {}), getJ('history/phases.json', []),
    getJ('vectors/label_layout.json', {}), getJ('vectors/georef.json', null)]);
  performance.mark('bw:data');                                   // boot timings (performance.getEntriesByType('mark'))
  if (!l){ setHud('Could not load the map data. Reload the page.'); return; }
  META = {w: WORLD_W, h: WORLD_H}; LABELS = l; GEOREF = georef; LAYOUT = layout;
  LABELS.forEach(o => byId[o.id] = o);

  Object.entries(doss || {}).forEach(([k, d]) => { if (d && typeof d === 'object') DOSS[k] = d; });
  // label -> dossier: a place dossier wins over a country/region dossier that also lists the label
  const typeRank = d => /country|region/.test(d.type || '') ? 1 : 0;
  Object.entries(DOSS).forEach(([k, d]) => (d.label_ids || []).forEach(i => { const o = byId[i]; if (o && (!o.pk || typeRank(DOSS[o.pk]) > typeRank(d))) o.pk = k; }));

  // events (+ phases)
  EVENTS = (Array.isArray(ev) ? ev : []).filter(e => e && e.id);
  EVENTS.forEach(e => { evById[e.id] = e;
    new Set([...(e.label_ids || []), ...(e.date_label_id != null ? [e.date_label_id] : [])]).forEach(i => { const o = byId[i]; if (o) (o.ev = o.ev || []).push(e); }); });
  PHASES = (Array.isArray(phases) ? phases : []).filter(p => p && p.id).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  PHASES.forEach(p => phById[p.id] = p);
  (Array.isArray(pl) ? pl : []).forEach(p => { const o = byId[p.label_id]; if (o) o.place = p; });
  Object.entries(lh || {}).forEach(([i, h]) => { const o = byId[i]; if (!o) return; o.hist = h;
    (h.event_ids || []).forEach(id => { const e = evById[id]; if (e && !(o.ev || []).includes(e)) (o.ev = o.ev || []).push(e); }); });
  LABELS.forEach(o => {
    (o.ev || []).sort((a, b) => (a.date_os || '').localeCompare(b.date_os || ''));
    const d = o.pk && DOSS[o.pk], dn = d && d.names ? Object.values(d.names).flat().join(' ') : '';
    const pm = o.place && o.place.modern_name || '', hm = o.hist ? o.hist.modern_name || '' : '';
    o.k = norm([o.t, o.p, o.g, pm, hm, dn, (o.ev || []).map(e => e.title_en || '').join(' ')].filter(Boolean).join(' '));
    o.area = (o.b[2] - o.b[0]) * (o.b[3] - o.b[1]);
  });
  LABELS.forEach(o => { if (o.c === 'D' && o.p) LABELS.filter(x => x.t === o.p && x.c !== 'D').forEach(x => (x.dates = x.dates || []).push(o.id)); });

  Object.keys(CATS).forEach(k => onCat[k] = k !== 'G');

  performance.mark('bw:index'); initOverlay();
  initShell(); initPanel(); initMapPane(); initPlaces(); initEvents(); paintInfo(); renderEvents(); renderTimeline();
  initTools();
  // the panel opens on a list: Places on phones (peek), the last list on desktop (Events live in the dock now; History is empty at boot)
  let tab0 = isNarrow() ? 'places' : localStorage.getItem('bw.tab') || 'places';
  if (!TAB_NAME[tab0] || tab0 === 'events' || tab0 === 'info') tab0 = 'places';
  setTab(tab0);
  if (isNarrow()){ $('#side').dataset.sheet = 'peek'; document.body.dataset.sheet = 'peek'; }
  SHELL.ready = true;                                            // from now on setTab opens a collapsed panel (shell.js)
  shellInsets({rebase: true});
  fit(); refresh(); render();
  $$('#tabs [data-tab]').forEach(b => b.addEventListener('click', () => localStorage.setItem('bw.tab', b.dataset.tab)));
  paintInfo();

  performance.mark('bw:ui'); await initPaper();
  await loadVectors(); clipToFrame(); performance.mark('bw:vectors');
  if (typeof initExt === 'function') await initExt();         // extmap.js: the wider map around the rectangle (3.17)
  buildLettering(); buildLayerUI(); vshow(); initWar(); settle(); performance.mark('bw:lettering');
  await initLinks(); performance.mark('bw:links');
  await loadStages(); performance.mark('bw:stages');
  if (typeof initPlay === 'function') await initPlay();          // play.js: day-by-day war playback
  shellInsets({rebase: true});                                   // the timeline dock exists now: frame the map above it
  if (!location.hash){ fit(); render(); settleSoon(); }
  performance.mark('bw:play');
  if (typeof initBattleCards === 'function') await initBattleCards();   // battles.js: rich battle cards
  performance.mark('bw:cards');
  if (typeof initTours === 'function') await initTours();        // tours.js: guided story tours
  renderDataStatus();
  route(location.hash); performance.mark('bw:ready');
  if (typeof kbBuildBackIdle === 'function') kbBuildBackIdle();    // links.js: "linked mentions", in idle time
  if (typeof chunksWarm === 'function') chunksWarm();             // chunks.js: every level of detail cut ahead, in idle time
  addEventListener('hashchange', () => route(location.hash));
})();

// #id=123 · #ev=<event id> · #place=<place_key> · #stage=<stage id>
function route(h){
  const q = new URLSearchParams(String(h || '').replace(/^#/, ''));
  if (q.get('tour') && typeof tourFromHash === 'function') return tourFromHash(q.get('tour'), q.get('step'));   // tours.js: #tour=<id>&step=<n>
  if (q.get('id') && byId[q.get('id')]) return selectLabel(byId[q.get('id')], true);
  if (q.get('ev') && evById[q.get('ev')]) return openEvent(evById[q.get('ev')]);
  if (q.get('place') && DOSS[q.get('place')]) return openPlace(q.get('place'));
  if (q.get('person') && typeof KB !== 'undefined' && KB.people[q.get('person')]) return openPerson(q.get('person'));
  if (q.get('stage') && STG.byId[q.get('stage')]){
    const s = STG.byId[q.get('stage')]; return showStage(STG.list.indexOf(s));
  }
}
