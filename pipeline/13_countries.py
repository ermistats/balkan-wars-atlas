"""13_countries.py: the states of 1912 by the colour of their paper, and the borders between them.

At quarter size, after an 11 px median that removes lettering, every land pixel goes to the nearest of nine prototype tints
in the a-b plane; a 31 px box vote decides over names and hatching; enclaves under 12,000 cells that do not touch the sea
take the class around them; and a country found far from where it can be (a yellowish stain in Serbia is not Romania) goes
back to its neighbour. Borders are where two countries' outlines run within 28 px of each other.

  out: regions.geojson, borders.geojson"""

import cv2
import numpy as np

import shapely
from shapely.geometry import Polygon, box as sbox, mapping
from shapely.ops import linemerge, unary_union

from common import FRAME, WORK, feat, lab, main_mask, save

S = 4
s4 = np.ascontiguousarray(lab()[::S, ::S]).astype(np.uint8)
med = np.stack([cv2.medianBlur(np.ascontiguousarray(s4[..., i]), 11) for i in range(3)], -1)
h, w = s4.shape[:2]
mm = main_mask(S)[:h, :w]
sea = cv2.resize(np.load(WORK / 'seamask_half.npy'), (w, h), interpolation=cv2.INTER_NEAREST)
a = med[..., 1].astype(float) - 128
b = med[..., 2].astype(float) - 128
Lm = med[..., 0].astype(float) * 100 / 255
land = (mm > 0) & (sea == 0)
PROTO = {
    'austria': (-0.9, 12.6),
    'greece_a': (14.2, 46.4),
    'ottoman': (-2.4, 27.1),
    'serbia': (-19.7, 19.4),
    'montenegro': (7.6, -23.3),
    'water': (-8.5, -3.6),
    'bulgaria': (4.5, 13.0),
    'romania': (-4.9, 23.4),
    'greece_b': (11.4, 40.6),
}
names = list(PROTO)
P = np.array([PROTO[k] for k in names])
d = (a[..., None] - P[:, 0]) ** 2 + (b[..., None] - P[:, 1]) ** 2
cl = np.argmin(d, -1)
cl[~land] = -1
cl[(Lm < 45) & land] = -1  # unreliable dark
COUNTRY = {
    'austria': 'austria',
    'greece_a': 'greece',
    'greece_b': 'greece',
    'ottoman': 'ottoman',
    'serbia': 'serbia',
    'montenegro': 'montenegro',
    'bulgaria': 'bulgaria',
    'romania': 'romania',
}
CN = sorted(set(COUNTRY.values()))
prob = []
for c in CN:
    m = np.isin(cl, [i for i, n in enumerate(names) if COUNTRY.get(n) == c]).astype(np.float32)
    prob.append(cv2.blur(m, (31, 31)))
prob = np.stack(prob, -1)
arg = np.argmax(prob, -1)
mx = prob.max(-1)
arg[~land] = -1
arg[mx < 0.15] = -1
# cleanup: reassign small enclaves not touching the sea to surrounding class
sea4 = (sea > 0) | (mm == 0)
for it in range(3):
    changed = 0
    for k in range(len(CN)):
        m = (arg == k).astype(np.uint8)
        n, lab_, st, _ = cv2.connectedComponentsWithStats(m, connectivity=4)
        for i in range(1, n):
            if st[i, 4] >= 12000:
                continue
            x, y, ww, hh, _a = st[i]
            x0, y0 = max(0, x - 6), max(0, y - 6)
            x1, y1 = min(w, x + ww + 6), min(h, y + hh + 6)
            comp = (lab_[y0:y1, x0:x1] == i).astype(np.uint8)
            ring = cv2.dilate(comp, np.ones((7, 7), np.uint8)) - comp
            r = ring > 0
            seafrac = sea4[y0:y1, x0:x1][r].mean() if r.any() else 0
            if seafrac > 0.35 and st[i, 4] > 40:
                continue
            nb = arg[y0:y1, x0:x1][r]
            nb = nb[nb >= 0]
            nb = nb[nb != k]
            if len(nb) == 0:
                if st[i, 4] < 300:
                    arg[y0:y1, x0:x1][comp > 0] = -1
                    changed += 1
                continue
            arg[y0:y1, x0:x1][comp > 0] = np.bincount(nb).argmax()
            changed += 1
    print('reassigned', changed)
    if not changed:
        break
BOUNDS = {
    'romania': lambda x, y: y < 3000,
    'austria': lambda x, y: y < 4800 or x > 9500,
    'bulgaria': lambda x, y: y < 5000 and x > 6200,
    'serbia': lambda x, y: y < 4400,
    'montenegro': lambda x, y: x < 4700 and y < 4900,
}
oi = CN.index('ottoman')
for k, c in enumerate(CN):
    if c not in BOUNDS:
        continue
    m = (arg == k).astype(np.uint8)
    n, lab_, st, cen = cv2.connectedComponentsWithStats(m, connectivity=4)
    for i in range(1, n):
        cx, cy = cen[i] * S
        if not BOUNDS[c](cx, cy):
            arg[lab_ == i] = oi
INFO = {
    'austria': ('Austria-Hungary', '#e9e4d4'),
    'serbia': ('Serbia', '#8cc49a'),
    'romania': ('Romania', '#cfdc9a'),
    'bulgaria': ('Bulgaria', '#e8c8c8'),
    'montenegro': ('Montenegro', '#8a87c9'),
    'ottoman': ('Ottoman Empire', '#ece49a'),
    'greece': ('Greece', '#f0a04b'),
}
feats = []
polys = {}
for k, c in enumerate(CN):
    m = (arg == k).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    cs, hier = cv2.findContours(m, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    pl = []
    if hier is None:
        continue
    for i, cc in enumerate(cs):
        if hier[0][i][3] != -1 or len(cc) < 4:
            continue
        if cv2.contourArea(cc) < 60:
            continue
        holes = []
        j = hier[0][i][2]
        while j != -1:
            if cv2.contourArea(cs[j]) >= 60:
                holes.append((cs[j][:, 0, :] + 0.5) * S)
            j = hier[0][j][0]
        p = Polygon((cc[:, 0, :] + 0.5) * S, holes).buffer(0)
        for g in getattr(p, 'geoms', [p]):
            if g.geom_type == 'Polygon' and g.area > 1000:
                pl.append(g)
    if not pl:
        continue
    U = unary_union(pl).simplify(3.0)
    polys[c] = U
    nm, col = INFO[c]
    for g in getattr(U, 'geoms', [U]):
        nm2 = nm
        if c == 'austria' and g.centroid.x > 9000:
            nm2 = 'untinted'
        feats.append(
            feat(
                mapping(shapely.set_precision(g, 1)),
                {'layer': 'regions', 'kind': 'country_1912', 'name': nm2, 'country': c, 'color': col, 'confidence': 0.75},
            )
        )
save('regions.geojson', feats)
# ---- borders: shared boundaries between countries
bfeats = []
FRbuf = sbox(*FRAME).exterior.buffer(70)
keys = list(polys)
for i in range(len(keys)):
    for j in range(i + 1, len(keys)):
        A, B = polys[keys[i]], polys[keys[j]]
        if A.distance(B) > 30:
            continue
        ln = A.boundary.intersection(B.buffer(28))
        if ln.is_empty:
            continue
        parts = [g for g in getattr(ln, 'geoms', [ln]) if g.geom_type == 'LineString']
        merged = linemerge(parts) if parts else None
        if merged is None:
            continue
        for g in getattr(merged, 'geoms', [merged]):
            g = g.difference(FRbuf)
            for g in getattr(g, 'geoms', [g]):
                if g.geom_type != 'LineString' or g.length < 350:
                    continue
                g = g.simplify(3.0)
                pair = sorted([keys[i], keys[j]])
                bfeats.append(
                    feat(
                        mapping(shapely.set_precision(g, 1)),
                        {
                            'layer': 'borders',
                            'kind': 'pre-war 1912',
                            'name': f'{pair[0]}-{pair[1]}',
                            'countries': pair,
                            'color': '#333333',
                            'confidence': 0.65,
                        },
                    )
                )
print('borders', len(bfeats), sorted(set(f['properties']['name'] for f in bfeats)))
save('borders.geojson', bfeats)
