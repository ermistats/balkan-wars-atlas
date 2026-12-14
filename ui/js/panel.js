/* panel.js: the info pages (place, event, battle, route, label, stage pages), the event helpers (focusEvent/openEvent/evRow)
   and the delegated link handler. The frame (setTab/setSide/setSheet) is in shell.js, Map tools in tools.js,
   the Places list in places.js, EVF/renderEvents in stages.js (Dec 2026 structure round). */
'use strict';

let LANG = 'el';          // Greek only for now (the English texts stay in the data)
let TAB = 'info', PREV_TAB = 'places';
const TAB_NAME = {info: 'Γεγονότα', places: 'Περιοχές', events: 'Γεγονότα', tours: 'Ιστορικό'};
const tx = (o, base) => o ? (o[base + '_' + LANG] || o[base + '_en'] || o[base + '_el'] || '') : '';
const evTitle = e => (LANG === 'el' ? e.title_el || e.title_en : e.title_en || e.title_el) || e.place || e.id;
const evText = e => (LANG === 'el' ? e.event_el || e.event : e.event || e.event_el) || '';
const warName = w => w === 1 ? 'Α΄ Βαλκανικός Πόλεμος' : w === 2 ? 'Β΄ Βαλκανικός Πόλεμος' : w === 0 ? 'Treaty / settlement' : '';
const vbadge = () => '';      // 3.19: the checking marks (verified, confidence) were working notes, not shown to readers
const armyBars = arr => (arr || []).map(a => `<i class="ab" style="background:${armyCol(a)}" title="${esc(ARMY_NAME[a] || ctrlName(ctrlKey(a)) || a)}"></i>`).join('');

const P2 = (en, el) => LANG === 'el' ? el : en;

/* ---------------- event helpers (the Events list itself: stages.js) ---------------- */
const evFront = e => e.front || (e.region ? e.region.replace(/\s*\(.*\)/, '') : '');
const FRONT_NAMES = {macedonia: 'Μακεδονία', thrace: 'Θράκη', epirus: 'Ήπειρος', albania: 'Αλβανία', aegean: 'Αιγαίο', kosovo_sanjak: 'Κόσοβο & Σαντζάκι', dobruja: 'Δοβρουτσά', bulgaria: 'Βουλγαρία'};
const frontName = f => FRONT_NAMES[f] || f;
const evDate = e => e.date_greg || gregOf(e.date_os) || '';
// 3.17: a day within the wars, in any date of the panel, opens the timeline on that day ([data-tlday], panel click)
const tlDayOk = os => /^\d{4}-\d{2}-\d{2}/.test(os || '') && typeof PB_START !== 'undefined' && os.slice(0, 10) >= PB_START && os.slice(0, 10) <= PB_END;
const tlDayAttr = os => tlDayOk(os) ? ` data-tlday="${esc(os.slice(0, 10))}" title="${P2('See this day on the timeline', 'Δες αυτή τη μέρα στο χρονολόγιο')}"` : '';
const tlDay = (os, html, cls = '') => tlDayOk(os) ? `<button type="button" class="tl-day ${cls}"${tlDayAttr(os)}>${html}</button>` : html;
function evRow(e){
  const [y, m, d] = String(e.date_os || '').split('-');
  return `<div class="evr${SELE === e ? ' sel' : ''}" data-ev="${esc(e.id)}" title="${esc(dateRange(e.date_greg || gregOf(e.date_os), e.date_greg_end, 'el'))} (νέο ημερολόγιο)">
    <div class="evr-d${tlDayOk(e.date_os) ? ' tl-day' : ''}"${tlDayAttr(e.date_os)}><b>${d ? +d : ''}</b><span>${m ? MON_EL[+m - 1] : ''} ${y ? "'" + y.slice(2) : ''}</span></div>
    <div class="evr-m"><div class="evr-t">${esc(evTitle(e))}</div><div class="evr-s">${armyBars(e.armies)}<span>${esc(evPlaceText(e))}</span>${vbadge(e.verified)}</div></div></div>`;
}

/* ---------------- events on the map ---------------- */
let SELE = null;
function eventLabel(e){ return byId[e.date_label_id] || (e.label_ids || []).map(i => byId[i]).find(Boolean); }
// the places an event is shown at when nothing about it is printed on the map: place_keys (several, or a stand-in for a
// place off the map, see map_note), else place_key
const eventPlaceKeys = e => [...(e.place_keys || []), e.place_key].filter((k, i, a) => k && DOSS[k] && a.indexOf(k) === i);
const evMapNote = e => tx(e, 'map_note');
// the place named in event lists: the printed/modern place, else the names of its places
function evPlaceText(e){
  if (e.place_modern || e.place) return e.place_modern || e.place;
  return eventPlaceKeys(e).map(k => { const d = DOSS[k], n = d.names || {}; return LANG === 'el' ? placeTitle(d) : n.modern_en || placeTitle(d); }).join(', ');
}
// where an event sits on the canvas (the same order focusEvent uses): its printed label, xy, coordinates, its places' names, their coordinates
function eventPoints(e){
  const mid = o => [(o.b[0] + o.b[2]) / 2, (o.b[1] + o.b[3]) / 2], ll = (lon, lat) => GEOREF && lat != null ? ll2px(+lon, +lat) : null;
  const o = eventLabel(e); if (o) return [mid(o)];
  if (Array.isArray(e.xy) && e.xy.length === 2) return [e.xy];
  let p = ll(e.lon, e.lat); if (p) return [p];
  const pks = eventPlaceKeys(e), pls = pks.map(k => primaryLabel(DOSS[k])).filter(Boolean);
  if (pls.length) return pls.filter(x => x.a === pls[0].a).map(mid);
  p = pks.length && ll(DOSS[pks[0]].lon, DOSS[pks[0]].lat); return p ? [p] : [];
}
// a point on the printed sheet? (London, Berlin, Bucharest lie far off it: the map must not fly into the empty backdrop)
function onSheet(p){ if (!p) return false; const b = [0, 0, WORLD_W || META.W, WORLD_H || META.H], m = 40; return p[0] >= b[0] - m && p[1] >= b[1] - m && p[0] <= b[2] + m && p[1] <= b[3] + m; }
function focusEvent(e, opts = {}){
  if (!e) return;
  SELE = e;
  const o = eventLabel(e), fly = opts.fly !== false;
  const sub = dateRange(e.date_os, e.date_os_end) + ' π.η.';
  // an event placed by its coordinates or its places: drop the previous selection first, so it never stands in for this one
  const fresh = () => { if (SELL && SELL.el) SELL.el.classList.remove('sel'); SELL = null; };
  const pks = eventPlaceKeys(e), pls = pks.map(k => primaryLabel(DOSS[k])).filter(Boolean);
  if (o){
    selectLabel(o, opts.fly !== false, {info: false});
    const ls = [o, ...(e.label_ids || []).map(i => byId[i]).filter(x => x && x.a === o.a)];
    const b = [Math.min(...ls.map(x => x.b[0])), Math.min(...ls.map(x => x.b[1])), Math.max(...ls.map(x => x.b[2])), Math.max(...ls.map(x => x.b[3]))];
    setHighlight(b, evTitle(e), sub);
    if (typeof fitHighlight === 'function'){ HLL = ls; fitHighlight(); }
  } else if (e.xy && onSheet(e.xy)){
    fresh();
    const [x, y] = e.xy, b = [x - 20, y - 20, x + 20, y + 20];
    setHighlight(b, evTitle(e), sub, {point: true}); if (fly) flyTo(b);
  } else if (e.lat != null && GEOREF && onSheet(ll2px(e.lon, e.lat))){
    fresh();
    const p = ll2px(e.lon, e.lat), b = [p[0] - 20, p[1] - 20, p[0] + 20, p[1] + 20]; setHighlight(b, evTitle(e), sub, {point: true}); if (fly) flyTo(b);
  } else if (pls.length){
    // the names of its places on the map, each boxed, the callout over them all
    fresh();
    const ls = pls.filter(x => x.a === pls[0].a);
    const b = [Math.min(...ls.map(x => x.b[0])), Math.min(...ls.map(x => x.b[1])), Math.max(...ls.map(x => x.b[2])), Math.max(...ls.map(x => x.b[3]))];
    if (fly && ls[0].a !== 'main' && typeof FOCUS !== 'undefined' && FOCUS === 'main') focusMap('all', false);
    setHighlight(b, evTitle(e), sub); refresh();
    if (MODE !== 'paper' && typeof layoutLettering === 'function') layoutLettering();
    if (typeof fitHighlight === 'function'){ HLL = ls; fitHighlight(); }
    if (fly) flyTo(b, ls.length > 1 ? {pad: 1.25} : {});
  } else if (pks.length && GEOREF && DOSS[pks[0]].lat != null && onSheet(ll2px(DOSS[pks[0]].lon, DOSS[pks[0]].lat))){
    fresh();
    const d = DOSS[pks[0]], p = ll2px(d.lon, d.lat), b = [p[0] - 30, p[1] - 30, p[0] + 30, p[1] + 30];
    setHighlight(b, evTitle(e), sub, {point: true}); if (fly) flyTo(b);
  } else { clearSelection(); if (fly) viewHomeIfClose(); }     // nowhere on this map: no highlight at all rather than the last one
  // the army routes of this event
  const ids = new Set([...(e.label_ids || []), e.date_label_id].filter(x => x != null));
  const armies = (e.armies || []).map(a => a === 'ottoman' ? 'turkish' : a);
  const fs = FEATS.filter(fb => fb.l.adv && (fb.f.properties.label_ids || []).some(i => ids.has(i)) && (!armies.length || armies.includes(fb.l.army)));
  fs.forEach(fb => { if (!fb.l.on){ setLayer(fb.l, true); } flash(fb); });
  if (fs.length){ vshow(); syncLayerUI(); }
  setHash('ev=' + encodeURIComponent(e.id));
  $$('.evr').forEach(r => r.classList.toggle('sel', r.dataset.ev === e.id));
}
function openEvent(e){
  if (!e) return;
  // the map shows the event's own war (a Second War battle never sits over First War lines); a story sets its own span
  if (typeof WAR !== 'undefined' && WAR !== 'all' && typeof tlWarOf === 'function' && !(typeof TOUR !== 'undefined' && TOUR.on)){
    const w = tlWarOf(e); if ((w === 1 || w === 2) && w !== +WAR) setWar(String(w));
  }
  focusEvent(e); showInfo(() => infoEvent(e), {key: 'e' + e.id});
}
function primaryLabel(d){
  const ls = (d.label_ids || []).map(i => byId[i]).filter(Boolean);
  return ls.find(o => o.a === 'main' && o.c !== 'D') || ls.find(o => o.c !== 'D') || ls[0] || null;
}
function openPlace(key, fly = true){
  const d = DOSS[key]; if (!d) return;
  const o = primaryLabel(d);
  if (o) selectLabel(o, fly, {info: false});
  else if (d.lat != null && GEOREF){ const p = ll2px(d.lon, d.lat); if (p){ const b = [p[0] - 30, p[1] - 30, p[0] + 30, p[1] + 30]; setHighlight(b, placeTitle(d), d.names && d.names.modern_en, {point: true}); if (fly) flyTo(b); } }
  setHash('place=' + encodeURIComponent(key));
  showInfo(() => infoPlace(key), {key: 'p' + key});
}

/* ---------------- Info pane ---------------- */
const INFO = {stack: [], cur: null};
function showInfo(fn, {key} = {}){
  if (INFO.cur && INFO.cur.key === key && key) INFO.cur.fn = fn;
  else { if (INFO.cur) INFO.stack.push(INFO.cur); INFO.cur = {fn, key}; if (INFO.stack.length > 40) INFO.stack.shift(); if (typeof visitPage === 'function') visitPage(key); }
  paintInfo(); setTab('info');
  $('#pane-info').scrollTop = 0;
}
function paintInfo(){
  let h; if (typeof offbClear === 'function') offbClear();
  try { h = INFO.cur ? INFO.cur.fn() : ''; } catch (err){ console.error(err); h = `<p class="hint pad">Could not show this item (${esc(err.message)}).</p>`; }
  $('#infoBody').innerHTML = h || infoEmpty();
  // the page's sub-tab survives a repaint (setLang, the calendar option, the battle cards arriving)
  const want = PG_TAB.get(pgKey());
  if (want) $$('#infoBody .pg').forEach(a => { if (a.querySelector(`:scope > .pg-body[data-pgbody="${want}"]`)) pgApply(a, want); });
  paintInfoBack();
}
// nothing open: the events of the wars, by war and month, newest last (a row opens the event, its date the timeline)
function infoEmpty(){
  const evs = (typeof EVENTS !== 'undefined' ? EVENTS : []).filter(e => e.date_os).slice().sort((a, b) => a.date_os < b.date_os ? -1 : a.date_os > b.date_os ? 1 : 0);
  if (!evs.length) return `<div class="empty"><p>Πάτησε οτιδήποτε στον χάρτη, έναν τόπο, μια επιγραφή, μια γραμμή στρατού, και η ιστορία του εμφανίζεται εδώ.</p></div>`;
  const wl = w => w === 1 ? 'Α΄ Βαλκανικός Πόλεμος' : w === 2 ? 'Β΄ Βαλκανικός Πόλεμος' : 'Το ιστορικό πλαίσιο';
  const ML = ['Ιανουάριος','Φεβρουάριος','Μάρτιος','Απρίλιος','Μάιος','Ιούνιος','Ιούλιος','Αύγουστος','Σεπτέμβριος','Οκτώβριος','Νοέμβριος','Δεκέμβριος'];
  let h = '', w0 = null, m0 = '';
  for (const e of evs){
    // before the first mobilisation (Sep 1912): the background of the wars
    const w = e.date_os < '1912-09-01' ? 0 : typeof tlWarOf === 'function' ? tlWarOf(e) : (e.war || 0), m = e.date_os.slice(0, 7);
    if (w !== w0){ if (w0 !== null) h += '</div>'; h += `<h3 class="iev-w">${wl(w)}</h3><div class="iev-l">`; w0 = w; m0 = ''; }
    if (m !== m0){ h += `<div class="iev-m">${ML[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}</div>`; m0 = m; }
    h += evRow(e);
  }
  return `<div class="iev"><header class="iev-h"><h2>Τα γεγονότα</h2><p>Πάτησε ένα γεγονός για την ιστορία του ή την ημερομηνία του για να το δεις στο χρονολόγιο. Ή πάτησε οτιδήποτε στον χάρτη.</p></header>${h}</div></div>`;
}
function paintInfoBack(){
  const b = $('#infoBack'), x = $('#infoClose');
  // without a page to go back to, × alone (it returns to the list tab too); a "← Places" link on a page opened from
  // the map or the timeline dock would point somewhere the reader never was
  b.hidden = !INFO.cur || !INFO.stack.length;
  if (x) x.hidden = !INFO.cur;
  b.textContent = INFO.stack.length ? '← Πίσω' : '← ' + TAB_NAME[PREV_TAB];
}
function infoBack(){
  if (!INFO.stack.length){ setTab(PREV_TAB); return; }
  INFO.cur = INFO.stack.pop();
  // the map follows the page: its subject is selected again (the openers find the same key on top, so nothing is pushed)
  const k = INFO.cur.key || '', t = k[0], id = k.slice(1);
  try {
    if (t === 'l' && byId[id]) return selectLabel(byId[id], true);
    if (t === 'e' && evById[id]) return openEvent(evById[id]);
    if (t === 'p' && DOSS[id]) return openPlace(id);
    if (t === 'f' && FEATS[+id]){ const fb = FEATS[+id]; flyTo(fb.b, fb.l.geom === 'Point' ? {} : {pad: 1.25}); return openFeature(fb); }
    if (t === 'h'){ clearSelection(); if (typeof SELF !== 'undefined') SELF = null; setHash('person=' + encodeURIComponent(id)); }
  } catch (err){ console.error(err); }
  paintInfo();
}
// the legacy page header (kept for any caller outside the pages; the pages use pgHead)
const ihead = (kicker, title, sub, extra = '') => `<header class="ih"><div class="ik">${kicker}</div><h2 class="it">${esc(title)}</h2>${sub ? `<div class="is">${sub}</div>` : ''}${extra}</header>`;
const isec = (t, body, cls = '') => body ? `<section class="isec ${cls}"><h3 class="sh">${t}</h3>${body}</section>` : '';
const para = s => s ? `<p class="ip">${typeof lk === 'function' ? lk(s) : esc(s)}</p>` : '';
const lead = s => para(s).replace('class="ip"', 'class="ip lead"');
const lkx = s => typeof lk === 'function' ? lk(s) : esc(s);
// sources: collapsed by default
const srcSec = a => (a || []).length ? `<details class="isec src-d"><summary class="sh">Πηγές <em>${a.length}</em></summary><ul class="src">${links(a)}</ul></details>` : '';
function links(a){
  return (a || []).filter(Boolean).map(u => { let t = u; try { t = decodeURI(u); } catch (_){} return `<li><a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(t.replace(/^https?:\/\/(www\.)?/, '').slice(0, 90))}</a></li>`; }).join('');
}
const chipL = o => `<button class="chip" data-label="${o.id}" title="${esc(AREA_LONG[o.a])}"><i style="background:${CATS[o.c].col}"></i><span>${esc(o.t.slice(0, 28))}</span><em>${esc(AREAS[o.a])}</em></button>`;
const chipF = fb => `<button class="chip" data-feat="${fb.id}"><i style="background:${fb.l.color}"></i><span>${esc(featTitle(fb).slice(0, 40))}</span></button>`;
const chipE = e => `<button class="chip" data-ev="${esc(e.id)}" title="${esc(evTitle(e))}"><i style="background:${(e.armies || []).length ? armyCol(e.armies[0]) : 'var(--text-4)'}"></i><span>${esc(evTitle(e).slice(0, 40))}</span>${e.date_os ? `<em>${esc(pgRange(e.date_os))}</em>` : ''}</button>`;
// 3.19: a Greek title first: the 1912 Greek name, a Greek form of the local or modern name, a Greek alias; then the rest
const isElStr = s => /[Ͱ-Ͽ]/.test(String(s || ''));
function placeTitle(d){ const n = d.names || {}; const loc = String(n.modern_local || '').split(' / ').find(isElStr);
  return n.map_el || loc || (isElStr(n.modern_en) && n.modern_en) || (n.other || []).find(isElStr) || n.modern_local || n.modern_en || '?'; }
/* 3.17: battles the printed map has no symbol for. A place page linked to one, or close to its spot, names it in a row
   under the header, and the map shows a battle mark there while the page is open (an off-map battle's own page too).
   The mark goes away with the page (paintInfo clears it). */
const OFFB_RE = /\b(battle|siege|naval|fighting|assault|clashes|landing|surrender|attacks?)\b/i;
const OFFB_NOT = /declares war|armistice|resumes|opens the second|naval demonstration/i;
const OFFB_NEAR = 220, OFFB_SAME = 70;          // canvas px (~8.8 px a km on the main map): "near" ≈ 25 km
let OFFB_DRAWN = null;
function offbDrawn(){
  if (OFFB_DRAWN) return OFFB_DRAWN;
  const ids = new Set(), pts = [];
  FEATS.forEach(fb => { if (/^(battles|naval_battles|landings)$/.test(fb.l.type)){ (fb.f.properties.event_ids || []).forEach(i => ids.add(i)); if (fb.f.geometry && fb.f.geometry.type === 'Point') pts.push(fb.f.geometry.coordinates); } });
  return OFFB_DRAWN = {ids, pts};
}
const isBattleEv = e => !!e && !OFFB_NOT.test(e.title_en || '') && !!((typeof BCARD_BY !== 'undefined' && BCARD_BY[e.id]) || OFFB_RE.test(e.title_en || ''));
// a battle's own spot: its xy, its printed label, its coordinates, else a town/island it is tied to (never a region)
function offbPoint(e){
  const mid = o => [(o.b[0] + o.b[2]) / 2, (o.b[1] + o.b[3]) / 2];
  if (Array.isArray(e.xy) && e.xy.length === 2) return e.xy;
  const o = eventLabel(e); if (o && o.a === 'main') return mid(o);
  if (e.lat != null && GEOREF) return ll2px(+e.lon, +e.lat);
  const d = e.place_key && DOSS[e.place_key];
  if (d && /^(city|island|cape|mountain|river|lake)$/.test(d.type || '')) return placePoint(e.place_key);
  return null;
}
function placePoint(key){
  const d = DOSS[key]; if (!d) return null;
  const o = primaryLabel(d); if (o && o.a === 'main') return [(o.b[0] + o.b[2]) / 2, (o.b[1] + o.b[3]) / 2];
  return d.lat != null && GEOREF ? ll2px(+d.lon, +d.lat) : null;
}
function offMapBattle(e){
  if (!isBattleEv(e)) return null;
  const D = offbDrawn(); if (D.ids.has(e.id)) return null;
  const p = offbPoint(e); if (!p || !onSheet(p)) return null;
  if (D.pts.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < OFFB_SAME)) return null;   // a printed symbol already there
  return p;
}
function offMapBattles(key){
  const d = DOSS[key]; if (!d || d.type === 'country' || d.type === 'region' || d.type === 'sea' || CTRL[key]) return [];
  const P = placePoint(key), linked = new Set(placeEvents(key).map(e => e.id)), out = [];
  for (const e of EVENTS){
    const p = offMapBattle(e); if (!p) continue;
    const dist = P ? Math.hypot(P[0] - p[0], P[1] - p[1]) : Infinity;
    const tied = e.place_key === key || (e.place_keys || []).includes(key);
    if (tied || dist < OFFB_NEAR || (linked.has(e.id) && dist < OFFB_NEAR * 4)) out.push({e, p, here: e.place_key === key || dist < OFFB_SAME, near: dist < OFFB_NEAR});
  }
  return out.sort((a, b) => b.here - a.here || b.near - a.near || evDate(a.e).localeCompare(evDate(b.e))).slice(0, 4);
}
function offbClear(){ if (G.offb) G.offb.textContent = ''; }
function offbShow(list){
  if (!G.offb){ G.offb = svgEl('g', {id: 'g-offb'}, G.ovt || ov); }   // above the lettering and the highlight box
  offbClear();
  const done = [];
  list.forEach(({e, p}) => {
    if (done.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 12)) return; done.push(p);
    const g = svgEl('g', {class: 'sym s-battle offb-sym'}, G.offb);
    g.style.setProperty('--x', p[0] + 'px'); g.style.setProperty('--y', p[1] + 'px');
    svgEl('use', {href: '#sym-battle'}, g);
    const t = svgEl('title', null, g); t.textContent = evTitle(e) + ' · ' + P2('not drawn on the printed map', 'δεν σημειώνεται στον έντυπο χάρτη');
    g.addEventListener('click', ev => { ev.stopPropagation(); if (!moved) openEvent(e); });
  });
}
function offbRow(list){
  if (!list.length) return '';
  const ico = `<svg class="offb-i" viewBox="-14 -14 28 28" aria-hidden="true"><use href="#sym-battle"/></svg>`;
  return `<div class="offb">${list.map(({e, here, near}) => `<div class="offb-r">${ico}<span class="offb-t"><em>${here ? P2('Fought here', 'Εδώ έγινε') : near ? P2('Fought nearby', 'Κοντά εδώ έγινε') : P2('Related battle', 'Σχετική μάχη')}</em> <button type="button" class="offb-ev" data-ev="${esc(e.id)}">${esc(evTitle(e))}</button>${e.date_os ? ` · ${tlDay(e.date_os, esc(pgRange(e.date_os, e.date_os_end)))}` : ''}</span></div>`).join('')}<p class="offb-n">${P2('The printed map has no symbol for it; the mark on the map shows where.', 'Ο έντυπος χάρτης δεν τη σημειώνει· το σύμβολο στον χάρτη δείχνει πού.')}</p></div>`;
}
function placeEvents(key, o){
  const d = DOSS[key] || {}, set = new Set();
  EVENTS.forEach(e => { if (e.place_key === key || (e.place_keys || []).includes(key)) set.add(e); });
  (d.timeline || []).forEach(t => t.event_id && evById[t.event_id] && set.add(evById[t.event_id]));
  (d.key_event_ids || []).forEach(i => evById[i] && set.add(evById[i]));
  (d.label_ids || []).forEach(i => (byId[i] && byId[i].ev || []).forEach(e => set.add(e)));
  if (o) (o.ev || []).forEach(e => set.add(e));
  return [...set].sort((a, b) => evDate(a).localeCompare(evDate(b)));
}

/* ---------------- the page skeleton (Dec 2026 structure round) ----------------
   Every page: <article class="pg pg-KIND"> a header (.pg-h: kicker, title, sub, meta, actions), a row of stat tiles
   (.pg-tiles), then sub-tabs (.pg-tabs + one .pg-body per tab). All tab bodies are in the string; the inactive ones are
   hidden. The chosen tab is kept per page in PG_TAB (keyed by INFO.cur.key) and never goes through showInfo. */
const PG_TAB = new Map();
const PG_L = {ov: ['Overview', 'Επισκόπηση'], tl: ['Timeline', 'Χρονολόγιο'], ln: ['Links', 'Συνδέσεις'], cr: ['How it unfolded', 'Εξέλιξη'],
  ev: ['Events', 'Γεγονότα'], bt: ['Battles', 'Μάχες']};
const pgL = k => P2(...PG_L[k]);
const pgKey = () => INFO.cur ? INFO.cur.key || '' : '';
const pgOS = () => 'π.η.', pgNS = () => P2('N.S.', 'ν.η.');
const pgFull = s => /^\d{4}-\d\d-\d\d$/.test(s || '');
// "9–10 Οκτ 1912", "30 Οκτ – 2 Νοε 1912", "16 Οκτ 1912 – 13 Μαρ 1913" (months in the page language)
function pgRange(a, b){
  if (!a) return '';
  if (!b || b === a) return fmtD(a, LANG);
  if (!pgFull(a) || !pgFull(b)) return dateRange(a, b, LANG);
  const [ya, ma] = a.split('-'), [yb, mb] = b.split('-'), A = fmtD(a, LANG).split(' ');
  if (ya !== yb) return `${fmtD(a, LANG)} – ${fmtD(b, LANG)}`;
  if (ma !== mb) return `${A.slice(0, 2).join(' ')} – ${fmtD(b, LANG)}`;
  return `${A[0]}–${fmtD(b, LANG)}`;
}
// the date of a page header: Old Style as printed (π.η.), then the modern calendar as a quieter second span (ν.η.)
function pgDate(os, osEnd, greg, gregEnd){
  if (!os && !greg) return '';
  const g0 = greg || gregOf(os), g1 = gregEnd || (osEnd ? gregOf(osEnd) : '');
  return `<span class="pg-date">${os ? tlDay(os, `<span class="pg-os">${esc(pgRange(os, osEnd))} ${pgOS()}</span>`) : ''}${g0 ? `<span class="pg-greg" title="${P2('Modern calendar', 'Σημερινό ημερολόγιο')}">${esc(pgRange(g0, g1))} ${pgNS()}</span>` : ''}</span>`;
}
const pgDays = (a, b) => pgFull(a) ? (pgFull(b) ? Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1 : 1) : 0;
const pgDaysTxt = n => n > 0 ? (n === 1 ? P2('1 day', '1 ημέρα') : `${n} ${P2('days', 'ημέρες')}`) : '';
const warEl = w => w === 1 ? 'Α΄ Βαλκανικός πόλεμος' : w === 2 ? 'Β΄ Βαλκανικός πόλεμος' : '';
const pgWar = w => w === 1 || w === 2 ? P2(warName(w), warEl(w)) : warName(w);
const pgFront = f => f ? (typeof TL_FRONT !== 'undefined' && TL_FRONT[f] ? P2(...TL_FRONT[f]) : frontName(f)) : '';
const pgSide = a => typeof bcSideName === 'function' ? bcSideName(a) : ARMY_NAME[a] || a;
const pgPills = arr => (arr || []).length ? `<span class="pg-pills">${arr.map(a => `<span class="army-pill"><i style="background:${armyCol(a)}"></i>${esc(pgSide(a))}</span>`).join('')}</span>` : '';
const pgPhase = ph => ph ? `${+ph.war === 2 ? 'Β΄' : +ph.war === 1 ? 'Α΄' : ''}${ph.order != null ? (+ph.war ? '·' : '') + ph.order : ''}` : '';
const pgClip = (t, n) => { t = String(t || ''); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t; };
/* short and full: a page opens with the short texts (the *_brief_el fields, written from the long ones; without one,
   the long text's first sentence). The switch at the end of a tab shows everything: .pg.full shows .pg-f, hides .pg-s */
function firstSent(t, n = 200){
  t = String(t || '').trim(); if (t.length <= n + 30) return t;
  const m = t.match(/^[\s\S]{40,}?[.;·!](?=\s+[«"(Α-ΩΆΈΉΊΌΎΏA-Z])/);   // "26 Οκτ. 1912" is not a sentence end
  return m && m[0].length <= n + 60 ? m[0] : pgClip(t, n);
}
const brief = (o, base, bkey) => tx(o, bkey || base + '_brief') || firstSent(tx(o, base));
// a row of a place's timeline: its text, and the short form (only a long row is cut, to its first sentence)
const pgTlText = (t, e) => t['text_' + LANG] || t.text_en || t.text_el || (e ? evTitle(e) : '');
const pgTlShort = (t, e) => { const s = pgTlText(t, e); return s.length > 200 ? firstSent(s, 150) : s; };
const pgSF = (s, f) => !f ? (s || '') : (!s || s === f) ? f : `<div class="pg-s">${s}</div><div class="pg-f">${f}</div>`;
const pgF = h => h ? `<div class="pg-f">${h}</div>` : '';
const PG_FULL = new Set();      // pages switched to "everything" (by page key), so Back keeps the choice
const pgMore = h => /class="[^"]*\bpg-[sf]\b/.test(h) ? h + `<div class="pg-more"><button type="button" class="pg-full-t" data-pgfull aria-expanded="false"><span class="a">${P2('Show everything', 'Όλο το κείμενο')}</span><span class="b">${P2('Short version', 'Σύντομη μορφή')}</span></button></div>` : h;
function pgFullToggle(btn){
  const art = btn.closest('.pg'); if (!art) return;
  const on = art.classList.toggle('full'), k = pgKey();
  if (on) PG_FULL.add(k); else PG_FULL.delete(k);
  art.querySelectorAll('[data-pgfull]').forEach(b => b.setAttribute('aria-expanded', on));
  if (!on) btn.scrollIntoView({block: 'nearest'});
}
// the first figure of a text: "about 2.66 million (1912) …" → "≈2,66 εκ.", "Περίπου 125.000 άνδρες …" → "≈125.000"
function pgFigure(t){
  t = String(t || ''); if (!t) return '';
  const m = t.match(/(\d+(?:[.,]\d+)?)\s*(million|εκατ)|\d{1,3}(?:[.,]\d{3})+|\d{4,}/i); if (!m) return '';
  const approx = /about|c\.|estimate|approx|~|περίπου|περ\./i.test(t.slice(0, m.index + 2)) ? '≈' : '';
  if (m[1]) return '≈' + (+m[1].replace(',', '.')).toLocaleString('el-GR') + P2(' million', ' εκ.');
  return approx + (+m[0].replace(/[.,]/g, '')).toLocaleString('el-GR');
}

function pgHead({cls = '', kicker = '', title = '', sub = '', meta = '', actions = '', accent = '', style = '', pre = ''} = {}){
  const st = (accent ? `--pg-acc:${accent};` : '') + style;
  return `<header class="pg-h${accent ? ' pg-acc' : ''}${cls ? ' ' + cls : ''}"${st ? ` style="${st}"` : ''}>${pre}${kicker ? `<div class="pg-k">${kicker.replace(/^\p{Ll}/u, c => c.toUpperCase())}</div>` : ''}<h2 class="pg-title">${esc(title)}</h2>${sub ? `<div class="pg-sub">${sub}</div>` : ''}${meta ? `<div class="pg-meta">${meta}</div>` : ''}${actions ? `<div class="pg-act">${actions}</div>` : ''}</header>`;
}
// tiles: [{v (html), l (label), t (title), tab (a page tab to open), attrs (extra attributes, e.g. data-phase), cls}];
// a tile without a value is skipped; a tile that opens something is a button
function pgTiles(tiles, tabIds){
  const ok = (tiles || []).filter(t => t && t.v != null && t.v !== '' && t.v !== false && t.v !== 0);
  if (!ok.length) return '';
  const rows = [[]]; let used = 0;
  ok.forEach(t => { const w = /(^|\s)wide(\s|$)/.test(t.cls || '') ? 3 : 2; if (used + w > 6){ rows.push([]); used = 0; } rows[rows.length - 1].push(t); used += w; });
  const L = rows.length;
  if (L > 1 && rows[L - 1].length === 1 && rows[L - 2].length === 3) rows[L - 1].unshift(rows[L - 2].pop());
  const span = new Map(); rows.forEach(r => r.forEach(t => span.set(t, 6 / r.length)));
  // the narrow layout (a tile row under ~340 px wide, and phones; pages.css): 2 tiles per row, a lone last tile spans the row
  const nspan = t => ok.length % 2 && t === ok[ok.length - 1] ? 6 : 3;
  return `<div class="pg-tiles">${ok.map(t => {
    const tab = t.tab && (!tabIds || tabIds.includes(t.tab)) ? t.tab : '';
    const tag = tab || t.attrs ? 'button' : 'div';
    return `<${tag} class="pg-tile s${span.get(t)} n${nspan(t)}${t.cls ? ' ' + t.cls : ''}"${tag === 'button' ? ' type="button"' : ''}${tab ? ` data-pgtab="${tab}"` : ''}${t.attrs ? ' ' + t.attrs : ''}${t.t ? ` title="${esc(t.t)}"` : ''}><b>${t.v}</b><span>${esc(t.l)}</span></${tag}>`;
  }).join('')}</div>`;
}
const pgUsed = tabs => (tabs || []).filter(t => t && t.html && String(t.html).trim());
// tabs: [{id, label, n (count), html}]; empty tabs drop out; a single tab is just the body (no bar)
function pgTabs(key, tabs){
  const ts = pgUsed(tabs);
  if (!ts.length) return '';
  if (ts.length === 1) return `<section class="pg-body" data-pgbody="${ts[0].id}">${pgMore(ts[0].html)}</section>`;
  const want = PG_TAB.get(key), on = ts.some(t => t.id === want) ? want : ts[0].id;
  return `<nav class="pg-tabs" role="tablist">${ts.map(t => `<button type="button" role="tab" data-pgtab="${t.id}" aria-selected="${t.id === on}"${t.id === on ? ' class="on"' : ''}>${esc(t.label)}${t.n ? `<em>${t.n}</em>` : ''}</button>`).join('')}</nav>`
    + ts.map(t => `<section class="pg-body" data-pgbody="${t.id}" role="tabpanel"${t.id === on ? '' : ' hidden'}>${pgMore(t.html)}</section>`).join('');
}
// opts: cls (more article classes), below (html right under the header), key (PG_TAB key; default the open page)
function pgPage(kind, head, tiles, tabs, opts = {}){
  const ts = pgUsed(tabs), ids = ts.length > 1 ? ts.map(t => t.id) : [];
  const fk = opts.key != null ? opts.key : pgKey();
  return `<article class="pg pg-${kind}${opts.cls ? ' ' + opts.cls : ''}${PG_FULL.has(fk) ? ' full' : ''}">${head}${opts.below || ''}${Array.isArray(tiles) ? pgTiles(tiles, ids) : tiles || ''}${pgTabs(opts.key != null ? opts.key : pgKey(), ts)}</article>`;
}
function pgApply(art, id){
  art.querySelectorAll(':scope > .pg-tabs [data-pgtab]').forEach(b => { const on = b.dataset.pgtab === id; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  art.querySelectorAll(':scope > .pg-body').forEach(s => s.hidden = s.dataset.pgbody !== id);
}
// a tab (or a tile pointing at one) was clicked: switch without a repaint; when the bar has stuck under the page bar,
// the new tab starts right under it
function pgSetTab(id, from){
  const art = (from && from.closest('.pg')) || $('#infoBody .pg'); if (!art) return;
  const nav = art.querySelector(':scope > .pg-tabs');
  if (!nav || !art.querySelector(`:scope > .pg-body[data-pgbody="${id}"]`)) return;
  PG_TAB.set(pgKey(), id);
  pgApply(art, id);
  const pane = $('#pane-info'), bar = $('#pane-info .info-bar'), prev = nav.previousElementSibling;
  if (!pane || !prev) return;
  const barH = bar && bar.getClientRects().length ? bar.offsetHeight : 0;
  const natural = prev.getBoundingClientRect().bottom - pane.getBoundingClientRect().top + pane.scrollTop;
  const nb = nav.getBoundingClientRect(), pb = pane.getBoundingClientRect();
  const to = top => pane.scrollTo({top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
  if (pane.scrollTop > natural - barH) pane.scrollTop = natural - barH;
  // a tile, or a tab whose bar sits low in the pane: bring the bar up under the page bar, so the new tab is in view
  else if (from && (from.classList.contains('pg-tile') ? nb.bottom + 80 > pb.bottom : nb.top - pb.top > pb.height / 2)) to(natural - barH);
}
// playback of a date: the war switch follows the date first, so the dock spans it (a 2nd-war battle while on Α΄)
function pgWarTo(os){
  if (!os || typeof WAR === 'undefined' || WAR === 'all' || typeof setWar !== 'function' || typeof warOfDate !== 'function') return;
  if (typeof TOUR !== 'undefined' && TOUR.on) return;            // a story sets its own span
  const w = warOfDate(String(os).slice(0, 10));
  if (w === 1 || w === 2){ if (String(w) !== WAR) setWar(w); }
  else if (typeof PB_SPANS !== 'undefined' && PB_SPANS[WAR]){ const [a, b] = PB_SPANS[WAR]; if (os < a || os > b) setWar('all'); }
}

/* ---------------- place (incl. country) ---------------- */
function infoPlace(key, o, opts = {}){
  const d = DOSS[key]; if (!d) return '';
  if (typeof KB !== 'undefined') KB.self = {kind: 'place', target: key};
  const n = d.names || {}, title = placeTitle(d);
  const alt = [n.modern_local && n.modern_local.split(' / ').find(s => /[Ͱ-Ͽ]/.test(s)) ? '' : n.modern_local, n.ottoman_tr && 'Οθωμ. ' + n.ottoman_tr, n.bulgarian && 'Βουλγ. ' + n.bulgarian, ...(n.other || [])].filter((x, i, a) => x && x !== title && a.indexOf(x) === i);
  const isCountry = d.type === 'country' || CTRL[key];
  const col = CTRL[key], pl = primaryLabel(d);
  const kicker = `${esc(d.type_el || d.type || 'τόπος')}${d.country_today ? ' · σήμερα ' + esc(d.country_today) : ''}`;
  const popT = d.stats && d.stats.population_1910s, pop = popT ? (typeof plPop === 'function' && typeof popT === 'string' ? plPop({pk: key}) : '') || pgFigure(popT) : '';
  const evs = placeEvents(key, o);
  const tl = d.timeline || [], inTl = new Set(tl.map(t => t.event_id).filter(Boolean)), rest = evs.filter(e => !inTl.has(e.id));
  const tiles = [
    {v: esc(pop), l: P2('Population', 'Πληθυσμός'), t: /[\u0370-\u03ff]/.test(String(popT || '')) ? String(popT) : ''},
    {v: d.importance ? (typeof plPips === 'function' ? plPips(+d.importance) : esc(d.importance + '/5')) : '', l: P2('Importance', 'Σημασία'), t: d.importance ? `${P2('Importance', 'Σημασία')} ${d.importance}/5` : ''},
    {v: tl.length + rest.length, l: P2('Events', 'Γεγονότα'), tab: 'tl'},
    {v: (d.label_ids || []).length, l: P2('On the sheet', 'Στον χάρτη')}
  ];
  if (isCountry){
    const mob = tx(d, 'mobilised_strength');
    tiles.push({v: esc(pgFigure(mob)), l: P2('Mobilised', 'Επιστράτευση'), t: mob},
      {v: (d.commanders || []).length, l: P2('Commanders', 'Στρατηγοί'), tab: 'ov'},
      {v: (d.armies || []).length, l: P2('Armies', 'Στρατιές'), tab: 'ov'});
  }
  // the embedded place under a stage area: a compact card, no tabs
  if (opts.embedded){
    const head = pgHead({cls: 'pg-h-sm', kicker, title, sub: alt.length ? esc(alt.slice(0, 4).join(' · ')) : '', accent: col});
    const few = [tiles[0], isCountry ? tiles[4] : null, {v: evs.length, l: P2('Events', 'Γεγονότα')}];
    const body = lead(pgClip(tx(d, 'overview'), 260)) + `<div class="pg-act"><button class="btn ghost" data-place="${esc(key)}">${P2('Open the page', 'Άνοιγμα σελίδας')} →</button></div>`;
    return `<div class="embed-sep"></div>` + pgPage('place', head, few, [{id: 'ov', html: body}], {cls: 'pg-embed' + (isCountry ? ' pg-country' : ''), key: ''});
  }
  const head = pgHead({kicker, title, sub: alt.length ? esc(alt.join(' · ')) : '', accent: col,
    actions: `${pl ? `<button class="btn" data-label="${pl.id}">Στον χάρτη</button>` : ''}${d.lat != null ? `<span class="coord">${(+d.lat).toFixed(2)}°N ${(+d.lon).toFixed(2)}°E</span>` : ''}`});
  // Overview
  // short: what happened here, then one line per era; full: the general overview, the long eras and the figures
  let ov = pgSF(lead(tx(d, 'brief') || brief(d, 'war1') || firstSent(tx(d, 'overview'))), lead(tx(d, 'overview')));
  if (isCountry){
    ov += isec('Πολεμικοί στόχοι', para(tx(d, 'war_aims')));
    if ((d.commanders || []).length) ov += isec('Διοικητές', `<ul class="kv">${d.commanders.map(c => `<li><b>${esc(c.name)}</b><span>${esc(c.role || '')}</span></li>`).join('')}</ul>`);
    if ((d.armies || []).length) ov += isec('Στρατιές', `<ul class="kv">${d.armies.map(a => `<li><b>${esc(a.name)}</b><span>${esc([a.commander, a.theatre].filter(Boolean).join(' · '))}</span></li>`).join('')}</ul>`);
    ov += isec('Κέρδη και απώλειες', para(tx(d, 'gains_losses')));
  }
  const ERAS = [['before_1912', 'Πριν από το 1912'], ['war1', 'Α΄ Βαλκανικός Πόλεμος'], ['war2', 'Β΄ Βαλκανικός Πόλεμος'], ['after_1913', 'Μετά το 1913']];
  const eras = ERAS.map(([k, t]) => [t, tx(d, k), k]).filter(x => x[1]);
  const eraB = {before_1912: 'before_brief', after_1913: 'after_brief'};
  // 3.17, short: every dated moment of the place's timeline, era by era, each in a line or two (pgTlShort); an era
  // with no dated moment keeps its short paragraph. Everything: the long paragraph of each era, as before
  const tlEra = t => { const os = String(t.date_os || ''), w = os && typeof warOfDate === 'function' ? warOfDate(os) : 0;
    return w === 1 ? 'war1' : w === 2 ? 'war2' : os && os >= '1913-06-01' ? 'after_1913' : 'before_1912'; };
  const byEra = {}; tl.forEach(t => (byEra[tlEra(t)] = byEra[tlEra(t)] || []).push(t));
  const eraShort = k => byEra[k] ? `<div class="era-evs">${byEra[k].map(t => { const e = t.event_id && evById[t.event_id];
      return `<div class="era-ev${e ? ' link' : ''}"${e ? ` data-ev="${esc(e.id)}"` : ''}><span class="era-d">${tlDay(t.date_os, esc(fmtD(t.date_os)))}</span><span class="era-t">${lkx(pgTlShort(t, e))}</span></div>`; }).join('')}</div>`
    : tx(d, k) ? `<p>${lkx(brief(d, k, eraB[k]))}</p>` : '';
  const eraK = ERAS.filter(([k]) => byEra[k] || tx(d, k));
  if (eraK.length) ov += isec('Μέσα από τους πολέμους', `<ol class="eras">${eraK.map(([k, t]) => {
    const sh = eraShort(k), fu = tx(d, k) ? `<p>${lkx(tx(d, k))}</p>` : '';
    return `<li class="era-${k}${sh ? '' : ' pg-f'}"><b>${t}</b>${fu ? pgSF(sh, fu) : sh}</li>`; }).join('')}</ol>`);
  // 3.19: the population as a Greek figure; a note only where it is written in Greek (the English notes await translation)
  const isEl = s => /[\u0370-\u03ff]/.test(String(s || '')), popN = d.stats && (isEl(d.stats.population_1910s) ? d.stats.population_1910s : pop);
  const sNote = d.stats && (d.stats.notes_el || (isEl(d.stats.notes) ? d.stats.notes : ''));
  if (popN || sNote) ov += pgF(isec('Αριθμοί', `<p class="ip small">${popN ? 'Πληθυσμός (δεκαετία 1910): <b>' + esc(popN) + '</b>. ' : ''}${esc(sNote || '')}</p>`));
  // Timeline: the place's own timeline, then the events no timeline row already links to
  let tlh = '';
  // 3.17: every row in both versions; a long row reads in a line or two in the short one (pgTlShort)
  if (tl.length) tlh += isec('Χρονολόγιο', `<ol class="vtl">${tl.map(t => {
    const e = t.event_id && evById[t.event_id], full = pgTlText(t, e), sh = pgTlShort(t, e);
    return `<li${e ? ` data-ev="${esc(e.id)}" class="link"` : ''}><span class="vtl-d">${tlDay(t.date_os, esc(fmtD(t.date_os)))}${(g => g && g !== fmtD(t.date_os) ? `<i>${esc(g)}</i>` : '')(fmtD(t.date_greg || gregOf(t.date_os)))}</span><span class="vtl-t">${sh === full ? lkx(full) : `<span class="pg-s">${lkx(sh)}</span><span class="pg-f">${lkx(full)}</span>`}${e ? ' ' + vbadge(e.verified) : ''}</span></li>`; }).join('')}</ol>`);
  if (rest.length) tlh += isec(`Γεγονότα (${rest.length})`, `<div class="evl">${rest.map(evRow).join('')}</div>`);
  // Links
  const ls = (d.label_ids || []).map(i => byId[i]).filter(x => x && x !== o), nb = typeof backlinksCount === 'function' ? backlinksCount('place', key) : 0;
  let ln = o ? labelBits(o) : '';
  if (ls.length) ln += isec('Στον χάρτη', `<div class="chips">${ls.slice(0, 30).map(chipL).join('')}</div>`);
  if (typeof backlinks === 'function') ln += backlinks('place', key);
  if ((d.sources || []).length) ln += srcSec(d.sources);
  const offb = offMapBattles(key); if (offb.length) offbShow(offb);
  return pgPage(isCountry ? 'country' : 'place', head, tiles, [
    {id: 'ov', label: pgL('ov'), html: ov},
    {id: 'tl', label: pgL('tl'), n: tl.length + rest.length, html: tlh},
    {id: 'ln', label: pgL('ln'), n: ls.length + (o ? 1 : 0) + nb, html: ln}
  ], {below: offbRow(offb)});
}
// details that belong to the printed label itself
function labelBits(o){
  let h = '';
  if (o.c === 'D'){
    h += `<div class="krow"><span>Τυπωμένη (π.η.)</span><b>${esc(o.t)}</b></div>`;
    if (o.g) h += `<div class="krow"><span>Νέο ημερολόγιο</span><b>${esc(fmtD(o.g))}</b></div>`;
    if (o.p){ const t = LABELS.find(x => x.t === o.p && x.c !== 'D' && x.a === o.a); h += `<div class="krow"><span>Τόπος</span>${t ? `<button class="link-btn" data-label="${t.id}">${esc(o.p)}</button>` : `<b>${esc(o.p)}</b>`}</div>`; }
  }
  if (o.dates && o.dates.length) h += isec('Ημερομηνίες τυπωμένες εδώ', `<div class="chips">${o.dates.map(i => `<button class="chip red" data-label="${i}">${esc(byId[i].t)}${byId[i].g ? `<em>${esc(fmtD(byId[i].g))}</em>` : ''}</button>`).join('')}</div>`);
  if (o.n) h += `<div class="note">⚠ ${esc(o.n)}</div>`;
  if (o.feats && o.feats.length) h += isec('Στα διανυσματικά επίπεδα', `<div class="chips">${o.feats.slice(0, 16).map(chipF).join('')}</div>`);
  return h;
}

/* ---------------- a printed label without a dossier ---------------- */
function infoLabel(o){
  if (o.pk && DOSS[o.pk]) return infoPlace(o.pk, o);
  const c = CATS[o.c];
  const head = pgHead({kicker: `${esc(c.n)} · ${esc(AREA_LONG[o.a])}`, title: labelText(o), sub: esc(modernName(o)),
    actions: `<button class="btn" data-label="${o.id}">Δείξε στον χάρτη</button>`});
  const evs = (o.ev || []);
  // a long kind name takes a half row; the map is in the kicker then (the tiles stay one full row)
  const longKind = String(c.n || '').length > 10;
  const tiles = [
    {v: `<i class="pg-dot" style="background:${c.col}"></i><span>${esc(c.n)}</span>`, l: P2('Kind', 'Είδος'), cls: 'txt' + (longKind ? ' wide' : '')},
    longKind ? null : {v: esc(AREAS[o.a]), l: P2('Map', 'Χάρτης'), cls: 'txt', t: AREA_LONG[o.a]},
    {v: evs.length, l: P2('Events', 'Γεγονότα'), tab: 'ln'}
  ];
  const same = LABELS.filter(x => x !== o && x.t === o.t && x.c === o.c);
  const hist = o.hist ? isec('Η ιστορία πίσω από αυτή την επιγραφή', para(LANG === 'el' ? o.hist.summary_el || o.hist.summary_en : o.hist.summary_en || o.hist.summary_el)) : '';
  const sameH = same.length ? isec('Το ίδιο όνομα αλλού στον χάρτη', `<div class="chips">${same.map(chipL).join('')}</div>`) : '';
  const evH = evs.length ? isec(`Γεγονότα (${evs.length})`, `<div class="evl">${evs.map(evRow).join('')}</div>`) : '';
  const hint = !o.hist && !evs.length && !o.place ? `<p class="hint">Δεν υπάρχουν ακόμη σημειώσεις για αυτή την επιγραφή.</p>` : '';
  const foot = `<p class="foot">Πλαίσιο στη συνενωμένη σάρωση: ${o.b.join(', ')} · επιγραφή #${o.id}</p>`;
  // a single body, unless there is much to show (history, or more than three events)
  const ov = labelBits(o) + hist + hint;
  const tabs = ov && (o.hist || evs.length > 3)
    ? [{id: 'ov', label: pgL('ov'), html: ov}, {id: 'ln', label: pgL('ln'), n: evs.length + same.length, html: sameH + evH + foot}]
    : [{id: 'ov', html: labelBits(o) + sameH + hist + evH + hint + foot}];
  return pgPage('label', head, tiles, tabs);
}

/* ---------------- events ---------------- */
// the event's place: its one dossier, else its printed label
function evWhere(e){
  const pks = eventPlaceKeys(e), pk = pks.length === 1 ? pks[0] : e.place_key && DOSS[e.place_key] ? e.place_key : null;
  return {pks, pk, o: eventLabel(e)};
}
const PG_PIN = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 18s-5.5-5.2-5.5-9.3a5.5 5.5 0 0 1 11 0C15.5 12.8 10 18 10 18z"/><circle cx="10" cy="8.6" r="1.9"/></svg>';
const evWhereBtn = ({pk, o}) => pk ? `<button type="button" class="pg-where" data-place="${esc(pk)}">${PG_PIN}<span>${esc(placeTitle(DOSS[pk]))} — σελίδα τόπου</span></button>` : o ? `<button type="button" class="pg-where" data-label="${o.id}">${PG_PIN}<span>${esc(o.t)}</span></button>` : '';
function evOnMap(e, w, extra = ''){
  return isec('Στον χάρτη', `${extra}${evMapNote(e) ? `<p class="ip small">${esc(evMapNote(e))}</p>` : ''}${!w.o && w.pks.length > 1 ? `<div class="chips">${w.pks.map(k => `<button class="chip" data-place="${esc(k)}">${esc(placeTitle(DOSS[k]))}</button>`).join('')}</div>` : ''}${e.map_text ? `<div class="krow"><span>Printed</span><b>${esc(e.map_text)}</b></div>` : ''}${e.history_note ? `<p class="ip small">${esc(e.history_note)}</p>` : ''}`);
}
const evPhaseSec = ph => ph ? isec('Φάση', `<button class="link-btn" data-phase="${esc(ph.id)}">${esc(tx(ph, 'title'))}</button><p class="ip small">${esc(dateRange(ph.date_os_start, ph.date_os_end))} π.η.</p>`) : '';
const evHistRow = e => e.history_date_os && e.history_date_os !== e.date_os ? `<div class="krow warnrow"><span>Οι ιστορικοί τη χρονολογούν</span><b>${dualDate(e.history_date_os, e.history_date_greg)}</b></div>` : '';
const evCmdSec = e => (e.commanders || []).length ? isec('Διοικητές', `<ul class="kv">${e.commanders.map(c => `<li><b>${lkx(c.name)}</b><span>${esc(ARMY_NAME[c.side] || ctrlName(ctrlKey(c.side)) || c.side || '')}</span></li>`).join('')}</ul>`) : '';
const evRel = e => (e.related_event_ids || []).map(i => evById[i]).filter(Boolean);
const evLabels = e => [...new Set([...(e.label_ids || []), e.date_label_id])].map(i => byId[i]).filter(Boolean);
const evSrc = e => [...(e.sources || []), ...(e.sources_en || [])];
// 3.19: an event of war 0 before the first declarations (Oct 1912) is the run-up to the war, not a settlement
const evKicker = e => [(!e.war && !e.inset && (e.date_os || '') < '1912-10-05' ? 'Πριν από τον πόλεμο' : pgWar(e.war)) || (e.inset ? 'Συνθήκη / διευθέτηση' : ''), pgFront(evFront(e))].filter(Boolean).map(esc).join(' · ');
const evOther = () => '';      // 3.19: Greek only: no English title under the Greek one
// "other battles at this spot" under the header of a battle symbol's page
const pgAlso = evs => evs.length ? `<div class="pg-also"><div class="pg-also-h">${P2('Battles at this spot', 'Μάχες σε αυτό το σημείο')}</div><div class="chips">${evs.map(chipE).join('')}</div></div>` : '';

/* 3.19: the Connections tab of an event or battle page, one shape for both: before & after (the related events around
   this one in time, how far apart), the people, the army routes, the places (with how much happened there), where it is
   on the map, the sources. The "linked mentions" (KB.back) are folded into these groups rather than listed apart. */
const CX_DAY = 864e5;
function cxGap(a, b){
  if (!/^\d{4}-\d\d-\d\d/.test(a || '') || !/^\d{4}-\d\d-\d\d/.test(b || '')) return '';
  const n = Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / CX_DAY), m = Math.abs(n);
  if (!n) return 'την ίδια μέρα';
  const t = m < 14 ? `${m} ${m === 1 ? 'μέρα' : 'μέρες'}` : m < 60 ? `${Math.round(m / 7)} εβδομάδες` : m < 700 ? `${Math.round(m / 30.4)} μήνες` : `${Math.round(m / 365)} χρόνια`;
  return n < 0 ? `${t} πριν` : `${t} μετά`;
}
const cxSec = (t, n, body) => body ? `<section class="isec cx"><h3 class="sh">${t}${n ? ` <em>${n}</em>` : ''}</h3>${body}</section>` : '';
function pgLinks(e, {routeIds = [], placeKeys = [], symLabels = [], sources = []} = {}){
  const back = typeof KB !== 'undefined' && KB.ready ? (KB.back || (kbBuildBack(), KB.back)).get('event:' + e.id) || [] : [];
  const bk = k => back.filter(x => x.kind === k).map(x => x.key);
  // before & after: related events and the events that name this one, in date order, this one marked in place
  const linked = [...new Set([...evRel(e), ...bk('event').map(i => evById[i])])].filter(x => x && x !== e && x.date_os);
  // and what happened on the same front within a week either side (nearest first), so a battle shows its surroundings
  const t0 = /^\d{4}-\d\d-\d\d/.test(e.date_os || '') ? Date.parse(e.date_os.slice(0, 10)) : NaN, fr = evFront(e);
  const near = isNaN(t0) || !fr ? [] : EVENTS.filter(x => x !== e && !linked.includes(x) && /^\d{4}-\d\d-\d\d/.test(x.date_os || '') && evFront(x) === fr && Math.abs(Date.parse(x.date_os.slice(0, 10)) - t0) <= 7 * CX_DAY)
    .sort((a, b) => Math.abs(Date.parse(a.date_os.slice(0, 10)) - t0) - Math.abs(Date.parse(b.date_os.slice(0, 10)) - t0));
  const evs = [...linked, ...near].slice(0, Math.max(8, linked.length));
  let tl = '';
  if (evs.length){
    const all = [...evs, e].sort((a, b) => a.date_os < b.date_os ? -1 : a.date_os > b.date_os ? 1 : 0);
    tl = `<ol class="cx-tl">${all.map(x => x === e
      ? `<li class="me"><span class="cx-d">${esc(fmtD(x.date_os, 'el'))}</span><span class="cx-t"><b>${esc(evTitle(x))}</b><em>αυτό το γεγονός</em></span></li>`
      : `<li><span class="cx-d">${tlDay(x.date_os, esc(fmtD(x.date_os, 'el')))}</span><button type="button" class="cx-t" data-ev="${esc(x.id)}"><b>${esc(evTitle(x))}</b><em>${esc(cxGap(e.date_os, x.date_os))}${x.armies && x.armies.length ? ' · ' + x.armies.map(a => esc(ARMY_NAME[a] || a)).join(', ') : ''}</em></button></li>`).join('')}</ol>`;
  }
  // people: those whose pages link this event, else the commanders named on it
  const ppl = bk('person').map(k => [k, KB.people[k]]).filter(([, p]) => p);
  let pp = '';
  if (ppl.length) pp = `<div class="cx-rows">${ppl.map(([k, p]) => { const role = String(tx(p, 'role') || '').split(/[;·(]/)[0].trim();
    return `<button type="button" class="cx-row" data-xk="person" data-xt="${esc(k)}"><i class="cx-dot" style="background:${p.side && CTRL[ctrlKey(p.side)] || armyCol(p.side) || 'var(--text-4)'}"></i><span><b>${esc(kbName(p))}</b>${role ? `<em>${esc(role.length > 80 ? role.slice(0, 78) + '…' : role)}</em>` : ''}</span></button>`; }).join('')}</div>`;
  else if ((e.commanders || []).length) pp = `<div class="cx-rows">${e.commanders.map(c => `<div class="cx-row"><i class="cx-dot" style="background:${armyCol(c.side) || 'var(--text-4)'}"></i><span><b>${lkx(c.name)}</b><em>${esc(ARMY_NAME[c.side] || ctrlName(ctrlKey(c.side), LANG) || '')}</em></span></div>`).join('')}</div>`;
  // army routes: the card's, those that name this event
  const rs = [...new Set([...routeIds, ...bk('route')])].map(id => typeof routeFeat === 'function' ? routeFeat(id) : null).filter(Boolean);
  const ro = rs.length ? `<div class="cx-rows">${rs.map(fb => { const pr = fb.f.properties;
    return `<button type="button" class="cx-row" data-xk="route" data-xt="${esc(pr.route_id)}"><i class="cx-bar" style="background:${fb.l.color}"></i><span><b>${esc(featTitle(fb))}</b><em>${esc([ARMY_NAME[fb.l.army] || '', pr.date_os ? fmtD(pr.date_os, 'el') : ''].filter(Boolean).join(' · '))}</em></span></button>`; }).join('')}</div>` : '';
  // places, with how many events happened there
  const pks = [...new Set([...placeKeys, ...eventPlaceKeys(e), ...bk('place')])].filter(k => DOSS[k]);
  const nAt = k => typeof KB !== 'undefined' && KB.back ? (KB.back.get('place:' + k) || []).filter(x => x.kind === 'event').length : 0;
  const pl = pks.length ? `<div class="cx-places">${pks.map(k => { const n = nAt(k);
    return `<button type="button" class="cx-pl" data-place="${esc(k)}"><b>${esc(placeTitle(DOSS[k]))}</b>${n > 1 ? `<em>${n} γεγονότα εδώ</em>` : ''}</button>`; }).join('')}</div>` : '';
  // on the map: the printed names and dates that belong to it
  const ls = [...new Set([...symLabels, ...evLabels(e)])];
  const om = ls.length || evMapNote(e) ? `${evMapNote(e) ? `<p class="ip small">${esc(evMapNote(e))}</p>` : ''}${ls.length ? `<div class="chips">${ls.map(chipL).join('')}</div>` : ''}` : '';
  const src = [...new Set(sources.filter(Boolean))];
  const out = cxSec('Πριν και μετά', evs.length, tl) + cxSec('Πρόσωπα', ppl.length || (e.commanders || []).length, pp) + cxSec('Πορείες στρατών', rs.length, ro)
    + cxSec('Τόποι', pks.length, pl) + cxSec('Στον χάρτη', 0, om) + (src.length ? srcSec(src) : '');
  return {html: out || `<p class="hint pad">Δεν υπάρχουν ακόμη συνδέσεις για αυτό το γεγονός.</p>`, n: evs.length + ppl.length + rs.length + pks.length};
}

// extra (from a battle symbol, infoFeature): labels = the symbol's own labels, others = further events at the symbol
function infoEvent(e, extra = {}){
  if (typeof KB !== 'undefined') KB.self = {kind: 'event', target: e.id};
  const P = typeof battleCardParts === 'function' ? battleCardParts(e.id) : null;
  const ob = offMapBattle(e); if (ob) offbShow([{e, p: ob}]);
  return P ? pgBattle(e, P, extra) : pgEvent(e, extra);
}
function pgEvent(e, extra = {}){
  const ph = e.phase_id && phById[e.phase_id], w = evWhere(e), rel = evRel(e), ls = evLabels(e);
  const watch = typeof playSetDate === 'function' && e.date_os ? `<button class="btn ghost" data-evday="${esc(e.id)}"><svg viewBox="0 0 20 20"><path d="M6 4l10 6-10 6z"/></svg>${P2('Watch this day', 'Δες αυτή τη μέρα')}</button>` : '';
  const head = pgHead({kicker: evKicker(e), title: evTitle(e), sub: evOther(e),
    meta: pgDate(e.date_os, e.date_os_end, e.date_greg, e.date_greg_end) + pgPills(e.armies) + evWhereBtn(w),
    actions: `${typeof bsBtn === 'function' ? bsBtn(e.id) : ''}<button class="btn" data-evmap="${esc(e.id)}">Δείξε στον χάρτη</button>${watch}`});
  const tiles = [
    {v: esc(pgPhase(ph)), l: P2('Phase', 'Φάση'), t: ph ? tx(ph, 'title') : '', attrs: ph ? `data-phase="${esc(ph.id)}"` : ''},
    {v: rel.length, l: P2('Related', 'Σχετικά')}
  ];
  let ov = lead(evText(e));
  if (e.result) ov += `<div class="krow"><span>Αποτέλεσμα</span><b>${esc(e.result)}</b></div>`;
  // events without a battle card (treaties, armistices, landings...) may carry their own fuller text (3.17):
  // the setting and what followed in the full version, the terms in both
  ov += pgF(isec(P2('The setting', 'Το σκηνικό'), para(tx(e, 'background'))));
  const terms = tx(e, 'terms');
  if (Array.isArray(terms) && terms.length) ov += isec(P2('The terms', 'Οι όροι'), `<ul class="ev-terms">${terms.map(t => `<li>${typeof lk === 'function' ? lk(t) : esc(t)}</li>`).join('')}</ul>`);
  ov += isec('Γιατί μέτρησε', para(tx(e, 'significance')));
  ov += pgF(isec(P2('Aftermath', 'Τι ακολούθησε'), para(tx(e, 'aftermath'))));
  // where the sources date it otherwise than the map (3.17 research; the map's date is kept)
  if (e.date_note_3_17) ov += pgF(isec(P2('About the date', 'Για την ημερομηνία'), `<p class="ip ev-dnote">${esc(e.date_note_3_17)}</p>`));
  ov += pgF(evCmdSec(e));
  if (e.forces || e.casualties) ov += pgF(isec('Δυνάμεις και απώλειες', (e.forces ? `<div class="krow"><span>Δυνάμεις</span><b>${esc(e.forces)}</b></div>` : '') + (e.casualties ? `<div class="krow"><span>Απώλειες</span><b>${esc(e.casualties)}</b></div>` : '')));
  ov += pgF(evHistRow(e));
  const LN = pgLinks(e, {symLabels: extra.labels || [], sources: evSrc(e)});
  return pgPage('event', head, tiles, [
    {id: 'ov', label: pgL('ov'), html: ov + pgF(evPhaseSec(ph))},
    {id: 'ln', label: pgL('ln'), n: LN.n, html: LN.html}
  ], {below: pgAlso(extra.others || [])});
}
// the battle's playback button in the page header: a play icon and the battle's days ("▶ 19–21 Ιουν 1913"), so it does
// not read as a second "show on the map"; the card's own wording is its tooltip and accessible name
function pgWatchBattle(P){
  if (!P.watch || !P.d0) return '';
  const name = String(bcT('watch') || '').replace(/^▶\s*/, ''), tip = [name, bcT('watchT')].filter(Boolean).join(' · ');
  return `<button class="btn ghost pg-play" data-bcplay="${esc(P.d0)}" title="${esc(tip)}" aria-label="${esc(name + ' · ' + (P.range || ''))}"><svg viewBox="0 0 20 20"><path d="M6 4l10 6-10 6z"/></svg>${esc(P.range || fmtD(P.d0, LANG))}</button>`;
}
// the battle page: the card's band is the header, its pieces fill the tabs (battles.js battleCardParts)
function pgBattle(e, P, extra = {}){
  const ph = e.phase_id && phById[e.phase_id], w = evWhere(e), rel = evRel(e), ls = evLabels(e);
  const [A, B] = P.camps, T = P.tiles;
  const dots = camp => (camp.length ? camp : [{side: ''}]).map(s => `<i style="background:${s.side ? armyCol(s.side) : 'var(--text-4)'}"></i>`).join('');
  const camps = `<div class="pg-vs"><div class="pg-camp a"><span class="pg-cdots">${dots(A)}</span><b>${P.campNames[0]}</b></div><em>${esc(bcT('vs'))}</em><div class="pg-camp b"><b>${P.campNames[1]}</b><span class="pg-cdots">${dots(B)}</span></div></div>`;
  const head = pgHead({cls: 'pg-bh', pre: `<div class="pg-split" style="${P.bandStyle}" aria-hidden="true"></div>`,
    kicker: [esc(P.kindLabel), esc(pgWar(e.war || P.war)), esc(pgFront(evFront(e)))].filter(Boolean).join(' · '),
    title: evTitle(e), sub: evOther(e) || (P.title && P.title !== evTitle(e) ? esc(P.title) : ''),
    meta: pgDate(P.d0, P.d1) + evWhereBtn(w) + camps,
    actions: `${typeof bsBtn === 'function' ? bsBtn(e.id) : ''}<button class="btn" data-evmap="${esc(e.id)}">Δείξε στον χάρτη</button>${pgWatchBattle(P)}`});
  const colOf = camp => camp.length ? armyCol(camp[0].side) : 'var(--text-4)';
  const ab = pair => pair ? `<span class="pg-ab"><span style="--c:${colOf(A)}">${esc(pair[0])}</span><span style="--c:${colOf(B)}">${esc(pair[1])}</span></span>` : '';
  const abT = pair => pair ? `${P.campText[0]}: ${pair[0]} · ${P.campText[1]}: ${pair[1]}` : '';
  // the balance of the two strengths as a split bar (studio.css .pg-bal): the first number of each side
  const num = v => { const m = String(v || '').match(/\d[\d.,]*/); return m ? +m[0].replace(/[.,]/g, '') : 0; };
  const bal = pair => { const a = pair && num(pair[0]), b = pair && num(pair[1]);
    return a && b ? `<i class="pg-bal" aria-hidden="true"><i style="flex:${a};--c:${colOf(A)}"></i><i style="flex:${b};--c:${colOf(B)}"></i></i>` : ''; };
  const tiles = [
    {v: ab(T.strength) && ab(T.strength) + bal(T.strength), l: bcT('strength'), t: abT(T.strength), cls: 'wide'},
    {v: ab(T.losses), l: bcT('losses'), t: abT(T.losses), cls: 'wide'},
    {v: esc(pgDaysTxt(T.days)), l: P2('Duration', 'Διάρκεια')}
  ];
  // Overview: the lead, the numbers, the two sides, how it ended and why it mattered
  let ov = pgSF(lead(tx(P.card, 'brief') || evText(e)), lead(evText(e))) + pgF(P.chart) + P.outcome + pgSF(P.whyShort, P.why) + pgF(P.sides);
  const sig = tx(e, 'significance');
  if (sig && sig !== bcTx(P.card, 'why')) ov += pgF(isec('Why it mattered', para(sig)));
  if (e.result) ov += `<div class="krow"><span>Αποτέλεσμα</span><b>${esc(e.result)}</b></div>`;
  ov += evHistRow(e);
  // How it unfolded: the setting, the card's day-by-day phases, the aftermath, the phase of the war, the numbers note
  const cr = pgSF(P.settingShort, P.setting) + pgSF(P.phasesShort, P.phases) + pgSF(P.aftermathShort, P.aftermath) + evPhaseSec(ph) + pgF(P.note);
  // Links
  const LN = pgLinks(e, {routeIds: P.card.route_ids || [], placeKeys: P.card.place_keys || [], symLabels: extra.labels || [], sources: [...evSrc(e), ...(P.card.sources || [])]});
  return pgPage('battle', head, tiles, [
    {id: 'ov', label: pgL('ov'), html: ov},
    {id: 'cr', label: pgL('cr'), n: (P.card.phases || []).length, html: cr},
    {id: 'ln', label: pgL('ln'), n: LN.n, html: LN.html}
  ], {cls: `bc-w${P.war}`, below: pgAlso(extra.others || [])});
}

/* ---------------- map features: army routes, battle symbols, other symbols ---------------- */
function infoFeature(fb){
  const p = fb.f.properties, l = fb.l;
  if (typeof KB !== 'undefined') KB.self = l.adv && p.route_id ? {kind: 'route', target: p.route_id} : null;
  const ls = (p.label_ids || []).map(i => byId[i]).filter(Boolean);
  if (l.adv) return pgRoute(fb);
  const own = (p.event_ids || []).map(i => evById[i]).filter(Boolean);
  const evs = own.length ? own : [...new Set(ls.flatMap(o => o.ev || []))];
  // a battle symbol with a card: the battle page of its (first) battle; the other battles here as chips
  const isBattle = l.type === 'battles' || l.type === 'naval_battles';
  const hasCard = e => typeof battleCardKey === 'function' && !!battleCardKey(e.id);
  const main = own[0] && hasCard(own[0]) ? own[0] : !own.length && isBattle ? evs.find(hasCard) : null;
  if (main) return infoEvent(main, {labels: ls, others: evs.filter(e => e !== main)});
  // any other symbol
  const title = featTitle(fb).replace(new RegExp(' · ' + l.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$'), '');
  const head = pgHead({kicker: esc(l.title_el ? `${l.title} · ${l.title_el}` : l.title), title, sub: esc(p.kind || ''),
    meta: own[0] ? pgDate(own[0].date_os, own[0].date_os_end, own[0].date_greg, own[0].date_greg_end) : ''});
  const tiles = [
    {v: own[0] && own[0].date_os ? esc(pgRange(own[0].date_os, own[0].date_os_end)) : '', l: P2('Date', 'Ημερομηνία'), cls: 'txt', t: own[0] ? `${dateRange(own[0].date_os, own[0].date_os_end)} π.η.` : ''},
    {v: evs.length, l: P2('Events', 'Γεγονότα'), tab: 'ln'}
  ];
  const hasHist = own.length > 0;
  let ov = '';
  if (own.length && evText(own[0])) ov += lead(evText(own[0]));
  if (p.note && !hasHist) ov += `<p class="ip small">${esc(p.note)}</p>`;
  let ln = '';
  if (ls.length) ln += isec(hasHist ? 'Στον χάρτη' : 'Επιγραφές', `<div class="chips">${ls.map(chipL).join('')}</div>`);
  if (evs.length) ln += isec(`Γεγονότα (${evs.length})`, `<div class="evl">${evs.map(evRow).join('')}</div>`);
  if (typeof battleCardsHTML === 'function' && (own.length || isBattle)) ln += battleCardsHTML(evs.map(e => e.id));   // battles.js
  return pgPage('feature', head, tiles, [
    {id: 'ov', label: pgL('ov'), html: ov},
    {id: 'ln', label: pgL('ln'), n: ls.length + evs.length, html: ln}
  ]);
}
function pgRoute(fb){
  const p = fb.f.properties, l = fb.l;
  const warT = `${l.war === 1 ? 'Α΄' : 'Β΄'} Βαλκανικός Πόλεμος`, warE = `${l.war === 1 ? 'Α΄' : 'Β΄'} Βαλκανικός πόλεμος`;
  const named = !!(p.name_en || p.name_el);
  const head = pgHead({cls: 'pg-route',
    pre: `<div class="lswbig">${lineSwatch(l.color, String(p.line_style || '').startsWith('dotted') ? 'dot' : l.war === 2 ? 'w2' : '')}</div>`,
    kicker: `Πορεία στρατού · ${warT}${p.printed === false ? ' · <span class="added-tag" title="Δεν σχεδιάζεται στον έντυπο χάρτη· προστέθηκε από ιστορικές πηγές">προσθήκη</span>' : ''}`,
    title: named ? tx(p, 'name') : `${ARMY_NAME_EL[l.army] || l.army} στρατός`,
    sub: esc(named ? (LANG === 'el' ? p.name_en || '' : p.name_el || '') : `${ARMY_NAME_EL[l.army] || ''} στρατός · ${warE}`),
    meta: (p.date_os_start || p.date_greg_start ? pgDate(p.date_os_start, p.date_os_end, p.date_greg_start, p.date_greg_end) : '')
      + `<span class="pg-pills"><span class="army-pill"><i style="background:${l.color}"></i>${esc(ARMY_NAME_EL[l.army] || l.army)} στρατός</span></span>`});
  const route = ROUTES.get(fb.route) || [fb];
  const via = (p.via || []).filter(Boolean);
  const rls = [...new Set(route.flatMap(x => (x.f.properties.label_ids || []).map(i => byId[i]).filter(Boolean)))];
  const own = route.flatMap(x => (x.f.properties.event_ids || []).map(i => evById[i]).filter(Boolean));
  const near = rls.flatMap(o => o.ev || []).filter(e => !(e.armies || []).length || e.armies.some(a => a === l.army || (l.army === 'turkish' && a === 'ottoman')));
  const evs = [...new Set([...own, ...(own.length ? [] : near)])].sort((a, b) => evDate(a).localeCompare(evDate(b)));
  const form = tx(p, 'formation');
  const tiles = [
    {v: p.commander ? lkx(p.commander) : '', l: P2('Commander', 'Διοικητής'), cls: 'txt' + (String(p.commander || '').length > 16 ? ' wide' : ''), t: p.commander},
    {v: form ? esc(pgClip(form, 48)) : '', l: P2('Formation', 'Σχηματισμός'), cls: 'txt' + (form.length > 16 ? ' wide' : ''), t: form},
    {v: via.length, l: P2('Stops', 'Σταθμοί'), tab: 'ov'},
    {v: evs.length, l: P2('Events', 'Γεγονότα'), tab: 'bt'}
  ];
  const keyName = k => String(k).replace(/^river_/, 'ποταμός ').replace(/_/g, ' ').replace(/(^|\s)\w/g, c => c.toUpperCase());
  let ov = lead(tx(p, 'summary'));
  ov += isec('Έκβαση', para(tx(p, 'outcome')));
  if (via.length) ov += isec('Η διαδρομή', `<ol class="via">${via.map(k => DOSS[k] ? `<li><button class="link-btn" data-place="${esc(k)}">${esc(placeTitle(DOSS[k]))}</button><span>${esc((DOSS[k].names || {}).modern_en || '')}</span></li>` : `<li><b>${esc(keyName(k))}</b></li>`).join('')}</ol>`);
  const bt = evs.length ? isec(`Battles &amp; events on this route (${evs.length})`, `<div class="evl">${evs.map(evRow).join('')}</div>`) : '';
  let ln = '';
  if (rls.length) ln += isec(via.length ? 'Τυπωμένα κατά μήκος της πορείας' : 'Τόποι κατά μήκος της πορείας', `<div class="chips">${rls.map(chipL).join('')}</div>`);
  ln += `<div class="krow"><span>Στο έντυπο</span><b>${p.printed === false ? 'δεν σχεδιάζεται — προστέθηκε από ιστορικές πηγές' : esc((p.line_style || '—') + (p.arrow && p.arrow !== 'none' ? ', με αιχμή βέλους' : ''))}</b></div>`;
  if (p.route_id && typeof backlinks === 'function') ln += backlinks('route', p.route_id);
  if ((p.sources || []).length) ln += srcSec(p.sources);
  ln += `<p class="ip small muted">Σημείωση του εντύπου: «Όλαι αι γραμμαί κατευθύνσεως αφορούν μόνον προελάσεις στρατευμάτων»: οι γραμμές δείχνουν μόνο προελάσεις στρατευμάτων.</p>`;
  const nb = p.route_id && typeof backlinksCount === 'function' ? backlinksCount('route', p.route_id) : 0;
  return pgPage('route', head, tiles, [
    {id: 'ov', label: pgL('ov'), html: ov},
    {id: 'bt', label: pgL('bt'), n: evs.length, html: bt},
    {id: 'ln', label: pgL('ln'), n: rls.length + nb, html: ln}
  ]);
}

/* ---------------- an area of a historical stage ---------------- */
function infoStageFeature(f, s){
  const p = f.properties || {};
  const head = pgHead({kicker: `Στιγμιότυπο · ${esc(fmtD(s.date_os))} π.η.`, title: stageFeatTitle(f), sub: esc(stageTxt(s, 'title'))});
  const who = k => `<i class="pg-dot" style="background:${CTRL[k] || '#aaa'}"></i>${esc(ctrlName(k, LANG) || '')}`;
  const tiles = [];
  if (p.kind === 'control'){ const k = ctrlKey(p.controller); tiles.push({v: k ? who(k) : esc(p.controller || ''), l: 'Υπό τον έλεγχο', cls: 'txt wide'}); }
  if (p.kind === 'change') tiles.push({v: `${esc(ctrlName(ctrlKey(p.from), LANG) || p.from)} → ${esc(ctrlName(ctrlKey(p.to), LANG) || p.to)}`, l: 'Άλλαξε χέρια', cls: 'txt wide'});
  if (p.kind === 'siege'){
    const a = ctrlKey(p.besieger), d = ctrlKey(p.defender);
    tiles.push({v: a ? who(a) : esc(p.besieger || ''), l: 'Πολιορκητής', cls: 'txt'}, {v: d ? who(d) : esc(p.defender || ''), l: 'Αμυνόμενος', cls: 'txt'});
  }
  let body = p.note ? `<p class="ip small">${esc(p.note)}</p>` : '';
  const evs = (p.event_ids || []).map(i => evById[i]).filter(Boolean);
  if (evs.length) body += isec('Γεγονότα', `<div class="evl">${evs.map(evRow).join('')}</div>`);
  body += `<div class="iact"><button class="btn ghost" data-stage="${esc(s.id)}">Άνοιγμα του στιγμιότυπου στο χρονολόγιο</button></div>`;
  return pgPage('stage', head, tiles, [{id: 'ov', html: body}]);
}

/* ---------------- one delegated click handler for all links in the sidebar ---------------- */
function initPanel(){
  $$('#langSeg [data-lang]').forEach(b => b.onclick = () => setLang(b.dataset.lang));
  $('#infoBack').onclick = infoBack;
  if ($('#infoClose')) $('#infoClose').onclick = () => { closeSelection(); setTab(PREV_TAB); };
  $('#side').addEventListener('click', e => {
    const a = e.target.closest('[data-tlday],[data-pgfull],[data-pgtab],[data-tabgo],[data-evday],[data-label],[data-ev],[data-place],[data-feat],[data-stage],[data-evmap],[data-phase]');
    if (!a) return;
    const d = a.dataset;
    if (a.hasAttribute('data-pgfull')){ pgFullToggle(a); return; }
    if (d.pgtab){ pgSetTab(d.pgtab, a); return; }
    if (d.tabgo){ setTab(d.tabgo); return; }
    // 3.19: a day opened from a page keeps the view (the place or battle stays in sight); the dock offers "zoom out"
    if (d.tlday){ if (typeof playSetDate === 'function'){ pgWarTo(d.tlday); playSetDate(d.tlday); zoomOutChip(viewIsClose()); if (isNarrow()) setSheet('peek'); } return; }
    if (d.evday){ const ev = evById[d.evday]; if (ev && typeof playSetDate === 'function'){ pgWarTo(ev.date_os); playSetDate(ev.date_os); focusEvent(ev); zoomOutChip(viewIsClose()); if (isNarrow()) setSheet('peek'); } return; }
    if (d.label != null){ const o = byId[d.label]; if (o){ if (TAB === 'info' && (a.classList.contains('btn') || a.classList.contains('pg-where'))) flyTo(o.b); else selectLabel(o, true); } }
    else if (d.evmap){ focusEvent(evById[d.evmap]); if (isNarrow()) setSheet('peek'); }
    else if (d.ev){ openEvent(evById[d.ev]); }
    else if (d.place) openPlace(d.place, true);
    else if (d.feat != null){ const fb = FEATS[+d.feat]; if (fb){ if (!fb.l.on){ setLayer(fb.l, true); vshow(); syncLayerUI(); } flyTo(fb.b); openFeature(fb); } }
    else if (d.stage){ const s = STG.byId[d.stage]; if (s) showStage(s.area, STG.list[s.area].indexOf(s)); }
    else if (d.phase){
      viewHomeIfClose();
      if (typeof tlFocusPhase === 'function') tlFocusPhase(d.phase);
      else {                                                       // until the timeline dock provides tlFocusPhase
        const ph = phById[d.phase]; if (ph && typeof TL !== 'undefined'){ TL.war = +ph.war === 2 ? 2 : 1; TL.front = 'all'; }
        setTab('events'); const h = ph && $(`.tlx-phh[data-ph="${ph.id}"]`); if (h) h.scrollIntoView({block: 'start'});
      }
    }
  });
  addEventListener('keydown', e => {
    if (e.target.matches && e.target.matches('input,select,textarea') && e.key !== 'Escape') return;
    if (e.key === '/'){ e.preventDefault(); setTab('places'); openPlaceSearch(); }
    if (e.key === 'Escape'){
      if (e.defaultPrevented) return;                              // a layer above took this Esc (playback closed: play.js)
      if (document.activeElement === $('#search')) closePlaceSearch();
      else if (TAB === 'info' && INFO.cur){ closeSelection(); SELE = null; setTab(PREV_TAB); }   // the open page closes (as its ×)
      else { clearSelection(); SELE = null; SELF = null; setHash(''); }
      document.activeElement.blur();
    }
  });
}
function setLang(l){
  LANG = 'el';
  $$('#langSeg [data-lang]').forEach(b => b.classList.toggle('on', b.dataset.lang === LANG));
  paintInfo(); renderEvents(); renderTimeline(); if (STG.on) drawStage();
  if (typeof PLAYBACK !== 'undefined' && PLAYBACK.on){ pbBar(); PLAYBACK.nowKey = ''; pbPaint(); }
  if (typeof renderTours === 'function' && TAB === 'tours') renderTours();
}
