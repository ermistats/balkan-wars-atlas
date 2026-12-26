"""03_find_text.py: tell the lettering from everything else that is dark.

Letters, rivers, borders, hatching and army lines are all dark ink on tinted paper. There is no training set, so the
script makes its own:
  1. ink components: darker than their surroundings by 22 L* and nearly without colour (chroma under 30);
  2. labels: a component inside a confident OCR word is a letter; a long, thin or very large one far from every OCR word
     is not; a random sample of the rest counts as "not" at a quarter of the weight;
  3. a random forest (300 trees) on 11 shape and tone features: size, area, fill, aspect, stroke width mean and maximum,
     darkness, chroma;
  4. grouping: accepted glyphs that touch after a 19 px dilation make a region;
  5. scores per region that say how far to trust it: share of ink the OCR covered, edge sharpness over contrast, and a
     ghost test (a second peak in the autocorrelation means two photographs were merged out of register).

  in:  work/merged.png, work/ocr/tiles_meta.json {tile: [rotation, x0, y0, width, height]} and work/ocr/all.json
       [{tile, text, words: [{t, x, y, w, h}]}], the OCR of the map in tiles at 2x and at 0, 90 and 270 degrees
       (Windows.Media.Ocr, Greek; any engine with word boxes will do)
  out: work/ocr/regions.json, work/ocr/overlay.jpg"""

import json
import re

import cv2
import numpy as np
from sklearn.ensemble import RandomForestClassifier

from common import MERGED, WORK

OCR = WORK / 'ocr'
GREEK = '\u0391-\u03a9\u03b1-\u03c9\u0386-\u03ce'  # the print is in Greek
im = cv2.imread(str(MERGED))
H, W = im.shape[:2]
lab = cv2.cvtColor(im, cv2.COLOR_BGR2Lab).astype(np.float32)
L = lab[..., 0] * 100 / 255
chroma = np.hypot(lab[..., 1] - 128, lab[..., 2] - 128)

# ---------- OCR boxes -> full-res canvas ----------
meta = json.loads((OCR / 'tiles_meta.json').read_text())
raw = json.loads((OCR / 'all.json').read_text(encoding='utf-8-sig'))
if isinstance(raw, dict):
    raw = [raw]
words = []
for ln in raw:
    rot, x0, y0, Wr, Hr = meta[ln['tile']]
    ws = ln['words'] if isinstance(ln['words'], list) else [ln['words']]
    for w in ws:
        xr, yr, wr, hr = w['x'], w['y'], w['w'], w['h']
        if rot == 0:
            bx, by, bw, bh = xr, yr, wr, hr
        elif rot == 90:
            h0 = Wr
            bx, by, bw, bh = yr, h0 - xr - wr, hr, wr
        else:
            w0 = Hr
            bx, by, bw, bh = w0 - yr - hr, xr, hr, wr
        words.append(dict(t=w['t'], x=x0 + bx / 2, y=y0 + by / 2, w=bw / 2, h=bh / 2, rot=rot, line=ln['text']))
print('ocr words', len(words))


def good_word(t):
    t2 = re.sub(f'[^0-9A-Za-z{GREEK}]', '', t)
    return len(t2) >= 3


ocrmask = np.zeros((H, W), np.uint8)  # any OCR word
ocrgood = np.zeros((H, W), np.uint8)  # confident-looking words
for w in words:
    x, y, ww, hh = int(w['x']), int(w['y']), int(np.ceil(w['w'])), int(np.ceil(w['h']))
    ocrmask[max(0, y - 2) : y + hh + 2, max(0, x - 2) : x + ww + 2] = 1
    if good_word(w['t']):
        ocrgood[max(0, y - 2) : y + hh + 2, max(0, x - 2) : x + ww + 2] = 1

# ---------- ink mask ----------
bg = cv2.dilate(L, np.ones((31, 31), np.uint8))
bg = cv2.GaussianBlur(bg, (0, 0), 15)
dark = bg - L
ink = ((dark > 22) & (chroma < 30)).astype(np.uint8)
ink = cv2.morphologyEx(ink, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))
n, cc, st, cen = cv2.connectedComponentsWithStats(ink, connectivity=8)
print('components', n)
x, y, w, h, area = [st[:, i].astype(np.float32) for i in range(5)]
dt = cv2.distanceTransform(ink, cv2.DIST_L2, 3)
flat = cc.ravel()


def cmean(v):
    return np.bincount(flat, weights=v.ravel(), minlength=n) / np.maximum(area, 1)


sw_mean = cmean(dt)
sw_max = np.zeros(n, np.float32)
np.maximum.at(sw_max, flat, dt.ravel())
drk = cmean(dark)
chr_ = cmean(chroma)
ocr_cov = np.bincount(flat, weights=ocrgood.ravel().astype(np.float32), minlength=n) / np.maximum(area, 1)
ocr_any = np.bincount(flat, weights=ocrmask.ravel().astype(np.float32), minlength=n) / np.maximum(area, 1)
fill = area / np.maximum(w * h, 1)
asp = np.maximum(w, h) / np.maximum(np.minimum(w, h), 1)
F = np.stack([w, h, area, fill, asp, np.maximum(w, h), sw_mean, sw_max, sw_max / np.maximum(np.maximum(w, h), 1), drk, chr_], 1)
idx = np.arange(1, n)
sel = idx[(area[idx] >= 12) & (np.maximum(w, h)[idx] <= 400)]
# self-labels
pos = sel[(ocr_cov[sel] > 0.9) & (np.maximum(w, h)[sel] >= 6)]
neg = sel[(ocr_any[sel] == 0) & ((asp[sel] > 8) | (np.maximum(w, h)[sel] > 300) | (fill[sel] < 0.08))]
# unlabelled far-from-OCR comps also negative with small weight
far = sel[(ocr_any[sel] == 0)]
rng = np.random.default_rng(0)
far = rng.choice(far, min(len(far), 3 * len(pos)), replace=False)
Xtr = np.vstack([F[pos], F[neg], F[far]])
ytr = np.r_[np.ones(len(pos)), np.zeros(len(neg)), np.zeros(len(far))]
wtr = np.r_[np.ones(len(pos)), np.ones(len(neg)), 0.25 * np.ones(len(far))]
clf = RandomForestClassifier(300, min_samples_leaf=3, n_jobs=-1, random_state=0, class_weight='balanced')
clf.fit(Xtr, ytr, sample_weight=wtr)
p = np.zeros(n)
p[sel] = clf.predict_proba(F[sel])[:, 1]
print('train pos', len(pos), 'neg', len(neg) + len(far))
glyph = sel[p[sel] > 0.5]
print('glyph components', len(glyph))

# ---------- group glyphs into text regions ----------
gm = np.zeros(n, np.uint8)
gm[glyph] = 1
gmask = gm[cc]
# link radius scales with local glyph height
grp = cv2.dilate(gmask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (19, 19)))
m2, rc, rst, _ = cv2.connectedComponentsWithStats(grp, connectivity=8)
regions = []
hp = L - cv2.GaussianBlur(L, (0, 0), 3)
gx = cv2.Sobel(L, cv2.CV_32F, 1, 0)
gy = cv2.Sobel(L, cv2.CV_32F, 0, 1)
gmag = np.hypot(gx, gy)
for r in range(1, m2):
    X, Y, Wd, Hd, A = rst[r]
    sub = gmask[Y : Y + Hd, X : X + Wd] & (rc[Y : Y + Hd, X : X + Wd] == r)
    ng = len(np.unique(cc[Y : Y + Hd, X : X + Wd][sub > 0]))
    if ng < 2 and max(Wd, Hd) < 40:
        continue  # lone specks
    ink_px = sub.sum()
    cov = float((ocrmask[Y : Y + Hd, X : X + Wd][sub > 0]).mean())
    covg = float((ocrgood[Y : Y + Hd, X : X + Wd][sub > 0]).mean())
    # sharpness: edge gradient / contrast  (higher = crisper)
    edge = cv2.dilate(sub, np.ones((3, 3), np.uint8)) - cv2.erode(sub, np.ones((3, 3), np.uint8))
    con = float(np.median(dark[Y : Y + Hd, X : X + Wd][sub > 0])) + 1e-3
    shp = float(np.percentile(gmag[Y : Y + Hd, X : X + Wd][edge > 0], 75)) / con if edge.sum() > 10 else 0
    # ghost test: autocorrelation of the high-pass patch, secondary peak at 3..30 px
    pad = 6
    ys, xs = max(0, Y - pad), max(0, X - pad)
    P = hp[ys : Y + Hd + pad, xs : X + Wd + pad].astype(np.float32)
    P = P - P.mean()
    gh = 0.0
    if P.shape[0] > 12 and P.shape[1] > 12:
        f = np.fft.rfft2(P, s=(P.shape[0] * 2, P.shape[1] * 2))
        ac = np.fft.irfft2(f * np.conj(f))
        ac = np.fft.fftshift(ac)
        cy, cx = ac.shape[0] // 2, ac.shape[1] // 2
        ac = ac / (ac[cy, cx] + 1e-6)
        yy, xx = np.mgrid[-cy : ac.shape[0] - cy, -cx : ac.shape[1] - cx]
        rr = np.hypot(yy, xx)
        ring = (rr >= 4) & (rr <= 30) & (np.abs(yy) <= 30) & (np.abs(xx) <= 30)
        # remove the trivial horizontal periodicity of letters by ignoring the pure-horizontal axis band
        ring &= ~(np.abs(yy) <= 1)
        gh = float(ac[ring].max()) if ring.any() else 0
    txt = ' '.join(sorted({w['t'] for w in words if X <= w['x'] + w['w'] / 2 <= X + Wd and Y <= w['y'] + w['h'] / 2 <= Y + Hd}))
    regions.append(
        dict(
            id=len(regions),
            x=int(X),
            y=int(Y),
            w=int(Wd),
            h=int(Hd),
            glyphs=int(ng),
            ink=int(ink_px),
            ocr_cov=round(cov, 3),
            ocr_good=round(covg, 3),
            sharp=round(shp, 3),
            ghost=round(gh, 3),
            contrast=round(con, 1),
            ocr=txt,
        )
    )
(OCR / 'regions.json').write_text(json.dumps(regions, ensure_ascii=False, indent=0), encoding='utf-8')
# overlay
ov = im.copy()
for g in regions:
    c = (0, 160, 0) if g['ocr_cov'] > 0.5 else (0, 0, 255)
    cv2.rectangle(ov, (g['x'], g['y']), (g['x'] + g['w'], g['y'] + g['h']), c, 3)
cv2.imwrite(
    str(OCR / 'overlay.jpg'), cv2.resize(ov, None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA), [cv2.IMWRITE_JPEG_QUALITY, 85]
)
print('regions', len(regions), 'read by OCR(>50%)', sum(g['ocr_cov'] > 0.5 for g in regions))
