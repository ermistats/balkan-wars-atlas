"""16_wider_world.py: Europe from Italy to the Caucasus around the printed sheet, and a graticule that curves.

Land, lakes and rivers are Natural Earth 1:10m (public domain), every vertex put through projection.Transform, so the
coasts meet the traced ones at the edge of the sheet. Long segments are cut every 0.05 degrees first: a straight line on
the globe is not straight on the map. Towns are Natural Earth's populated places down to scalerank 8, in five sizes.

The graticule passes through the printed one: the residuals at the 18 printed crossings are spread by Gaussian radial
basis functions (sigma 1500 px, exact at the crossings) and fade away from the sheet.

  python pipeline/16_wider_world.py <folder with ne_10m_land, ne_10m_lakes, ne_10m_rivers_lake_centerlines and
                                     ne_10m_populated_places .geojson, from github.com/nvkelso/natural-earth-vector>
  out: vectors/ext_world.json (drawn by ui/js/extmap.js), vectors/graticule.geojson"""

import json
import math
import os
import sys

import numpy as np
from shapely.geometry import LineString, Point, Polygon, box, shape
from shapely.ops import unary_union

from projection import MAIN_RECT, ROOT, Transform

NE = sys.argv[1] if len(sys.argv) > 1 else 'ne'
LL_BOX = (-6.0, 22.0, 60.0, 60.0)  # the data read (lon0, lat0, lon1, lat1), wider than the drawn rectangle
LL_VIEW = (7.0, 31.0, 45.0, 51.0)  # the drawn rectangle is the px box of this lon/lat box
STEP = 0.05  # degrees between projected vertices
T = Transform()
llb = box(*LL_BOX)


def proj_line(c):
    """lon/lat vertices -> px, densified so long straight NE segments follow the projection's curves"""
    c = np.asarray(c, float)
    if len(c) < 2:
        return T(c)
    out = []
    for a, b in zip(c[:-1], c[1:]):
        n = max(1, int(math.ceil(np.hypot(*(b - a)) / STEP)))
        out.append(a + (b - a) * (np.arange(n)[:, None] / n))
    out.append(c[-1:])
    return T(np.vstack(out))


def proj_poly(p):
    ext = proj_line(np.asarray(p.exterior.coords))
    holes = [proj_line(np.asarray(h.coords)) for h in p.interiors]
    q = Polygon(ext, holes)
    return q if q.is_valid else q.buffer(0)


# the drawn rectangle: the px bounding box of LL_VIEW, trimmed to where the data box still covers it
edge = []
for t in np.linspace(0, 1, 60):
    lo0, la0, lo1, la1 = LL_VIEW
    edge += [
        (lo0 + (lo1 - lo0) * t, la0),
        (lo0 + (lo1 - lo0) * t, la1),
        (lo0, la0 + (la1 - la0) * t),
        (lo1, la0 + (la1 - la0) * t),
    ]
E = T(np.array(edge))
RECT = [
    int(E[:, 0].min()) // 100 * 100,
    int(E[:, 1].min()) // 100 * 100,
    int(E[:, 0].max()) // 100 * 100 + 100,
    int(E[:, 1].max()) // 100 * 100 + 100,
]
rect = box(*RECT)
data_px = proj_poly(llb)
assert data_px.contains(rect), 'the data box does not cover the drawn rectangle: widen LL_BOX'
inner = box(MAIN_RECT[0] + 500, MAIN_RECT[1] + 500, MAIN_RECT[2] - 500, MAIN_RECT[3] - 500)  # hidden under the main map
keep = rect.difference(inner)
print('drawn rectangle (px):', RECT)


def d_poly(g, tol):
    g = g.simplify(tol, preserve_topology=True)
    out = []
    for p in getattr(g, 'geoms', [g]):
        if p.geom_type != 'Polygon' or p.is_empty or p.area < 300:
            continue
        for ring in [p.exterior] + list(p.interiors):
            c = np.round(np.asarray(ring.coords)).astype(int)
            out.append('M' + 'L'.join('%d %d' % (x, y) for x, y in c[:-1]) + 'Z')
    return ''.join(out)


def d_line(g, tol):
    g = g.simplify(tol)
    out = []
    for ln in getattr(g, 'geoms', [g]):
        if ln.geom_type != 'LineString' or ln.length < 40:
            continue
        c = np.round(np.asarray(ln.coords)).astype(int)
        out.append('M' + 'L'.join('%d %d' % (x, y) for x, y in c))
    return ''.join(out)


def load(name):
    return json.load(open(os.path.join(NE, name + '.geojson'), encoding='utf-8'))['features']


# ---- land
polys = []
for f in load('ne_10m_land'):
    g = shape(f['geometry']).intersection(llb)
    for p in getattr(g, 'geoms', [g]):
        if p.geom_type == 'Polygon' and not p.is_empty:
            polys.append(proj_poly(p))
land = unary_union(polys).intersection(keep)
print('land: %d parts' % len(getattr(land, 'geoms', [land])))

# ---- lakes (the bigger ones)
lk = []
for f in load('ne_10m_lakes'):
    if (f['properties'].get('scalerank') or 9) > 6:
        continue
    g = shape(f['geometry']).intersection(llb)
    for p in getattr(g, 'geoms', [g]):
        if p.geom_type == 'Polygon' and not p.is_empty:
            lk.append(proj_poly(p))
lakes = unary_union(lk).intersection(keep) if lk else Polygon()

# ---- rivers, in three widths by rank
rv = {0: [], 1: [], 2: []}
for f in load('ne_10m_rivers_lake_centerlines'):
    sr = f['properties'].get('scalerank') or 10
    if sr > 8 or (f['properties'].get('featurecla') or '').startswith('Lake'):
        continue
    g = shape(f['geometry']).intersection(llb)
    cls = 2 if sr <= 3 else 1 if sr <= 6 else 0
    for ln in getattr(g, 'geoms', [g]):
        if ln.geom_type == 'LineString' and len(ln.coords) > 1:
            rv[cls].append(LineString(proj_line(np.asarray(ln.coords))))
rivers = {k: d_line(unary_union(v).intersection(keep), 4) if v else '' for k, v in rv.items()}

# ---- towns
towns = []
for f in load('ne_10m_populated_places'):
    p = f['properties']
    sr = p.get('SCALERANK', 10)
    lon, lat = p.get('LONGITUDE'), p.get('LATITUDE')
    if sr > 8 or lon is None or not (LL_BOX[0] < lon < LL_BOX[2] and LL_BOX[1] < lat < LL_BOX[3]):
        continue
    x, y = T(np.array([[lon, lat]]))[0]
    if not rect.contains(Point(x, y)) or (
        MAIN_RECT[0] - 30 < x < MAIN_RECT[2] + 30 and MAIN_RECT[1] - 30 < y < MAIN_RECT[3] + 30
    ):
        continue
    rank = 5 if sr <= 1 else 4 if sr <= 3 else 3 if sr <= 5 else 2 if sr <= 7 else 1
    towns.append([int(round(x)), int(round(y)), rank, p.get('NAME')])
towns.sort(key=lambda t: -t[2])
print('towns:', len(towns))

# ---- names: seas (S), lands (P), regions (Q), islands (I), mountains (M); a second point gives the writing direction
NAMES = [
    ('S', 'ADRIATIC SEA', (15.0, 43.2), (16.6, 42.2)),
    ('S', 'TYRRHENIAN SEA', (12.2, 39.9), None),
    ('S', 'MEDITERRANEAN SEA', (18.6, 33.6), None),
    ('S', 'IONIAN SEA', (17.6, 37.0), (18.0, 36.3)),
    ('S', 'BLACK SEA', (34.2, 43.2), None),
    ('S', 'SEA OF AZOV', (36.7, 46.1), None),
    ('S', 'LIGURIAN SEA', (8.6, 43.7), None),
    ('P', 'ITALY', (12.6, 43.1), (15.6, 40.9)),
    ('P', 'AUSTRIA-HUNGARY', (19.2, 47.4), None),
    ('P', 'RUSSIA', (33.8, 49.0), None),
    ('P', 'ASIA MINOR', (33.6, 39.3), None),
    ('Q', 'TRANSYLVANIA', (24.6, 46.7), None),
    ('Q', 'BESSARABIA', (28.7, 47.1), None),
    ('Q', 'CRIMEA', (34.3, 45.25), None),
    ('Q', 'SYRIA', (37.6, 35.3), None),
    ('Q', 'CYRENAICA', (21.9, 32.35), None),
    ('Q', 'BOSNIA', (17.6, 44.4), None),
    ('Q', 'DALMATIA', (16.4, 43.6), (17.4, 43.0)),
    ('I', 'SICILY', (14.2, 37.55), None),
    ('I', 'SARDINIA', (9.0, 40.1), None),
    ('I', 'CORSICA', (9.1, 42.15), None),
    ('I', 'CYPRUS', (33.15, 35.05), None),
    ('I', 'MALTA', (14.4, 35.75), None),
    ('M', 'ALPS', (11.2, 46.7), None),
    ('M', 'CARPATHIANS', (24.9, 47.9), (26.2, 46.4)),
    ('M', 'APENNINES', (14.1, 41.9), (15.6, 40.6)),
    ('M', 'TAURUS', (33.4, 37.2), (35.4, 37.6)),
    ('M', 'CAUCASUS', (42.4, 43.0), (44.2, 42.6)),
    ('M', 'DINARIC ALPS', (16.9, 44.1), (18.3, 43.1)),
]
names = []
for kind, text, a, b in NAMES:
    x, y = T(np.array([a]))[0]
    if not rect.contains(Point(x, y)) or (
        MAIN_RECT[0] - 200 < x < MAIN_RECT[2] + 200 and MAIN_RECT[1] - 200 < y < MAIN_RECT[3] + 200
    ):
        print('  name skipped (on the sheet or outside):', text)
        continue
    ang = 0.0
    if b:
        x2, y2 = T(np.array([b]))[0]
        ang = math.degrees(math.atan2(y2 - y, x2 - x))
    names.append([kind, text, int(round(x)), int(round(y)), round(ang, 1)])


# ---- graticule: every 2 degrees, curved
# the grid passes through the print's own graticule crossings (vectors/georef.json): their residuals from T, spread by
# Gaussian radial basis functions (sigma 1500 px, exact at the crossings), fading with the distance from the main map
_g = json.load(open(ROOT + '/vectors/georef.json', encoding='utf-8'))['control_points']
_GP = T(np.array([[c['lon'], c['lat']] for c in _g]))
_GR = np.array([c['px'] for c in _g]) - _GP
_K = lambda a, b: np.exp(-((a[:, None, :] - b[None]) ** 2).sum(-1) / (2 * 1500.0**2))
_GW = np.linalg.solve(_K(_GP, _GP) + 1e-3 * np.eye(len(_GP)), _GR)


def TG(ll):
    xy = T(ll)
    x0, y0, x1, y1 = MAIN_RECT
    d = np.hypot(np.maximum(np.maximum(x0 - xy[:, 0], 0), xy[:, 0] - x1), np.maximum(np.maximum(y0 - xy[:, 1], 0), xy[:, 1] - y1))
    return xy + (_K(xy, _GP) @ _GW) * np.exp(-((d / 2200.0) ** 2))[:, None]


def grat_lines(lon_r, lat_r, clip):
    out = []
    for lon in range(lon_r[0], lon_r[1] + 1, 2):
        c = np.c_[np.full(400, lon), np.linspace(lat_r[0], lat_r[1], 400)]
        g = LineString(TG(c)).intersection(clip)
        if not g.is_empty:
            out.append(('meridian', lon, g))
    for lat in range(lat_r[0], lat_r[1] + 1, 2):
        c = np.c_[np.linspace(lon_r[0], lon_r[1], 700), np.full(700, lat)]
        g = LineString(TG(c)).intersection(clip)
        if not g.is_empty:
            out.append(('parallel', lat, g))
    return out


grat = [[k[0], v, d_line(g, 1.5)] for k, v, g in grat_lines((-6, 60), (22, 60), keep)]

json.dump(
    {
        'note': 'The map beyond the sheet (pipeline/16_wider_world.py). Map px. Natural Earth 1:10m (public domain).',
        'rect': RECT,
        'hole': list(MAIN_RECT),
        'land': d_poly(land, 3),
        'lakes': d_poly(lakes, 3),
        'rivers': [rivers[0], rivers[1], rivers[2]],
        'grat': grat,
        'towns': towns,
        'names': names,
    },
    open(ROOT + '/vectors/ext_world.json', 'w', encoding='utf-8'),
    ensure_ascii=False,
    separators=(',', ':'),
)
print('vectors/ext_world.json: %.0f kB' % (os.path.getsize(ROOT + '/vectors/ext_world.json') / 1024))

# ---- the main map's own graticule, from the same transform
feats = []
for kind, v, g in grat_lines((14, 34), (32, 48), box(*MAIN_RECT)):
    for ln in getattr(g, 'geoms', [g]):
        if ln.geom_type != 'LineString' or ln.length < 200:
            continue
        c = np.round(np.asarray(ln.simplify(1.0).coords), 1).tolist()
        props = {
            'layer': 'graticule',
            'kind': kind,
            'name': ('%d°E' if kind == 'meridian' else '%d°N') % v,
            ('lon' if kind == 'meridian' else 'lat'): v,
        }
        feats.append({'type': 'Feature', 'geometry': {'type': 'LineString', 'coordinates': c}, 'properties': props})
json.dump(
    {'type': 'FeatureCollection', 'features': feats},
    open(ROOT + '/vectors/graticule.geojson', 'w', encoding='utf-8'),
    ensure_ascii=False,
)
print('vectors/graticule.geojson: %d lines' % len(feats))
# how close the new grid passes to the printed crossings
g = json.load(open(ROOT + '/vectors/georef.json', encoding='utf-8'))
err = [float(np.hypot(*(TG(np.array([[c['lon'], c['lat']]]))[0] - c['px']))) for c in g['control_points']]
print('printed graticule crossings: median %.0f px, max %.0f px from the new grid' % (np.median(err), max(err)))
