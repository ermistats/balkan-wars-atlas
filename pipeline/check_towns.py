"""check_towns.py: is every town's dot where the town is?

For each town with a known longitude and latitude, an affine map is fitted to its 14 nearest neighbours (the three worst
dropped) and predicts where its dot should be. A dot far off, sitting at the wrong end of its own name, was matched to the
wrong side of the word: the script proposes the other end.

  python pipeline/check_towns.py [how many to list, default 50]      reads only files of this repository"""

import json
import math
import os
import sys

import numpy as np

os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
D = json.load(open('history/dossiers.json', encoding='utf-8'))
by_label = {}
for k, d in D.items():
    for i in d.get('label_ids') or []:
        by_label.setdefault(i, []).append(k)
SKIP = ('region', 'country', 'sea', 'river', 'mountain', 'lake', 'gulf', 'island_group')
T = json.load(open('vectors/towns.geojson', encoding='utf-8'))
pts = []
for n, f in enumerate(T['features']):
    p = f['properties']
    if p.get('area', 'main') != 'main':
        continue
    keys = sorted({k for i in p.get('label_ids') or [] for k in by_label.get(i, [])})
    keys = [k for k in keys if D[k].get('lat') is not None and D[k].get('type') not in SKIP]
    x, y = f['geometry']['coordinates']
    for k in keys:
        lat = D[k]['lat']
        lon = D[k]['lon']
        pts.append(dict(n=n, name=p['name'], k=k, x=x, y=y, lon=lon, lat=lat, multi=len(keys) > 1))
P = np.array([[q['x'], q['y']] for q in pts])
L = np.array([[q['lon'] * math.cos(math.radians(41)), q['lat']] for q in pts])
res = []
for i, q in enumerate(pts):
    d = np.hypot(*(P - P[i]).T)
    d[i] = 1e18
    # also exclude same-town entries
    for j, r in enumerate(pts):
        if r['n'] == q['n']:
            d[j] = 1e18
    idx = list(np.argsort(d)[:14])
    for it in range(4):
        A = np.c_[L[idx], np.ones(len(idx))]
        M, *_ = np.linalg.lstsq(A, P[idx], rcond=None)
        r = np.hypot(*(A @ M - P[idx]).T)
        if it < 3:
            idx.pop(int(np.argmax(r)))
    pr = np.r_[L[i], 1] @ M
    res.append(
        (
            round(float(np.hypot(*(pr - P[i])))),
            q['n'],
            q['name'],
            q['k'],
            [round(q['x']), round(q['y'])],
            [round(float(pr[0])), round(float(pr[1]))],
            round(float(np.median(r))),
        )
    )
for r in sorted(res, reverse=True)[: int(sys.argv[1]) if len(sys.argv) > 1 else 50]:
    print(*r)
L = json.load(open('labels.json', encoding='utf-8'))
LB = {l['id']: l for l in L}


def bd(b, x, y):
    dx = max(b[0] - x, 0, x - b[2])
    dy = max(b[1] - y, 0, y - b[3])
    return round(math.hypot(dx, dy))


print('dots at the wrong end of their name:')
fixes = {}
for r in sorted(res, reverse=True):
    if r[0] < 140:
        break
    n = r[1]
    f = T['features'][n]
    p = f['properties']
    ids = p.get('label_ids') or []
    if n in fixes:
        continue
    boxes = [LB[i]['b'] for i in ids if i in LB]
    if not boxes:
        continue
    b = boxes[0] if len(ids) == 1 else None
    if b is None:
        continue
    cx, cy = r[4]
    px, py = r[5]
    if bd(b, cx, cy) > 12 or b[2] - b[0] < 150:
        continue
    mid = (b[0] + b[2]) / 2
    cur, want = ('L' if cx < mid else 'R'), ('L' if px < mid else 'R')
    if cur == want:
        continue
    ym = (b[1] + b[3]) / 2
    nx = b[0] - 18 if want == 'L' else b[2] + 18
    fixes[n] = [round(nx), round(ym)]
    print(n, r[2], r[0], 'cur', r[4], '->', fixes[n], 'pred', r[5])
if not fixes:
    print('none')
