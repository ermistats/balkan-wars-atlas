/* touch.js (3.27): the touch mode, switched on in Map tools («Λειτουργία αφής») or with ?touch=1 in the address (a
   kiosk), and remembered. For a touch screen: larger buttons, step dots and text (touch.css), a tap that lands just
   beside a small target (a town, a battle, a name, a unit) takes that target rather than the land under it, a swipe on
   the story card goes to the next or the previous step, and a double tap zooms in. */
'use strict';

const TOUCH = {on: false};
function setTouch(on, save = true){
  TOUCH.on = !!on;
  document.body.classList.toggle('touchui', TOUCH.on);
  const cb = $('#optTouch'); if (cb) cb.checked = TOUCH.on;
  if (save) try { localStorage.setItem('bw.touch', TOUCH.on ? '1' : ''); } catch (_){}
  if (typeof render === 'function') render();
  document.dispatchEvent(new Event('insets'));       // the controls changed size: the story card and the callout follow
}
function initTouch(){
  const q = new URLSearchParams(location.search).get('touch');
  let on = q != null ? q !== '0' : false;
  if (q == null) try { on = localStorage.getItem('bw.touch') === '1'; } catch (_){}
  const cb = $('#optTouch');
  if (cb) cb.onchange = () => setTouch(cb.checked);
  setTouch(on, q != null);

  // a tap on the open land (a country's fill, the baked map) close to something smaller takes that instead
  const weak = el => !el || el === view || el.id === 'bkcv' || el.id === 'world' || !!el.closest('#ovf') || el.tagName === 'IMG';
  const strongOf = el => {
    for (let e = el; e && e !== view; e = e.parentNode){
      if (e.closest && e.closest('#ovf')) return null;
      if (e.onclick || (e.classList && e.classList.contains('bs-s') && e.closest('.bs-u')) || (e.dataset && (e.dataset.bsgo || e.dataset.t3u))) return e;
    }
    return null;
  };
  let redirecting = false;
  view.addEventListener('click', e => {
    if (!TOUCH.on || redirecting || (typeof moved !== 'undefined' && moved) || !weak(e.target)) return;
    const R = [10, 18, 26];
    for (const r of R) for (let a = 0; a < 8; a++){
      const x = e.clientX + Math.cos(a / 8 * 2 * Math.PI) * r, y = e.clientY + Math.sin(a / 8 * 2 * Math.PI) * r;
      for (const el of document.elementsFromPoint(x, y)){
        if (weak(el)) break;
        if (el.closest('[data-ui], .tour-card, #side, #timeline, .ctrl, .zoomctl, .tools, #legend')) break;
        const s = strongOf(el); if (!s) continue;
        e.stopPropagation(); e.preventDefault();
        redirecting = true;
        try { el.dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true, clientX: x, clientY: y})); } finally { redirecting = false; }
        return;
      }
    }
  }, true);

  // a double tap on the map zooms in where it lands
  let lastTap = null;
  view.addEventListener('pointerup', e => {
    if (!TOUCH.on || e.pointerType !== 'touch' || e.target.closest(typeof UI_SEL !== 'undefined' ? UI_SEL : '[data-ui]')) return;
    if (typeof moved !== 'undefined' && moved){ lastTap = null; return; }
    const now = performance.now();
    if (lastTap && now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30){
      lastTap = null;
      const r = view.getBoundingClientRect();
      if (typeof zoomSmooth === 'function') zoomSmooth(e.clientX - r.left, e.clientY - r.top, 2);
      return;
    }
    lastTap = {t: now, x: e.clientX, y: e.clientY};
  });

  // a swipe across the story card: the next step (to the left) or the previous one (to the right)
  let sw = null;
  document.addEventListener('pointerdown', e => {
    if (!TOUCH.on || !e.target.closest('.tour-card') || e.target.closest('.tc-dots, button, a')) return;
    sw = {x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId};
  }, true);
  document.addEventListener('pointerup', e => {
    if (!sw || e.pointerId !== sw.id) return;
    const dx = e.clientX - sw.x, dy = e.clientY - sw.y, dt = performance.now() - sw.t; sw = null;
    if (dt > 700 || Math.abs(dx) < 60 || Math.abs(dy) > Math.abs(dx) * .6) return;
    if (typeof TOUR === 'undefined' || !TOUR.on) return;
    if (dx < 0 && typeof tourNext === 'function') tourNext(); else if (dx > 0 && typeof tourPrev === 'function') tourPrev();
  }, true);
  document.addEventListener('pointercancel', () => { sw = null; }, true);
}
initTouch();
