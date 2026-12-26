"""08_water.py: the blue tint, as a mask.

Water is bluish green in Lab (a < -5, b < -1). The names and symbols printed over it leave holes; a hole is filled when it
holds little paper of a land colour, so islands stay and letters go.

  out: work/water_half.png (half size)"""

import cv2
import numpy as np

from common import WORK, img, lab, main_mask

lb = lab()
S = 2
l2 = np.ascontiguousarray(lb[::S, ::S]).astype(np.int16)
L = l2[..., 0] * 100 / 255
a = l2[..., 1] - 128
b = l2[..., 2] - 128
water = ((a < -5) & (b < -1) & (L > 45)).astype(np.uint8)
mm = main_mask(S)
water *= mm
water = cv2.morphologyEx(water, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
# fill holes that are ink (text) rather than land
land = ((b > 8) & (L > 50)).astype(np.uint8)  # yellow/orange/green/pink paper
nh = 1 - water
n, lab_, st, _ = cv2.connectedComponentsWithStats(nh, connectivity=4)
landcnt = np.bincount(lab_.ravel(), weights=land.ravel(), minlength=n)
fill = np.zeros(n, bool)
for i in range(1, n):
    area = st[i, 4]
    # small holes with little land-coloured paper => text/ink inside water
    if area < 4000 and landcnt[i] < max(25, 0.08 * area):
        fill[i] = True
water2 = water.copy()
water2[fill[lab_]] = 1
water2 *= mm
water2 = cv2.morphologyEx(water2, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))) * mm
n, lab_, st, _ = cv2.connectedComponentsWithStats(water2, connectivity=4)
print('water bodies', n - 1, 'the largest', np.sort(-st[1:, 4])[:5] * -S * S, 'px')
cv2.imwrite(str(WORK / 'water_half.png'), water2 * 255)
v = np.ascontiguousarray(img()[::8, ::8])
wv = cv2.resize(water2, (v.shape[1], v.shape[0]), interpolation=cv2.INTER_NEAREST)
v[wv > 0] = (v[wv > 0] * 0.4 + np.array([255, 0, 0]) * 0.6).astype(np.uint8)
cv2.imwrite(str(WORK / 'water_prev.png'), v)
