# Balkan Wars Atlas, 1912–1913

An interactive atlas of the two Balkan Wars: a drawn map with 630 names, a day-by-day timeline, and 34 battles that play out
step by step, on the flat map or on their real terrain in 3D.

![The attack on Bizani, February 1913, on its terrain](docs/img/battle-3d.webp)

No framework, no map library, no 3D library, no build step. The app is HTML, CSS and about 7,700 lines of JavaScript that a
static file server can host.

| | |
|---|---|
| ![The whole map](docs/img/home.jpg) | ![A battle, step by step](docs/img/battle.jpg) |
| The map: every name opens a page | A battle: units, moves, lines and the ground each side holds |

## Run it

```
git clone https://github.com/ermistats/balkan-wars-atlas.git
cd balkan-wars-atlas
python serve.py
```

Open <http://localhost:8771>. Python 3 is all it needs. Tested in Chrome; the 3D view needs WebGL 2.

Address options: `?touch=1` large controls for a touch screen, `?perf` frame times on screen.

## What is in it

| | |
|---|---|
| Places, each with its history before, during and after the wars | 541 |
| Events, with dates in both calendars | 186 |
| Commanders and politicians | 108 |
| Battles with strengths, losses and phases | 43 |
| Battles step by step | 34, in 303 steps |
| Units with their own card | 855 |
| Described moves | 1,381 |
| Forts, trenches and walls | 351 |
| Territorial stages | 12 |
| Different sources linked | about 2,000 |

## How it was made

```mermaid
flowchart LR
  A[25 photographs<br>of a wall map] --> B[Align<br>SIFT, MAGSAC]
  B --> C[Fuse<br>winner takes all]
  C --> D[Merged map<br>12400 x 9447]
  D --> E[Read the names<br>OCR, random forest]
  D --> F[Trace the lines<br>CIELAB, skeletons]
  E --> G[(vectors/)]
  F --> G
  H[(Natural Earth)] --> I[Lambert conic<br>fitted to the print]
  I --> G
  G --> J[Bake<br>24,794 squares]
  K[(history/)] --> L[Browser]
  J --> L
  M[(Elevation)] --> N[34 terrain grids]
  I -.-> N
  N --> L
```

| Chapter | Contents |
|---|---|
| [0. Architecture](docs/00-architecture.md) | state, paint order, one frame, start-up, addresses, modules |
| [1. From photographs to one flat map](docs/01-photos-to-map.md) | homographies, mesh flow for a sheet that is not flat, winner-takes-all fusion |
| [2. Reading the print](docs/02-reading-the-print.md) | separating letters from lines with a self-labelled random forest; tracing in CIELAB |
| [3. Projection](docs/03-projection.md) | Lambert conic fit, local correction, a similarity per battlefield, the numerical inverse |
| [4. Rendering](docs/04-rendering.md) | five versions of the drawing code, canvas squares, level of detail, frame times |
| [5. Baking](docs/05-baking.md) | 24,794 squares from headless Chrome, and a vote between zoom levels that finds the bad ones |
| [6. Battlefields in 3D](docs/06-battlefields-in-3d.md) | elevation grids, WebGL 2 terrain, forts placed in the vertex shader |
| [7. Data model](docs/07-data-model.md) | files, dates in two calendars, sources that disagree, territorial stages |
| [8. A battle, step by step](docs/08-battle-stories.md) | source and built files, symbol layout, shading the ground each side holds |
| [9. Decisions](docs/09-decisions.md) | alternatives that were rejected, and known limits |

## Some numbers

| | |
|---|---|
| Merged print | 12400 x 9447 px from 10 of 25 photographs |
| Projection error at 321 control points | median 56 px, about 7 km; mostly the print's own distortion |
| First view | 134 requests, 3.6 MB; ready in 1.5 s from a local server |
| Dragging the map, CPU slowed 4x, 2x screen | 17 ms per frame (median), 0% of the view unpainted |
| Terrain | 34 grids, 70,250 to 348,000 points each |
| JavaScript | 7,669 lines in 23 files, no dependencies |

Chapters 4 and 5 say how these are measured. Known limits are listed in [chapter 9](docs/09-decisions.md).

## Repository

```
index.html  serve.py       the app and its local server
ui/js  ui/css              the app's code, one file per part; each starts with what it does
labels.json                the names on the map
vectors/                   coast, rivers, states, routes; lod/ holds lighter copies
history/                   places, events, people, battles; terrain/ holds the elevation grids
stages/                    who held what, at twelve dates
tiles_dig*/                the baked map squares (about 145 MB)
tools/                     bake, check, build the battles and the terrain, measure
pipeline/                  from the photographs to vectors/ and stages/
docs/                      the chapters above
```

## After a change

| Changed | Run |
|---|---|
| `history/battle_stories/src/`, `works/` | `python tools/battle_build.py` |
| a battle's places or extent | also `python tools/terrain_build.py --only <id>` |
| `vectors/` | `python tools/build_lod.py`, then `node tools/bake_all.mjs` |
| `labels.json`, lettering | `node tools/bake_all.mjs --sets named` |
| rendering code | `node tools/perfcheck.mjs`, `node tools/blankcheck.mjs` |

The Python tools need NumPy and Pillow. The Node tools need Node 22 or later and Chrome, and no packages.

## Licence

© 2026 Ermis Tatsis. All rights reserved. The code is public to read, not to reuse; see [LICENSE](LICENSE). Museums, schools
and publishers can ask for a licence by opening an issue. Material by others is listed in [CREDITS.md](CREDITS.md).
