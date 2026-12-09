/* war.js: the war switch in the timeline dock (#warbar, in the dock's control row; its menu opens upward): both wars,
   the First Balkan War (Oct 1912 – May 1913) or the Second (June – Aug 1913). It filters the army routes, the battle
   symbols, the printed dates and the Events list, and sets the span of the dock. */
'use strict';

let WAR = '1';            // every load opens on the First Balkan War (the choice is not remembered: an older playback stored "both wars")
if (!['all', '1', '2'].includes(WAR)) WAR = '1';
// Old Style dates as printed: the First war ends with the Treaty of London (17/30 May 1913),
// the Second starts on 16/29 June 1913
const W2_FROM_OS = '1913-06-01';

function warOfDate(os){ return !os ? null : os < '1912-09-20' ? 0 : os < W2_FROM_OS ? 1 : os <= '1913-09-30' ? 2 : 0; }
// "5-10-12", "8/9-10-12", "18/19-2-13" → OS ISO date
function printedDate(t){
  const m = String(t || '').match(/(\d{1,2})(?:\s*\/\s*\d{1,2})?\s*-\s*(\d{1,2})\s*-\s*(1[23])\b/);
  if (!m) return null;
  const d = +m[1], mo = +m[2];
  if (!(d >= 1 && d <= 31 && mo >= 1 && mo <= 12)) return null;
  return `19${m[3]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
function labelWar(o){
  if (o._war !== undefined) return o._war;
  let w = null;
  if (o.c === 'D' || o.c === 'E'){
    const d = printedDate(o.t);
    if (d) w = warOfDate(d);
    else if ((o.ev || []).length){ const ws = new Set(o.ev.map(e => +e.war).filter(x => x === 1 || x === 2)); if (ws.size === 1) w = [...ws][0]; }
  }
  return (o._war = w);
}
const warOkLabel = o => WAR === 'all' || labelWar(o) == null || labelWar(o) === 0 || String(labelWar(o)) === WAR;

function featWar(fb){
  if (fb._war !== undefined) return fb._war;
  const p = fb.f.properties || {};
  let w = p.war != null && p.war !== '' ? +p.war : null;
  if (w == null && p.date_os) w = warOfDate(p.date_os);
  if (w == null){      // the date printed beside the symbol decides first
    const ds = new Set((p.label_ids || []).map(i => byId[i]).filter(o => o && o.c === 'D').map(labelWar).filter(x => x === 1 || x === 2));
    if (ds.size === 1) w = [...ds][0];
  }
  if (w == null){
    const ws = new Set();
    (p.label_ids || []).forEach(i => { const o = byId[i]; if (!o) return; const lw = labelWar(o); if (lw === 1 || lw === 2) ws.add(lw); (o.ev || []).forEach(e => { if (+e.war === 1 || +e.war === 2) ws.add(+e.war); }); });
    (p.event_ids || []).forEach(id => { const e = evById[id]; if (e && (+e.war === 1 || +e.war === 2)) ws.add(+e.war); });
    if (ws.size === 1) w = [...ws][0];
  }
  return (fb._war = w);
}
const warOkFeat = fb => WAR === 'all' || (fb.l.adv ? String(fb.l.war) === WAR : (featWar(fb) == null || String(featWar(fb)) === WAR));

function initWar(){
  const bar = $('#warbar');
  if (bar){
    // collapsed: one pill with the current choice; open: the three choices
    bar.innerHTML = `<button class="wb-cur" type="button" title="Διάλεξε ποιον πόλεμο θα δεις" aria-haspopup="menu"><span id="wbCur"></span><svg viewBox="0 0 20 20"><path d="m6 8 4 4 4-4"/></svg></button>` +
      `<div class="wb-opts"><button data-war="all" title="Και οι δύο πόλεμοι">Και οι δύο πόλεμοι</button>` +
      `<button data-war="1" title="Οκτώβριος 1912 – Μάιος 1913: η Βαλκανική Συμμαχία κατά της Οθωμανικής Αυτοκρατορίας"><b>Α΄</b> Βαλκανικός Πόλεμος <span>1912–13</span></button>` +
      `<button data-war="2" title="Ιούνιος – Ιούλιος 1913: η Βουλγαρία κατά Σερβίας, Ελλάδας, Ρουμανίας και Οθωμανών"><b>Β΄</b> Βαλκανικός Πόλεμος <span>1913</span></button></div>`;
    bar.querySelector('.wb-cur').onclick = e => { e.stopPropagation(); if (typeof tlPopClose === 'function') tlPopClose(); bar.classList.toggle('open'); };
    bar.querySelectorAll('[data-war]').forEach(b => b.onclick = e => { e.stopPropagation(); setWar(b.dataset.war); if (typeof viewHomeIfClose === 'function') viewHomeIfClose(); bar.classList.remove('open'); });
    document.addEventListener('pointerdown', e => { if (!bar.contains(e.target)) bar.classList.remove('open'); });
  }
  setWar(WAR, true);
}
function setWar(w, quiet){
  WAR = ['1', '2'].includes(String(w)) ? String(w) : 'all';
  sessionStorage.removeItem('bw.war2');
  document.body.dataset.war = WAR;
  $$('#warbar [data-war]').forEach(b => b.classList.toggle('on', b.dataset.war === WAR));
  // the words after the numeral sit in their own span, so a narrow dock can show the numeral alone (timeline.css)
  const cur = $('#wbCur'); if (cur) cur.innerHTML = WAR === '1' ? '<b>Α΄</b><span> Βαλκανικός Πόλεμος</span>' : WAR === '2' ? '<b>Β΄</b><span> Βαλκανικός Πόλεμος</span>'
    : '<b class="wb-both">Α΄+Β΄</b><span>Και οι δύο πόλεμοι</span>';     // the short form shows only where the numeral stands alone
  applyWar();
  // the dock spans the war now chosen (idle: rebuilt here; playing: playOpen respans it)
  if (typeof PLAYBACK !== 'undefined'){
    if (PLAYBACK.on){ if (typeof playOpen === 'function') playOpen({}); }
    else if (PLAYBACK.built && typeof pbBar === 'function') pbBar();
  }
  // the Events list follows the switch
  if (typeof EVF !== 'undefined'){ EVF.war = WAR; if (typeof renderEvents === 'function') renderEvents(); }
  if (!quiet){ if (typeof render === 'function') render(); if (typeof layoutLettering === 'function') layoutLettering(); }
}
function applyWar(){
  if (typeof FEATS === 'undefined') return;
  for (const fb of FEATS){
    if (!fb.el || fb.l.adv) continue;
    if (fb.l.geom === 'Point' && fb.l.type !== 'towns') fb.el.style.display = warOkFeat(fb) ? '' : 'none';
  }
  if (typeof SELF !== 'undefined' && SELF && SELF.l.adv && !warOkFeat(SELF) && typeof clearRouteHot === 'function') clearRouteHot();
  if (typeof vshow === 'function') vshow();
}
