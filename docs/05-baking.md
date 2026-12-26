# 5. Baking the map, and catching bad squares

The map squares are screenshots of the app itself, taken by headless Chrome. The pictures therefore look exactly like the live
map. The price is 24,794 files that depend on when Chrome got round to painting, too many to look through.

`node tools/bake_all.mjs` redraws them all, finds the bad ones and takes those again.

| Set | Shows | Levels | Region |
|---|---|---|---|
| `tiles_dig` | names, country colours | 5 to 1 (scale 1/32 to 1/2) | Italy to the Caucasus |
| `tiles_dig_deep` | the same | 0 and -1 (scale 1 and 2) | the main map |
| `tiles_dig_plain`, `tiles_dig_plain_deep` | no names, untinted land | the same | the same |

The plain set lies under the periods and the battles, where the app paints each side's ground itself.

A square is 256 CSS pixels at twice the pixel density, so 512 x 512, in WebP.

## Shooting

[`tools/bake.mjs`](../tools/bake.mjs) opens the app, hides the interface and everything live, lays the names out for one zoom
level over the *whole* region, and photographs it in blocks of 3 x 3 squares. Names are laid out once per level, not per
shot, so a name across two shots agrees with itself.

Three properties of headless Chrome decided how the shots are taken:

- At 2x it paints its layers only inside a window of about 768 CSS pixels. Larger shots have dark blocks, perhaps for the reason below. Hence 3 x 3.
- "The page is idle" does not mean "the page is painted". Each shot is repeated until two in a row are identical.
- Two identical shots can both be wrong. Hundreds of squares came out without their sea or their country's colour, always in
  clean rectangles, however long the wait and however often the page was made to repaint.

The rectangles were raster tiles. The compositor draws only as many as its graphics memory budget allows, and leaves the rest
out without an error. Asking DevTools for the layer tree showed why the budget was short: 559 layers for one picture. Each of
the 250 clipped cells of the coast ripples and colour bands ([chapter 4](04-rendering.md)) had got a mask layer as large as the
view, also the cells far outside it.

So the app now switches off every cell that does not reach into the drawn window (`chunksCull` in
[`ui/js/chunks.js`](../ui/js/chunks.js)). That leaves 5 to 190 layers, depending on the level, and halves the time of a shot. The
live map gains from it too.

With that and a larger budget (`--force-gpu-mem-available-mb`) the tests came out whole at the first attempt, and the code that
forced repaints was removed. It had never had an effect.

[`tools/bake_slice.py`](../tools/bake_slice.py) cuts the blocks into squares.

## Finding the bad ones

Every place on the map is drawn at up to seven zoom levels, each from its own screenshot. So the levels can vote.
[`tools/bake_check.py`](../tools/bake_check.py):

1. cuts every square into cells of 64 map pixels, on one grid for all levels, and takes each cell's median colour, which
   names and thin lines hardly move;
2. takes, for each cell, the median over the levels that show it;
3. marks a cell of a square when some colour channel is more than 13 (of 255) from that;
4. reports a square when too many of its cells are marked.

With $`v_L(c)`$ the median colour of cell $`c`$ at level $`L`$, and $`c`$ running over the cells of a square $`Q`$:

```math
m(c)=\operatorname{median}_L v_L(c),\qquad
\text{suspect}(Q)\iff\frac{\#\{c\in Q:\ \lVert v_L(c)-m(c)\rVert_\infty>13\}}{\#Q}>\tau_L
```

| Level | -1 | 0 | 1 | 2, 3 | 4, 5 |
|---|---|---|---|---|---|
| $`\tau_L`$ | 75% | 30% | 15% | 10% | 35% |

The limit depends on the level because at scale 1/32 a letter fills a cell, and at scale 2 a cell can lie inside one letter. In
the current squares six are still reported, and all six are drawn correctly: a large letter or a corner of coast.

An earlier version compared each square with the next coarser level only. That misses the case where the *coarse* level is
the bad one, and that happens: the vote found 23 squares without their land colour in a bake that had passed before.

[`tools/bake_patch.py`](../tools/bake_patch.py) puts a retake in place only if it agrees with the vote better than the square
it replaces. A bad retake can therefore never spoil a good square, and the loop can run unattended for up to three rounds.

## When to bake again

After any change to the static drawing or the names. One set takes about 21 minutes with five Chromes on a 20-core machine
with a 12 GB graphics card, the repair rounds included.

When only a small part of the drawing changed, `bake_all.mjs --area x0,y0,x1,y1` redraws the squares that touch that
rectangle, at every level, and puts them in place without asking the vote: there the old levels agree with each other and
are all out of date. The ordinary check runs afterwards.
