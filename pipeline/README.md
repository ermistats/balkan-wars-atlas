# The pipeline: from photographs to vector layers

These scripts turned photographs of a printed Greek wall map into the layers in [`vectors/`](../vectors) and
[`stages/`](../stages). [docs/01-photos-to-map.md](../docs/01-photos-to-map.md),
[docs/02-reading-the-print.md](../docs/02-reading-the-print.md) and [docs/03-projection.md](../docs/03-projection.md)
explain the methods and what did not work.

## What can be run from this repository

The photographs and the intermediate files are not in the repository, so most steps are here as the record of the method,
to be read or pointed at another map. These run on the repository's own data:

| Command | Needs | Does |
|---|---|---|
| `python pipeline/projection.py` | numpy | fits the Lambert conic and prints its errors |
| `python pipeline/check_towns.py` | numpy | lists the towns whose dot is far from where the town is |
| `python pipeline/stages/build.py out/` | numpy, scipy, shapely | builds the stages of the war map |
| `python tools/build_lod.py --check` | nothing | rebuilds the simplified layers and compares them |

`pipeline/16_wider_world.py` needs shapely and four Natural Earth files; its header says which.

## The steps

Coordinates are pixels of the merged map, 12400 x 9447, in every file from step 1 to the browser. There is no other
coordinate system in the app.

| Step | In | Out | Method |
|---|---|---|---|
| `01_align.py` | 12 photographs | a homography each | SIFT, ratio test, USAC_MAGSAC against the shot of the whole map |
| `02_fuse.py` | photographs, homographies | `merged.png` | mesh flow, phase correlation, winner takes all by sharpness |
| *OCR* | `merged.png` in tiles at 2x, three rotations | words with boxes | Windows.Media.Ocr, Greek |
| `03_find_text.py` | `merged.png`, OCR words | text regions | ink components, a random forest that labels its own training set |
| `04_group_text.py` | text regions | candidate names | union-find on height, overlap and gap |
| *Transcription* | candidate names | one checked line per name | read against the print |
| `05_labels.py` | candidates, transcription | `labels.json` | ink profiles split and shrink the boxes |
| `06_check_boxes.py` | `labels.json` | boxes that miss part of their name | a second OCR pass matched to the known text |
| `07_prepare.py` | `merged.png` | arrays in BGR and CIELAB | |
| `08_water.py`, `09_coast.py` | Lab | seas, lakes, coastline | colour mask, hole filling, Hungarian assignment of lake names |
| `10_georeference.py` | Lab | printed graticule, pixel to lon/lat | Hough transform, line and quadratic fits, least squares |
| `11_army_colours.py` | Lab | masks of the three coloured routes | colour boxes that depend on the paper under the ink |
| `12_rivers.py` | Lab, masks | rivers | local threshold, thinning, chains through junctions |
| `13_countries.py` | Lab, sea mask | states of 1912, borders | nearest prototype tint, box vote, enclave cleaning |
| `14_towns.py` | Lab, names | town dots | round blobs near each name |
| `15_dashed_lines.py` | Lab, names | dashed and dotted routes | rows of like blobs, thinning, spanning trees |
| `16_wider_world.py` | Natural Earth, the layers above | the map beyond the sheet, the curved graticule | `projection.py` |

`common.py` holds the shared paths and masks, `tracer.py` the skeleton tracing that steps 11, 12 and 15 use.

## What is not here

- **The corrections.** Every layer was checked against the print and corrected where it was wrong. `labels.json` and the
  files in `vectors/` hold the result, so running steps 5 to 15 again would give the raw layers, not those files.
- **The join of the army routes** to the towns they pass and the dates beside them, which was settled case by case.
- **Two one-off fills:** the ground under the print's legend and the strip below its frame, drawn from real geography and
  blended into the traced coast with signed distance fields over 140 px.
- **The photographs and the merged print.** The print is not mine to publish. See [CREDITS.md](../CREDITS.md).

## Setting it up for another map

```
pip install -r pipeline/requirements.txt
set ATLAS_PHOTOS=D:\photos
set ATLAS_WORK=D:\work
python pipeline/01_align.py
```

The constants at the top of each step (frame corners, tint prototypes, ink thresholds) were measured on this print and
have to be measured again on another one.
