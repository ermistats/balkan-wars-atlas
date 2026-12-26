# 4. Rendering: five attempts at a smooth map

**Problem.** The map is vector data: about 13,400 shapes, 1,460 pieces of lettering and 627,000 path points in the last live
version. A browser draws that beautifully once. Moving it at 60 frames per second, on a weak laptop or a Retina screen, is
another matter.

**Result.** The map that never changes is drawn ahead of time into 24,794 image squares. At run time a single canvas shows
them, and only what depends on the date, the war or the reader is live SVG on top. A pan costs about 17 ms per frame with the
CPU slowed four times, and no frame shows a hole.

Code: [`ui/js/map.js`](../ui/js/map.js) (`bkDraw`), [`ui/js/carto.js`](../ui/js/carto.js),
[`ui/js/chunks.js`](../ui/js/chunks.js), [`tools/perfcheck.mjs`](../tools/perfcheck.mjs),
[`tools/blankcheck.mjs`](../tools/blankcheck.mjs).

## The road there

| Version | Idea | Why it was not enough |
|---|---|---|
| 1 | one SVG, moved with a CSS transform | every frame repainted about 4,000 nodes |
| 2 | promote the map to its own compositor layer | the layer is the size of the whole map times the zoom; the browser drops parts of it when memory runs out, and the map has holes |
| 3 | promote only while moving; cut big shapes into a grid | no holes at rest, still heavy on weak machines |
| 4 | bake the static map into squares, shown as `<img>` in the moving layer | up to 30% of the view blank in the middle of a fast drag, as the browser did not raster the layer in time |
| 5 | paint the squares on one canvas the size of the view, each frame | in use |

### Version 3: why one big shape is slow

A browser rasters a layer in small tiles. For each tile it walks every shape that touches it, *whole*. The sea was one
polygon with tens of thousands of points, and the coloured bands along the borders were clipped by polygons as large as a
country, so each tile walked all of it.

`chunks.js` cuts the shapes into 1024 px cells with Sutherland-Hodgman clipping, halving the cell range each time, so a point
is handled about eight times for the whole map instead of once per cell. Two details keep the cuts invisible: pieces overlap
by 0.6 px, and they are drawn opaque inside a group that carries the opacity, so an overlap is not darker than its
neighbourhood. Cells outside the drawn window are switched off, because each clipped cell costs a mask layer
([chapter 5](05-baking.md)). The baking, and any view the squares do not cover, still use this drawing.

### Version 5: one canvas

The browser's compositor decides on its own when to raster a layer. A canvas is painted when the code says so.

```
every frame that moves:
  level  = round(log2(1 / scale))            squares are shown between 0.71x and 1.41x their own size
  request squares of that level for the view + 1/4 view around it, nearest the centre first
  for each level from the coarsest to this one:
      paint the squares that are decoded and in view
```

- **Coarse to fine.** The coarsest level covers the world in a handful of squares, is fetched whole and is always there. So a
  frame can be soft, never empty.
- **No seams.** Square edges are rounded to device pixels before the size is computed, so neighbours share an edge exactly.
- **Requests that no longer matter are aborted.** A fast flight over the map does not leave a queue behind it.
- **Decoding off the main thread** with `createImageBitmap`, and a least-recently-used cache of 220 squares.
- **A failed request is retried** after a wait that doubles from 0.6 to 20 s; only a 404 is final. One dropped request used to
  leave a soft patch until the page was reloaded.

## What stays live

Army routes, fronts, battle symbols, playback, selection, and names that depend on the date or the war. Three problems come
with mixing pictures and live drawing:

**Clicks.** A name in a picture cannot be clicked. For the level on screen the app knows which names are baked (`placed` in
each `meta.json`), and gives each an invisible shape of its drawn size: a box, or a strip along the curve for a river's name.

**Truthfulness.** If a reader switches a layer off, the squares are wrong. `bakeKey()` describes the state the squares were
drawn in; when the current state differs, the map is drawn live until it matches again.

**Constant sizes.** Lines and symbols keep their size on screen while the map scales. SVG's `non-scaling-stroke` ignores CSS
transforms, so every width is `calc(N * var(--k))` with `--k = 1/scale`. Setting it restyles thousands of nodes, so it is set
when the view rests, except on the few hundred nodes of an open battle, where it is set every frame.

## Level of detail

Heavy layers have two lighter copies, simplified with tolerances of 1.4 and 4 map pixels, about half a screen pixel where
they are used. Simplifying each country alone opens slits along shared borders. [`tools/build_lod.py`](../tools/build_lod.py)
keeps the topology: a vertex where the *set of shapes using it* changes is a node and never moves, and each run between
nodes is simplified once, in one canonical direction, for both neighbours.

## Lettering

The names compete for space. They are placed greedily by importance on a grid of screen boxes, and re-placed after each zoom,
only near the view. Spread names (a region's name across its territory) do not push towns off the map: one long word would
cost dozens of them. Glyph layout costs about 0.2 ms a name, so names are updated over several frames, centre first.

## Measuring

- `node tools/perfcheck.mjs` drives Chrome through pans, zooms and jumps with `--dpr 2 --cpu 4` as a stand-in for a Retina
  laptop, and records frame times.
- **Blank detection.** The view's background is painted magenta, a colour the map never uses. Any magenta in a screenshot is a
  hole. That turned "sometimes parts disappear" into a number: up to 60-90% of the view after a jump in version 2, 0% now.
- `node tools/blankcheck.mjs` takes its screenshots *in the middle of the motion*, which is where version 4 failed.
- `?perf` in the address records real use on a real machine: frame times, long frames with their share of script and style
  time, and the time spent in the map's own functions.

## Loading

All data together is 8 MB of JSON and GeoJSON, 1.7 MB compressed; the squares and terrain grids are fetched as they are
needed. The page draws the map as soon as the squares' index and the vectors are there; the cross-reference index over all texts is built in idle time.
