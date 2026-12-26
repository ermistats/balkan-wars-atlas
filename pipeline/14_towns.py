"""14_towns.py: the dot that belongs to each town's name.

Within 110 px of a name, with every other name blanked: round dark blobs (area against the circle around them, sides under
1.5 : 1) that survive an opening of 7, 5 or 3 px, whichever finds one first. A ring counts only with a dot inside it, so
the letters o and a do not pass for the capital's symbol. The nearest one wins. The audit in check_towns.py later caught the
dots this got wrong.

  out: towns.geojson"""

import cv2
import numpy as np

from shapely.geometry import Point, box as sbox

from common import H, WID, feat, lab, labels, main_mask, save

lb = lab()
LBm = [l for l in labels() if l['a'] == 'main']
C = [l for l in LBm if l['c'] == 'C']
mm = main_mask()
feats = []
miss = []
R = 110
for l in C:
    x0, y0, x1, y1 = l['b']
    hgt = y1 - y0
    X0, Y0 = max(0, x0 - R), max(0, y0 - R)
    X1, Y1 = min(WID, x1 + R), min(H, y1 + R)
    t = lb[Y0:Y1, X0:X1].astype(np.int16)
    L = t[..., 0] * 100 / 255
    bgL = np.percentile(L, 85)
    dm = (L < min(52, bgL - 28)).astype(np.uint8)
    # blank label boxes (all labels) within window
    for lab2 in LBm:
        b = lab2['b']
        if b[2] < X0 or b[0] > X1 or b[3] < Y0 or b[1] > Y1:
            continue
        if lab2['id'] != l['id']:  # its own box stays: the symbol may sit inside it
            dm[max(0, b[1] - 2 - Y0) : max(0, b[3] + 2 - Y0), max(0, b[0] - 2 - X0) : max(0, b[2] + 2 - X0)] = 0
    dm0 = dm.copy()
    best = None
    for ks in (7, 5, 3):
        dm = cv2.morphologyEx(dm0, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (ks, ks)))
        ff = dm.copy()
        hmask = np.zeros((dm.shape[0] + 2, dm.shape[1] + 2), np.uint8)
        cv2.floodFill(ff, hmask, (0, 0), 1)
        holes = ff == 0
        dmf = dm.copy()
        dmf[holes] = 1
        n, cl, st, cen = cv2.connectedComponentsWithStats(dmf, connectivity=8)
        lb_box = sbox(x0, y0, x1, y1)
        for i in range(1, n):
            a = st[i, 4]
            w, h = st[i, 2], st[i, 3]
            if not (60 <= a <= 2500):
                continue
            if max(w, h) > 60 or max(w, h) / max(1, min(w, h)) > 1.5:
                continue
            circ = a / (np.pi * (max(w, h) / 2) ** 2)
            if circ < 0.6:
                continue
            cx, cy = cen[i][0] + X0, cen[i][1] + Y0
            if not mm[int(cy), int(cx)]:
                continue
            inown = x0 - 2 <= cx <= x1 + 2 and y0 - 2 <= cy <= y1 + 2
            if inown and circ < 0.72:
                continue
            d = lb_box.distance(Point(cx, cy))
            if d > 80:
                continue
            hole = holes & (cl == i)
            hs = int(hole.sum())
            ring = False
            if hs > 0.12 * a:
                # accept only if the hole holds a dark centre dot , reject letters
                hy, hx = np.nonzero(hole)
                cyy, cxx = int(hy.mean()), int(hx.mean())
                if dm0[max(0, cyy - 3) : cyy + 4, max(0, cxx - 3) : cxx + 4].sum() < 8:
                    continue
                ring = True
            if best is None or d < best[0]:
                best = (d, cx, cy, a, ring, circ, max(w, h))

        if best is not None:
            break
    if best is None:
        miss.append(l)
        continue
    d, cx, cy, a, ring, circ, diam = best
    key = (int(cx) // 6, int(cy) // 6)
    conf = 0.9 if d < 25 else (0.75 if d < 50 else 0.6)
    kind = 'capital/large city (ring symbol)' if ring else ('large town dot' if diam >= 26 else 'town dot')
    feats.append(
        feat(
            {'type': 'Point', 'coordinates': [int(round(cx)), int(round(cy))]},
            {
                'layer': 'towns',
                'kind': kind,
                'name': l['t'],
                'color': '#222222',
                'label_ids': [l['id']],
                'confidence': conf,
                'symbol_diam_px': int(diam),
                'label_dist_px': int(d),
            },
        )
    )
# merge duplicates (two labels -> same dot)
merged = {}
for f in feats:
    k = tuple(f['geometry']['coordinates'])
    found = None
    for k2 in merged:
        if abs(k2[0] - k[0]) < 8 and abs(k2[1] - k[1]) < 8:
            found = k2
            break
    if found:
        merged[found]['properties']['label_ids'] += f['properties']['label_ids']
        merged[found]['properties']['name'] += ' / ' + f['properties']['name']
    else:
        merged[k] = f
feats = list(merged.values())
print('towns', len(feats), 'labels without symbol', len(miss))
save('towns.geojson', feats)
