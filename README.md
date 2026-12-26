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

Open <http://localhost:8771>. Python 3 is all it needs. A current Chrome, Edge, Firefox or Safari will do.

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

| Chapter | The problem in it |
|---|---|
| [1. From photographs to one flat map](docs/01-photos-to-map.md) | ten photographs of a sheet that is not flat, without blurring a two-pixel stroke |
| [2. Reading the print](docs/02-reading-the-print.md) | telling letters from rivers, with a classifier that makes its own training data |
| [3. Projection](docs/03-projection.md) | putting real coordinates on a map whose towns were moved to fit their names |
| [4. Rendering](docs/04-rendering.md) | 627,000 path points at 60 frames per second, on the fifth attempt |
| [5. Baking](docs/05-baking.md) | finding the bad ones among 24,794 pictures nobody will look at |
| [6. Battlefields in 3D](docs/06-battlefields-in-3d.md) | WebGL 2 terrain with forts that sit on the slope |
| [7. Data model](docs/07-data-model.md) | dates in two calendars, and sources that disagree |
| [8. A battle, step by step](docs/08-battle-stories.md) | 37 labelled units in one view, and ground nobody drew |
| [9. Decisions](docs/09-decisions.md) | what was chosen, against what, and why |

## Three details worth a look

**The levels vote.** The map's squares are screenshots, and some come out wrong. Every place is drawn at up to seven zoom
levels, each from its own screenshot, so the median of the levels tells which square is lying. No reference
picture needed. [`tools/bake_check.py`](tools/bake_check.py)

**The hole detector.** "Sometimes parts of the map disappear" is hard to debug. Paint the background magenta, take a
screenshot in the middle of a drag, count magenta pixels. [`tools/blankcheck.mjs`](tools/blankcheck.mjs)

**Territory as paint.** A new front line is a brush stroke over the previous map, clipped to the coast and taken only from the
state that held it. Overlaps and gaps cannot happen, and the difference of two maps is the list of what changed hands.
[`pipeline/stages/engine.py`](pipeline/stages/engine.py)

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
