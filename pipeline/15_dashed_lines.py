"""15_dashed_lines.py: routes printed as dashes and dots: the Ottoman, Montenegrin and Romanian armies.

A dashed line is a row of blobs of one size and shape. The dashes are picked by the sides of their smallest rotated
rectangle, grown until they touch, and the result is thinned and traced like any other line. Dots are kept when they have
two to six neighbours within 17 px; clusters too ragged to trace fall back to the longest path of their minimum spanning
tree.

  out: work/dashed.json, {army: [[x, y], ...] per line}"""

import json

import cv2
import numpy as np

from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components, minimum_spanning_tree, shortest_path
from scipy.spatial import cKDTree

from common import WORK, lab, labels
from tracer import build_chains, edge_len, join_gaps, skeleton_graph

lb = lab()
LBall = [l for l in labels() if l['a'] == 'main' and l['c'] in 'CDPRMSILEBG']


def region_dark(x0, y0, x1, y1, Lmax=58, bmax=24):
    t = lb[y0:y1, x0:x1].astype(np.int16)
    L = t[..., 0] * 100 / 255
    a = t[..., 1] - 128
    b = t[..., 2] - 128
    return ((L < Lmax) & (np.abs(a) < 14) & (b < bmax)).astype(np.uint8)


def label_sub(x0, y0, x1, y1, pad=3):
    m = np.zeros((y1 - y0, x1 - x0), np.uint8)
    for l in LBall:
        a, b, c, d = l['b']
        if c < x0 or a > x1 or d < y0 or b > y1:
            continue
        m[max(0, b - pad - y0) : max(0, d + pad - y0), max(0, a - pad - x0) : max(0, c + pad - x0)] = 1
    return m


def comps(m):
    n, cl, st, cen = cv2.connectedComponentsWithStats(m, connectivity=8)
    return n, cl, st, cen


def rect_dims(cl, i, st):
    x, y, w, h, a = st[i]
    ys, xs = np.nonzero(cl[y : y + h, x : x + w] == i)
    if len(xs) < 5:
        return 0, 0, 0
    (cx, cy), (rw, rh), ang = cv2.minAreaRect(np.stack([xs, ys], 1).astype(np.float32))
    return max(rw, rh), min(rw, rh), a


def chains_from_points(mask_shape, pts, rad, offset, maxgap=30, spur=25):
    m = np.zeros(mask_shape, np.uint8)
    for x, y in pts:
        cv2.circle(m, (int(x), int(y)), rad, 1, -1)
    edges, nodes = skeleton_graph(m)
    ch = build_chains(edges, nodes, spur=spur)
    J = join_gaps(ch, maxgap=maxgap)
    for c in J:
        c['pts'] = c['pts'] + np.array(offset, float)
    return J, m


out = {}
# ---------- Ottoman, dashed (eastern Thrace)
x0, y0, x1, y1 = 8700, 4200, 11400, 6000
dm = region_dark(x0, y0, x1, y1, 60, 30)
dm = cv2.morphologyEx(dm, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (10, 10)))
n, cl, st, cen = comps(dm)
dash = []
dlen = {}
for i in range(1, n):
    if not (150 <= st[i, 4] <= 1300):
        continue
    L, Wd, a = rect_dims(cl, i, st)
    if 30 <= L <= 90 and 9 <= Wd <= 19 and L / Wd >= 2.2:
        dash.append(i)
        dlen[i] = L
keep = np.isin(cl, dash).astype(np.uint8)
mc = cv2.dilate(keep, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (25, 25)))
edges, nodes = skeleton_graph(mc)
ch = build_chains(edges, nodes, spur=40)
J = join_gaps(ch, maxgap=45)
for c in J:
    c['pts'] = c['pts'] + np.array([x0, y0], float)
    c['ndash'] = None
# count dashes along each chain
for c in J:
    p = (c['pts'] - [x0, y0]).astype(int)
    ids = set()
    for x, y in p[::3]:
        sub = cl[max(0, y - 8) : y + 9, max(0, x - 8) : x + 9]
        for v in np.unique(sub):
            if v in dash:
                ids.add(int(v))
    c['ndash'] = len(ids)
    c['dmean'] = float(np.mean([dlen[i] for i in ids])) if ids else 0
J = [c for c in J if c['ndash'] >= 3 and edge_len(c['pts']) >= 120 and c['dmean'] >= 30]
print(
    'ottoman',
    [
        (
            int(edge_len(c['pts'])),
            c['ndash'],
            int(c['dmean']),
            c['pts'][0].astype(int).tolist(),
            c['pts'][-1].astype(int).tolist(),
        )
        for c in J
    ],
)
out['ottoman'] = J


# ---------- Montenegrin and Romanian: rows of short ticks
def dotted(x0, y0, x1, y1, name, Lmax=48, rel=40):
    t = lb[y0:y1, x0:x1]
    L8 = np.ascontiguousarray(t[..., 0])
    a8 = t[..., 1].astype(np.int16) - 128
    bg = cv2.medianBlur(L8, 31).astype(np.int16)
    dm = (((bg - L8.astype(np.int16)) > rel) & (np.abs(a8) < 15)).astype(np.uint8)
    dm = cv2.morphologyEx(dm, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))
    lsub = label_sub(x0, y0, x1, y1)
    dm[lsub > 0] = 0
    n, cl, st, cen = cv2.connectedComponentsWithStats(dm, connectivity=8)
    ok = (st[:, 4] >= 8) & (st[:, 4] <= 160) & (np.maximum(st[:, 2], st[:, 3]) <= 20)
    ok[0] = False
    pts = cen[ok]
    res = []
    op = np.zeros_like(dm)
    if len(pts) > 5:
        tr = cKDTree(pts)
        cnt = np.array([len(tr.query_ball_point(p, 17)) - 1 for p in pts])
        pts = pts[(cnt >= 2) & (cnt <= 6)]
        J, op = chains_from_points(dm.shape, pts, 10, (x0, y0), maxgap=70, spur=30)
        tr = cKDTree(pts + [x0, y0])
        for c in J:
            q = c['pts']
            Lc = edge_len(q)
            if Lc < 80:
                continue
            near = set()
            for p in q[::3]:
                near.update(tr.query_ball_point(p, 9))
            c['rate'] = len(near) / Lc * 100
            c['cov'] = len(near)
            if len(near) >= 8 and c['rate'] >= 4.5:
                res.append(c)
    # fallback: MST diameter paths of tick clusters not covered by accepted chains
    if len(pts) > 5:
        P = pts + [x0, y0]
        covered = np.zeros(len(P), bool)
        for c in res:
            d = np.min(np.hypot(P[:, None, 0] - c['pts'][None, ::2, 0], P[:, None, 1] - c['pts'][None, ::2, 1]), axis=1)
            covered |= d < 14
        Q = P[~covered]
        if len(Q) > 5:
            tr2 = cKDTree(Q)
            pairs = np.array(list(tr2.query_pairs(26)))
            if len(pairs):
                dd = np.hypot(*(Q[pairs[:, 0]] - Q[pairs[:, 1]]).T)
                G = coo_matrix((dd, (pairs[:, 0], pairs[:, 1])), shape=(len(Q), len(Q))).tocsr()
                T = minimum_spanning_tree(G)
                T = T + T.T
                ncc, lab_ = connected_components(T, directed=False)
                for k in range(ncc):
                    idx = np.where(lab_ == k)[0]
                    if len(idx) < 9:
                        continue
                    sub = T[idx][:, idx]
                    d0 = shortest_path(sub, indices=0, directed=False)
                    a = int(np.argmax(np.where(np.isinf(d0), -1, d0)))
                    da, pred = shortest_path(sub, indices=a, directed=False, return_predecessors=True)
                    b = int(np.argmax(np.where(np.isinf(da), -1, da)))
                    path = [b]
                    while path[-1] != a and pred[path[-1]] >= 0:
                        path.append(pred[path[-1]])
                    if len(path) < 9 or da[b] < 100:
                        continue
                    q = Q[idx[path]]
                    res.append(dict(pts=q.astype(float), bridges=[], rate=len(path) / da[b] * 100, cov=len(path), fallback=True))
    print(
        name,
        [
            (
                int(edge_len(c['pts'])),
                round(c['rate'], 1),
                round(c['cov'], 2),
                c['pts'][0].astype(int).tolist(),
                c['pts'][-1].astype(int).tolist(),
            )
            for c in res
        ],
    )
    return res


out['montenegrin'] = dotted(3800, 3900, 5000, 5200, 'montenegrin', rel=55)
out['romanian'] = dotted(6600, 2500, 10200, 4300, 'romanian')
# ---------- Feres to Dedeagach: short dark dashes
x0, y0, x1, y1 = 9000, 5300, 9500, 5600
dm = region_dark(x0, y0, x1, y1, 55, 24)
dm = cv2.morphologyEx(dm, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (6, 6)))
n, cl, st, cen = comps(dm)
fd = []
for i in range(1, n):
    if not (80 <= st[i, 4] <= 900):
        continue
    L, Wd, a = rect_dims(cl, i, st)
    if 18 <= L <= 70 and 6 <= Wd <= 16 and L / Wd >= 1.8:
        fd.append(i)
keep = np.isin(cl, fd).astype(np.uint8)
mc = cv2.dilate(keep, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (25, 25)))
edges, nodes = skeleton_graph(mc)
ch = build_chains(edges, nodes, spur=30)
J = join_gaps(ch, maxgap=45)
J = [dict(pts=c['pts'] + np.array([x0, y0], float)) for c in J if edge_len(c['pts']) >= 150]
print('feres', [(int(edge_len(c['pts'])), c['pts'][0].astype(int).tolist(), c['pts'][-1].astype(int).tolist()) for c in J])
out['feres'] = J
(WORK / 'dashed.json').write_text(json.dumps({k: [np.round(c['pts'], 1).tolist() for c in v] for k, v in out.items()}))
