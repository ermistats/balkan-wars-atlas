"""build.py: the stages of the war map, from definitions.py to GeoJSON.

For each date it writes what definitions.py painted, and works out the rest:
  control   the land each state holds
  change    what changed hands since the stage before: the overlap of what one state held then and another holds now,
            with the events of that stage that fall inside it or within 250 px
  front     the border between two states at war with each other, where they touch
  siege, line, label   as defined

  python pipeline/stages/build.py [output folder]      -> <stage>.geojson; the titles and texts are in stages/stages.json"""

import json
import sys
from pathlib import Path

import definitions
from engine import COLORS, FRAME, ROOT, ll2px, pt
from shapely import set_precision
from shapely.geometry import LineString, MultiPolygon, Point, mapping
from shapely.ops import linemerge, unary_union

OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'stages'
OUT.mkdir(exist_ok=True)
META = {m['id']: m for m in json.loads((ROOT / 'stages/stages.json').read_text(encoding='utf-8'))}
ADJ = {
    'greece': 'Greek',
    'serbia': 'Serbian',
    'bulgaria': 'Bulgarian',
    'montenegro': 'Montenegrin',
    'romania': 'Romanian',
    'ottoman_empire': 'Ottoman',
}


def polys(g):
    if g.is_empty:
        return []
    if g.geom_type == 'Polygon':
        return [g]
    if g.geom_type in ('MultiPolygon', 'GeometryCollection'):
        out = []
        for x in g.geoms:
            out += polys(x)
        return out
    return []


def clean_poly(g, tol=2.0, minarea=400):
    g = g.buffer(0).simplify(tol)
    g = set_precision(g, 1.0).buffer(0)
    ps = [p for p in polys(g) if p.area >= minarea]
    if not ps:
        return None
    return ps[0] if len(ps) == 1 else MultiPolygon(ps)


def lines_of(g):
    if g.is_empty:
        return []
    if g.geom_type == 'LineString':
        return [g]
    if hasattr(g, 'geoms'):
        out = []
        for x in g.geoms:
            out += lines_of(x)
        return out
    return []


def gj(g):
    m = mapping(g)

    def r(c):
        if isinstance(c, (list, tuple)) and c and isinstance(c[0], (int, float)):
            return [int(round(c[0])), int(round(c[1]))]
        return [r(x) for x in c]

    return {'type': m['type'], 'coordinates': r(m['coordinates'])}


def auto_front(state, a, b):
    A = state.ctrl_geom(a)
    B = state.ctrl_geom(b)
    if A.is_empty or B.is_empty:
        return []
    seg = A.boundary.intersection(B.buffer(8))
    ls = lines_of(seg)
    if not ls:
        return []
    m = linemerge(ls)
    out = [l.simplify(4) for l in lines_of(m) if l.length > 180]
    return out


EV = json.load(open(ROOT / 'history/events.json', encoding='utf-8'))


def ev_date(e):
    return e.get('history_date_os') or e.get('date_os')


def ev_xy(e):
    if e.get('xy'):
        return tuple(e['xy'])
    if e.get('lon') is not None and e.get('lat') is not None:
        return tuple(ll2px(e['lon'], e['lat'])[0])
    return None


prev = None
for S in definitions.build():
    sid = S['id']
    meta = META.get(sid, {})
    st = S['state']
    feats = []
    # control
    groups = {}
    for p in st.pieces:
        k = (p['ctrl'], p['en'], p['note'], p['conf'])
        groups.setdefault(k, []).append(p['geom'])
    for (c, en, note, conf), gs in groups.items():
        g = clean_poly(unary_union(gs))
        if g is None:
            continue
        feats.append(
            {
                'type': 'Feature',
                'geometry': gj(g),
                'properties': {
                    'kind': 'control',
                    'controller': c,
                    'label_en': en,
                    'note': note,
                    'color': COLORS.get(c, '#888888'),
                    'confidence': conf,
                },
            }
        )
    # change
    sev = meta.get('event_ids', [])
    if prev is not None:
        for a in prev.controllers():
            ga = prev.ctrl_geom(a)
            for b in st.controllers():
                if a == b:
                    continue
                inter = ga.intersection(st.ctrl_geom(b))
                g = clean_poly(inter, 3, 6000) if not inter.is_empty else None
                if g is None:
                    continue
                eids = []
                for e in EV:
                    if e['id'] in sev:
                        xy = ev_xy(e)
                        if xy and g.distance(Point(xy)) < 250:
                            eids.append(e['id'])
                confs = [p['conf'] for p in st.pieces if p['ctrl'] == b and p['geom'].intersects(g)]
                feats.append(
                    {
                        'type': 'Feature',
                        'geometry': gj(g),
                        'properties': {
                            'kind': 'change',
                            'from': a,
                            'to': b,
                            'event_ids': eids,
                            'confidence': round(min(confs) if confs else 0.5, 2),
                        },
                    }
                )
    # fronts
    for a, b in S.get('war_pairs', []):
        for l in auto_front(st, a, b):
            feats.append(
                {
                    'type': 'Feature',
                    'geometry': gj(l),
                    'properties': {
                        'kind': 'front',
                        'sides': [a, b],
                        'note': 'Line between the %s and %s forces.' % (ADJ.get(a, a), ADJ.get(b, b)),
                        'confidence': 0.5,
                    },
                }
            )
    for pts, sides, note, conf in S.get('extra_fronts', []):
        feats.append(
            {
                'type': 'Feature',
                'geometry': gj(LineString(pts)),
                'properties': {'kind': 'front', 'sides': sides, 'note': note, 'confidence': conf},
            }
        )
    for pk, besieger, defender, conf in S.get('sieges', []):
        x, y = pt(pk)
        feats.append(
            {
                'type': 'Feature',
                'geometry': {'type': 'Point', 'coordinates': [int(x), int(y)]},
                'properties': {
                    'kind': 'siege',
                    'place_key': pk,
                    'besieger': besieger if len(besieger) > 1 else besieger[0],
                    'defender': defender,
                    'confidence': conf,
                },
            }
        )
    for pts, name, conf in S.get('lines', []):
        g = LineString(pts).intersection(FRAME)
        for l in lines_of(g):
            feats.append(
                {
                    'type': 'Feature',
                    'geometry': gj(l.simplify(2)),
                    'properties': {'kind': 'line', 'name': name, 'confidence': conf},
                }
            )
    for en, w in S.get('labels', []):
        x, y = pt(w)
        feats.append(
            {
                'type': 'Feature',
                'geometry': {'type': 'Point', 'coordinates': [int(x), int(y)]},
                'properties': {'kind': 'label', 'text_en': en, 'confidence': 0.7},
            }
        )
    fc = {
        'type': 'FeatureCollection',
        'name': sid,
        'properties': {'stage_id': sid, 'crs': 'map pixels (x right, y down)'},
        'features': feats,
    }
    with open(OUT / f'{sid}.geojson', 'w', encoding='utf-8') as f:
        json.dump(fc, f, ensure_ascii=False, separators=(',', ':'))
    prev = st
    print(sid, len(feats), (OUT / f'{sid}.geojson').stat().st_size // 1024, 'KB')
