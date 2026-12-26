# 1. From photographs to one flat map

The source is a printed school wall map hanging from a roller. It curls at the bottom and waves in the middle, and all there is
of it are 25 drone photographs: some of the whole sheet, some of parts, several upside down, many with a shadow across them.
The dates beside the towns cannot be read in the shot that shows everything.

This step merges ten of the photographs into one image of 12400 x 9447 pixels in which every date is sharp. Its pixel grid is
the coordinate system of everything after it, up to the browser.

Code: [`pipeline/01_align.py`](../pipeline/01_align.py), [`pipeline/02_fuse.py`](../pipeline/02_fuse.py).

## Choosing the frames

25 photographs, 12 aligned, 10 merged. Two frames were out of focus and eleven were dim. Two more, 0740 and 0741, had
looked the sharpest in a first scoring by gradient energy; the camera had shaken, and a doubled edge has *more* gradient
energy than a single one. They were found only after merging, by the doubled lettering, and left out.

## Step 1: a homography per photograph

The reference is the frame with the whole map in it. Its four printed corners are mapped to a rectangle of the frame's true
proportions (1.4505 : 1), which removes the perspective. Every other photograph is matched to that reference:

1. SIFT, up to 40,000 features, at a quarter of full resolution;
2. FLANN matching with Lowe's ratio test at 0.75;
3. a homography with `USAC_MAGSAC`, which marginalises over the inlier threshold, so one setting serves close-ups and
   wide shots alike.

## Step 2: what a homography cannot fix

A homography is exact for a flat sheet and a perfect lens. This sheet is not flat. After step 1 neighbouring photographs
still disagree by a few pixels in the middle and by more than 100 near the roller. So each photograph gets a dense
displacement field:

```
matches (SIFT, half size) -> 5 rounds of outlier removal against the local mean (40, 15, 6, 3, 1.5 px)
                          -> Gaussian splatting at two scales: fine where matches are dense, coarse where they are not
                          -> 3 rounds of phase correlation on 96 px windows for what remains
```

Dense optical flow (DIS) was tried first. On blank paper, where nothing constrains it, it invented motion and smeared black
streaks from beyond the photograph's edge into the sheet. Sparse matches with an explicit "no evidence, no movement" rule
do not.

## Step 3: one winner per spot, no averaging

The obvious merge is a weighted average. It fails here: two photographs that agree to within one pixel still blur a letter
whose stroke is two pixels wide. So each spot takes its pixels from a single photograph, the one with the best weight:

```math
w = \Big(\frac{E}{10}+\varepsilon\Big)^{6}\,(s+\varepsilon)\;e\;(q+\varepsilon),\qquad \varepsilon = 10^{-3}
```

```math
E = G_6 * \big((G_{0.8}-G_{2.5}) * I\big)^2,\quad
s = \Big[\frac{L/\tilde L-0.75}{0.15}\Big]_0^1,\quad
e = \Big[\frac{d}{50}-0.3\Big]_0^1,\quad
q = \Big(\Big[\frac{\min(\rho_{1/4},\rho_{1/2})-0.6}{0.3}\Big]_0^1\Big)^3
```

$`G_\sigma`$ is a Gaussian, $`I`$ the photograph, $`L`$ its brightness relative to the reference and $`\tilde L`$ the median of that,
$`d`$ the distance to the photograph's edge, $`\rho`$ the local correlation with the reference at two sizes, and $`[\cdot]_0^1`$ a
clamp to 0..1. In words:

- **Sharpness** is band-pass energy (difference of Gaussians, 0.8 and 2.5 px). The sixth power turns a small lead into a
  clear win.
- **Shadow** falls to zero where a patch is over 25% darker than the photograph's own usual level.
- **Local correlation** (normalised, on 1/4 and 1/2 size) is the guard against sharp but wrong: a doubled or displaced
  patch has plenty of energy and correlates badly.

The winner is $`\arg\max_k\,(G_3 * w_k)`$. The label map is feathered by about 10 px, and each photograph first gets a low-frequency gain map that brings its light to
the reference's.

The whole merge runs twice. The second pass uses the first result as its reference, which is sharper than any single frame
and so gives more matches and better phase correlation.

## What went wrong on the way

| Symptom | Cause | Fix |
|---|---|---|
| Black streaks across the paper | optical flow without texture | SIFT mesh flow and a real validity mask |
| Holes in blank paper | sharpness^6 underflowed to 0 in 32-bit floats | rescaled, plus a floor |
| Double letters at the bottom edge | matches displaced more than 60 px were thrown out as errors, but the curl there is larger | limit raised to 250 px |
| Double letters in the east half | camera shake in the two "sharpest" frames | both left out, correlation term added |

## What the print hides

Four dates have a digit covered by a printed line in every photograph. They are stored with a question mark, not guessed.
