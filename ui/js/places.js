/* places.js: the Places list (dropdown of kinds + order, search, folding sections, rows). The search field lives in the
   panel head (#sideSearch) and is always shown on desktop; rows are styled in lists.css. */
'use strict';

const PLACE_CATS = ['C', 'P', 'S', 'R', 'M', 'I', 'E', 'B'];

/* ---------------- Places pane ----------------
   one dropdown picks the kind of place (and the order), the search hides behind its button; with "All places" every kind
   is its own section that folds (kept across visits) and shows its most important places first */
let PCAT = 'all';
let PSORT = localStorage.getItem('bw.psort') === 'az' ? 'az' : 'imp';
const PCOL = new Set(JSON.parse(localStorage.getItem('bw.pcol') || '[]'));     // folded sections
const PMORE = new Set();                                                       // sections opened past their first places
const PTOP = 12;
const PCHIPS = [['all', 'All places'], ['C', 'Towns'], ['P', 'Countries & regions'], ['S', 'Seas, lakes, rivers'], ['M', 'Mountains'], ['I', 'Islands'], ['D', 'Dates']];
function initPlaces(){
  const dd = $('#plDDMenu'), db = $('#plDDBtn');
  db.onclick = () => { dd.hidden = !dd.hidden; db.setAttribute('aria-expanded', String(!dd.hidden)); };
  document.addEventListener('pointerdown', e => { if (!dd.hidden && !e.target.closest('#plDD')){ dd.hidden = true; db.setAttribute('aria-expanded', 'false'); } });
  // the search field sits in the panel head (#sideSearch): always shown on desktop, opened from #plSearchBtn on phones
  const q = $('#search'), row = $('#plSearchRow'), sb = $('#plSearchBtn');
  row.hidden = isNarrow();
  sb.onclick = () => {
    if (row.hidden) openPlaceSearch();
    else if (!q.value){ row.hidden = true; sb.classList.remove('on'); }
    else q.focus();
  };
  // typing searches the places: the Places list comes forward from any other tab
  q.oninput = e => { if (TAB !== 'places') setTab('places'); query = norm(e.target.value.trim()); refresh(); };
  q.addEventListener('focus', () => { if (TAB !== 'places' && q.value) setTab('places'); });
  // the window crosses the phone breakpoint: the field follows the layout's rule (an empty phone search folds away)
  let wasNarrow = isNarrow();
  document.addEventListener('insets', () => {
    const n = isNarrow(); if (n === wasNarrow) return; wasNarrow = n;
    if (!n) row.hidden = false; else if (!q.value){ row.hidden = true; sb.classList.remove('on'); }
  });
}
function openPlaceSearch(){ $('#plSearchRow').hidden = false; $('#plSearchBtn').classList.add('on'); $('#search').focus(); }
// desktop: the field stays, it is emptied and let go; phones: the row folds away again
function closePlaceSearch(){
  const q = $('#search'); if (q.value){ q.value = ''; query = ''; refresh(); }
  if (isNarrow()) $('#plSearchRow').hidden = true; else q.blur();
  $('#plSearchBtn').classList.remove('on');
}
function pcatPass(o, k = PCAT){
  if (k === 'all') return PLACE_CATS.includes(o.c);
  if (k === 'S') return o.c === 'S' || o.c === 'R';
  return o.c === k;
}
// how much a place matters: its dossier's importance (1–5), the events linked to it, then the size of its lettering on the
// sheet (the cartographer printed the big towns and regions in bigger letters)
const plDoss = o => o.pk && DOSS[o.pk];
const plImp = o => { const d = plDoss(o); return d ? +d.importance || 0 : 0; };
const plSize = o => { const w = o.b[2] - o.b[0], h = o.b[3] - o.b[1]; return Math.min(w, h); };
function plScore(o){
  if (o._ps != null) return o._ps;
  return (o._ps = plImp(o) * 100 + Math.min((o.ev || []).length, 20) * 4 + Math.min(plSize(o), 400) / 10);
}
// population around 1912 for towns, from the dossier ("157,889 (Greek census 1913)" → 157,889)
function plPop(o){
  const d = plDoss(o), t = d && d.stats && d.stats.population_1910s; if (!t) return '';
  // the first figure: "2.66 million" or "157,889" (never a year)
  const m = String(t).match(/(\d+(?:\.\d+)?)\s*million|\d{1,3}(?:,\d{3})+|\d{5,}/); if (!m) return '';
  const approx = /about|c\.|estimate|approx|~/i.test(String(t).slice(0, m.index + 2)) ? '≈' : '';
  if (m[1]) return '≈' + (+m[1]).toLocaleString('en-GB') + ' million';
  return approx + (+m[0].replace(/,/g, '')).toLocaleString('en-GB');
}
const plPips = n => `<i class="pl-imp" title="${'Importance'} ${n}/5">${[1, 2, 3, 4, 5].map(i => `<b${i <= n ? ' class="on"' : ''}></b>`).join('')}</i>`;
function plRow(o){
  const meta = o.c === 'D' ? [o.p, o.g ? 'modern: ' + fmtD(o.g) : ''].filter(Boolean).join(' · ')
    : [modernName(o), plPop(o) ? plPop(o) + ' people' : ''].filter(Boolean).join(' · ');
  const nev = (o.ev || []).length, imp = plImp(o), dup = o._dup || 0;
  // a 32 px square tinted with the kind's colour (CATS, a data colour) holding the kind dot; name, meta; pips and the events badge
  return `<div class="pl${o === SELL ? ' sel' : ''}" data-label="${o.id}"><span class="pl-k" style="--kc:${CATS[o.c].col}" title="${esc((CATS[o.c].n))}"><span class="pl-dot"></span></span>
    <span class="pl-m"><b>${esc(labelText(o))}${o.u ? ' <span class="warn" title="partly hidden on the map">⚠</span>' : ''}</b><span>${esc(meta || '')}</span></span>
    <span class="pl-r">${dup > 1 ? `<i class="pl-dup" title="${`printed ${dup} times on the map`}">×${dup}</i>` : ''}${imp ? plPips(imp) : ''}${nev ? `<i class="nev" title="${'Events'}">${`${nev} ev.`}</i>` : ''}</span></div>`;
}
// one row per place: a river or region printed several times shows once (the selected one, else the biggest lettering)
function plUniq(ls, count){
  const m = new Map();
  ls.forEach(o => { const k = o.pk && o.c !== 'D' ? o.c + o.pk : 'id' + o.id, r = m.get(k);
    if (!r) m.set(k, {o, n: 1});
    else { r.n++; if (o === SELL || (r.o !== SELL && plSize(o) > plSize(r.o))) r.o = o; } });
  return [...m.values()].map(r => { if (!count) r.o._dup = r.n; return r.o; });
}
function renderPlaces(){
  if (TAB !== 'places') return;
  const L = $('#placeList');
  const base = LABELS.filter(o => visible(o));
  // the dropdown: the kinds with how many of each are showing, then the order
  const cur = PCHIPS.find(c => c[0] === PCAT) || PCHIPS[0];
  $('#plDDLbl').textContent = (cur[1]) + (PSORT === 'az' ? ' · A–Z' : '');
  $('#plDDBtn').classList.toggle('set', PCAT !== 'all');
  $('#plDDMenu').innerHTML = PCHIPS.map(([k, t]) => `<button role="option" aria-selected="${PCAT === k}" class="${PCAT === k ? 'on' : ''}" data-pc="${k}"><span>${esc(t)}</span><em>${plUniq(base.filter(o => pcatPass(o, k)), true).length}</em></button>`).join('')
    + `<div class="tlx-ddsep">${'Order'}</div>`
    + [['imp', 'Most important first'], ['az', 'A to Z']].map(([k, t]) => `<button class="${PSORT === k ? 'on' : ''}" data-ps="${k}"><span>${esc(t)}</span></button>`).join('');
  const closeDD = () => { $('#plDDMenu').hidden = true; $('#plDDBtn').setAttribute('aria-expanded', 'false'); };
  $$('#plDDMenu [data-pc]').forEach(b => b.onclick = () => { PCAT = b.dataset.pc; closeDD(); L.scrollTop = 0; renderPlaces(); });
  $$('#plDDMenu [data-ps]').forEach(b => b.onclick = () => { PSORT = b.dataset.ps; localStorage.setItem('bw.psort', PSORT); closeDD(); renderPlaces(); });

  const vis = plUniq(base.filter(o => pcatPass(o)));
  const az = (a, b) => labelText(a).localeCompare(labelText(b), 'en');
  const cmp = PSORT === 'az' ? az : (a, b) => plScore(b) - plScore(a) || az(a, b);
  const hit = o => query && norm(o.t).startsWith(query) ? 0 : 1;
  const order = Object.keys(CATS), groups = new Map();
  vis.forEach(o => { if (!groups.has(o.c)) groups.set(o.c, []); groups.get(o.c).push(o); });
  const G = [...groups.entries()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
  $('#plDDN').textContent = vis.length;
  const one = G.length === 1 || PCAT !== 'all';          // a single kind chosen: no folding, everything listed
  if (!vis.length){ L.innerHTML = `<p class="hint pad">${'Nothing matches. Check the search, the kind of place above, and the name filters in Map tools.'}</p>`; return; }
  L.innerHTML = G.map(([c, ls]) => {
    ls.sort((a, b) => hit(a) - hit(b) || cmp(a, b));
    const has = SELL && ls.includes(SELL);
    const folded = !one && !query && PCOL.has(c) && !has;
    const full = one || query || PMORE.has(c) || PSORT === 'az';
    let show = full ? ls.slice(0, 500) : ls.slice(0, PTOP);
    if (has && !show.includes(SELL)) show = ls.slice(0, ls.indexOf(SELL) + 1);
    const rest = ls.length - show.length;
    const hd = `<button class="lh pl-h${folded ? ' folded' : ''}" data-pg="${c}" aria-expanded="${!folded}"><svg viewBox="0 0 20 20"><path d="m6 8 4 4 4-4"/></svg><i class="pl-hk" style="--kc:${CATS[c].col}"></i><b>${esc((CATS[c].n))}</b><em>${ls.length}</em></button>`;
    if (folded) return `<section class="pl-g">${hd}</section>`;
    return `<section class="pl-g">${hd}${show.map(plRow).join('')}`
      + (rest > 0 ? `<button class="pl-more" data-pm="${c}">${full ? `…and ${rest} more. Narrow the search.` : `Show all ${ls.length}` + ` <span>+${rest}</span>`}</button>` : '')
      + (PMORE.has(c) && !one && !query && PSORT !== 'az' && ls.length > PTOP ? `<button class="pl-more less" data-pl="${c}">${'Show fewer'}</button>` : '')
      + `</section>`;
  }).join('');
  $$('#placeList [data-pg]').forEach(b => b.onclick = () => { const c = b.dataset.pg; PCOL.has(c) ? PCOL.delete(c) : PCOL.add(c); localStorage.setItem('bw.pcol', JSON.stringify([...PCOL])); renderPlaces(); });
  $$('#placeList [data-pm]').forEach(b => b.onclick = () => { PMORE.add(b.dataset.pm); renderPlaces(); });
  $$('#placeList [data-pl]').forEach(b => b.onclick = () => { PMORE.delete(b.dataset.pl); renderPlaces(); const h = L.querySelector(`[data-pg="${b.dataset.pl}"]`); if (h) h.scrollIntoView({block: 'nearest'}); });
  const sel = L.querySelector('.pl.sel'); if (sel) sel.scrollIntoView({block: 'nearest'});
}
