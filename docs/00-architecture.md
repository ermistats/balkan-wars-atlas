# 0. Architecture

The app is one page, 23 classic scripts in a fixed order, and static files. There is no bundler, no package manifest and no
server code; `serve.py` is a local file server with gzip. This chapter describes what runs in the browser. How
the data came to be is in chapters 1 to 3.

## Coordinates and state

Everything is placed in *map pixels*, the pixel grid of the merged print (x right, y down). The view is three numbers, a scale
`S` and an offset `TX, TY`:

```math
x_{screen} = S\,x_{map} + T_x \qquad y_{screen} = S\,y_{map} + T_y
```

They are plain globals in [`ui/js/map.js`](../ui/js/map.js). A module that moves the map writes them and calls `render()`,
which asks for one `draw()` in the next animation frame however often it is called.

The rest of the state sits in one object per concern, each owned by the file that fills it: `STG` (stages), `TOUR` (the running
story), `BS` (the open battle), `T3` (the 3D view), `BKC` (the canvas of map squares), `KB` (the link index).

## Paint order

```
#view
  #bkcv        canvas     the baked squares, one view in size                     map.js bkDraw
  #world       div        moved with transform: translate() scale()
    #wbg       div        paper
    #ovf       svg        filled shapes, cut into cells; only where no squares are used   chunks.js
    #ov        svg        #g-base lines, #g-stage fronts, #g-army routes,
                          #g-nhit click shapes of baked names, #g-sym symbols     carto.js, stages.js
    #ovt       svg        #g-text live lettering, #g-hl selection                 carto.js
    #ext       svg        the ground around the main map                          extmap.js
  panel, dock, tools, cards                                                       shell.js, play.js, tools.js
```

`#ovt` is a separate SVG so that lettering can have its own compositor layer. With `#ov` it would be painted again whenever a
line changes.

## One frame

```mermaid
sequenceDiagram
  participant I as Input
  participant R as render()
  participant D as draw()
  participant B as bkDraw()
  participant S as settle()
  I->>R: wheel, drag, flight
  R->>D: next animation frame
  D->>D: clamp the view, set the transform of #world
  D->>D: drawn window left? move it, at most every 120 ms
  D->>B: paint the squares of the view
  D-->>S: 110 ms after the last change of scale
  S->>S: line widths, level of detail, names, click shapes
  D-->>D: 260 ms after the last move: drop the compositor layer
```

What happens in a frame is bounded by the size of the view, never by the size of the map. Whatever restyles or lays out many
nodes waits for `settle()`, and is skipped there when the scale changed by less than 10% and the view is still inside the
area that was laid out.

**The drawn window.** The SVGs are not as large as the map. They cover the view plus a margin, and move with it when the view
reaches their edge. Without that a closer zoom needs a surface of the map's size times the scale, and browsers drop parts of
such surfaces.

## Start

`main.js` loads the data in parallel, builds the index from labels to places and events, draws, and only then loads what the
first picture does not need. Each step leaves a `performance.mark`:

| Mark | Done | Full speed | CPU slowed 4x |
|---|---|---|---|
| `bw:data` | names, places, events | 0.4 s | 0.8 s |
| `bw:ui` | panel and lists | 0.4 s | 1.3 s |
| `bw:vectors` | the map can be drawn | 1.0 s | 2.6 s |
| `bw:lettering` | names laid out | 1.3 s | 4.8 s |
| `bw:ready` | stories, battles, address handled | 1.5 s | 5.5 s |

Measured from a local server, so without network time. The first view needs 134 requests and 3.6 MB:

| | Files | Compressed | Raw |
|---|---|---|---|
| JSON, GeoJSON | 41 | 2.3 MB | 10.0 MB |
| map squares | 50 | 0.9 MB | |
| scripts | 23 | 0.2 MB | 0.5 MB |
| styles and font | 16 | 0.1 MB | 0.3 MB |

`getJ` returns a default when a file is missing, so a feature without its data does not appear; only `labels.json` is required.

Two jobs wait for idle time: the index of which page mentions which (chapter 7), and cutting the big shapes for the levels of
detail that are not in use yet.

## Addresses

`route()` maps the hash to a page, so every page can be linked:

| Hash | Opens |
|---|---|
| `#id=<label id>` | a name on the map |
| `#place=<key>`, `#ev=<id>`, `#person=<key>` | a place, an event, a person |
| `#stage=<id>` | who held what at one of the twelve dates |
| `#tour=<id>&step=<n>` | a story or battle at a step |

## Modules

| File | Lines | Responsibility |
|---|---|---|
| `map.js` | 692 | view, drawn window, squares, selection, input |
| `carto.js` | 670 | vector layers, lettering, routes, legend |
| `chunks.js` | 155 | cutting shapes into cells, switching off cells out of view |
| `extmap.js` | 108 | the ground around the main map |
| `stages.js` | 645 | the twelve stages, fronts, the event list |
| `play.js` | 677 | timeline dock and day-by-day playback |
| `war.js` | 90 | first war, second war or both |
| `panel.js`, `places.js`, `shell.js`, `tools.js` | 1,241 | pages, lists, frame, map tools |
| `links.js` | 242 | names in texts become links |
| `battles.js` | 277 | battle pages: strengths, losses, phases |
| `tours.js` | 463 | the story player: card, steps, camera |
| `battlestory.js`, `bsunit.js` | 637 | drawing a battle's step, a unit's card |
| `terrain3d.js`, `works3d.js` | 1,335 | the battlefield and its forts in WebGL 2 |
| `touch.js`, `perfhud.js`, `visits.js` | 175 | touch mode, measuring in use, visit counts (Vercel only) |
| `util.js`, `main.js` | 262 | helpers, start |

Dependencies run in the order of the `<script>` tags. An optional module is called through a check for its function
(`typeof initTours === 'function'`), so it can be left out of the page without touching the others.
