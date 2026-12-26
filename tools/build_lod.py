"""build_lod.py: lighter copies of the heavy layers, for the far zoom levels.

Simplifying each shape on its own opens slits between neighbours, because a border shared by two states loses different
points on each side. So:
  1. every vertex remembers which rings use it; a vertex where that set changes is a node and never moves;
  2. each run between two nodes is simplified once, with Douglas-Peucker, in one canonical direction, so both neighbours
     get the same points back.
Tolerances are 1.4 and 4 map pixels, used below scale 0.35 and 0.13: about half a screen pixel of error.

  python tools/build_lod.py            writes vectors/lod/<file>, the same features in the same order as the source:
                                       {"src", "n", "tol": [t1, t2], "f": [{"b": bbox, "g": [coords@t1, coords@t2]}, ...]}
  python tools/build_lod.py --check    compares with what is there and writes nothing"""

import json
import math
import os
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
CHECK = '--check' in sys.argv
TOLS = [1.4, 4.0]
SKIP_LAYERS = {'borders', 'advances', 'towns', 'battles', 'landings', 'naval_battles', 'frame', 'graticule'}


def rings_of(g):
    t, c = g['type'], g['coordinates']
    if t == 'Polygon':
        return [(r, True) for r in c]
    if t == 'MultiPolygon':
        return [(r, True) for p in c for r in p]
    if t == 'LineString':
        return [(c, False)]
    if t == 'MultiLineString':
        return [(r, False) for r in c]
    return []


def rebuild(g, new_rings):
    t, it = g['type'], iter(new_rings)
    if t == 'Polygon':
        return [next(it) for _ in g['coordinates']]
    if t == 'MultiPolygon':
        return [[next(it) for _ in p] for p in g['coordinates']]
    if t == 'LineString':
        return next(it)
    if t == 'MultiLineString':
        return [next(it) for _ in g['coordinates']]


def key(p):
    return (round(p[0], 2), round(p[1], 2))


def dp(pts, tol):
    n = len(pts)
    if n < 3:
        return list(pts)
    keep = [False] * n
    keep[0] = keep[-1] = True
    st = [(0, n - 1)]
    while st:
        a, b = st.pop()
        ax, ay = pts[a]
        bx, by = pts[b]
        dx, dy = bx - ax, by - ay
        L = math.hypot(dx, dy)
        best, bi = -1, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            d = abs(dy * (px - ax) - dx * (py - ay)) / L if L > 0 else math.hypot(px - ax, py - ay)
            if d > best:
                best, bi = d, i
        if best > tol:
            keep[bi] = True
            st.append((a, bi))
            st.append((bi, b))
    return [p for p, k in zip(pts, keep) if k]


def canon_dp(run, tol):
    r = [tuple(p) for p in run]
    rev = r[::-1]
    if rev < r:
        return dp(rev, tol)[::-1]
    return dp(r, tol)


def build(items, tol):
    """items: list of (ring_id, pts, closed). returns {ring_id: simplified pts}"""
    occ = {}
    clean = {}
    for rid, pts, closed in items:
        q = []
        for p in pts:
            p = (float(p[0]), float(p[1]))
            if not q or key(q[-1]) != key(p):
                q.append(p)
        if closed and len(q) > 1 and key(q[0]) == key(q[-1]):
            q.pop()  # open the ring
        clean[rid] = (q, closed)
        for p in q:
            occ.setdefault(key(p), set()).add(rid)
    out = {}
    for rid, (q, closed) in clean.items():
        n = len(q)
        if n < (4 if closed else 3):
            out[rid] = [list(p) for p in q] + ([list(q[0])] if closed and q else [])
            continue
        sig = [frozenset(occ[key(p)]) for p in q]
        fixed = [False] * n
        for i in range(n):
            if closed:
                pi, ni = (i - 1) % n, (i + 1) % n
            else:
                if i == 0 or i == n - 1:
                    fixed[i] = True
                    continue
                pi, ni = i - 1, i + 1
            if sig[pi] != sig[i] or sig[ni] != sig[i]:
                fixed[i] = True
        idx = [i for i in range(n) if fixed[i]]
        if closed and not idx:
            # isolated ring: split at the vertex farthest from the first one
            far = max(range(n), key=lambda i: (q[i][0] - q[0][0]) ** 2 + (q[i][1] - q[0][1]) ** 2)
            idx = [0, far]
        res = []
        if closed:
            for k in range(len(idx)):
                a, b = idx[k], idx[(k + 1) % len(idx)]
                run = q[a : b + 1] if b > a else q[a:] + q[: b + 1]
                s = canon_dp(run, tol)
                res.extend(s[:-1])
            if len(res) < 3:
                res = q  # never lose a ring
            res = res + [res[0]]
        else:
            for k in range(len(idx) - 1):
                s = canon_dp(q[idx[k] : idx[k + 1] + 1], tol)
                res.extend(s[:-1] if k < len(idx) - 2 else s)
        out[rid] = [[round(x, 1), round(y, 1)] for x, y in res]
    return out


def bbox(g):
    xs, ys = [], []
    for r, _ in rings_of(g):
        for p in r:
            xs.append(p[0])
            ys.append(p[1])
    return [min(xs), min(ys), max(xs), max(ys)] if xs else None


def process(files, out_dir, label):
    """files: list of (path, outname). All files of one set share one topology."""
    srcs = []
    for path, name in files:
        try:
            gj = json.load(open(path, encoding='utf-8'))
        except Exception as e:
            print('skip', path, e)
            continue
        if isinstance(gj, dict) and isinstance(gj.get('features'), list):
            srcs.append((path, name, gj))
    os.makedirs(out_dir, exist_ok=True)
    per_tol = []
    for tol in TOLS:
        items = []
        for si, (path, name, gj) in enumerate(srcs):
            for fi, f in enumerate(gj.get('features') or []):
                g = f and f.get('geometry')
                if not g:
                    continue
                for ri, (r, closed) in enumerate(rings_of(g)):
                    items.append(((si, fi, ri), r, closed))
        per_tol.append(build(items, tol))
    tot0 = tot1 = tot2 = 0
    for si, (path, name, gj) in enumerate(srcs):
        fl = []
        for fi, f in enumerate(gj.get('features') or []):
            g = f and f.get('geometry')
            if not g or not rings_of(g):
                fl.append(None)
                continue
            rs = rings_of(g)
            n0 = sum(len(r) for r, _ in rs)
            levels = []
            for m in per_tol:
                nr = [m[(si, fi, ri)] for ri in range(len(rs))]
                levels.append(rebuild(g, nr))
            n1 = sum(len(x) for x in [m[(si, fi, ri)] for ri in range(len(rs)) for m in per_tol[:1]])
            n2 = sum(len(x) for x in [m[(si, fi, ri)] for ri in range(len(rs)) for m in per_tol[1:]])
            tot0 += n0
            tot1 += n1
            tot2 += n2
            fl.append({'b': bbox(g), 'g': levels})
        s = json.dumps({'src': os.path.basename(path), 'n': len(fl), 'tol': TOLS, 'f': fl}, separators=(',', ':'))
        dst = os.path.join(out_dir, name)
        if CHECK:
            with open(dst, encoding='utf-8') as f:
                print(name, 'same' if json.load(f) == json.loads(s) else 'DIFFERENT')
        else:
            with open(dst, 'w', encoding='utf-8') as f:
                f.write(s)
    print(label, 'vertices', tot0, '->', tot1, '->', tot2)


def manifest_files(d):
    try:
        man = json.load(open(os.path.join(ROOT, d, 'manifest.json'), encoding='utf-8'))
    except Exception:
        return []
    out = []
    for m in man if isinstance(man, list) else []:
        if not m or not str(m.get('file', '')).endswith('.geojson'):
            continue
        lay = str(m.get('layer', ''))
        if lay in SKIP_LAYERS:
            continue
        out.append((os.path.join(ROOT, d, m['file']), m['file']))
    return out


process(manifest_files('vectors'), os.path.join(ROOT, 'vectors', 'lod'), 'vectors')
