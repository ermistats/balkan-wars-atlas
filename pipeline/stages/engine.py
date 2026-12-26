"""engine.py: who held what, as paint on land.

A stage is a list of pieces of land, each with the state that controls it. A new stage is a copy of the one before with
strokes painted over it: paint(area, state, frm=...) takes the area away from whoever holds it (only from the states in
frm, when given) and hands it over, always clipped to the coastline. So no two states overlap, nothing is left over,
and the difference between two stages is exactly what changed hands.

Waypoints are place keys ('edirne', the town's dot on the print) or ll(lon, lat). Longitude and latitude go to map pixels
by a cubic polynomial fitted to the towns, plus a thin plate spline over what it leaves at each town."""

import json
import re
import unicodedata
from pathlib import Path

import numpy as np
from scipy.interpolate import RBFInterpolator
from shapely.geometry import LineString, Point, Polygon, box, shape
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[2]
COLORS = {
    'greece': '#2f5fb3',
    'serbia': '#13917f',
    'bulgaria': '#c9362c',
    'montenegro': '#7d4fb8',
    'romania': '#d89a1c',
    'ottoman_empire': '#8a5a2b',
    'albania': '#c06a8c',
    'austria_hungary': '#9a9a8a',
    'russia': '#8f9aa3',
    'neutral_zone': '#b8b0a0',
}

# ---------------------------------------------------------------- frame / land
FRAME = box(3095, 1015, 11895, 8830).difference(box(3000, 4440, 3800, 9000)).difference(box(10465, 7630, 12000, 9000))


def slug(s):
    s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode().lower()
    s = re.sub(r'\(.*?\)', '', s)
    s = re.sub(r'[^a-z0-9]+', '_', s).strip('_')
    return s


def load_regions():
    r = json.load(open(ROOT / 'vectors/regions.geojson', encoding='utf-8'))
    out = {}
    m = {'austria': 'austria_hungary', 'ottoman': 'ottoman_empire'}
    for f in r['features']:
        c = f['properties']['country']
        c = m.get(c, c)
        g = shape(f['geometry']).buffer(0)
        out.setdefault(c, []).append(g)
    out = {k: unary_union(v).intersection(FRAME) for k, v in out.items()}
    return out


REG = load_regions()
# close tiny slivers between region polygons: buffer out/in
_land = unary_union(list(REG.values()))
LAND = _land.buffer(6).buffer(-6).intersection(FRAME)
LAND = LAND.simplify(1.0)

# the untinted land north-east of the Danube delta: regions.geojson has it under Austria-Hungary
RUSSIA_BOX = Polygon([(9800, 1015), (11895, 1015), (11895, 1500), (10900, 1500), (10500, 1250), (9800, 1150)])

# ---------------------------------------------------------------- places
PL = json.load(open(ROOT / 'history/places.json', encoding='utf-8'))
_TW = json.load(open(ROOT / 'vectors/towns.geojson', encoding='utf-8'))['features']
DOT = {}
for f in _TW:
    for lid in f['properties'].get('label_ids', []):
        DOT[lid] = tuple(f['geometry']['coordinates'])
PLACES = {}
for p in PL:
    if not p.get('identified') or not p.get('xy'):
        continue
    if p.get('label_id') in DOT:
        p['dot'] = DOT[p['label_id']]
    k = slug(p['modern_name'])
    if k not in PLACES:
        PLACES[k] = tuple(float(v) for v in p.get('dot', p['xy']))
# aliases
ALIAS = {
    'edirne': 'edirne',
    'monastir': 'bitola',
    'salonica': 'thessaloniki',
    'scutari': 'shkoder',
    'adrianople': 'edirne',
    'dedeagach': 'alexandroupoli',
    'kirk_kilisse': 'kirklareli',
    'janina': 'ioannina',
    'korca': 'korce',
    'durres': 'durres',
    'stip': 'stip',
}

# ---------------------------------------------------------------- lon/lat -> px (fit on places)
_FP = [p for p in PL if p.get('identified') and p.get('lat') is not None and p.get('dot')]
_ll = np.array([[p['lon'], p['lat']] for p in _FP])
_xy = np.array([p['dot'] for p in _FP], float)


def _basis(lon, lat, deg=3):
    x = (np.asarray(lon) - 24) / 4.0
    y = (np.asarray(lat) - 41) / 4.0
    cols = []
    for i in range(deg + 1):
        for j in range(deg + 1 - i):
            cols.append(x**i * y**j)
    return np.stack(cols, -1)


def _fit():
    A = _basis(_ll[:, 0], _ll[:, 1])
    keep = np.ones(len(A), bool)
    for it in range(3):
        cx, *_ = np.linalg.lstsq(A[keep], _xy[keep, 0], rcond=None)
        cy, *_ = np.linalg.lstsq(A[keep], _xy[keep, 1], rcond=None)
        res = np.hypot(A @ cx - _xy[:, 0], A @ cy - _xy[:, 1])
        thr = max(3 * np.median(res[keep]), 60)
        keep = res < thr
    return cx, cy, res, keep


CX, CY, RES, KEEP = _fit()


def _poly_px(lon, lat):
    A = _basis(np.atleast_1d(lon), np.atleast_1d(lat))
    return np.stack([A @ CX, A @ CY], -1)


_good = [p for p in _FP if np.hypot(*(np.array(p['dot']) - _poly_px(p['lon'], p['lat'])[0])) < 110]
_gll = np.array([[p['lon'], p['lat']] for p in _good])
_gres = np.array([np.array(p['dot']) - _poly_px(p['lon'], p['lat'])[0] for p in _good])
_RBF = RBFInterpolator(_gll, _gres, kernel='thin_plate_spline', smoothing=0.5)


def ll2px(lon, lat):
    lon = np.atleast_1d(np.asarray(lon, float))
    lat = np.atleast_1d(np.asarray(lat, float))
    return _poly_px(lon, lat) + _RBF(np.stack([lon, lat], -1))


# final place positions: town dot if consistent with the fit, else fitted lon/lat position
PSRC = {}
for p in PL:
    if not p.get('identified') or not p.get('xy') or p.get('lat') is None:
        continue
    k = slug(p['modern_name'])
    if k in PSRC:
        continue
    pp = ll2px(p['lon'], p['lat'])[0]
    pred = (float(pp[0]), float(pp[1]))
    d = p.get('dot')
    if d is not None and np.hypot(d[0] - pred[0], d[1] - pred[1]) < 110:
        PLACES[k] = (float(d[0]), float(d[1]))
        PSRC[k] = 'dot'
    else:
        # snap: town dot nearest to the label box centre (within 160 px) that is also within 200 px of the fit
        lx, ly = p['xy']
        best = None
        for f in _TW:
            x, y = f['geometry']['coordinates']
            dl = np.hypot(x - lx, y - ly)
            dp = np.hypot(x - pred[0], y - pred[1])
            if dl < 160 and dp < 200 and (best is None or dl + dp < best[0]):
                best = (dl + dp, (float(x), float(y)))
        if best:
            PLACES[k] = best[1]
            PSRC[k] = 'snap'
        else:
            PLACES[k] = pred
            PSRC[k] = 'fit'


def pt(w):
    """a waypoint in map pixels: a place key, ('ll', lon, lat), ('p', waypoint, dx, dy) or plain [x, y]"""
    if isinstance(w, str):
        k = ALIAS.get(w, w)
        return PLACES[k]
    if isinstance(w, tuple) and len(w) == 4 and w[0] == 'p':
        x, y = pt(w[1])
        return (x + w[2], y + w[3])
    if isinstance(w, tuple) and len(w) == 3 and w[0] == 'll':
        p = ll2px(w[1], w[2])[0]
        return (float(p[0]), float(p[1]))
    return (float(w[0]), float(w[1]))


def L(*ws):
    return [pt(w) for w in ws]


def poly(*ws):
    return Polygon(L(*ws)).buffer(0)


def ll(lon, lat):
    return ('ll', lon, lat)


# read off the print by hand, where neither the dot nor the fit was good
PLACES.update(
    {
        'shkoder': (4303, 4667),
        'kumanovo': (5881, 4491),
        'novi_pazar': (4957, 3537),
        'prizren': (5189, 4497),
        'sofia': (7084, 3845),
        'belgrade': (4895, 1900),
        'bitola': (5732, 5600),
        'prilep': (5864, 5273),
        'florina': (5822, 5872),
        'istanbul': (11407, 5081),
        'catalca': (11052, 4951),
    }
)
PLACES['kirklareli'] = PLACES.get('krklareli')


# ---------------------------------------------------------------- shapes
def chaikin(pts, n=2):
    pts = [tuple(p) for p in pts]
    for _ in range(n):
        out = [pts[0]]
        for a, b in zip(pts[:-1], pts[1:]):
            out.append((0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]))
            out.append((0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]))
        out.append(pts[-1])
        pts = out
    return pts


def P(*ws, smooth=1):
    pts = L(*ws)
    if smooth:
        pts = chaikin(pts + [pts[0]], smooth)
    return Polygon(pts).buffer(0)


def line(*ws, smooth=2):
    pts = L(*ws)
    if smooth:
        pts = chaikin(pts, smooth)
    return pts


def circle(w, r):
    x, y = pt(w)
    return Point(x, y).buffer(r, 32)


def corridor(ws, width):
    return LineString(line(*ws, smooth=1)).buffer(width / 2.0)


_LANDPARTS = list(LAND.geoms) if hasattr(LAND, 'geoms') else [LAND]


def island(w, maxd=100):
    p = Point(pt(w))
    best = min([g for g in _LANDPARTS if g.area < 1e6], key=lambda g: g.distance(p))
    if best.distance(p) > maxd:
        raise ValueError('no island near %s' % (w,))
    return best.buffer(2)


def polyonly(g):
    if g.is_empty:
        return Polygon()
    if g.geom_type in ('Polygon', 'MultiPolygon'):
        return g
    if hasattr(g, 'geoms'):
        ps = [polyonly(x) for x in g.geoms]
        ps = [x for x in ps if not x.is_empty]
        return unary_union(ps) if ps else Polygon()
    return Polygon()


class State:
    def __init__(self):
        self.pieces = []  # dicts: geom, ctrl, en, note, conf

    def copy(self):
        s = State()
        s.pieces = [dict(p) for p in self.pieces]
        return s

    def ctrl_geom(self, c):
        gs = [p['geom'] for p in self.pieces if p['ctrl'] == c]
        return unary_union(gs) if gs else Polygon()

    def controllers(self):
        return sorted(set(p['ctrl'] for p in self.pieces))

    def at(self, w):
        q = Point(pt(w))
        for p in self.pieces:
            if p['geom'].contains(q):
                return p['ctrl']
        return None

    def paint(self, geom, ctrl, en, note='', conf=0.6, frm=None, exclude=None):
        """give the land inside geom to ctrl; frm limits it to what those states hold now, exclude leaves an area out"""
        area = polyonly(geom.intersection(LAND))
        if frm:
            if isinstance(frm, str):
                frm = [frm]
            area = area.intersection(unary_union([self.ctrl_geom(c) for c in frm]))
        if exclude is not None:
            area = area.difference(exclude)
        area = polyonly(area)
        if area.is_empty or area.area < 50:
            return
        new = []
        for p in self.pieces:
            g = polyonly(p['geom'].difference(area))
            if not g.is_empty and g.area > 30:
                q = dict(p)
                q['geom'] = g
                new.append(q)
        new.append(dict(geom=area, ctrl=ctrl, en=en, note=note, conf=conf))
        self.pieces = new
