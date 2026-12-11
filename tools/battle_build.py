"""battle_build.py (3.23): the battle stories, from the researched files (history/battle_stories/src/*.json, places in
lon/lat) to the app's file (history/battle_stories.json, places in map pixels).

The map's georeference (vectors/georef.json) is a degree-2 polynomial with an rms error of ~60 px, too coarse at
battlefield scale. Each point is therefore corrected by the residuals of the printed towns around it
(history/places.json lon/lat against the town symbol in vectors/towns.geojson), weighted by distance, and a story
place that is one of those towns (within ~3 km) takes the town's own symbol position, so the drawing sits on the map's
own names. Usage: python tools/battle_build.py [src dir] [--skip id,id]"""
import glob
import json
import math
import os
import sys

sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
J = lambda *p: os.path.join(ROOT, *p)


def load(p):
    with open(p, encoding='utf-8') as f:
        return json.load(f)


GEO = load(J('vectors', 'georef.json'))['inverse']['coeffs']


def ll2px(lon, lat):
    u, v = (lon - 24) / 4, (lat - 41) / 4
    t = [1, u, v, u * u, u * v, v * v]
    return (sum(k * x for k, x in zip(GEO['px_x'], t)), sum(k * x for k, x in zip(GEO['px_y'], t)))


# anchors: printed towns with known lon/lat and their symbol on the map
towns = {}
for f in load(J('vectors', 'towns.geojson'))['features']:
    for lid in f['properties'].get('label_ids') or []:
        towns.setdefault(lid, f['geometry']['coordinates'])
ANCH = []
for p in load(J('history', 'places.json')):
    if p.get('lat') is None or p.get('lon') is None or not p.get('identified', True):
        continue
    xy = towns.get(p.get('label_id')) or p.get('xy')
    if not xy:
        continue
    gx, gy = ll2px(p['lon'], p['lat'])
    ANCH.append({'lon': p['lon'], 'lat': p['lat'], 'x': xy[0], 'y': xy[1], 'rx': xy[0] - gx, 'ry': xy[1] - gy,
                 'name': p.get('name_on_map'), 'town': p.get('label_id') in towns})


def fold(t):
    import unicodedata
    return ''.join(c for c in unicodedata.normalize('NFD', str(t or '').lower()) if not unicodedata.combining(c)).replace('ς', 'σ')


def same_town(town, name):
    """The story place is the printed town: the first main word of its name (outside brackets, past a short prefix such
    as «Άνω») starts as the town's name does («Βέροια» / «Βέρροια», «Άνω Τζουμαγιά» / «Τζουμαγιά»,
    but not «Άγιος Ιωάννης» / «Ιωάννινα»)."""
    import re
    words = [w for w in re.split(r'[\s\-–]+', re.sub(r'\(.*?\)', ' ', fold(name))) if len(w) > 3]
    return bool(words) and words[0][:3] == fold(town)[:3]


def make_proj(pts):
    """A projector for one battlefield. The printed map is drawn freely at this scale (towns are spaced for legibility:
    Ioannina-Bizani is ~1.7x its true distance), so the georeference alone puts a battle tens of pixels off its
    printed names. Around the battlefield's centre the georeferenced positions are mapped onto the printed towns by
    a weighted similarity (scale, rotation, shift), then pulled the rest of the way onto any printed town close by;
    a story place that is a printed town takes the town's symbol."""
    clat = sum(q[1] for q in pts) / len(pts)
    cl = math.cos(math.radians(clat))
    clon = sum(q[0] for q in pts) / len(pts)
    rad = max([math.hypot((q[0] - clon) * cl, q[1] - clat) for q in pts] + [0])
    sig = max(.22, rad * 1.3)
    dist = lambda a, lon, lat: math.hypot((a['lon'] - lon) * cl, a['lat'] - lat)
    W = [(math.exp(-(dist(a, clon, clat) / sig) ** 2), a) for a in ANCH]
    W = [(w, a) for w, a in sorted(W, key=lambda t: -t[0])[:10] if w > 1e-4]
    # weighted similarity: [x', y'] = [[p, -q], [q, p]] [x, y] + [tx, ty], solved about the weighted centroids
    sw = sum(w for w, _ in W)
    G = [(w, ll2px(a['lon'], a['lat']), (a['x'], a['y'])) for w, a in W]
    gx = sum(w * g[0] for w, g, _ in G) / sw; gy = sum(w * g[1] for w, g, _ in G) / sw
    mx = sum(w * m[0] for w, _, m in G) / sw; my = sum(w * m[1] for w, _, m in G) / sw
    num_p = sum(w * ((g[0] - gx) * (m[0] - mx) + (g[1] - gy) * (m[1] - my)) for w, g, m in G)
    num_q = sum(w * ((g[0] - gx) * (m[1] - my) - (g[1] - gy) * (m[0] - mx)) for w, g, m in G)
    den = sum(w * ((g[0] - gx) ** 2 + (g[1] - gy) ** 2) for w, g, _ in G)
    P_, Q_ = (num_p / den, num_q / den) if den > 1e-6 and len(G) >= 2 else (1.0, 0.0)
    sc = math.hypot(P_, Q_)
    if not .6 < sc < 3.0:                     # a degenerate fit: shift only
        P_, Q_ = 1.0, 0.0
    sim = lambda x, y: (P_ * (x - gx) - Q_ * (y - gy) + mx, Q_ * (x - gx) + P_ * (y - gy) + my)
    # what is left at each printed town after the fit: pulled in near it (within ~8 km)
    res = [(a, a['x'] - sim(*ll2px(a['lon'], a['lat']))[0], a['y'] - sim(*ll2px(a['lon'], a['lat']))[1]) for _, a in W]

    def proj(lon, lat, snap=True, name='', kind=''):
        # only a town or village that is the printed town itself (close, and its name starts alike: a neighbouring
        # village keeps its own position, pulled near the printed town by the residual)
        if snap and kind in ('town', 'village', 'city', ''):
            best = min(ANCH, key=lambda a: dist(a, lon, lat))
            if best['town'] and dist(best, lon, lat) < .03 and same_town(best['name'], name):
                return [round(best['x'], 1), round(best['y'], 1)], best['name']
        x, y = sim(*ll2px(lon, lat))
        ws = [(3 * math.exp(-(dist(a, lon, lat) / .07) ** 2), rx, ry) for a, rx, ry in res]
        t = 1 + sum(w for w, _, _ in ws)
        x += sum(w * rx for w, rx, _ in ws) / t; y += sum(w * ry for w, _, ry in ws) / t
        return [round(x, 1), round(y, 1)], None
    proj.info = f'fit on {len(W)} towns, scale {sc:.2f}'
    proj.fit = (P_, Q_, gx, gy, mx, my, [(a['lon'], a['lat'], rx, ry) for a, rx, ry in res], cl)   # 3.27: terrain_build.py
    return proj


W_POINT = {'fort', 'redoubt', 'battery', 'blockhouse', 'castle', 'tower', 'barracks'}
W_LINE = {'trench', 'wall', 'wire', 'boom', 'mines'}
W_SHAPE = {'fort': 'polygon', 'redoubt': 'square', 'battery': 'crescent', 'castle': 'irregular', 'blockhouse': 'square', 'tower': 'round', 'barracks': 'rect'}
W_TEXT = ('guns_el', 'built_el', 'garrison_el', 'desc_el')


def build_works(sid, P, to_px, nsteps, probs):
    """The story's works on the map: a point work's place, size (map px) and facing (degrees clockwise from the map's
    up), a line work's route; its steps 0-based."""
    f = J('history', 'battle_stories', 'works', sid + '.json')
    if not os.path.exists(f):
        return []
    d = load(f)
    out = []
    for w in d.get('works') or []:
        k, wid = w.get('kind'), w.get('id')
        if k not in W_POINT | W_LINE or not wid or not w.get('name_el'):
            probs.append(f'work {wid}: kind {k!r} or name missing')
            continue
        o = {'id': wid, 'kind': k, 'name_el': w['name_el'].strip()}
        for key in ('side', 'material'):
            if w.get(key):
                o[key] = w[key]
        for key in W_TEXT:
            if w.get(key) and str(w[key]).strip():
                o[key] = str(w[key]).strip()
        if w.get('certain') is False:
            o['approx'] = True
        if k in W_POINT:
            if w.get('at'):
                if w['at'] not in P:
                    probs.append(f'work {wid}: unknown place {w["at"]}')
                    continue
                xy = P[w['at']]
                lon, lat = next(((float(p['lon']), float(p['lat'])) for p in load(J('history', 'battle_stories', 'src', sid + '.json'))['places'] if p['id'] == w['at']))
            elif w.get('lon') is not None and w.get('lat') is not None:
                lon, lat = float(w['lon']), float(w['lat'])
                xy = to_px(lon, lat, False)[0]
            else:
                probs.append(f'work {wid}: no place')
                continue
            # the local scale and the map's north: a point 500 m north and 500 m east
            n = to_px(lon, lat + 500 / 111320, False)[0]
            e = to_px(lon + 500 / (111320 * math.cos(math.radians(lat))), lat, False)[0]
            ppm = (math.hypot(n[0] - xy[0], n[1] - xy[1]) + math.hypot(e[0] - xy[0], e[1] - xy[1])) / 1000
            north = math.degrees(math.atan2(n[0] - xy[0], -(n[1] - xy[1])))
            o['xy'] = xy
            o['shape'] = w.get('shape') or W_SHAPE.get(k, 'square')
            o['size'] = round(max(float(w.get('size_m') or 0), 20) * ppm, 2)
            if w.get('face_deg') is not None:
                o['rot'] = round((float(w['face_deg']) + north) % 360, 1)
        else:
            path = w.get('path') or []
            pts = []
            for q in path:
                if isinstance(q, str):
                    if q in P:
                        pts.append(P[q])
                elif isinstance(q, (list, tuple)) and len(q) >= 2:
                    pts.append(to_px(float(q[0]), float(q[1]), False)[0])
            if len(pts) < 2:
                probs.append(f'work {wid}: path of {len(pts)} points')
                continue
            o['pts'] = pts
        fs = w.get('from_step')
        if fs:
            o['from'] = max(0, min(nsteps - 1, int(fs) - 1))
        fate = []
        for x in w.get('fate') or []:
            if x.get('state') in ('captured', 'destroyed', 'abandoned', 'damaged', 'built') and x.get('step'):
                fate.append({'i': max(0, min(nsteps - 1, int(x['step']) - 1)), 'state': x['state']} | {kk: x[kk] for kk in ('by', 'note_el') if x.get(kk)})
        if fate:
            o['fate'] = sorted(fate, key=lambda x: x['i'])
            b = [x['i'] for x in fate if x['state'] == 'built']
            if b and 'from' not in o:
                o['from'] = min(b)
        out.append(o)
    return out


def build(src):
    d = load(src)
    sid = d['id']
    P, snapped, TOWN = {}, [], set()
    allpts = [(float(p['lon']), float(p['lat'])) for p in d.get('places', [])]
    allpts += [(float(u['lon']), float(u['lat'])) for s in d.get('steps', []) for u in s.get('units', []) if u.get('lon') is not None]
    to_px = make_proj(allpts)
    snapped.append(to_px.info)
    for p in d.get('places', []):
        xy, town = to_px(float(p['lon']), float(p['lat']), True, p.get('name_el', ''), p.get('kind', ''))
        P[p['id']] = xy
        if town:
            snapped.append(f"{p['name_el']}={town}")
            TOWN.add(p['id'])
    probs = []

    def pt(o, what):
        if o.get('at'):
            if o['at'] not in P:
                probs.append(f'{what}: unknown place {o["at"]}')
                return None
            return P[o['at']]
        if o.get('lon') is not None and o.get('lat') is not None:
            return to_px(float(o['lon']), float(o['lat']), snap=False)[0]
        probs.append(f'{what}: no position')
        return None

    def pts(o, what):
        if o.get('via'):
            out = []
            for k in o['via']:
                if k in P:
                    out.append(P[k])
                else:
                    probs.append(f'{what}: unknown place {k}')
            return out
        return [to_px(float(a), float(b), snap=False)[0] for a, b in o.get('path') or []]

    # 3.27: for the unit card: where a unit stands and where a move goes, by the story's own place names, and how long
    LL = {p['id']: (float(p['lon']), float(p['lat']), p.get('name_el', ''), p.get('kind', '')) for p in d.get('places', [])}

    def km(a, b):
        cl = math.cos(math.radians((a[1] + b[1]) / 2))
        return math.hypot((a[0] - b[0]) * cl, a[1] - b[1]) * 111.2

    def near(lon, lat, lim=3.0):
        best = min(LL.values(), key=lambda q: km(q, (lon, lat)), default=None)
        return best[2] if best and best[2] and km(best, (lon, lat)) <= lim else None

    def move_info(m):
        if m.get('via'):
            q = [LL[k] for k in m['via'] if k in LL]
            ll, names = [(a[0], a[1]) for a in q], [a[2] for a in q]
        else:
            ll = [(float(a), float(b)) for a, b in m.get('path') or []]
            names = [near(*ll[0]), *[None] * max(0, len(ll) - 2), near(*ll[-1])] if ll else []
        if len(ll) < 2:
            return {}
        o = {'km': round(sum(km(ll[i], ll[i + 1]) for i in range(len(ll) - 1)), 1)}
        if names[0]:
            o['from_el'] = names[0]
        if names[-1]:
            o['to_el'] = names[-1]
        mid = [x for x in names[1:-1] if x and x not in (names[0], names[-1])]
        if mid:
            o['via_el'] = list(dict.fromkeys(mid))[:3]
        return o

    steps = []
    for n, s in enumerate(d.get('steps', [])):
        units = []
        for u in s.get('units', []):
            xy = pt(u, f'step {n + 1} unit {u.get("id")}')
            if xy:
                at = LL[u['at']][2] if u.get('at') in LL else near(float(u['lon']), float(u['lat']), 2.5) if u.get('lon') is not None else None
                units.append({k: u[k] for k in ('id', 'side', 'name_el', 'type', 'echelon', 'status') if u.get(k)} | {'xy': xy} | ({'at_el': at} if at else {}))
        moves = []
        for m in s.get('moves', []):
            q = pts(m, f'step {n + 1} move {m.get("unit")}')
            if len(q) >= 2:
                moves.append({k: m[k] for k in ('unit', 'side', 'kind', 'desc_el') if m.get(k)} | {'pts': q} | move_info(m))
        lines = []
        for li in s.get('lines', []):
            q = pts(li, f'step {n + 1} line')
            if len(q) >= 2:
                lines.append({k: li[k] for k in ('side', 'kind') if li.get(k)} | {'pts': q})
        hot = [k for k in s.get('hot', []) if k in P]
        # 3.24: what each side holds at the end of the step (with the units and the fronts, it decides the shaded ground)
        held = []
        for side, ids in (s.get('held') or {}).items():
            for k in ids or []:
                if k in P:
                    held.append({'side': side, 'xy': P[k]})
                else:
                    probs.append(f'step {n + 1} held: unknown place {k}')
        # the frame: the step's own list, else everything drawn in the step
        # (an authored frame grows to take in the units and arrows near it: at most 1.6 times its size, so a far
        # arrow's start, e.g. a column coming from Veroia, does not pull the battlefield out of sight)
        drawn = [u['xy'] for u in units] + [p for m in moves for p in m['pts']] + [p for li in lines for p in li['pts']] + [P[k] for k in hot]
        fp = [P[k] for k in s.get('frame', []) if k in P] or drawn
        if fp:
            xs, ys = [p[0] for p in fp], [p[1] for p in fp]
            x0, y0, x1, y1 = min(xs), min(ys), max(xs), max(ys)
            cx, cy, w, h = (x0 + x1) / 2, (y0 + y1) / 2, max(x1 - x0, 70) * .8, max(y1 - y0, 50) * .8
            for q in drawn:
                if abs(q[0] - cx) <= w and abs(q[1] - cy) <= h:
                    x0, y0, x1, y1 = min(x0, q[0]), min(y0, q[1]), max(x1, q[0]), max(y1, q[1])
            cx, cy, w, h = (x0 + x1) / 2, (y0 + y1) / 2, max(x1 - x0, 70) * 1.25, max(y1 - y0, 50) * 1.25
            frame = [round(cx - w / 2), round(cy - h / 2), round(cx + w / 2), round(cy + h / 2)]
        else:
            frame = None
        step = {k: s[k] for k in ('date_os', 'date_os_end', 'time', 'time_el', 'title_el', 'text_el') if s.get(k)}
        step.update(units=units, moves=moves, lines=lines, hot=hot, frame=frame)
        if held:
            step['held'] = held
        steps.append(step)
    # the places shown as small names: those the story uses
    used = set()
    for s in d.get('steps', []):
        used |= {u.get('at') for u in s.get('units', [])} | {k for m in s.get('moves', []) for k in m.get('via') or []}
        used |= {k for li in s.get('lines', []) for k in li.get('via') or []} | set(s.get('hot', [])) | set(s.get('frame', []))
        used |= {k for ids in (s.get('held') or {}).values() for k in ids or []}
    places = [{'id': p['id'], 'name_el': p['name_el'], 'kind': p.get('kind', ''), 'xy': P[p['id']]} | ({'approx': True} if p.get('approx') else {}) | ({'town': True} if p['id'] in TOWN else {})
              for p in d.get('places', []) if p['id'] in P and p['id'] in used]
    out = {k: d[k] for k in ('title_el', 'subtitle_el', 'cover_el', 'war', 'event_ids', 'card_id', 'sides', 'sources') if d.get(k) is not None}
    out.update(id='bs_' + sid, kind='battle', places=places, steps=steps)
    # 3.27: the units' cards (researched), for the units the steps use
    uids = {u['id'] for s in steps for u in s['units'] if u.get('id')}
    RK = ('full_el', 'parent_el', 'commander_el', 'strength_el', 'origin_el', 'role_el')
    roster = {k: {f: str(v[f]).strip() for f in RK if v.get(f) and str(v[f]).strip()} for k, v in (d.get('roster') or {}).items() if k in uids and isinstance(v, dict)}
    roster = {k: v for k, v in roster.items() if v}
    if roster:
        out['roster'] = roster
    # 3.28: the fortifications (works), researched into history/battle_stories/works/<id>.json
    works = build_works(sid, P, to_px, len(steps), probs)
    if works:
        out['works'] = works
    # 3.24: where the map's battle symbol goes: the story's own site, else the place most often marked hot, else the
    # middle of the first step's frame
    hots = [k for s in d.get('steps', []) for k in s.get('hot', []) if k in P]
    site = d.get('site') if d.get('site') in P else max(set(hots), key=hots.count) if hots else None
    if site:
        out['site'] = P[site]
    elif steps and steps[0].get('frame'):
        f = steps[0]['frame']
        out['site'] = [round((f[0] + f[2]) / 2, 1), round((f[1] + f[3]) / 2, 1)]
    return out, probs, snapped


def main():
    args = sys.argv[1:]
    skip = set()
    if '--skip' in args:            # --skip a,b: sources still being written
        k = args.index('--skip'); skip = set(args[k + 1].split(',')); del args[k:k + 2]
    src = args[0] if args else J('history', 'battle_stories', 'src')
    files = [f for f in sorted(glob.glob(os.path.join(src, '*.json'))) if os.path.basename(f)[:-5] not in skip]
    # by date, first war then second
    order = ['montenegro_opening', 'sarantaporo', 'kumanovo', 'kirk_kilisse', 'kardzhali_merhamli', 'katerini', 'giannitsa',
             'lule_burgas', 'nicopolis', 'prilep', 'sorovich', 'pente_pigadia', 'arnissa', 'monastir', 'catalca', 'kaliakra', 'lesbos',
             'chios', 'driskos', 'elli', 'scutari', 'lemnos', 'bizani', 'gallipoli', 'adrianople', 'pangaion', 'bregalnica',
             'kilkis_lachanas', 'doiran', 'knjazevac', 'sidirokastro', 'kalimantsi', 'kresna', 'vidin']
    files.sort(key=lambda f: order.index(os.path.basename(f)[:-5]) if os.path.basename(f)[:-5] in order else 99)
    stories, bad = [], 0
    for f in files:
        try:
            s, probs, snapped = build(f)
        except Exception as e:  # noqa: BLE001 - report and go on with the others
            print(f'{os.path.basename(f)}: FAILED {e}')
            bad += 1
            continue
        stories.append(s)
        print(f'{os.path.basename(f)}: {len(s["steps"])} steps, {len(s["places"])} places; on printed towns: {", ".join(snapped) or "none"}')
        for p in probs:
            print('   ', p)
    with open(J('history', 'battle_stories.json'), 'w', encoding='utf-8') as fo:
        json.dump({'version': 1, 'note': 'Battle stories (tools/battle_build.py from history/battle_stories/src). Dates are Old Style; map pixels.', 'stories': stories}, fo, ensure_ascii=False, separators=(',', ':'))
    print(f'{len(stories)} stories written')
    # 3.24: a battle symbol on the map for each story whose battle the printed map does not mark (carto.js adds these to
    # the battles layer, as features not on the print)
    printed = set()
    for fn in ('battles', 'naval_battles'):
        for f in load(J('vectors', fn + '.geojson'))['features']:
            printed |= set(f['properties'].get('event_ids') or [])
    feats = []
    for st in stories:
        ids = [i for i in [st.get('card_id')] + list(st.get('event_ids') or []) if i]
        if not st.get('site') or printed & set(ids):
            continue
        naval = all(u.get('type') in ('ship', 'fleet') for s in st['steps'] for u in s['units'])
        feats.append({'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': st['site']},
                      'properties': {'layer': 'naval_battles' if naval else 'battles', 'name': st['title_el'].split(':')[0].strip(),
                                     'kind': 'added: not on the print (battle story)', 'printed': False, 'war': st.get('war'),
                                     'event_ids': list(dict.fromkeys(ids))}})
    with open(J('history', 'battle_sites.geojson'), 'w', encoding='utf-8') as fo:
        json.dump({'type': 'FeatureCollection', 'note': 'Battle symbols not on the print, for the battle stories (tools/battle_build.py). Map pixels.',
                   'features': feats}, fo, ensure_ascii=False, separators=(',', ':'))
    print(f'{len(feats)} added battle symbols: {", ".join(f["properties"]["name"] for f in feats) or "none"}')
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
