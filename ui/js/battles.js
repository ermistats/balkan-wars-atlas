/* battles.js: rich battle cards.
   Data: history/battle_cards.json, an object keyed by event id. A card can also be shown for other events
   (card.event_ids, e.g. the surrender that ended a siege) or, for cards written before their event existed,
   for any event whose title matches card.match (a regular expression).
   API: initBattleCards(), battleCardHTML(eventId[, opts]), battleCardsHTML(eventIds), battleCardKey(eventId). */
'use strict';

let BCARDS = {}, BCARD_BY = {};
const BC_T = {
  en: {battle: 'Battle', siege: 'Siege', naval: 'Naval action', vs: 'vs', strength: 'Strength', losses: 'Losses', unknown: 'unknown',
    killed: 'killed', wounded: 'wounded', captured: 'captured', other: 'other / unsplit', sides: 'The sides', commanders: 'Commanders', units: 'Main formations',
    setting: 'The setting', unfold: 'How it unfolded', outcome: 'Outcome', why: 'Why it mattered', after: 'Aftermath', routes: 'Army routes in this fight',
    places: 'Places', watch: '▶ Watch it on the map', watchT: 'Open the day-by-day playback on this date', play: 'Show this day in the playback',
    conf: 'Confidence', confv: {high: 'high', medium: 'medium', low: 'low'}, numbers: 'About the numbers', sources: 'Card sources', os: 'O.S.',
    more: 'Also here', partial: 'at least', approx: 'c.'},
  el: {battle: 'Μάχη', siege: 'Πολιορκία', naval: 'Ναυμαχία', vs: 'εναντίον', strength: 'Δύναμη', losses: 'Απώλειες', unknown: 'άγνωστο',
    killed: 'νεκροί', wounded: 'τραυματίες', captured: 'αιχμάλωτοι', other: 'άλλες / χωρίς ανάλυση', sides: 'Οι αντίπαλοι', commanders: 'Διοικητές', units: 'Κύριοι σχηματισμοί',
    setting: 'Το σκηνικό', unfold: 'Η εξέλιξη', outcome: 'Έκβαση', why: 'Γιατί μέτρησε', after: 'Τι ακολούθησε', routes: 'Πορείες στρατών σε αυτή τη μάχη',
    places: 'Τόποι', watch: '▶ Δείτε τη στον χάρτη', watchT: 'Άνοιγμα της ημερήσιας αναπαραγωγής σε αυτή την ημερομηνία', play: 'Αυτή η μέρα στην αναπαραγωγή',
    conf: 'Βεβαιότητα', confv: {high: 'υψηλή', medium: 'μέτρια', low: 'χαμηλή'}, numbers: 'Για τους αριθμούς', sources: 'Πηγές της κάρτας', os: 'π.η.',
    more: 'Επίσης εδώ', partial: 'τουλάχιστον', approx: 'περ.'}
};
const BC_SIDE = {
  en: {greek: 'Greeks', turkish: 'Ottomans', ottoman: 'Ottomans', bulgarian: 'Bulgarians', serbian: 'Serbs', montenegrin: 'Montenegrins', romanian: 'Romanians'},
  el: {greek: 'Έλληνες', turkish: 'Οθωμανοί', ottoman: 'Οθωμανοί', bulgarian: 'Βούλγαροι', serbian: 'Σέρβοι', montenegrin: 'Μαυροβούνιοι', romanian: 'Ρουμάνοι'}
};
const bcT = k => (BC_T[LANG] || BC_T.en)[k];
const bcTx = (o, base) => o ? (o[base + '_' + LANG] || o[base + '_en'] || o[base + '_el'] || '') : '';
const bcLk = s => s ? (typeof lk === 'function' ? lk(s) : esc(s)) : '';
const bcSideName = a => (BC_SIDE[LANG] || BC_SIDE.en)[a] || ARMY_NAME[a] || a;

async function initBattleCards(){
  const j = await getJ('history/battle_cards.json', {});
  BCARDS = j && typeof j === 'object' && !Array.isArray(j) ? j : {};
  bcIndex();
  document.addEventListener('click', bcClick);
  if (typeof INFO !== 'undefined' && INFO.cur && typeof paintInfo === 'function') paintInfo();
}
// event id -> card key
function bcIndex(){
  BCARD_BY = {};
  Object.entries(BCARDS).forEach(([k, c]) => { if (c && typeof c === 'object') BCARD_BY[k] = k; });
  Object.entries(BCARDS).forEach(([k, c]) => (c && c.event_ids || []).forEach(i => { if (!BCARD_BY[i]) BCARD_BY[i] = k; }));
  // card.match: a card whose key is not (yet) an event id finds its event by title; a card whose key is an
  // event also covers later-added duplicates of it (route-fix events, ids "r_…") with a matching title
  Object.entries(BCARDS).forEach(([k, c]) => {
    if (!c || !c.match) return;
    let re; try { re = new RegExp(c.match, 'i'); } catch (_){ return; }
    const own = !!evById[k];
    EVENTS.forEach(e => { if (!BCARD_BY[e.id] && (!own || /^r_/.test(e.id)) && re.test([e.title_en, e.title_el].join(' '))) BCARD_BY[e.id] = k; });
  });
}
const battleCardKey = id => BCARD_BY[id] || null;

/* ---------- numbers: 25000 | "~25000" | "20000-30000" | null ---------- */
function bcNum(v){
  if (v == null || v === '') return null;
  if (typeof v === 'number') return {lo: v, hi: v, approx: false};
  const s = String(v).trim(), approx = s.startsWith('~');
  const m = s.replace(/[~,\s]/g, '').match(/^(\d+)(?:-(\d+))?$/);
  if (!m) return null;
  const lo = +m[1], hi = m[2] ? +m[2] : lo;
  return {lo: Math.min(lo, hi), hi: Math.max(lo, hi), approx};
}
const bcFmtN = n => Number(n).toLocaleString(LANG === 'el' ? 'el-GR' : 'en-GB');
function bcFmt(x, partial){
  if (!x) return bcT('unknown');
  const v = x.lo === x.hi ? bcFmtN(x.lo) : `${bcFmtN(x.lo)}–${bcFmtN(x.hi)}`;
  return (partial ? bcT('partial') + ' ' : x.approx ? bcT('approx') + ' ' : '') + v;
}
const bcMid = x => x ? (x.lo + x.hi) / 2 : 0;
// losses: the total, or the sum of the known parts
function bcLoss(s){
  const L = s.losses || {}, parts = ['killed', 'wounded', 'captured'].map(k => [k, bcNum(L[k])]);
  let tot = bcNum(L.total), partial = false;
  if (!tot){
    const known = parts.filter(p => p[1]);
    if (known.length){
      tot = {lo: known.reduce((a, p) => a + p[1].lo, 0), hi: known.reduce((a, p) => a + p[1].hi, 0), approx: known.some(p => p[1].approx)};
      partial = !parts[0][1] || !parts[1][1];
    }
  }
  return {tot, partial, parts};
}

/* ---------- camps: the two sides of the "vs" ---------- */
function bcWar(c, eid){
  const e = evById[eid]; if (e && e.war) return e.war;
  const d = ((c.phases || [])[0] || {}).date_os || '';
  return d && d >= '1913-06-01' ? 2 : 1;
}
function bcCamps(c, eid){
  const sides = (c.sides || []).filter(s => s && s.side);
  if (!sides.length) return [[], []];
  const war = bcWar(c, eid);
  const enemy = s => war === 2 ? s.side === 'bulgarian' : (s.side === 'turkish' || s.side === 'ottoman');
  const a0 = enemy(sides[0]);
  let A = sides.filter(s => enemy(s) === a0), B = sides.filter(s => enemy(s) !== a0);
  if (!B.length){ A = [sides[0]]; B = sides.slice(1); }
  return [A, B];
}
function bcStops(camp, from, to){
  const cols = camp.map(s => armyCol(s.side)); if (!cols.length) cols.push('#777');
  const w = (to - from) / cols.length;
  return cols.map((c, i) => `${c} ${from + i * w}% ${from + (i + 1) * w}%`).join(',');
}

/* ---------- pieces ---------- */
function bcCommander(n){
  // a name that is exactly one person's page: show that page's name in the current language
  if (typeof kbFind === 'function' && typeof KB !== 'undefined'){
    const ms = kbFind(n), len = Array.from(n).length;
    if (ms.length === 1 && ms[0].kind === 'person' && ms[0].i === 0 && ms[0].j === len && KB.people[ms[0].target])
      return `<a class="xl x-person" data-xk="person" data-xt="${esc(ms[0].target)}" title="${esc(kbTitle('person', ms[0].target))}">${esc(kbName(KB.people[ms[0].target]))}</a>`;
  }
  return bcLk(n);
}
function bcSideBlock(s){
  const units = s['units_' + LANG] || s.units_en || s.units_el || [];
  const L = s.losses || {}, lnote = L['note_' + LANG] || L.note_en || L.note_el, snote = bcTx(s, 'strength_note');
  return `<div class="bc-sd" style="--sc:${armyCol(s.side)}">
    <div class="bc-sdn"><i></i>${esc(bcSideName(s.side))}</div>
    ${(s.commanders || []).length ? `<div class="bc-cmd">${s.commanders.map(n => `<div>${bcCommander(n)}</div>`).join('')}</div>` : ''}
    ${units.length ? `<ul class="bc-units">${units.map(u => `<li>${esc(u)}</li>`).join('')}</ul>` : ''}
    ${snote || lnote ? `<div class="bc-sdnote">${snote ? `<span><b>${bcT('strength')}:</b> ${esc(snote)}</span>` : ''}${lnote ? `<span><b>${bcT('losses')}:</b> ${esc(lnote)}</span>` : ''}</div>` : ''}
  </div>`;
}
// one half-row of the butterfly chart: a bar per side of the camp (dir = 'l' grows leftwards)
function bcBars(camp, kind, max, dir){
  return camp.map(s => {
    const col = armyCol(s.side);
    if (kind === 'str'){
      const x = bcNum(s.strength);
      const wLo = x && max ? x.lo / max * 100 : 0, wHi = x && max ? x.hi / max * 100 : 0;
      return `<div class="bc-bar ${dir}${x ? '' : ' unk'}" title="${esc(bcSideName(s.side))}: ${esc(bcFmt(x))}">
        <span class="bc-v">${esc(bcFmt(x))}</span>
        <span class="bc-track">${x ? `<i class="rng" style="width:${wHi.toFixed(1)}%;background:${col}"></i><i style="width:${Math.max(wLo, 1.5).toFixed(1)}%;background:${col}"></i>` : ''}</span></div>`;
    }
    const {tot, partial, parts} = bcLoss(s);
    const w = tot && max ? bcMid(tot) / max * 100 : 0;
    let segs = '';
    if (tot){
      const known = parts.filter(p => p[1]), sum = known.reduce((a, p) => a + bcMid(p[1]), 0), T = Math.max(bcMid(tot), sum) || 1;
      segs = known.map(([k, x]) => `<i class="seg ${k}" style="flex-basis:${(bcMid(x) / T * 100).toFixed(1)}%" title="${esc(bcT(k))}: ${esc(bcFmt(x))}"></i>`).join('');
      if (sum < T) segs += `<i class="seg other" style="flex-basis:${((T - sum) / T * 100).toFixed(1)}%" title="${esc(bcT('other'))}"></i>`;
    }
    const det = parts.filter(p => p[1]).map(([k, x]) => `${bcFmt(x)} ${bcT(k)}`).join(' · ');
    return `<div class="bc-bar ${dir}${tot ? '' : ' unk'}" title="${esc(bcSideName(s.side))}: ${esc(det || bcFmt(tot, partial))}">
      <span class="bc-v">${esc(bcFmt(tot, partial))}</span>
      <span class="bc-track">${tot ? `<span class="bc-stack" style="width:${Math.max(w, 1.5).toFixed(1)}%;--sc:${col}">${segs}</span>` : ''}</span></div>`;
  }).join('');
}
function bcChart(A, B){
  const all = [...A, ...B];
  const maxS = Math.max(0, ...all.map(s => (bcNum(s.strength) || {hi: 0}).hi));
  const maxL = Math.max(0, ...all.map(s => { const l = bcLoss(s).tot; return l ? bcMid(l) : 0; }));
  const row = (kind, label, max) => `<div class="bc-row"><div class="bc-half">${bcBars(A, kind, max, 'l')}</div><div class="bc-lab">${label}</div><div class="bc-half">${bcBars(B, kind, max, 'r')}</div></div>`;
  const anyParts = all.some(s => bcLoss(s).parts.some(p => p[1]));
  return `<div class="bc-chart">${row('str', bcT('strength'), maxS)}${row('loss', bcT('losses'), maxL)}
    ${anyParts ? `<div class="bc-key"><span><i class="seg killed"></i>${bcT('killed')}</span><span><i class="seg wounded"></i>${bcT('wounded')}</span><span><i class="seg captured"></i>${bcT('captured')}</span></div>` : ''}</div>`;
}
const bcCanPlay = () => typeof playSetDate === 'function';
// "9–10 Oct 1912", "30 Oct – 2 Nov 1912", "16 Oct 1912 – 13 Mar 1913"
function bcRange(a, b){
  if (!a) return '';
  if (!b || b === a) return fmtD(a, LANG);
  const [ya, ma] = a.split('-'), [yb, mb] = b.split('-'), A = fmtD(a, LANG).split(' ');
  if (ya !== yb) return `${fmtD(a, LANG)} – ${fmtD(b, LANG)}`;
  if (ma !== mb) return `${A.slice(0, 2).join(' ')} – ${fmtD(b, LANG)}`;
  return `${A[0]}–${fmtD(b, LANG)}`;
}
function bcPhases(c){
  const ps = c.phases || []; if (!ps.length) return '';
  const play = bcCanPlay();
  return `<ol class="bc-tl">${ps.map(p => `<li><span class="bc-tld">${play && p.date_os ? `<button class="bc-day" data-bcplay="${esc(p.date_os)}" title="${esc(bcT('play'))}">${esc(fmtD(p.date_os, LANG))}</button>` : esc(fmtD(p.date_os, LANG))}</span>
    <b class="bc-tll">${esc(bcTx(p, 'label'))}</b><p>${bcLk(bcTx(p, 'text'))}</p></li>`).join('')}</ol>`;
}
function bcClip(t, n){ t = String(t || ''); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t; }
function bcRoutes(c){
  const rs = (c.route_ids || []).map(id => typeof routeFeat === 'function' ? routeFeat(id) : null).filter(Boolean);
  if (!rs.length) return '';
  return `<div class="bc-sec"><h4>${bcT('routes')}</h4><div class="chips bc-chips">${rs.map(fb =>
    `<button class="chip" data-xk="route" data-xt="${esc(fb.f.properties.route_id)}" title="${esc(featTitle(fb))}"><i style="background:${fb.l.color}"></i>${esc(bcClip(featTitle(fb), 46))}</button>`).join('')}</div></div>`;
}
function bcPlaces(c){
  const ks = (c.place_keys || []).filter(k => DOSS[k]);
  if (!ks.length) return '';
  return `<div class="bc-sec"><h4>${bcT('places')}</h4><div class="chips small bc-chips">${ks.map(k => `<button class="chip" data-place="${esc(k)}">${esc(placeTitle(DOSS[k]))}</button>`).join('')}</div></div>`;
}
function bcSources(c){
  const a = [...new Set((c.sources || []).filter(Boolean))];
  if (!a.length) return '';
  const li = typeof links === 'function' ? links(a) : a.map(u => `<li><a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(u)}</a></li>`).join('');
  return `<details class="isec src-d bc-src"><summary class="sh">${bcT('sources')} <em>${a.length}</em></summary><ul class="src">${li}</ul></details>`;
}

/* ---------- the card ---------- */
// opts.title: show the card title (default: only when it differs from the event's own title)
function battleCardHTML(eventId, opts = {}){
  const key = battleCardKey(eventId), c = key && BCARDS[key];
  if (!c) return '';
  const e = evById[eventId] || evById[key];
  const [A, B] = bcCamps(c, eventId);
  const ps = c.phases || [], d0 = (ps[0] || {}).date_os || (e && e.date_os), d1 = (ps[ps.length - 1] || {}).date_os || (e && e.date_os_end);
  const title = bcTx(c, 'title') || (evById[key] ? evTitle(evById[key]) : '');
  const showTitle = opts.title || (title && e && title !== evTitle(e));
  const kind = c.kind || 'battle';
  const campName = camp => camp.map(s => esc(bcSideName(s.side))).join(' <i>&amp;</i> ');
  const conf = c.confidence ? `<span class="bc-conf ${esc(c.confidence)}" title="${esc(bcT('conf'))}">${esc(bcT('conf'))}: ${esc((bcT('confv') || {})[c.confidence] || c.confidence)}</span>` : '';
  let h = `<article class="bc bc-${esc(kind)} bc-w${bcWar(c, eventId)}" data-bc="${esc(key)}">
  <header class="bc-band" style="background:linear-gradient(90deg,${bcStops(A, 0, 50)},${bcStops(B, 50, 100)})">
    <div class="bc-k"><span>${esc(bcT(kind) || kind)}</span><span>${esc(bcRange(d0, d1))} ${esc(bcT('os'))}</span></div>
    <div class="bc-vs"><span class="bc-ca">${campName(A)}</span><em>${esc(bcT('vs'))}</em><span class="bc-cb">${campName(B)}</span></div>
  </header>
  <div class="bc-body">`;
  if (showTitle) h += `<h3 class="bc-title">${esc(title)}</h3>`;
  h += bcChart(A, B);
  h += `<div class="bc-sides"><div>${A.map(bcSideBlock).join('')}</div><div>${B.map(bcSideBlock).join('')}</div></div>`;
  const setting = bcTx(c, 'setting');
  if (setting) h += `<div class="bc-sec"><h4>${bcT('setting')}</h4><p class="bc-p">${bcLk(setting)}</p></div>`;
  if (ps.length) h += `<div class="bc-sec"><h4>${bcT('unfold')}</h4>${bcPhases(c)}</div>`;
  const out = bcTx(c, 'outcome');
  if (out) h += `<div class="bc-out"><h4>${bcT('outcome')}</h4><p>${bcLk(out)}</p></div>`;
  const why = bcTx(c, 'why');
  if (why) h += `<div class="bc-why"><h4>${bcT('why')}</h4><p>${bcLk(why)}</p></div>`;
  const aft = bcTx(c, 'aftermath');
  if (aft) h += `<div class="bc-sec"><h4>${bcT('after')}</h4><p class="bc-p">${bcLk(aft)}</p></div>`;
  h += bcRoutes(c) + bcPlaces(c);
  const act = bcCanPlay() && d0 ? `<button class="btn bc-watch" data-bcplay="${esc(d0)}" title="${esc(bcT('watchT'))}">${esc(bcT('watch'))}</button>` : '';
  const nn = bcTx(c, 'numbers_note');
  h += `<div class="bc-foot">${act}${conf}</div>`;
  if (nn) h += `<details class="bc-nn"><summary>${bcT('numbers')}</summary><p>${esc(nn)}</p></details>`;
  h += bcSources(c);
  h += `</div></article>`;
  return h;
}
// several events (e.g. a battle symbol): one card per distinct card; the first open, the rest folded
function battleCardsHTML(ids){
  const seen = new Set(), list = [];
  (ids || []).forEach(id => { const k = battleCardKey(id); if (k && !seen.has(k)){ seen.add(k); list.push(id); } });
  return list.map((id, i) => {
    const html = battleCardHTML(id, {title: true});
    if (!i) return html;
    const c = BCARDS[battleCardKey(id)], t = bcTx(c, 'title') || (evById[id] ? evTitle(evById[id]) : id);
    return `<details class="bc-more"><summary><span>${esc(bcT('more'))}</span>${esc(t)}</summary>${html}</details>`;
  }).join('');
}
function bcClick(ev){
  const b = ev.target.closest && ev.target.closest('[data-bcplay]');
  if (!b) return;
  ev.preventDefault();
  if (typeof playSetDate !== 'function') return;
  playSetDate(b.dataset.bcplay);
  if (typeof isNarrow === 'function' && isNarrow() && typeof setSheet === 'function') setSheet('peek');
}
