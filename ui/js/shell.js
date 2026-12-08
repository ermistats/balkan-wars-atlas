/* shell.js: the app frame.
   - the panel's nav (setTab): Places · Stories · History; 'events' opens the timeline dock's list drawer, 'map' opens Map tools
   - the floating panel on desktop (setSide) and the bottom sheet on phones (setSheet/initSheet)
   - the map's free area (shellInsets): the part of the window not covered by the panel, the sheet or the timeline dock.
     It is kept in INSETS {l,t,r,b} (px from each window edge), written to the CSS variables --inset-l/-r/-t/-b, --sheet-h
     and --tl-h, and announced with an 'insets' event on document. map.js frames the map inside it (visibleViewRect). */
'use strict';

var INSETS = {l: 0, t: 0, r: 0, b: 0};      // var: also window.INSETS
const SHELL = {ready: false, base: null, drag: false, snapT: 0, tlH: -1, rc: null, narrow: null, flipT: 0};

/* ---------------- the free map area ---------------- */
// the dock's own height: its rows only. An open Events drawer or popover never counts (they open upward over the map),
// even if no stylesheet has taken them out of the flow yet; 0 while the dock is display:none (phone, full sheet)
function shellDockH(tl){
  if (!tl || !tl.getClientRects().length) return 0;
  const over = [tl.querySelector(':scope > #pane-events'), tl.querySelector(':scope > #tlPop')]
    .filter(el => el && !el.hidden && el.getClientRects().length && !/^(absolute|fixed)$/.test(getComputedStyle(el).position));
  const r = tl.getBoundingClientRect();
  let h = r.height;
  if (over.length){                       // in the flow: measure from the first row that is not a drawer or popover
    let top = Infinity;
    for (const c of tl.children){
      if (over.includes(c) || c.hidden || !c.getClientRects().length || /^(absolute|fixed)$/.test(getComputedStyle(c).position)) continue;
      top = Math.min(top, c.getBoundingClientRect().top);
    }
    h = top === Infinity ? 0 : r.bottom - top;
  }
  return Math.round(Math.min(h, innerHeight * .45));
}
function shellInsets(opts = {}){
  const side = $('#side'), tl = $('#timeline'), root = document.documentElement.style, gap = 12;
  if (!side) return INSETS;
  const narrow = isNarrow(), tlH = shellDockH(tl);
  let l = 0, r = 0, b = 0, sheetH = 0;
  if (narrow){
    sheetH = Math.max(0, Math.round(innerHeight - side.getBoundingClientRect().top));
    b = sheetH + (tlH ? 8 + tlH + 8 : 0);
  } else {
    l = document.body.classList.contains('side-off') ? 0 : gap + side.offsetWidth + gap;   // the target width: the slide is a transform
    r = 64;                                                                                // the right control column
    b = tlH ? gap + tlH + gap : 0;
  }
  const n = {l, t: 0, r, b};
  root.setProperty('--inset-l', l + 'px'); root.setProperty('--inset-r', r + 'px');
  root.setProperty('--inset-t', '0px'); root.setProperty('--inset-b', b + 'px');
  root.setProperty('--sheet-h', sheetH + 'px'); root.setProperty('--tl-h', tlH + 'px');
  INSETS = n; window.INSETS = n;
  const base = {...n, vw: view.clientWidth, vh: view.clientHeight};   // the view's size too: a window resize moves the centre
  if (!SHELL.base || opts.rebase){ SHELL.base = base; SHELL.tlH = tlH; }
  else if (opts.recenter){ shellRecenter(SHELL.base, base, opts.instant); SHELL.base = base; }
  document.dispatchEvent(new CustomEvent('insets', {detail: n}));
  return n;
}
// keep the map point that sat at the centre of the old free area at the centre of the new one (no refit; 220 ms, or
// at once while the window is being resized)
function shellRecenter(a, n, instant){
  if (typeof META === 'undefined' || !META) return;
  const avw = a.vw || n.vw, avh = a.vh || n.vh;
  let dx = (n.l + (n.vw - n.l - n.r) / 2) - (a.l + (avw - a.l - a.r) / 2);
  let dy = (n.t + (n.vh - n.t - n.b) / 2) - (a.t + (avh - a.t - a.b) / 2);
  if (FLYING && FLY){ FLY.tx += dx; FLY.ty += dy; return; }      // a flight under way: move its target instead
  const p = SHELL.rc;                                            // a recentre still under way: add what it has left
  if (p){ cancelAnimationFrame(p.raf); dx += p.dx - p.x; dy += p.dy - p.y; SHELL.rc = null; }
  if (Math.abs(dx) < .5 && Math.abs(dy) < .5) return;
  if (instant){ TX += dx; TY += dy; render(); settleSoon(); return; }
  const rc = SHELL.rc = {dx, dy, x: 0, y: 0, t0: performance.now(), raf: 0};
  const step = now => {
    if (SHELL.rc !== rc) return;
    if (FLYING){ SHELL.rc = null; return; }                      // a flight already aims at the new free area
    let k = Math.min(1, (now - rc.t0) / 220); k = 1 - Math.pow(1 - k, 3);
    const x = rc.dx * k, y = rc.dy * k;
    TX += x - rc.x; TY += y - rc.y; rc.x = x; rc.y = y; render();
    if (k < 1) rc.raf = requestAnimationFrame(step);
    else { SHELL.rc = null; settleSoon(); }
  };
  rc.raf = requestAnimationFrame(step);
}
// the window changes size (map.js calls this): the map keeps its centre in the free area; crossing between the phone
// layout and the desktop one (sheet ⇄ floating card) frames the whole map again once the new frame has settled
function shellResize(){
  const narrow = isNarrow();
  if (narrow !== SHELL.narrow){
    SHELL.narrow = narrow;
    shellInsets({rebase: true});
    clearTimeout(SHELL.flipT);
    SHELL.flipT = setTimeout(() => { shellInsets({rebase: true}); if (typeof META !== 'undefined' && META){ fit(); render(); settleSoon(); } placeCallout(); }, 260);
    return;
  }
  shellInsets({recenter: true, instant: true});
}

/* ---------------- tabs ---------------- */
function setTab(t){
  if (t === 'map'){ openTools(true); return; }
  if (t === 'events' || t === 'timeline'){                      // Events live in the timeline dock now: open its list drawer
    if (typeof tlOpenList === 'function') tlOpenList(true);
    if (isNarrow()) setSheet('peek');
    return;
  }
  if (!TAB_NAME[t]) t = 'info';
  if (t === 'info' && TAB !== 'info') PREV_TAB = TAB;
  TAB = t; $('#side').dataset.tab = t;
  $$('#tabs [data-tab]').forEach(b => { b.classList.toggle('on', b.dataset.tab === t); b.setAttribute('aria-selected', b.dataset.tab === t); });
  $$('#side .pane').forEach(p => p.hidden = p.id !== 'pane-' + t);
  if (t === 'places') renderPlaces();
  if (t === 'tours' && typeof renderTours === 'function') renderTours();
  if (t === 'info') paintInfoBack();
  // phones: an empty Places search closes when leaving Places (it would take a row of the sheet on the other tabs)
  if (isNarrow() && t !== 'places' && $('#plSearchRow') && !$('#plSearchRow').hidden && !$('#search').value && typeof closePlaceSearch === 'function') closePlaceSearch();
  if (isNarrow()){ if ($('#side').dataset.sheet === 'peek') setSheet('half'); }
  else if (SHELL.ready && document.body.classList.contains('side-off')) setSide(true);   // a page or a list opens a collapsed panel
}

/* ---------------- the bottom sheet (phones) ---------------- */
function setSheet(s){
  const side = $('#side'); side.dataset.sheet = s; side.style.height = '';
  document.body.dataset.sheet = s;
  clearTimeout(SHELL.snapT);
  SHELL.snapT = setTimeout(() => { SHELL.snapT = 0; shellInsets({recenter: true}); render(); placeCallout(); }, 260);
}
function initSheet(){
  const h = $('#sheetHandle'), side = $('#side');
  let st = null;
  h.addEventListener('pointerdown', e => { st = {y: e.clientY, h: side.getBoundingClientRect().height, moved: false}; SHELL.drag = true; h.setPointerCapture(e.pointerId); });
  h.addEventListener('pointermove', e => {
    if (!st) return; const dy = e.clientY - st.y; if (Math.abs(dy) > 4) st.moved = true;
    if (st.moved){ side.style.transition = 'none'; side.style.height = clamp(st.h - dy, 56, innerHeight * .92) + 'px'; }
  });
  const end = () => {
    if (!st) return; side.style.transition = ''; SHELL.drag = false;
    if (!st.moved){ const cur = side.dataset.sheet; setSheet(cur === 'peek' ? 'half' : cur === 'half' ? 'full' : 'peek'); }
    else { const r = side.getBoundingClientRect().height / innerHeight; setSheet(r < .25 ? 'peek' : r < .68 ? 'half' : 'full'); }
    st = null;
  };
  h.addEventListener('pointerup', end); h.addEventListener('pointercancel', end);
}

/* ---------------- the floating panel (desktop) ---------------- */
function setSide(open){
  document.body.classList.toggle('side-off', !open);
  localStorage.setItem('bw.side', open ? '' : 'off');
  shellInsets({recenter: true});                                 // in step with the card's slide
  placeCallout();
  setTimeout(() => { render(); placeCallout(); }, 240);
}

/* the frame's own buttons and observers (main.js calls this before initPanel) */
function initShell(){
  const side = $('#side');
  $$('#tabs [data-tab]').forEach(b => b.onclick = () => setTab(b.dataset.tab));
  $('#sideHide').onclick = () => isNarrow() ? setSheet('peek') : setSide(false);
  $('#sideShow').onclick = () => isNarrow() ? setSheet(side.dataset.sheet === 'peek' ? 'half' : 'peek') : setSide(true);
  const sub = $('.brand .sub'); if (sub) sub.title = sub.textContent.trim();
  if (localStorage.getItem('bw.side') === 'off' && !isNarrow()) document.body.classList.add('side-off');
  document.body.dataset.sheet = side.dataset.sheet;
  initSheet();
  // the panel or the dock changes size: the CSS variables follow at once (the phone strip rides on the sheet while it
  // is dragged); a change of the dock's height re-centres the map, unless a sheet drag or snap is under way
  if (typeof ResizeObserver === 'function'){
    new ResizeObserver(() => shellInsets()).observe(side);
    const tl = $('#timeline');
    if (tl) new ResizeObserver(() => {
      const h = shellDockH(tl), was = SHELL.tlH; SHELL.tlH = h;
      shellInsets({recenter: was >= 0 && Math.abs(h - was) > 4 && !SHELL.drag && !SHELL.snapT});
    }).observe(tl);
  }
  SHELL.narrow = isNarrow();
  shellInsets({rebase: true});
}
