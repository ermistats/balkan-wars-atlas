"""11_army_colours.py: the ink of the army routes: Greek navy blue, Serbian teal, Bulgarian red.

Each has its own box in Lab. Over the orange of Greece the navy changes tone, so the paper colour (a 1/8 size median)
decides which box applies. Inside a printed name only components that touch the edge of its box are kept: a line that
passes through, not the letters. Then strokes thinner than the routes are dropped.

  out: work/m_<colour>.png as found, work/mt_<colour>.png cleaned"""

import cv2
import numpy as np

from common import H, WID, WORK, lab, labels, main_mask
from tracer import thick_filter

MIN_WIDTH = {'navy': 4, 'teal': 4, 'red': 4}  # half the narrowest stroke kept, px

lb = lab()
mm = main_mask()
sea = cv2.resize(np.load(WORK / 'seamask_half.npy'), (WID, H), interpolation=cv2.INTER_NEAREST)
sea = cv2.erode(sea, np.ones((9, 9), np.uint8))
masks = {k: np.zeros((H, WID), np.uint8) for k in ('navy', 'teal', 'red', 'dark')}
s8 = np.ascontiguousarray(lb[::8, ::8])
bgs = np.stack([cv2.medianBlur(np.ascontiguousarray(s8[..., i]), 15) for i in range(3)], -1).astype(np.int16)
orange8 = ((bgs[..., 1] - 128 > 7) & (bgs[..., 2] - 128 > 28) & (bgs[..., 0] * 100 / 255 > 55)).astype(np.uint8)
orange8 = cv2.dilate(orange8, np.ones((3, 3), np.uint8))
orange = cv2.resize(orange8, (WID, H), interpolation=cv2.INTER_NEAREST)
for y in range(0, H, 1000):
    t = lb[y : y + 1000].astype(np.int16)
    L = t[..., 0] * 100 / 255
    a = t[..., 1] - 128
    b = t[..., 2] - 128
    og = orange[y : y + 1000] > 0
    masks['navy'][y : y + 1000] = np.where(
        og, (L > 27) & (L < 48) & (b < 18) & (a > 2) & (a < 13), (L < 58) & (b < 6) & (a > -9) & (a < 15)
    )
    masks['teal'][y : y + 1000] = (a < -12) & (L > 20) & (L < 60) & (b > -12)
    masks['red'][y : y + 1000] = (a > 15) & (L > 33) & (L < 72) & (b < 36)
    masks['dark'][y : y + 1000] = (L < 55) & (np.abs(a) < 12)
for k, m in masks.items():
    m *= mm
    if k != 'dark':
        m[sea > 0] = 0
# inside label boxes keep only components touching the box border (lines passing through)
LB = [l for l in labels() if l['a'] == 'main' and l['c'] in 'CDPRMSILEBG']
for k in ('navy', 'teal', 'red'):
    m = masks[k]
    removed = 0
    for l in LB:
        x0, y0, x1, y1 = l['b']
        x0 -= 3
        y0 -= 3
        x1 += 3
        y1 += 3
        sub = m[y0:y1, x0:x1].copy()
        if sub.sum() == 0:
            continue
        n, cl = cv2.connectedComponents(sub, connectivity=8)
        border = set(np.unique(np.concatenate([cl[0], cl[-1], cl[:, 0], cl[:, -1]])).tolist())
        keep = np.zeros(n, bool)
        for i in border:
            keep[i] = True
        keep[0] = False
        new = keep[cl].astype(np.uint8)
        removed += int(sub.sum() - new.sum())
        m[y0:y1, x0:x1] = new
    print(k, 'removed in labels', removed)
for k, m in masks.items():
    cv2.imwrite(str(WORK / f'm_{k}.png'), m * 255)
# close the gaps the print's texture leaves, drop what is thinner than a route, and specks
ell = lambda k: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
for k, r in MIN_WIDTH.items():
    mt = thick_filter(cv2.morphologyEx(masks[k], cv2.MORPH_CLOSE, ell(5)), r)
    n, cl, st, _ = cv2.connectedComponentsWithStats(mt, connectivity=8)
    keep = st[:, 4] >= 80
    keep[0] = False
    cv2.imwrite(str(WORK / f'mt_{k}.png'), keep[cl].astype(np.uint8) * 255)
