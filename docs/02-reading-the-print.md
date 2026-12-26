# 2. Reading the print

**Problem.** Lettering, rivers, borders, hatching and the armies' routes are all dark ink on tinted paper. Names run at any angle, are spread over half a country, and are crossed by lines. There is no training data for
a Greek school map like this one.

**Result.** The full sheet gave 803 names and dates. This atlas uses the main map: 495 of them, plus 135 added for ground
the print does not cover. The vector layers, with that added ground, hold 136 coastlines, 95 land areas, 14 borders, 974
rivers and streams, 316 towns and 96 pieces of army route.

Code: [`pipeline/03_find_text.py`](../pipeline/03_find_text.py) to
[`pipeline/15_dashed_lines.py`](../pipeline/15_dashed_lines.py).

## Text: a classifier that labels its own data

1. **Ink components.** A pixel is ink when it is 22 L\* darker than its surroundings and nearly without colour. That gives
   19,366 connected shapes.
2. **Labels from a weak reader.** An off-the-shelf OCR engine reads the map in tiles, at 2x and in three rotations. It is a
   poor reader here and a good *locator*: a component inside one of its confident words is a letter. Long, thin or huge
   components far from any word are not. A random sample of everything else counts as "not a letter" at a quarter of the
   weight, because some of it is.
3. **A random forest** of 300 trees on 11 features: width, height, area, fill, aspect, mean and maximum stroke width from
   the distance transform, darkness, chroma. It finds the letters the OCR never saw.
4. **Regions.** Accepted glyphs that meet after a 19 px dilation form a region: 1,043 of them. The OCR had read 808.

Each region also gets a **ghost score**. If two photographs were merged out of register the strokes repeat at a fixed offset,
and the autocorrelation of the patch shows a second peak. That caught the shaken frames of chapter 1.

The OCR's text was not used. It read "most of the letters" of many names, which for a place name is worth nothing. The
names were transcribed and checked against the print, and the machine's part was knowing where they are.

### Boxes that fit

A name's box has to hold its letters and not the river that runs through them. `05_labels.py` works on ink profiles: it
splits a region with two names at the widest empty gap, sideways or downwards, whichever separates better, and snaps a
drawn box to the glyphs that lie wholly inside it. `06_check_boxes.py` then reads every box again *knowing the answer*, and
lists those where the recognised part of the name reaches beyond the box.

## Colour decides the rest

The tracing steps work in CIELAB, where the shadow of a fold moves L\* and leaves a\* and b\* nearly alone.

**Water** is a\* < -5, b\* < -1. Letters printed over the sea leave holes in the mask; a hole is filled only when it
contains hardly any land-coloured paper, so islands stay and letters go. The rule misses a letter that touches the shore,
because its hole is then part of the land: at seven places the coast followed the outline of a printed letter. Those were
found by listing all land without a country's colour, and corrected in the files. Lakes get their printed names by solving the
assignment problem (Hungarian algorithm) on the distances, because the nearest name is often the neighbour's.

**Countries** are nine prototype tints. After an 11 px median that removes the lettering, each pixel takes the nearest
prototype in the a\*-b\* plane, and a 31 px vote decides over names and hatching. Two rules clean up: an enclave under a
minimum size that does not touch the sea joins its neighbour, and a colour far outside the region where that country can
be (a yellowed patch of paper in Serbia is not Romania) is overruled.

**Army routes** are navy blue (Greek), teal (Serbian) and red (Bulgarian). The navy ink changes tone where it crosses the
orange of Greece, so its colour box depends on the paper around it.

## Lines: thin, walk, join

`tracer.py` turns a mask of strokes into polylines.

1. Thin to one pixel and walk the skeleton: edges between junctions.
2. Prune spurs, then at each junction pair the edges by how straight they continue. A river stays one line past its
   tributaries, and a route stays one line where another crosses it.
3. Join ends across gaps. Short gaps need only agree in direction. Long ones, up to 260 px, are joined only when most of the
   gap lies under a printed name, which is where lines really are interrupted.

Rivers are two or three pixels of dark brown on tan, hardly darker than the paper's grain. The threshold is therefore local
(20 levels under a 21 px median), anything as thick as a letter is removed first, the graticule is found by a Hough transform
and erased, and a line that hardly bends is dropped: rivers meander, borders and roads on this print do not.

The Ottoman, Montenegrin and Romanian routes are rows of dashes and dots. There the unit is the dash: blobs of one size and
shape, selected by their smallest rotated rectangle, grown until they touch and then traced like any other line. Where the
row is too ragged for that, the route is the longest path of the dashes' minimum spanning tree.

## Towns

A town's dot is searched within 110 px of its name, with every other name blanked out: a round blob, or a ring *with a
dot inside*, since otherwise the letter "o" passes for a capital city. The nearest wins, and sometimes the nearest is on the
wrong side of the word. [`pipeline/check_towns.py`](../pipeline/check_towns.py) finds those by asking geography: it fits an
affine map to each town's 14 nearest neighbours and lists the dots that sit far from where their town should be.

## Checked, not trusted

Every layer was compared with the print and corrected. The files in `vectors/` are the corrected ones; the scripts give the
raw layers. Where the print itself is
wrong, the event's page gives both dates: beside Imbros it has 18-11-12, while the naval records say 18 October, most likely
a slip for the month.
