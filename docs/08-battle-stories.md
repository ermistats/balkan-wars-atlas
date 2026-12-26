# 8. A battle, step by step

34 battles and sieges, 303 steps, 855 units, 1,381 moves. Each step has a date in both calendars, the hour where it is known, a
text, the units of each side, their moves, the lines they held and the places that matter.

Code: [`tools/battle_build.py`](../tools/battle_build.py), [`ui/js/battlestory.js`](../ui/js/battlestory.js),
[`ui/js/bsunit.js`](../ui/js/bsunit.js).

## Source files and built file

The research is in `history/battle_stories/src/<id>.json`, with places in longitude and latitude:

```json
{"id": "manoliasa", "name_en": "Manoliasa", "kind": "village", "lon": 20.80, "lat": 39.55, "src": "OpenStreetMap"}
```

`battle_build.py` checks them and writes `history/battle_stories.json`, with places in map pixels, for the app. It

- fits the battlefield to the printed towns ([chapter 3](03-projection.md));
- works out each step's frame, so the camera shows the units, moves and places of that step and nothing else;
- gives a move its length and its ends by name (*from Manoliasa*), if a place of the story lies within 3 km;
- turns a fort's real size and compass bearing into map pixels and the map's own north at that spot;
- reports unknown places, units without a position, and works without a place or a usable route.

## Drawing a step

**Symbols** follow the military convention: the frame by arm (infantry, cavalry, artillery, fortress, ship), the size above it
(XX for a division, III for a regiment), the name below.

**Layout.** At the map's largest scale 10 km are about 280 pixels, and one battle has 37 units on screen at once. Each unit tries
145 positions in rings around its true place, nearest first, and takes the first that covers nothing, or else the one that
covers least. A dotted line leads back to the true place. Then the towns' names, then the villages', each trying eight
positions around its dot. Greedy, deterministic, under a frame.

**Movement.** A unit is one element for the whole battle, so it glides from its place in one step to that in the next. Arrows
draw themselves along their path and stop at the edge of the symbol they reach.

## Shading the ground each side holds

No source gives a polygon of the ground a division held. What is known is points: where units stood, where lines ran, where an
attack started. So the shading is a Voronoi diagram of those points, cut off at a distance:

1. Collect samples per side: its units, its lines every 4 px, the start of its attacks, the end of its withdrawals. Routed units
   and ships hold no ground.
2. On a grid of about 260 cells, each cell belongs to the side with the nearest sample.
3. It fades out with the distance (30% of the step's width, between 26 and 220 px), so the map does not claim to know who held
   an empty valley.
4. Sea and lakes are cut out with the exact coast.

For a cell at $`x`$, with $`s`$ the samples of side $`k`$ and $`w,h`$ the step's frame:

```math
k^*(x)=\arg\min_k\min_{s\in k}|x-s|,\qquad
\alpha(x)\propto\Big[\frac{R-d(x)}{0.45R}\Big]_0^1,\qquad R=\big[0.3\max(w,h)\big]_{26}^{220}
```

where $`d(x)`$ is the distance to that nearest sample. The search is exhaustive, cells times samples: 17 ms for the busiest step,
88 ms with the CPU slowed four times. The other steps' shading is computed in idle time.

## A unit's card

Name, commander, strength, parent formation, origin, what it does in this step and over the whole battle, with a dot per step to
jump to and a trail on the map. A field no source fills is left out. Where the strength is only the regular one, the card says
so: "about 1,000 men (the regular strength of a battalion)".

## Forts

`history/battle_stories/works/<id>.json` holds 351 works in 33 battles: plan, size, facing, material, guns, garrison, who built
them and when. A work can have a fate: built, damaged, captured, abandoned or destroyed at a step. A captured one flies the
other flag from that step on. Positions are exact where a monument register, Wikidata or OpenStreetMap has the site, and otherwise marked as
approximate on the card. No source gives the exact trace of the trenches, so they run through the hills and villages that are
named, and the card says that as well.
