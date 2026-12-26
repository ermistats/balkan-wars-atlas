"""10_georeference.py: read the printed graticule, and get longitude and latitude from it.

A Hough transform finds the long straight strokes of the graticule after the names are masked out. They are clustered into
meridians and parallels; a line is fitted to each meridian and a quadratic to each parallel; their crossings, 18 of them,
are control points whose longitude and latitude are printed on the map. A degree 2 polynomial through them, by least
squares, maps pixels to degrees and another maps back.

It is good inside the crossings (about 60 px rms) and wild far outside them: projection.py fits a real projection for that.

  out: vectors/georef.json, graticule.geojson"""

import json

import cv2
import numpy as np

from shapely.geometry import LineString, box as sbox, mapping

from common import OUT, FRAME, INSET_BOX, LEGEND_BOX, feat, lab, label_mask, labels, main_mask, save

# ---------- the strokes ----------
S = 2
L = np.ascontiguousarray(lab()[::S, ::S, 0]).astype(np.int16)
bg = cv2.medianBlur(L.astype(np.uint8), 21).astype(np.int16)
dm = ((bg - L) > 18).astype(np.uint8)
mm = main_mask(S)[: dm.shape[0], : dm.shape[1]]
mm = cv2.erode(mm, np.ones((25, 25), np.uint8))
dm *= mm
lm = label_mask(S, pad=2)[: dm.shape[0], : dm.shape[1]]
dm[lm > 0] = 0
lines = cv2.HoughLinesP(dm, 1, np.pi / 720, threshold=250, minLineLength=500, maxLineGap=30)
segs = []
for x1, y1, x2, y2 in lines.reshape(-1, 4):
    ang = np.degrees(np.arctan2(y2 - y1, x2 - x1)) % 180
    segs.append((x1 * S, y1 * S, x2 * S, y2 * S, ang, np.hypot(x2 - x1, y2 - y1) * S))
segs = np.array(segs)
print(len(segs), 'strokes')

# ---------- meridians and parallels ----------
mer = [s for s in segs if 60 < s[4] < 120]
par = [s for s in segs if not (60 < s[4] < 120)]


def cluster(items, key, tol):
    items = sorted(items, key=key)
    groups = []
    for it in items:
        if groups and abs(key(it) - key(groups[-1][-1])) < tol:
            groups[-1].append(it)
        else:
            groups.append([it])
    return groups


def xat(s, y):
    x1, y1, x2, y2 = s[:4]
    return x1 + (x2 - x1) * (y - y1) / (y2 - y1)


def yat(s, x):
    x1, y1, x2, y2 = s[:4]
    return y1 + (y2 - y1) * (x - x1) / (x2 - x1)


mg = cluster(mer, lambda s: xat(s, 4000), 200)
pg = cluster(par, lambda s: s[1] + (s[3] - s[1]) / 2 + 0.13 * ((s[0] + s[2]) / 2 - 7500), 300)
print('meridian groups', [int(np.mean([xat(s, 4000) for s in g])) for g in mg])
print('parallel groups', [int(np.mean([s[1] + (s[3] - s[1]) / 2 + 0.13 * ((s[0] + s[2]) / 2 - 7500) for s in g])) for g in pg])
LON = [20, 22, 24, 26, 28][: len(mg)]
LAT = [44, 42, 40, 38][: len(pg)]


# fit meridians x=a+b*y (linear), parallels y=quadratic in x
def pts_of(g):
    P = []
    for s in g:
        n = max(2, int(s[5] / 50))
        P += list(zip(np.linspace(s[0], s[2], n), np.linspace(s[1], s[3], n)))
    return np.array(P)


mfit = []
for lo, g in zip(LON, mg):
    P = pts_of(g)
    mfit.append(np.polyfit(P[:, 1], P[:, 0], 1))
pfit = []
for g in pg:
    P = pts_of(g)
    deg = 2 if np.ptp(P[:, 0]) > 3000 else 1
    c = np.polyfit(P[:, 0], P[:, 1], deg)
    pfit.append(c)
    print(
        'parallel fit deg',
        deg,
        'span',
        int(P[:, 0].min()),
        int(P[:, 0].max()),
        'rms',
        round(float(np.sqrt(np.mean((np.polyval(c, P[:, 0]) - P[:, 1]) ** 2))), 1),
    )
for g, c in zip(mg, mfit):
    P = pts_of(g)
    print(
        'meridian rms',
        round(float(np.sqrt(np.mean((np.polyval(c, P[:, 1]) - P[:, 0]) ** 2))), 1),
        'yspan',
        int(P[:, 1].min()),
        int(P[:, 1].max()),
    )
# intersections
cps = []
for lo, mc in zip(LON, mfit):
    for la, pc in zip(LAT, pfit):
        y = 4000.0
        for _ in range(30):
            x = np.polyval(mc, y)
            y = np.polyval(pc, x)
        x = np.polyval(mc, y)
        if 3095 < x < 11895 and 1015 < y < 8830 and not (x < 3800 and y > 4440) and not (x > 10465 and y > 7630):
            cps.append(dict(px=[round(float(x), 1), round(float(y), 1)], lon=lo, lat=la))
print(len(cps), 'control points')
P = np.array([c['px'] for c in cps])
G = np.array([[c['lon'], c['lat']] for c in cps])


def design(P, deg):
    x = (P[:, 0] - 7500) / 4000
    y = (P[:, 1] - 5000) / 4000
    cols = [np.ones_like(x)]
    for d in range(1, deg + 1):
        for i in range(d + 1):
            cols.append(x ** (d - i) * y**i)
    return np.stack(cols, 1)


best = None
for deg in (1, 2):
    A = design(P, deg)
    if A.shape[1] >= len(P):
        continue
    co, _, _, _ = np.linalg.lstsq(A, G, rcond=None)
    res = A @ co - G
    rms_deg = float(np.sqrt(np.mean(np.sum(res**2, 1))))
    print('deg', deg, 'rms deg', round(rms_deg, 4))
    best = (deg, co, rms_deg)
deg, co, rms_deg = best
# inverse check & rms in px: fit inverse lon/lat->px and measure
A = design(P, deg)
# estimate px per degree from fitted meridian spacing
scale = np.mean([abs(np.polyval(mfit[i + 1], 5000) - np.polyval(mfit[i], 5000)) / 2 for i in range(len(mfit) - 1)])
rms_px = rms_deg * scale


# inverse transform (lon,lat -> px) for drawing / other users
def designg(Gm, deg):
    x = (Gm[:, 0] - 24) / 4
    y = (Gm[:, 1] - 41) / 4
    cols = [np.ones_like(x)]
    for d in range(1, deg + 1):
        for i in range(d + 1):
            cols.append(x ** (d - i) * y**i)
    return np.stack(cols, 1)


coi, _, _, _ = np.linalg.lstsq(designg(G, deg), P, rcond=None)
inv_rms = float(np.sqrt(np.mean(np.sum((designg(G, deg) @ coi - P) ** 2, 1))))
print('rms_px', round(rms_px, 1), 'inverse rms px', round(inv_rms, 1))
geo = {
    'type': f'polynomial degree {deg} (pixel -> lon/lat)',
    'coeffs': {'lon': co[:, 0].tolist(), 'lat': co[:, 1].tolist()},
    'basis': 'terms ordered [1, x, y, x^2, x*y, y^2] (degree 2) with x=(px_x-7500)/4000, y=(px_y-5000)/4000',
    'inverse': {
        'type': f'polynomial degree {deg} (lon/lat -> pixel)',
        'coeffs': {'px_x': coi[:, 0].tolist(), 'px_y': coi[:, 1].tolist()},
        'basis': 'same term order with x=(lon-24)/4, y=(lat-41)/4',
        'rms_px': round(inv_rms, 1),
    },
    'rms_px': round(rms_px, 1),
    'rms_deg': round(rms_deg, 4),
    'control_points': cps,
    'note': 'control points: crossings of the printed graticule (meridians 20-28 E of Greenwich, parallels 38-44 N)',
}
(OUT / 'georef.json').write_text(json.dumps(geo, indent=1), encoding='utf-8')
# graticule features: fitted curves within detected extent (+ extension to frame)
frame = sbox(*FRAME).difference(sbox(*INSET_BOX)).difference(sbox(*LEGEND_BOX))
feats = []
for lo, c, g in zip(LON, mfit, mg):
    ys = np.linspace(1015, 8830, 80)
    ls = LineString(np.stack([np.polyval(c, ys), ys], 1)).intersection(frame)
    for gg in getattr(ls, 'geoms', [ls]):
        if gg.length < 50:
            continue
        feats.append(
            feat(
                mapping(gg.simplify(1.5)),
                {
                    'layer': 'graticule',
                    'kind': 'meridian',
                    'name': f'{lo}°E',
                    'lon': lo,
                    'color': '#7a7a7a',
                    'label_ids': [l['id'] for l in labels() if l['c'] == 'G' and l['a'] == 'main' and l['t'] == f'{lo}°'],
                    'confidence': 0.75,
                },
            )
        )
for la, c, g in zip(LAT, pfit, pg):
    xs = np.linspace(3095, 11895, 120)
    ls = LineString(np.stack([xs, np.polyval(c, xs)], 1)).intersection(frame)
    for gg in getattr(ls, 'geoms', [ls]):
        if gg.length < 50:
            continue
        feats.append(
            feat(
                mapping(gg.simplify(1.5)),
                {
                    'layer': 'graticule',
                    'kind': 'parallel',
                    'name': f'{la}°N',
                    'lat': la,
                    'color': '#7a7a7a',
                    'label_ids': [l['id'] for l in labels() if l['c'] == 'G' and l['a'] == 'main' and l['t'] == f'{la}°'],
                    'confidence': 0.7,
                },
            )
        )
for f in feats:
    f['geometry']['coordinates'] = [[int(round(x)), int(round(y))] for x, y in f['geometry']['coordinates']]
save('graticule.geojson', feats)
# the numbers printed at the frame, against the fit
for l in labels():
    if l['c'] == 'G' and l['a'] == 'main':
        x = (l['b'][0] + l['b'][2]) / 2
        y = (l['b'][1] + l['b'][3]) / 2
        v = design(np.array([[x, y]]), deg) @ co
        print('G', l['t'], int(x), int(y), '-> lon %.2f lat %.2f' % tuple(v[0]))
