/* stages.js: the map stages (stages/stages.json, insets/stages/stages.json) drawn over the map, with their chip;
   and the Events side of the timeline dock: the drawer list (renderTimeline), its filters, the dock's popover (#tlPop)
   and the calls other areas use (tlOpenList, tlFocusPhase, tlOpenEvent). The dock's body is play.js. */
'use strict';

const STG = {list: {main: [], inset1878: [], inset1913: []}, byId: {}, area: 'main', idx: 0, on: false, cur: null,
  cache: new Map(), play: 0, loaded: false, fronts: [], ev: {idx: 0, list: []}};
const AREA_BOX = {main: [3095, 1015, 12950, 11800],   // the sheet + the land added to the south and east
  inset1878: [380, 2250, 3040, 4450], inset1913: [380, 4450, 3780, 9109]};
const AREA_TITLE = {main: 'Main map', inset1878: '1878 inset', inset1913: '1913 inset'};
const grpOfArea = a => a === 'main' ? 'main' : String(a).includes('1878') ? '1878' : '1913';

async function loadStages(){
  const [a, b] = await Promise.all([getJ('stages/stages.json', []), getJ('insets/stages/stages.json', [])]);
  for (const [dir, arr] of [['stages/', a], ['insets/stages/', b]]){
    for (const s of (Array.isArray(arr) ? arr : [])){
      if (!s || !s.id) continue;
      s._dir = dir;
      s.area = s.area || (dir === 'stages/' ? 'main' : 'inset1913');
      (STG.list[s.area] = STG.list[s.area] || []).push(s);
      STG.byId[s.id] = s;
    }
  }
  const key = s => [s.order ?? 1e9, s.date_greg || gregOf(s.date_os) || ''];
  Object.values(STG.list).forEach(arr => arr.sort((x, y) => { const a = key(x), b = key(y); return a[0] - b[0] || a[1].localeCompare(b[1]); }));
  STG.area = Object.keys(STG.list).find(k => STG.list[k].length) || 'main';
  STG.loaded = true;
  STG.ev.list = [...EVENTS].filter(e => e.date_os || e.date_greg).sort((x, y) => (x.date_greg || gregOf(x.date_os)).localeCompare(y.date_greg || gregOf(y.date_os)));
  renderTimeline();
}
const hasStages = () => Object.values(STG.list).some(a => a.length);
const stageTxt = (s, f) => s ? (s[f + '_' + LANG] || s[f + '_en'] || s[f + '_el'] || '') : '';

async function showStage(area, idx, opts = {}){
  const arr = STG.list[area]; if (!arr || !arr.length) return;
  idx = clamp(idx, 0, arr.length - 1); STG.area = area; STG.idx = idx;
  const s = arr[idx];
  let fc = STG.cache.get(s.id);
  if (!fc){
    renderTimeline(true);
    fc = s.file ? await getJ(s._dir + s.file, null) : null;
    fc = fc && Array.isArray(fc.features) ? fc : {type: 'FeatureCollection', features: [], _missing: true};
    STG.cache.set(s.id, fc);
  }
  if (STG.area !== area || STG.idx !== idx) return;          // a newer request won
  STG.cur = {s, fc}; STG.on = true;
  drawStage(); renderTimeline(); buildLegend();
  if (!opts.noHash) setHash('stage=' + encodeURIComponent(s.id));
  if (opts.fly !== false){
    const b = AREA_BOX[area] || AREA_BOX.main;
    if (!inView(b) || S < Math.min(view.clientWidth / (b[2] - b[0]), view.clientHeight / (b[3] - b[1])) * .6) fitArea(b);
  }
  const nx = arr[idx + 1];                                    // prefetch the next stage
  if (nx && nx.file && !STG.cache.has(nx.id)) getJ(nx._dir + nx.file, null).then(j => { if (j && j.features) STG.cache.set(nx.id, j); });
}
function fitArea(b){
  const {w, h} = visibleViewRect();
  flyTo(b, {scale: Math.min(w / ((b[2] - b[0]) * 1.06), h / ((b[3] - b[1]) * 1.06))});
}
function stageOff(){
  STG.on = false; stopPlay(); drawStage(); renderTimeline(); buildLegend();
  if (/^#stage=/.test(location.hash)) setHash('');
}
function ensureHatch(k){
  const id = 'hatch-' + (k || 'x');
  if (!document.getElementById(id)){
    const c = CTRL[k] || '#7a6f5c';
    G.defs.insertAdjacentHTML('beforeend', `<pattern id="${id}" patternUnits="userSpaceOnUse" width="34" height="34" patternTransform="rotate(45)"><rect width="34" height="34" fill="${c}" fill-opacity=".14"/><rect width="10" height="34" fill="${c}" fill-opacity=".6"/></pattern>`);
  }
  return id;
}
function drawStage(){
  G.stage.textContent = ''; STG.fronts = [];
  ov.classList.remove('stage-main', 'stage-1878', 'stage-1913');
  if (typeof bkDraw === 'function') bkDraw();            // baked squares off while a period shows, back on after
  const chip = $('#stagechip');
  if (!STG.on || !STG.cur){ chip.hidden = true; if (typeof tlStageMarks === 'function') tlStageMarks(); return; }
  const {s, fc} = STG.cur;
  ov.classList.add('stage-' + grpOfArea(s.area));
  if (typeof bkDraw === 'function') bkDraw();            // the plain squares under a period of the main map
  const L = {};
  for (const k of ['control', 'change', 'line', 'front', 'label', 'siege']) L[k] = svgEl('g', {class: 'st-' + k + 's'}, G.stage);
  for (const f of fc.features || []){
    const g = f.geometry, p = f.properties = f.properties || {};
    if (!g) continue;
    const kind = p.kind || (g.type === 'Point' ? 'siege' : /Polygon/.test(g.type) ? 'control' : 'front');
    let el = null;
    if (kind === 'control'){
      const k = ctrlKey(p.controller, p.label_en), c = CTRL[k] || '#b8b0a0';
      el = svgEl('path', {d: geomD(g), class: 'st-ctrl', 'fill-rule': 'evenodd'}, L.control);
      el.style.setProperty('--c', c); el.style.setProperty('--t', tint(c, .5));
    } else if (kind === 'change'){
      const k = ctrlKey(p.to);
      el = svgEl('path', {d: geomD(g), class: 'st-change', fill: `url(#${ensureHatch(k)})`, 'fill-rule': 'evenodd'}, L.change);
      el.style.setProperty('--c', CTRL[k] || '#6d1a12');
    } else if (kind === 'front'){
      const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
      const k = ctrlKey((p.sides || [])[0]);
      el = svgEl('g', {class: 'st-front'}, L.front);
      svgEl('path', {d: geomD(g), class: 'fl'}, el);
      const teeth = svgEl('path', {class: 'ft'}, el); teeth.style.fill = CTRL[k] ? mix(CTRL[k], '#000', .25) : '#6d1a12';
      STG.fronts.push({lines, teeth});
    } else if (kind === 'line'){
      const id = 'tl' + Math.random().toString(36).slice(2, 8);
      el = svgEl('g', {class: 'st-line'}, L.line);
      svgEl('path', {d: geomD(g), id, class: 'tl'}, el);
      if (p.name){ const t = svgEl('text', {class: 'tl-t', dy: '-0.5em'}, el); const tp = svgEl('textPath', {href: '#' + id, startOffset: '50%', 'text-anchor': 'middle'}, t); tp.textContent = p.name; }
    } else if (kind === 'siege'){
      const [x, y] = g.coordinates, kb = ctrlKey(p.besieger), kd = ctrlKey(p.defender);
      el = svgEl('g', {class: 'sym s-siege'}, L.siege);
      el.style.setProperty('--x', x + 'px'); el.style.setProperty('--y', y + 'px');
      el.style.setProperty('--bes', CTRL[kb] || '#6d1a12'); el.style.setProperty('--def', CTRL[kd] ? tint(CTRL[kd], .45) : '#eee');
      svgEl('use', {href: '#sym-siege'}, el);
    } else if (kind === 'label' && g.type === 'Point'){
      el = svgEl('text', {class: 'st-label', x: g.coordinates[0], y: g.coordinates[1], 'text-anchor': 'middle'}, L.label);
      el.textContent = p['text_' + LANG] || p.text_en || p.text_el || '';
    }
    if (el){
      el.classList.add('st-f');
      el.onclick = e => { if (!moved) openStageFeature(f, s, e); };
      el.onmouseenter = e => tipHTML(`<div class="c">${esc(stageTxt(s, 'title'))}</div><div class="t">${esc(stageFeatTitle(f))}</div>`, e);
      el.onmousemove = moveTip; el.onmouseleave = hideTip;
    }
  }
  updateFronts();
  const arr = STG.list[s.area];
  chip.hidden = false;
  chip.innerHTML = `<button class="sc-b" data-step="-1" title="Προηγούμενο στιγμιότυπο" aria-label="Προηγούμενο στιγμιότυπο">‹</button>
    <button class="sc-m" title="Άνοιγμα του χρονολογίου"><b>${esc(stageTxt(s, 'title'))}</b><span>${esc(fmtD(s.date_os))} π.η. · ${STG.idx + 1}/${arr.length}</span></button>
    <button class="sc-b" data-step="1" title="Επόμενο στιγμιότυπο" aria-label="Επόμενο στιγμιότυπο">›</button><button class="sc-x" title="Απόκρυψη του στιγμιότυπου" aria-label="Απόκρυψη του στιγμιότυπου">×</button>`;
  chip.querySelectorAll('[data-step]').forEach(b => b.onclick = () => showStage(STG.area, STG.idx + +b.dataset.step, {fly: false}));
  chip.querySelector('.sc-m').onclick = () => tlOpenList(true);
  chip.querySelector('.sc-x').onclick = stageOff;
  if (typeof tlStageMarks === 'function') tlStageMarks();
}
function updateFronts(){
  if (!STG.fronts.length) return;
  const step = 30 / S, w = 10 / S, h = 8 / S;
  for (const fr of STG.fronts){
    let d = '';
    for (const c of fr.lines){
      if (c.length < 2 || polyLen(c) < step * 1.5) continue;
      const r = resample(c, step);
      for (let i = 1; i < r.length - 1; i++){
        const [ax, ay] = r[i - 1], [bx, by] = r[i + 1], [px, py] = r[i];
        let tx = bx - ax, ty = by - ay; const L = Math.hypot(tx, ty) || 1; tx /= L; ty /= L;
        const nx = ty, ny = -tx;
        d += `M${(px - tx * w / 2).toFixed(1)},${(py - ty * w / 2).toFixed(1)}L${(px + nx * h).toFixed(1)},${(py + ny * h).toFixed(1)}L${(px + tx * w / 2).toFixed(1)},${(py + ty * w / 2).toFixed(1)}Z`;
      }
    }
    fr.teeth.setAttribute('d', d);
  }
}
function stageFeatTitle(f){
  const p = f.properties || {}, k = p.kind;
  if (k === 'control') return (p['label_' + LANG] || p.label_en || ctrlName(ctrlKey(p.controller), LANG) || 'Περιοχή υπό έλεγχο');
  if (k === 'change') return `${ctrlName(ctrlKey(p.from), LANG) || p.from || '?'} → ${ctrlName(ctrlKey(p.to), LANG) || p.to || '?'}`;
  if (k === 'front') return 'Μέτωπο: ' + (p.sides || []).map(x => ctrlName(ctrlKey(x), LANG) || x).join(' / ');
  if (k === 'siege') return 'Siege of ' + placeName(p.place_key);
  if (k === 'line') return p.name || 'Γραμμή';
  return p['text_' + LANG] || p.text_en || '';
}
function placeName(k){ const d = k && DOSS[k]; return d && d.names ? (LANG === 'el' ? d.names.map_el || d.names.modern_en : d.names.modern_en || d.names.map_el) : (k || '').replace(/_/g, ' '); }
function openStageFeature(f, s, e){
  const r = view.getBoundingClientRect(), x = (e.clientX - r.left - TX) / S, y = (e.clientY - r.top - TY) / S;
  if ((f.properties || {}).kind === 'control' && typeof islandLabelAt === 'function'){ const isl = islandLabelAt(f.geometry, x, y); if (isl) return selectLabel(isl, false); }
  setHighlight([x - 4, y - 4, x + 4, y + 4], stageFeatTitle(f), stageTxt(s, 'title'), {point: true});
  const p = f.properties || {};
  if (p.kind === 'control'){ const k = ctrlKey(p.controller); if (k && DOSS[k]) return showInfo(() => infoStageFeature(f, s) + infoPlace(k, null, {embedded: true}), {key: 'sf'}); }
  if (p.kind === 'siege' && p.place_key && DOSS[p.place_key]) return showInfo(() => infoStageFeature(f, s) + infoPlace(p.place_key, null, {embedded: true}), {key: 'sf'});
  showInfo(() => infoStageFeature(f, s), {key: 'sf'});
}

/* ---------------- play ---------------- */
function togglePlay(){
  if (STG.play){ stopPlay(); renderTimeline(); return; }
  const stepping = hasStages();
  STG.play = setInterval(() => {
    if (stepping){
      const arr = STG.list[STG.area];
      if (STG.idx >= arr.length - 1){ stopPlay(); renderTimeline(); return; }
      showStage(STG.area, STG.idx + 1, {fly: false});
    } else {
      if (STG.ev.idx >= STG.ev.list.length - 1){ stopPlay(); renderTimeline(); return; }
      stepEvent(STG.ev.idx + 1);
    }
  }, stepping ? 3800 : 3200);
  if (stepping && !STG.on) showStage(STG.area, STG.idx);
  if (!stepping) stepEvent(STG.ev.idx);
  renderTimeline();
}
function stopPlay(){ clearInterval(STG.play); STG.play = 0; }
function stepEvent(i){
  const L = STG.ev.list; if (!L.length) return;
  STG.ev.idx = clamp(i, 0, L.length - 1);
  focusEvent(L[STG.ev.idx]);
  renderTimeline();
}

/* ---------------- the Events tab (the former Timeline merged in) ---------------- */
// One war at a time: a short card about the war, the fronts as filters, then the dated facts phase by phase.
// A fact opens in place (what happened, the result, the commanders) with buttons to show it on the map or to watch
// that day in the playback. The map stages sit in the list at their dates. During playback the list follows the day.
const TL = {war: null, front: 'all', open: new Set(), now: null, pin: null, q: '', qRaw: '', army: null, verd: '',
  listOpen: false, sel: null, pop: null, about: false, cl: [], pre: [], post: [], dockN: 0, trackKey: ''};
const T2 = (en, el) => LANG === 'el' ? el : en;
const ARMY_EL = {greek: 'Ελληνικός', serbian: 'Σερβικός', bulgarian: 'Βουλγαρικός', montenegrin: 'Μαυροβουνιακός', romanian: 'Ρουμανικός', turkish: 'Οθωμανικός', ottoman: 'Οθωμανικός'};
const armyNm = a => LANG === 'el' ? ARMY_EL[a] || a : ARMY_NAME[a] || a;
const TL_WARS = {
  1: {from: '1912-09-25', to: '1913-05-17', play: '1912-09-25', k: 'Α΄',
    t: ['First Balkan War', 'Α΄ Βαλκανικός πόλεμος'], d: ['Oct 1912 – May 1913', 'Οκτ. 1912 – Μάιος 1913'],
    armies: ['bulgarian', 'serbian', 'greek', 'montenegrin', 'turkish'],
    s: ['The Balkan League (Bulgaria, Serbia, Greece and Montenegro) attacked the Ottoman Empire in October 1912. Within six weeks the Ottomans had lost nearly all their European lands; Adrianople, Ioannina and Scutari held out until the spring of 1913, and the Treaty of London ended the war on 17 May 1913 (O.S.).',
        'Η Βαλκανική Συμμαχία (Βουλγαρία, Σερβία, Ελλάδα, Μαυροβούνιο) επιτέθηκε στην Οθωμανική Αυτοκρατορία τον Οκτώβριο του 1912. Σε έξι εβδομάδες οι Οθωμανοί έχασαν σχεδόν όλα τα ευρωπαϊκά τους εδάφη· η Αδριανούπολη, τα Ιωάννινα και η Σκόδρα αντέστησαν ως την άνοιξη του 1913, και η Συνθήκη του Λονδίνου τερμάτισε τον πόλεμο στις 17 Μαΐου 1913 (π.η.).']},
  2: {from: '1913-05-18', to: '1913-11-14', play: '1913-06-14', k: 'Β΄',
    t: ['Second Balkan War', 'Β΄ Βαλκανικός πόλεμος'], d: ['June – July 1913', 'Ιούνιος – Ιούλιος 1913'],
    armies: ['bulgarian', 'greek', 'serbian', 'montenegrin', 'romanian', 'turkish'],
    s: ['Dissatisfied with its share of Macedonia, Bulgaria attacked its former allies Serbia and Greece on the night of 16/17 June 1913 (O.S.). Defeats at Kilkis–Lachanas and on the Bregalnica, the Romanian march on Sofia and the Ottoman return to Adrianople left Bulgaria isolated; the Treaty of Bucharest (28 July 1913 O.S.) divided Macedonia.',
        'Δυσαρεστημένη με το μερίδιό της στη Μακεδονία, η Βουλγαρία επιτέθηκε στους πρώην συμμάχους της Σερβία και Ελλάδα τη νύχτα 16/17 Ιουνίου 1913 (π.η.). Οι ήττες στο Κιλκίς–Λαχανά και στη Βρεγαλνίτσα, η ρουμανική προέλαση προς τη Σόφια και η επιστροφή των Οθωμανών στην Αδριανούπολη απομόνωσαν τη Βουλγαρία· η Συνθήκη του Βουκουρεστίου (28 Ιουλίου 1913 π.η.) μοίρασε τη Μακεδονία.']}
};
const TL_FRONT = {macedonia: ['Macedonia', 'Μακεδονία'], thrace: ['Thrace', 'Θράκη'], epirus: ['Epirus', 'Ήπειρος'], aegean: ['Aegean & sea', 'Αιγαίο & θάλασσα'],
  albania: ['Albania', 'Αλβανία'], kosovo_sanjak: ['Kosovo & Sanjak', 'Κόσοβο & Σαντζάκι'], bulgaria: ['Bulgaria', 'Βουλγαρία'], dobruja: ['Dobruja', 'Δοβρουτσά'], other: ['Diplomacy', 'Διπλωματία']};
const tlWarOf = e => { const d = e.date_os || ''; return +e.war === 2 || (+e.war !== 1 && d >= '1913-05-18') ? 2 : 1; };
const tlFront = e => e.front || 'other';
function tlKind(e){
  const s = (e.title_en || '') + ' ' + (e.event || '');
  if (/treaty|armistice|conference|declar|ultimatum|alliance|protocol|peace|mobili/i.test(e.title_en || '')) return 'dip';
  if (/naval|fleet|cruiser|torpedo|sea battle|Hamidiye|Averof/i.test(s)) return 'sea';
  if (/siege/i.test(e.title_en || '')) return 'siege';
  if (/battle|fight|attack|counter|assault|clash/i.test(e.title_en || '')) return 'battle';
  if (/liberat|captur|takes|take |enter|surrender|occup|fall|annex|unit/i.test(e.title_en || '')) return 'take';
  return 'ev';
}
const TL_ICON = {
  battle: '<svg viewBox="0 0 20 20"><path d="M4 4l12 12M16 4 4 16M3 7l4-4M13 3l4 4"/></svg>',
  siege: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="6" stroke-dasharray="2.6 2"/><circle cx="10" cy="10" r="1.6"/></svg>',
  sea: '<svg viewBox="0 0 20 20"><path d="M10 3v12M6 6h8M4 11q1 5 6 5t6-5"/></svg>',
  dip: '<svg viewBox="0 0 20 20"><path d="M5 3h7l3 3v11H5z"/><path d="M8 9h4M8 12h4"/></svg>',
  take: '<svg viewBox="0 0 20 20"><path d="M6 17V3M6 4h9l-2 3 2 3H6"/></svg>',
  ev: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="3"/></svg>'
};
const TL_KIND = {battle: ['Battle', 'Μάχη'], siege: ['Siege', 'Πολιορκία'], sea: ['At sea', 'Στη θάλασσα'], dip: ['Diplomacy', 'Διπλωματία'], take: ['Capture', 'Κατάληψη'], ev: ['Event', 'Γεγονός']};

// The Events tab: one war at a time (a search looks through both), a card about the war, search and filters,
// then every dated fact phase by phase, with the map snapshots slotted in by date. Built once per war; the filters
// only redraw the list, so typing in the search box keeps its focus.
function renderTimeline(){
  const el = $('#tlBody'); if (!el) return;
  if (!TL.listOpen){ if (typeof tlSyncListBtn === 'function') tlSyncListBtn(); return; }   // the drawer renders when it opens
  if (!STG.loaded || !EVENTS.length){ el.innerHTML = '<p class="hint pad">Φόρτωση των γεγονότων…</p>'; return; }
  if (TL.war == null) TL.war = typeof WAR !== 'undefined' && (WAR === '1' || WAR === '2') ? +WAR : 0;
  const W = TL_WARS[TL.war];
  const dated = EVENTS.filter(e => e.date_os), nWar = w => dated.filter(e => tlWarOf(e) === w).length;
  const phOfWar = w => PHASES.filter(p => !w || tlWarOf({war: p.war, date_os: p.date_os_start || p.date_os_end || ''}) === w).length;
  const playing = typeof PLAYBACK !== 'undefined' && PLAYBACK.on;
  const armies = ['greek', 'serbian', 'bulgarian', 'montenegrin', 'romanian', 'turkish'].filter(a => EVENTS.some(e => (e.armies || []).some(x => x === a || (a === 'turkish' && x === 'ottoman'))));
  const C = W ? {cls: 'w' + TL.war, kick: T2(...W.t), title: TL.war === 1 ? T2('The First Balkan War', 'Ο Α΄ Βαλκανικός Πόλεμος') : T2('The Second Balkan War', 'Ο Β΄ Βαλκανικός Πόλεμος'),
                 sub: dualDate(W.from, null, TL.war === 1 ? W.to : '1913-07-28'), text: T2(...W.s), n: nWar(TL.war), ph: phOfWar(TL.war)}
               : {cls: 'wa', kick: T2('Both wars', 'Και οι δύο πόλεμοι'), title: T2('Every event, 1912–1913', 'Όλα τα γεγονότα, 1912–1913'),
                 sub: T2('From the Balkan League to the last peace treaty', 'Από τη Βαλκανική Συμμαχία ως την τελευταία συνθήκη ειρήνης'),
                 text: T2('Every dated event of both wars and the treaties, in order and phase by phase. Pick a war above to read its story, or press play to watch the armies move day by day.',
                          'Όλα τα χρονολογημένα γεγονότα και των δύο πολέμων και οι συνθήκες, με τη σειρά, φάση προς φάση. Διάλεξε πόλεμο για να διαβάσεις την ιστορία του ή πάτησε αναπαραγωγή για να δεις τους στρατούς να κινούνται μέρα με τη μέρα.'),
                 n: dated.length, ph: phOfWar(0)};
  const ic = {search: '<svg viewBox="0 0 20 20"><circle cx="8.5" cy="8.5" r="5.5"/><path d="m13 13 4.5 4.5"/></svg>', play: '<svg viewBox="0 0 20 20"><path d="M7 4.5 13.5 10 7 15.5z"/></svg>',
    chev: '<svg viewBox="0 0 20 20"><path d="m6 8 4 4 4-4"/></svg>', x: '<svg viewBox="0 0 20 20"><path d="m5 5 10 10M15 5 5 15"/></svg>'};
  const close = T2('Close', 'Κλείσιμο');
  // the drawer: a sticky head (Events · count · ×), the filters, the war card folded away, then the phases
  el.innerHTML = `
    <div class="tlx-dh"><b>${esc(TAB_NAME.events)}</b><em id="tlDN"></em><span class="tlx-dhw ${C.cls}">${esc(C.kick)}</span>
      <button class="tlx-dx" type="button" data-tlclose="1" title="${esc(close)}" aria-label="${esc(close)}">${ic.x}</button></div>
    <div class="tlx-bar">
      <div class="tlx-dd" id="tlFrontDD">
        <button class="tlx-ddb" id="tlFrontBtn" aria-haspopup="listbox" aria-expanded="false"><span id="tlFrontLbl"></span><em id="tlFrontN"></em>${ic.chev}</button>
        <div class="tlx-ddm" id="tlFronts" role="listbox" hidden></div>
      </div>
      <button class="tlx-sbtn${TL.qRaw ? ' on' : ''}" id="tlSearchBtn" title="${T2('Search', 'Αναζήτηση')}" aria-label="${T2('Search', 'Αναζήτηση')}">${ic.search}</button>
    </div>
    <div class="tlx-search" id="tlSearchRow"${TL.qRaw ? '' : ' hidden'}>
      <div class="search">${ic.search}<input id="evSearch" type="search" placeholder="${T2('Search events, places, people…', 'Αναζήτηση γεγονότων, τόπων, προσώπων…')}" autocomplete="off" value="${esc(TL.qRaw || '')}"></div>
    </div>
    <div class="tlx-armyf">${armies.map(a => `<button class="chip sm" data-tla="${a}" title="${esc(armyNm(a))}"><i style="background:${armyCol(a)}"></i>${esc(armyNm(a))}</button>`).join('')}</div>
    <div class="tlx-count" id="tlCount"></div>
    <details class="tlx-about ${C.cls}"${TL.about ? ' open' : ''}><summary><span>${T2('About this war', 'Για τον πόλεμο')}</span><em>${esc(C.kick)} · ${C.n} ${T2('events', 'γεγονότα')}</em></summary>
    <article class="tr-card tlx-hero ${C.cls}">
      <div class="tr-band"><span class="tr-war">${esc(C.kick)}</span></div>
      <h3>${esc(C.title)}</h3>
      <div class="tr-sub">${C.sub}</div>
      <p class="tr-cover">${typeof lk === 'function' ? lk(C.text) : esc(C.text)}</p>
      ${W ? `<div class="tlx-armies">${W.armies.map(a => `<span class="army-pill"><i style="background:${armyCol(a)}"></i>${esc(armyNm(a))}</span>`).join('')}</div>` : ''}
      <div class="tr-foot"><span class="tr-meta"><b>${C.n}</b> ${T2('events', 'γεγονότα')} · <b>${C.ph}</b> ${T2('phases', 'φάσεις')}</span>
        ${W ? `<button class="tlx-only" data-tlmap="1" title="${T2('Show only this war’s armies on the map', 'Μόνο οι στρατοί αυτού του πολέμου στον χάρτη')}">${T2('Only this war', 'Μόνο αυτός')}</button>` : ''}
        <button class="tr-go" data-tlplay="1">${playing ? T2('Playing', 'Παίζει') : T2('Play', 'Αναπαραγωγή')}${ic.play}</button></div>
    </article></details>
    <div class="tlx-list" id="tlList"></div>`;
  el.querySelector('[data-tlclose]').onclick = () => tlOpenList(false);
  el.querySelector('.tlx-about').ontoggle = e => { TL.about = e.target.open; };
  el.querySelector('[data-tlplay]').onclick = () => { if (typeof playSetDate === 'function'){ if (typeof setWar === 'function') setWar(TL.war ? String(TL.war) : 'all'); playSetDate(W ? W.play : PB_START); playStart(); renderTimeline(); if (typeof viewHomeIfClose === 'function') viewHomeIfClose(); } };
  const sw = el.querySelector('[data-tlmap]'); if (sw) sw.onclick = () => { if (typeof setWar === 'function') setWar(String(TL.war)); if (typeof viewHomeIfClose === 'function') viewHomeIfClose(); };
  // the search hides behind its button until wanted
  const q = $('#evSearch'), row = $('#tlSearchRow'), sb = $('#tlSearchBtn');
  sb.onclick = () => {
    if (row.hidden){ row.hidden = false; sb.classList.add('on'); q.focus(); }
    else if (!q.value){ row.hidden = true; sb.classList.remove('on'); }
    else q.focus();
  };
  q.oninput = () => { TL.qRaw = q.value; TL.q = norm(q.value.trim()); tlRenderList(); };
  q.onkeydown = e => { if (e.key === 'Escape'){ e.stopPropagation(); q.value = ''; TL.qRaw = ''; TL.q = ''; row.hidden = true; sb.classList.remove('on'); tlRenderList(); } };
  // the fronts dropdown
  const dd = $('#tlFronts'), db = $('#tlFrontBtn');
  db.onclick = () => { dd.hidden = !dd.hidden; db.setAttribute('aria-expanded', String(!dd.hidden)); };
  el.querySelectorAll('[data-tla]').forEach(b => b.onclick = () => { TL.army = TL.army === b.dataset.tla ? null : b.dataset.tla; tlRenderList(); });
  tlRenderList();
}
document.addEventListener('pointerdown', e => {          // a click elsewhere closes the fronts dropdown
  const dd = document.getElementById('tlFronts');
  if (dd && !dd.hidden && !e.target.closest('#tlFrontDD')){ dd.hidden = true; $('#tlFrontBtn').setAttribute('aria-expanded', 'false'); }
});
function tlPass(e){
  if (TL.army && !(e.armies || []).some(a => a === TL.army || (TL.army === 'turkish' && a === 'ottoman'))) return false;
  if (TL.verd && e.verified !== TL.verd) return false;
  if (TL.q && !norm([e.title_en, e.title_el, e.place, e.place_modern, e.event, e.event_el, e.map_text, e.result,
    ...(e.commanders || []).map(c => typeof c === 'string' ? c : c.name)].join(' ')).includes(TL.q)) return false;
  return true;
}
function tlRenderList(){
  const L = $('#tlList'); if (!L) return;
  const searching = !!TL.q;
  // a search looks through both wars; otherwise the war chosen above
  const allWars = searching || TL.war === 0;
  const base = EVENTS.filter(e => e.date_os && (allWars || tlWarOf(e) === TL.war) && tlPass(e))
    .sort((a, b) => a.date_os.localeCompare(b.date_os) || String(a.date_os_end || '').localeCompare(String(b.date_os_end || '')));
  const fronts = {}; base.forEach(e => fronts[tlFront(e)] = (fronts[tlFront(e)] || 0) + 1);
  if (TL.front !== 'all' && !fronts[TL.front]) TL.front = 'all';
  const evs = base.filter(e => TL.front === 'all' || tlFront(e) === TL.front);
  const FR = [['all', T2('All fronts', 'Όλα τα μέτωπα'), base.length], ...Object.keys(TL_FRONT).filter(k => fronts[k]).map(k => [k, T2(...TL_FRONT[k]), fronts[k]])];
  const curF = FR.find(f => f[0] === TL.front) || FR[0];
  $('#tlFrontLbl').textContent = curF[1]; $('#tlFrontN').textContent = curF[2];
  $('#tlFrontBtn').classList.toggle('set', TL.front !== 'all');
  $('#tlFronts').innerHTML = FR.map(([k, t, n]) => `<button role="option" aria-selected="${TL.front === k}" class="${TL.front === k ? 'on' : ''}" data-tlf="${k}"><span>${esc(t)}</span><em>${n}</em></button>`).join('');
  $$('#tlFronts [data-tlf]').forEach(b => b.onclick = () => { TL.front = b.dataset.tlf; $('#tlFronts').hidden = true; $('#tlFrontBtn').setAttribute('aria-expanded', 'false'); tlRenderList(); });
  $$('#tlBody [data-tla]').forEach(b => b.classList.toggle('on', b.dataset.tla === TL.army));
  const filtered = searching || TL.army || TL.verd || TL.front !== 'all';
  $('#tlCount').innerHTML = filtered ? `${evs.length} ${T2(evs.length === 1 ? 'event' : 'events', 'γεγονότα')}${searching && TL.war ? ' · ' + T2('both wars', 'και οι δύο πόλεμοι') : ''} <button class="link-btn" id="tlClear">${T2('Clear filters', 'Καθαρισμός')}</button>` : '';
  // the head names what the list covers: a search looks through both wars
  const dhw = $('#tlBody .tlx-dhw');
  if (dhw && TL.war){ dhw.className = 'tlx-dhw ' + (searching ? 'wa' : 'w' + TL.war); dhw.textContent = searching ? T2('Both wars', 'Και οι δύο πόλεμοι') : T2(...TL_WARS[TL.war].t); }
  // the folded card about one war does not sit over results from both
  const ab = $('#tlBody .tlx-about'); if (ab) ab.hidden = searching && !!TL.war;
  const clr = $('#tlClear'); if (clr) clr.onclick = () => { TL.q = ''; TL.qRaw = ''; TL.army = null; TL.verd = ''; TL.front = 'all'; renderTimeline(); };
  // phases, each with its facts; the map stages slot in by date (not while filtering)
  const phs = PHASES.filter(p => allWars || tlWarOf({war: p.war, date_os: p.date_os_start || p.date_os_end || ''}) === TL.war);
  const phOf = e => (e.phase_id && phs.find(p => p.id === e.phase_id)) || phs.find(p => (!p.date_os_start || e.date_os >= p.date_os_start) && (!p.date_os_end || e.date_os <= p.date_os_end)) || null;
  const groups = new Map(); phs.forEach(p => groups.set(p.id, {p, items: []}));
  const loose = {p: null, items: []};
  evs.forEach(e => { const p = phOf(e); (p ? groups.get(p.id) : loose).items.push({e, d: e.date_os}); });
  if (!filtered){
    const stages = (STG.list.main || []).filter(s => s.date_os && (!TL.war || (TL.war === 1 ? s.date_os < '1913-05-18' : s.date_os >= '1913-05-18')));
    stages.forEach(s => { const p = phs.find(q => (!q.date_os_start || s.date_os >= q.date_os_start) && (!q.date_os_end || s.date_os <= q.date_os_end)); (p ? groups.get(p.id) : loose).items.push({s, d: s.date_os}); });
  }
  const G = [...groups.values(), loose].filter(g => g.items.length);
  G.forEach(g => g.items.sort((a, b) => a.d.localeCompare(b.d) || (a.s ? -1 : 1)));
  L.innerHTML = G.map(g => `
      <section class="tlx-ph">
        ${g.p ? `<header class="tlx-phh" data-ph="${esc(g.p.id)}"><div class="tlx-phk">${+g.p.war === 2 ? 'Β΄ · ' : +g.p.war === 1 ? 'Α΄ · ' : ''}${T2('Phase', 'Φάση')} ${esc(g.p.order ?? '')}${(r => r ? `<span class="tlx-phd"> · ${esc(r)}</span>` : '')(dateRange(g.p.date_os_start, g.p.date_os_end, LANG))}</div><h3>${esc(stageTxt(g.p, 'title'))}</h3>${stageTxt(g.p, 'summary') ? `<details class="tlx-phs"><summary>${T2('About this phase', 'Για τη φάση')}</summary><p>${typeof lk === 'function' ? lk(stageTxt(g.p, 'summary')) : esc(stageTxt(g.p, 'summary'))}</p></details>` : ''}</header>` : ''}
        <ol class="tlx-items">${g.items.map(it => it.s ? tlStageRow(it.s) : tlRow(it.e)).join('')}</ol>
      </section>`).join('') || `<p class="hint pad">${T2('No events match these filters.', 'Κανένα γεγονός με αυτά τα φίλτρα.')}</p>`;
  L.querySelectorAll('.tlx-it[data-tlev]').forEach(li => {
    li.querySelector('.tlx-head').onclick = () => { const id = li.dataset.tlev; TL.open.has(id) ? TL.open.delete(id) : TL.open.add(id); li.classList.toggle('open'); li.querySelector('.tlx-more').innerHTML = TL.open.has(id) ? tlMore(evById[id]) : ''; tlWireMore(li);
      // desktop: the map frames the event beside the drawer; on phones the drawer covers the map, so the map moves only
      // from the row's own buttons, which step the drawer aside
      if (TL.open.has(id) && !isNarrow()) focusEvent(evById[id]); };
    tlWireMore(li);
  });
  L.querySelectorAll('[data-tlstage]').forEach(b => b.onclick = () => { const s = STG.byId[b.dataset.tlstage]; if (!s) return; const i = STG.list[s.area].indexOf(s); STG.on && STG.idx === i ? stageOff() : showStage(s.area, i); });
  setHud(`${evs.length} ${T2('events', 'γεγονότα')}`);
  const dn = $('#tlDN'); if (dn) dn.textContent = evs.length;
  // the dock follows the filters: its clusters, the list button's count and dot
  if (typeof tlBuildTrack === 'function') tlBuildTrack();
  tlSyncListBtn();
  if (typeof PLAYBACK !== 'undefined' && PLAYBACK.on) tlSync(PLAYBACK.date, true);
}
function tlRow(e){
  const k = tlKind(e), open = TL.open.has(e.id), arm = (e.armies || []).slice(0, 3);
  const g = e.date_greg || gregOf(e.date_os), d = e.date_os, d2 = e.date_os_end && e.date_os_end !== d ? e.date_os_end : '';
  const day = s => { const [y, m, dd] = s.split('-'); return +dd + ' ' + (LANG === 'el' ? MON_EL : MON_EN)[+m - 1] + (+y < 1912 ? ' ' + y : ''); };
  return `<li class="tlx-it k-${k}${open ? ' open' : ''}" data-tlev="${esc(e.id)}" data-d="${esc(d)}">
    <button class="tlx-head" aria-expanded="${open}">
      <span class="tlx-date"><b><span>${day(d)}${d2 ? '–' : ''}</span>${d2 ? `<span>${day(d2)}</span>` : ''}</b><em>${esc(fmtD(g, LANG))}</em></span>
      <span class="tlx-dot" style="--c:${arm.length ? armyCol(arm[0]) : '#8a919c'}">${TL_ICON[k]}</span>
      <span class="tlx-txt"><b>${esc(evTitle(e))}</b>${tlRes(e) ? `<em>${esc(tlRes(e))}</em>` : ''}<i>${arm.map(a => `<s style="background:${armyCol(a)}" title="${esc(armyNm(a))}"></s>`).join('')}${esc(T2(...TL_KIND[k]))}${evPlaceText(e) ? ' · ' + esc(evPlaceText(e)) : ''}</i></span>
    </button>
    <div class="tlx-more">${open ? tlMore(e) : ''}</div>
  </li>`;
}
const tlRes = e => LANG === 'el' ? e.result_el || '' : e.result || '';
function tlMore(e){
  if (!e) return '';
  const cm = (e.commanders || []).map(c => typeof c === 'string' ? c : c.name).filter(Boolean);
  return `<p>${typeof lk === 'function' ? lk(evText(e)) : esc(evText(e))}</p>
    ${cm.length ? `<p class="tlx-cm"><b>${T2('Commanders', 'Διοικητές')}:</b> ${cm.map(c => typeof lk === 'function' ? lk(c) : esc(c)).join(', ')}</p>` : ''}
    ${tx(e, 'significance') ? `<p class="tlx-why"><b>${T2('Why it mattered', 'Γιατί μέτρησε')}:</b> ${typeof lk === 'function' ? lk(tx(e, 'significance')) : esc(tx(e, 'significance'))}</p>` : ''}
    ${evMapNote(e) ? `<p class="tlx-where">${esc(evMapNote(e))}</p>` : ''}
    <div class="tlx-acts"><button class="tlx-btn" data-tlopen="${esc(e.id)}">${T2('Full page', 'Πλήρης σελίδα')} →</button><button class="tlx-btn" data-tlfly="${esc(e.id)}">${T2('Show on the map', 'Στον χάρτη')}</button>${typeof playSetDate === 'function' ? `<button class="tlx-btn pl" data-tlday="${esc(e.date_os)}"><svg viewBox="0 0 20 20"><path d="M6 4l10 6-10 6z"/></svg>${T2('Watch this day', 'Δες αυτή τη μέρα')}</button>` : ''}</div>`;
}
// a row's buttons; on phones the drawer steps aside so the map shows (on desktop the map frames right of it: tlDrawerL)
function tlWireMore(li){
  const away = () => { if (isNarrow()) tlOpenList(false); };
  li.querySelectorAll('[data-tlopen]').forEach(b => b.onclick = () => { away(); TL.sel = b.dataset.tlopen; openEvent(evById[b.dataset.tlopen]); if (typeof tlMarkSel === 'function') tlMarkSel(); });
  li.querySelectorAll('[data-tlfly]').forEach(b => b.onclick = () => { away(); focusEvent(evById[b.dataset.tlfly]); });
  li.querySelectorAll('[data-tlday]').forEach(b => b.onclick = () => { away(); TL.pin = li.dataset.tlev; playSetDate(b.dataset.tlday); const e = evById[li.dataset.tlev]; if (e) focusEvent(e); });
}
function tlStageRow(s){
  const on = STG.on && STG.cur && STG.cur.s === s;
  return `<li class="tlx-stage${on ? ' on' : ''}" data-d="${esc(s.date_os)}"><button data-tlstage="${esc(s.id)}" title="${T2('Show the map as it was at this date', 'Ο χάρτης όπως ήταν αυτή την ημερομηνία')}">
    <svg viewBox="0 0 20 20"><path d="M2.5 5 7.5 3l5 2 5-2v12l-5 2-5-2-5 2zM7.5 3v12M12.5 5v12"/></svg>
    <span><em>${T2('Map snapshot', 'Ο χάρτης')} · ${esc(fmtD(s.date_os, LANG))}</em><b>${esc(stageTxt(s, 'title'))}</b></span><i>${on ? T2('shown', 'εμφανίζεται') : T2('show', 'εμφάνιση')}</i></button></li>`;
}
// playback → the list: mark the latest fact up to the day being played and keep it in view
function tlSync(date, force){
  if (!TL.listOpen || !date || TL.q) return;
  const w = date >= '1913-05-18' ? 2 : 1;
  if (TL.war && w !== TL.war){ TL.war = w; TL.front = 'all'; renderTimeline(); return; }
  const items = $$('#tlList .tlx-it');
  let cur = null; for (const li of items) if (li.dataset.d <= date) cur = li;
  // the row whose "Watch this day" was pressed stays the marked one on its day (not the last row of that day)
  if (TL.pin){ const p = items.find(li => li.dataset.tlev === TL.pin); if (p && p.dataset.d === date) cur = p; else TL.pin = null; }
  if (cur === TL.now && !force) return;
  if (TL.now) TL.now.classList.toggle('now', false);
  TL.now = cur;
  // 3.17, while a playback runs: the rows of the events that start on the day shown open with a short description (the
  // playback pauses on that day, play.js pbTick); on a quiet day the latest event stays open
  const today = items.filter(li => li.dataset.d === date);
  if (typeof PLAYBACK !== 'undefined' && PLAYBACK.on) tlAutoOpen(today.length ? today : cur ? [cur] : []);
  if (cur){ cur.classList.add('now'); tlScrollTo(today[0] || cur); }
}
// open these rows with a short description (.tlx-brief) and fold the ones opened before; a row opened by hand stays as it is
function tlAutoOpen(L){
  const want = new Set(L);
  $$('#tlList .tlx-it.auto').forEach(li => { if (want.has(li)) return; li.classList.toggle('auto', false); const b = li.querySelector('.tlx-brief'); if (b) b.outerHTML = ''; });
  L.forEach(li => {
    if (li.classList.contains('auto') || li.classList.contains('open')) return;
    const e = evById[li.dataset.tlev]; if (!e) return;
    li.classList.add('auto');
    li.querySelector('.tlx-head').insertAdjacentHTML('afterend', tlBrief(e));
    const b = li.querySelector('.tlx-brief [data-tlopen]');
    if (b) b.onclick = () => { if (isNarrow()) tlOpenList(false); TL.sel = e.id; openEvent(e); if (typeof tlMarkSel === 'function') tlMarkSel(); };
  });
}
// the short description: the event's first sentence or two, and what came of it
function tlBrief(e){
  // an event whose text only repeats its title is told by why it mattered instead
  const sn = x => norm(String(x || '')).replace(/[^\p{L}\p{N}]+/gu, '');
  let src = evText(e); if (!src || sn(src) === sn(evTitle(e))) src = tx(e, 'significance') || src;
  const t = typeof firstSent === 'function' ? firstSent(src, 240) : src, r = tlRes(e);
  return `<div class="tlx-brief"><p>${typeof lk === 'function' ? lk(t) : esc(t)}</p>${r ? `<p class="tlx-res">${esc(r)}</p>` : ''}<button class="tlx-btn" data-tlopen="${esc(e.id)}">${T2('Full page', 'Πλήρης σελίδα')} →</button></div>`;
}
// bring the day's row into view below the sticky phase header: a short glide, or a jump when it is far away
function tlScrollTo(li){
  const p = $('#pane-events'); if (!p) return;
  const r = li.getBoundingClientRect(), pr = p.getBoundingClientRect(), dh = p.querySelector('.tlx-dh');
  const hd = li.closest('.tlx-ph')?.querySelector('.tlx-phh'), top = pr.top + (dh ? dh.offsetHeight : 0) + (hd ? hd.offsetHeight : 0) + 8;
  // 3.19: the row goes to the top of the visible list (the day's first event first, its later rows below it)
  const d = r.top - top;
  if (Math.abs(d) < 4) return;
  p.scrollTo({top: p.scrollTop + d, behavior: Math.abs(d) < p.clientHeight * 1.5 ? 'smooth' : 'auto'});
}

/* ---------------- Events state + renderEvents (moved from panel.js, Dec 2026 structure round) ---------------- */
const EVF = {war: '1', army: null, front: '', verd: '', q: ''};     // kept for older callers (war switch, links)
function initEvents(){}
function evPass(e){
  if (EVF.war !== 'all' && String(e.war ?? (e.inset ? 0 : '')) !== EVF.war) return false;
  if (EVF.army && !(e.armies || []).some(a => a === EVF.army || (EVF.army === 'turkish' && a === 'ottoman'))) return false;
  if (EVF.front && evFront(e) !== EVF.front) return false;
  if (EVF.verd && e.verified !== EVF.verd) return false;
  if (EVF.q && !norm([e.title_en, e.title_el, e.place, e.place_modern, e.event, e.event_el, e.map_text].join(' ')).includes(EVF.q)) return false;
  return true;
}
function renderEvents(){
  // the war switch picks the war the drawer lists; a re-render (language, data) keeps the war picked
  if (typeof TL !== 'undefined' && EVF.war !== EVF._seen){ EVF._seen = EVF.war; const w = EVF.war === '1' || EVF.war === '2' ? +EVF.war : 0; if (TL.war !== w){ TL.war = w; TL.front = 'all'; } }
  tlPopClose();
  if (TL.listOpen) renderTimeline();
  if (typeof tlBuildTrack === 'function') tlBuildTrack();
  tlSyncListBtn();
}

/* ---------------- the timeline dock: the Events drawer, the popover, opening an event (Dec 2026 structure round) ---------------- */
// the events the drawer lists: the war it follows (a search looks through both), the army/check/search filters, the front
function tlListEvents(){
  if (TL.war == null) TL.war = typeof WAR !== 'undefined' && (WAR === '1' || WAR === '2') ? +WAR : 0;
  const allWars = !!TL.q || !TL.war;
  return EVENTS.filter(e => e.date_os && (allWars || tlWarOf(e) === TL.war) && tlPass(e) && (TL.front === 'all' || tlFront(e) === TL.front));
}
const tlFiltered = () => !!(TL.q || TL.army || TL.verd || (TL.front && TL.front !== 'all'));
// the dock's Events button: the count of the list, a dot while a filter is on, pressed while the drawer is open
function tlSyncListBtn(){
  const b = document.getElementById('tlListBtn'); if (!b || !EVENTS.length) return;
  $('#tlListN').textContent = tlListEvents().length;
  if (typeof pbIdleSub === 'function') pbIdleSub();            // the idle dock's subline shows the same count
  b.classList.toggle('f', tlFiltered()); b.classList.toggle('on', TL.listOpen); b.setAttribute('aria-expanded', String(TL.listOpen));
}
// open, close or (no argument) toggle the Events drawer; it renders on opening
function tlOpenList(open){
  const pe = $('#pane-events'); if (!pe) return;
  if (open === undefined) open = !TL.listOpen;
  open = !!open;
  const was = TL.listOpen;
  if (open && typeof tlDock === 'function') tlDock(true);       // the drawer opens from the dock (hidden when the map opens)
  TL.listOpen = open; pe.hidden = !open;
  tlPopClose();
  if (open && !was){
    renderTimeline();
    // the shown day, else the open event, else the top
    if (!(typeof PLAYBACK !== 'undefined' && PLAYBACK.on)){ const li = TL.sel && $(`#tlList .tlx-it[data-tlev="${CSS.escape(TL.sel)}"]`); if (li) tlScrollTo(li); else pe.scrollTop = 0; }
  }
  if (open && isNarrow() && $('#side').dataset.sheet !== 'peek') setSheet('peek');
  if (!open){ const dd = $('#tlFronts'); if (dd) dd.hidden = true; }
  if (open !== was) tlReframe();
  tlSyncListBtn();
}
// the dock's search button: the drawer, with its search open and focused
function tlFind(){
  tlOpenList(true);
  const row = $('#tlSearchRow'), q = $('#evSearch'), sb = $('#tlSearchBtn'); if (!row || !q) return;
  row.hidden = false; if (sb) sb.classList.add('on');
  $('#pane-events').scrollTop = 0; q.focus(); q.select();
}
// a phase from a link or the phase card: the drawer at that phase (its war shown), the band flashes on the track
function tlFocusPhase(id){
  const ph = phById[id]; if (!ph) return;
  tlPopClose();
  TL.front = 'all';
  const pw = tlWarOf({war: ph.war, date_os: ph.date_os_start || ph.date_os_end || ''});
  if (typeof WAR !== 'undefined' && WAR !== 'all' && String(pw) !== WAR) setWar(String(pw));
  else if (TL.war && TL.war !== pw){ TL.war = pw; }
  if (TL.listOpen) renderTimeline(); else tlOpenList(true);
  const pe = $('#pane-events'), h = $(`#tlList .tlx-phh[data-ph="${CSS.escape(id)}"]`);
  if (pe && h){ const sec = h.closest('.tlx-ph') || h, dh = pe.querySelector('.tlx-dh');
    pe.scrollTop += sec.getBoundingClientRect().top - pe.getBoundingClientRect().top - (dh ? dh.offsetHeight : 0); }
  const b = $(`#timeline .tl-band[data-tlph="${CSS.escape(id)}"]`);
  if (b){ b.classList.remove('flash'); void b.offsetWidth; b.classList.add('flash'); setTimeout(() => b.classList.remove('flash'), 1600); }
}
// an event from the dock: pause, show its war, open its page (the panel) and frame it on the map
function tlOpenEvent(e){
  if (!e) return;
  if (typeof PLAYBACK !== 'undefined' && PLAYBACK.playing) playPause();
  if (typeof WAR !== 'undefined' && WAR !== 'all' && tlWarOf(e) !== +WAR) setWar(String(tlWarOf(e)));
  tlPopClose();
  if (isNarrow() && TL.listOpen) tlOpenList(false);
  TL.sel = e.id;
  openEvent(e);
  if (typeof tlMarkSel === 'function') tlMarkSel();
  if (TL.listOpen){ const li = $(`#tlList .tlx-it[data-tlev="${CSS.escape(e.id)}"]`); if (li) tlScrollTo(li); }
}
// desktop, drawer open: the drawer covers the left of the free map area, so the map frames right of it. shell.js computes
// INSETS (panel, dock); each time it announces them ('insets', on document; this listener is registered before the
// others) the left inset is widened to the drawer's right edge + 12, and opening or closing the drawer moves the map
// the same way the panel does (shellRecenter). The CSS variables stay the shell's: the dock itself never moves.
// Fit, flights, per-day playback, story cameras and the callout all read INSETS through visibleViewRect().
TL.shellL = null;
function tlDrawerL(baseL){
  const pe = document.getElementById('pane-events');
  if (isNarrow() || !TL.listOpen || !pe || pe.hidden || !pe.offsetWidth) return baseL;
  const l = Math.max(12, baseL) + pe.offsetWidth + 12;        // the drawer's left = the dock's left (max(gap, --inset-l))
  return l > baseL && view.clientWidth - l - ((INSETS && INSETS.r) || 0) >= 360 ? l : baseL;
}
document.addEventListener('insets', e => {
  if ((e.detail && e.detail.tlDrawer) || typeof INSETS === 'undefined' || !INSETS) return;
  TL.shellL = INSETS.l; INSETS.l = tlDrawerL(TL.shellL);
});
function tlReframe(){
  if (typeof INSETS === 'undefined' || !INSETS || typeof view === 'undefined') return;
  const old = {...INSETS}, l = tlDrawerL(TL.shellL ?? INSETS.l);
  if (l === old.l) return;
  const map = typeof META !== 'undefined' && META;
  // the whole map in view (zoomed out to its fit or beyond, no flight): it is fitted again into the new free area, so
  // the drawer never hides its edges; closing the drawer fits it back. A closer view keeps its centre (shellRecenter).
  const f0 = map && !FLYING ? tlFitOf() : null, whole = f0 && S <= f0.S * 1.04;
  INSETS.l = l;
  const vw = view.clientWidth, vh = view.clientHeight;
  if (whole) tlTween(tlFitOf());
  else if (typeof shellRecenter === 'function' && map) shellRecenter({...old, vw, vh}, {...INSETS, vw, vh});
  document.dispatchEvent(new CustomEvent('insets', {detail: {...INSETS, tlDrawer: true}}));
}
// the whole-map fit for the current free area (map.js fit(), computed without moving the map)
function tlFitOf(){ const s = S, x = TX, y = TY; fit(); const r = {S, TX, TY}; S = s; TX = x; TY = y; return r; }
// a short glide to a framing (a flight started meanwhile takes over)
function tlTween(to){
  if (typeof SHELL !== 'undefined' && SHELL.rc){ cancelAnimationFrame(SHELL.rc.raf); SHELL.rc = null; }
  cancelAnimationFrame(TL.twRaf);
  const s0 = S, x0 = TX, y0 = TY, t0 = performance.now();
  const step = now => {
    if (FLYING) return;
    let k = Math.min(1, (now - t0) / 260); k = 1 - Math.pow(1 - k, 3);
    S = s0 + (to.S - s0) * k; TX = x0 + (to.TX - x0) * k; TY = y0 + (to.TY - y0) * k; render();
    if (k < 1) TL.twRaf = requestAnimationFrame(step); else settleSoon();
  };
  TL.twRaf = requestAnimationFrame(step);
}

/* the popover over the dock: a cluster's events, the events before/after the span, a phase card */
function tlPopRows(evs){
  const day = s => { const [y, m, d] = s.split('-'); return +d + ' ' + (LANG === 'el' ? MON_EL : MON_EN)[+m - 1] + ' ' + y; };
  return `<div class="tlp-list">${evs.map(e => { const k = tlKind(e), arm = (e.armies || []).slice(0, 4);
    return `<button class="tlp-r${TL.sel === e.id ? ' sel' : ''}" type="button" data-tlpev="${esc(e.id)}"><span class="tlp-d">${esc(day(e.date_os))}</span>
      <span class="tlp-i w${tlWarOf(e)} k-${k}">${TL_ICON[k]}</span>
      <span class="tlp-t"><b>${esc(evTitle(e))}</b><i>${arm.map(a => `<s style="background:${armyCol(a)}" title="${esc(armyNm(a))}"></s>`).join('')}${esc(T2(...TL_KIND[k]))}${evPlaceText(e) ? ' · ' + esc(evPlaceText(e)) : ''}</i></span></button>`; }).join('')}</div>`;
}
function tlPopOpen(kind, key, anchor, pinned){
  const pop = $('#tlPop'), tl = $('#timeline'); if (!pop || !tl) return;
  let h = '', cls = 'tl-pop';
  if (kind === 'c' || kind === 'e'){
    const evs = kind === 'c' ? ((TL.cl || [])[key] || {}).evs : key < 0 ? TL.pre : TL.post;
    if (!evs || !evs.length) return tlPopClose();
    const head = kind === 'e' ? T2(key < 0 ? 'Earlier' : 'Later', key < 0 ? 'Νωρίτερα' : 'Αργότερα') : dateRange(evs[0].date_os, evs[evs.length - 1].date_os, LANG);
    h = `<div class="tlp-h"><b>${esc(head)}</b><em>${evs.length} ${T2(evs.length === 1 ? 'event' : 'events', 'γεγονότα')}</em></div>${tlPopRows(evs)}`;
  } else {
    const p = phById[key]; if (!p) return tlPopClose();
    const sum = stageTxt(p, 'summary'), w = tlPhWar(p);
    const n = EVENTS.filter(e => e.date_os && (e.phase_id ? e.phase_id === p.id : tlPhOf(e.date_os) === p)).length;
    const d = dateRange(p.date_os_start, p.date_os_end, LANG);
    cls += ' tlp-phc w' + w;
    h = `<div class="tlp-ph"><div class="tlp-k">${esc(tlPhKick(p))}${d ? ' · ' + esc(d) : ''}</div><h4>${esc(stageTxt(p, 'title'))}</h4>
      ${sum ? `<p>${typeof lk === 'function' ? lk(sum) : esc(sum)}</p>` : ''}
      <div class="tlp-n"><b>${n}</b> ${T2('events', 'γεγονότα')}</div>
      <div class="tlp-acts"><button class="tlp-btn pri" type="button" data-tlpplay="${esc(p.id)}"><svg viewBox="0 0 20 20"><path d="M6 4l10 6-10 6z"/></svg>${T2('Play this phase', 'Αναπαραγωγή φάσης')}</button>
        <button class="tlp-btn" type="button" data-tlplist="${esc(p.id)}">${T2('In the list', 'Στη λίστα')}</button></div></div>`;
  }
  if (TL.pop && TL.pop.anchor && TL.pop.anchor !== anchor) TL.pop.anchor.classList.remove('pop');
  pop.className = cls; pop.innerHTML = h; pop.hidden = false; pop.scrollTop = 0;
  TL.pop = {kind, key, anchor, pinned: !!pinned};
  if (anchor) anchor.classList.add('pop');
  // above its trigger, kept inside the dock (phones: full width, by CSS)
  const tr = tl.getBoundingClientRect(), ar = anchor ? anchor.getBoundingClientRect() : tr, pw = pop.offsetWidth;
  pop.style.left = Math.round(clamp(ar.left + ar.width / 2 - tr.left - pw / 2, 0, Math.max(0, tr.width - pw))) + 'px';
}
function tlPopToggle(kind, key, anchor){
  if (TL.pop && TL.pop.kind === kind && TL.pop.key === key && TL.pop.pinned) return tlPopClose();
  clearTimeout(TL.hovT); tlPopOpen(kind, key, anchor, true);
}
function tlPopClose(){
  const pop = document.getElementById('tlPop'); if (!pop || pop.hidden) { TL.pop = null; return; }
  pop.hidden = true; pop.innerHTML = '';
  if (TL.pop && TL.pop.anchor) TL.pop.anchor.classList.remove('pop');
  TL.pop = null;
}
function tlPopHoverOut(){
  clearTimeout(TL.outT);
  TL.outT = setTimeout(() => { const pop = $('#tlPop'); if (TL.pop && !TL.pop.pinned && !pop.matches(':hover') && !(TL.pop.anchor && TL.pop.anchor.matches(':hover'))) tlPopClose(); }, 220);
}
(function initTlPop(){
  const pop = document.getElementById('tlPop'); if (!pop) return;
  pop.addEventListener('click', e => {
    const r = e.target.closest('[data-tlpev]'); if (r) return tlOpenEvent(evById[r.dataset.tlpev]);
    const pl = e.target.closest('[data-tlpplay]');
    if (pl){ const p = phById[pl.dataset.tlpplay]; if (!p) return; const w = tlWarOf({war: p.war, date_os: p.date_os_start || p.date_os_end || ''});
      tlPopClose(); if (typeof WAR !== 'undefined' && WAR !== 'all' && String(w) !== WAR) setWar(String(w));
      playSetDate(p.date_os_start || osOf(pbA())); playStart(); return; }
    const li = e.target.closest('[data-tlplist]'); if (li) return tlFocusPhase(li.dataset.tlplist);
  });
  pop.addEventListener('pointerover', () => clearTimeout(TL.outT));
  pop.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') tlPopHoverOut(); });
  // a press anywhere else closes it (its triggers toggle it themselves)
  document.addEventListener('pointerdown', e => { if (!pop.hidden && !e.target.closest('#tlPop, .tl-c, .tl-band, .tl-edge')) tlPopClose(); }, true);
})();
