/* visits.js (3.31): what visitors open, counted with Vercel Web Analytics (no cookies, nothing about the person).
   The script exists only on Vercel, so it is asked for only over https; the local copy counts nothing.
   Besides the page view, three events, each with one name in Greek:
     Place        {place}    a place's page (a town, river, mountain, island, sea, state), from anywhere
     Battle page  {battle}   the page of an event that has a battle card
     Battle story {battle}   the battle step by step (tours.js startTour)
   The same one counts once per visit (page load): going back and forth between two pages is not interest in them. */
'use strict';

const VISITS = {seen: new Set()};
if (location.protocol === 'https:'){
  window.va = window.va || function(){ (window.vaq = window.vaq || []).push(arguments); };
  const s = document.createElement('script'); s.defer = true; s.src = '/_vercel/insights/script.js'; document.head.appendChild(s);
}
function visitCount(name, key, value){
  if (!value || typeof window.va !== 'function') return;
  const k = name + '|' + value; if (VISITS.seen.has(k)) return;
  VISITS.seen.add(k);
  window.va('event', {name, data: {[key]: String(value).slice(0, 120)}});
}
// a battle by its story's short name («Μπιζάνι»), so its page and its story share one name; without a story, its title
const visitStory = t => String(t.title_el || t.id).split(':')[0].trim();
function visitBattle(key){
  const t = typeof BS !== 'undefined' && BS.list.find(q => q.card_id === key);
  return t ? visitStory(t) : evById[key] ? evTitle(evById[key]) : key;
}
// a page opened in the panel (panel.js showInfo): 'p<place>', 'l<label>', 'e<event>'; the other pages are not counted
function visitPage(key){
  try {
    const t = String(key || '')[0], id = String(key || '').slice(1);
    if (t === 'p' && DOSS[id]) visitCount('Place', 'place', placeTitle(DOSS[id]));
    else if (t === 'l' && byId[id]){
      const o = byId[id];
      if (o.pk && DOSS[o.pk]) visitCount('Place', 'place', placeTitle(DOSS[o.pk]));
      else if ('CPRMSI'.includes(o.c)) visitCount('Place', 'place', labelText(o));      // not the dates, notes and borders
    } else if (t === 'e' && typeof battleCardKey === 'function' && battleCardKey(id)) visitCount('Battle page', 'battle', visitBattle(battleCardKey(id)));
  } catch (err){ console.error(err); }      // counting never stands in the way of the page
}
function visitTour(t){ if (t && t.kind === 'battle') visitCount('Battle story', 'battle', visitStory(t)); }
