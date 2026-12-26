"""09_coast.py: seas, lakes and the coastline, as polygons.

A water body belongs to the sea when it is large, runs off the frame, or lies next to the sea without a lake's name on it
(fragments that lettering cut off). The rest are lakes; the printed lake names are given to them one to one by the
Hungarian algorithm on the distances. The coastline is the outline of the seas minus the frame's own edges.

  out: sea.geojson, lakes.geojson, coastline.geojson, work/seamask_half.npy"""

import cv2
import numpy as np

import shapely
from scipy.optimize import linear_sum_assignment
from shapely.geometry import LineString, Point, Polygon, box, mapping
from shapely.ops import unary_union

from common import WORK, feat, labels, save

LAKE = '\u039b.'  # the print's abbreviation for "lake"
# "sea" (three words for it), "Propontis", "Adriatic": the names of a main sea, not of a gulf
SEA_WORDS = (
    '\u03a0\u0395\u039b\u0391\u0393\u039f\u03a3',
    '\u03a0\u039f\u039d\u03a4\u039f\u03a3',
    '\u0398\u0391\u039b\u0391\u03a3\u03a3\u0391',
    '\u03a0\u03a1\u039f\u03a0\u039f\u039d\u03a4\u0399\u03a3',
    '\u0391\u0394\u03a1\u0399\u0391',
)
S = 2
w = (cv2.imread(str(WORK / 'water_half.png'), 0) > 0).astype(np.uint8)
n, lab_, st, cen = cv2.connectedComponentsWithStats(w, connectivity=4)
LB = [l for l in labels() if l['a'] == 'main']


def contours_to_polys(mask):
    cs, hier = cv2.findContours(mask, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    polys = []
    if hier is None:
        return polys
    hier = hier[0]
    for i, c in enumerate(cs):
        if hier[i][3] != -1:
            continue
        if len(c) < 4:
            continue
        ext = (c[:, 0, :].astype(float) + 0.5) * S
        holes = []
        j = hier[i][2]
        while j != -1:
            h = cs[j]
            if len(h) >= 4 and cv2.contourArea(h) >= 6:
                holes.append((h[:, 0, :].astype(float) + 0.5) * S)
            j = hier[j][0]
        p = Polygon(ext, holes).buffer(0)
        for g in getattr(p, 'geoms', [p]):
            if not g.is_empty and g.geom_type == 'Polygon':
                polys.append(g)
    return polys


frame = box(3095, 1015, 11895, 8830)


def touches_frame(i):
    x, y, ww, hh, a = st[i]
    x *= S
    y *= S
    ww *= S
    hh *= S
    return x <= 3105 or y <= 1025 or x + ww >= 11885 or y + hh >= 8820 or (x <= 3812 and y + hh >= 4440)


seas = []
lakes = []
seaset = set()
for i in range(1, n):
    a = st[i, 4]
    if a < 40:
        continue
    if a > 20000 or (touches_frame(i) and a > 2000):
        seaset.add(i)
# fragments of sea split by text: small comps close to sea comps
seamask = np.isin(lab_, list(seaset)).astype(np.uint8)
near = cv2.dilate(seamask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (25, 25)))
lakeids = []
for i in range(1, n):
    if i in seaset or st[i, 4] < 40:
        continue
    # is there a lake label  within/near?
    x, y, ww, hh, a = st[i]
    bb = (x * S - 60, y * S - 60, (x + ww) * S + 60, (y + hh) * S + 60)
    names = [
        l for l in LB if l['c'] == 'S' and l['b'][0] < bb[2] and l['b'][2] > bb[0] and l['b'][1] < bb[3] and l['b'][3] > bb[1]
    ]
    islake = any(l['t'].startswith(LAKE) for l in names)
    frac_near = near[lab_ == i].mean()
    if frac_near > 0.5 and not islake:
        seaset.add(i)
    else:
        lakeids.append(i)
seamask = np.isin(lab_, list(seaset)).astype(np.uint8)
# sea polygons per named body: split by connected comp
sea_feats = []
seapolys = contours_to_polys(seamask)


def names_in(poly, cat='S', pre=None):
    out = []
    for l in LB:
        if l['c'] != cat:
            continue
        x0, y0, x1, y1 = l['b']
        c = Point((x0 + x1) / 2, (y0 + y1) / 2)
        if poly.buffer(30).contains(c):
            out.append(l)
    return out


bodyname = {}
for p in seapolys:
    if p.area < 2000:
        continue
    ls = names_in(p)
    big = [l for l in ls if not l['t'].startswith(LAKE)]
    # name: pick largest-box sea label among main seas
    main = [l for l in big if any(k in l['t'] for k in SEA_WORDS)]
    if main:
        name = ' / '.join(sorted(set(l['t'] for l in main)))
    else:
        cx, cy = p.centroid.x, p.centroid.y
        name = 'Adriatic' if cy < 4500 and cx < 4000 else None
    pp = p.simplify(2.0)
    if pp.is_empty:
        continue
    geom = mapping(shapely.set_precision(pp, 1))
    sea_feats.append(
        feat(
            geom,
            {
                'layer': 'sea',
                'kind': 'sea',
                'name': name,
                'color': '#8fc3d9',
                'label_ids': [l['id'] for l in ls],
                'confidence': 0.9,
                'note': 'from blue sea tint; islands are holes',
            },
        )
    )
print('sea polys', len(sea_feats), [f['properties']['name'] for f in sea_feats])
save('sea.geojson', sea_feats)
# lakes
lakepolys = []
for i in lakeids:
    m = (lab_ == i).astype(np.uint8)
    for p in contours_to_polys(m):
        if p.area >= 300:
            lakepolys.append(p)
assign = {}
lls = [l for l in LB if l['c'] == 'S' and l['t'].startswith(LAKE)]
D = np.array([[p.distance(box(*l['b'])) for p in lakepolys] for l in lls])
D2 = np.where(D < 220, D, 1e6)
r, c = linear_sum_assignment(D2)
for i, j in zip(r, c):
    if D2[i, j] < 1e6:
        assign.setdefault(j, []).append(lls[i])
    else:
        print('unassigned lake label', lls[i]['t'])
lake_feats = []
for j, p in enumerate(lakepolys):
    ls = assign.get(j, [])
    pp = p.simplify(1.5)
    lake_feats.append(
        feat(
            mapping(shapely.set_precision(pp, 1)),
            {
                'layer': 'lakes',
                'kind': 'lake',
                'name': ' / '.join(l['t'] for l in ls) or None,
                'color': '#8fc3d9',
                'label_ids': [l['id'] for l in ls],
                'confidence': 0.85 if ls else 0.55,
                **({} if ls else {'note': 'unnamed blue water body (lake, lagoon or marsh)'}),
            },
        )
    )
print('lakes', len(lake_feats), [f['properties']['name'] for f in lake_feats if f['properties']['name']])
save('lakes.geojson', lake_feats)
# coastline: boundaries of sea polygons minus frame/inset/legend cuts
cut = unary_union(
    [frame.exterior.buffer(8), box(0, 4440, 3800, 9447).boundary.buffer(8), box(10465, 7630, 12400, 9447).boundary.buffer(8)]
)
lines = []
for p in seapolys:
    if p.area < 2000:
        continue
    for ring in [p.exterior] + list(p.interiors):
        ls = LineString(ring.coords).difference(cut)
        for g in getattr(ls, 'geoms', [ls]):
            if g.length < 30:
                continue
            lines.append(g.simplify(2.0))
co = [
    feat(
        mapping(shapely.set_precision(g, 1)),
        {'layer': 'coastline', 'kind': 'coast', 'name': None, 'color': '#1f5f8b', 'label_ids': [], 'confidence': 0.85},
    )
    for g in lines
]
save('coastline.geojson', co)
np.save(WORK / 'seamask_half.npy', seamask)
