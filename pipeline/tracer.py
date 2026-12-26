"""tracer.py: from a mask of thin strokes to polylines.

skeleton_graph   thins the mask to one pixel and walks it: edges between junctions
build_chains     prunes short spurs, then pairs the edges at every junction by how straight they continue, so a river
                 stays one line past its tributaries and a border past a road
join_gaps        joins line ends across gaps: small ones by direction, long ones only under a printed name
                 (a KD-tree finds the pairs, the cheapest joins go first)
simplify         Douglas-Peucker"""

import math

import cv2
import numpy as np

from scipy import ndimage as ndi
from scipy.spatial import cKDTree
from skimage.morphology import skeletonize

K8 = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]


def thick_filter(m, r):
    """keep parts of mask at least ~2r wide (plus their attached thin edges)"""
    if r <= 0:
        return m
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))
    o = cv2.morphologyEx(m, cv2.MORPH_OPEN, k)
    o = cv2.dilate(o, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 5, 2 * r + 5)))
    return o & m


def skeleton_graph(mask):
    """returns list of edges: dict(pts=Nx2 (x,y) int array, a=node id or None, b=node id or None) and node positions"""
    sk = skeletonize(mask > 0).astype(np.uint8)
    nb = cv2.filter2D(sk, -1, np.ones((3, 3), np.float32), borderType=cv2.BORDER_CONSTANT) - 1
    nb = nb * sk
    junc = ((nb >= 3) & (sk > 0)).astype(np.uint8)
    nj, jl = cv2.connectedComponents(junc, connectivity=8)
    nodes = {}
    if nj > 1:
        cents = ndi.center_of_mass(junc, jl, range(1, nj))
        for i, (cy, cx) in enumerate(cents, 1):
            nodes[i] = (cx, cy)
    rest = (sk > 0) & (junc == 0)
    nr, rl = cv2.connectedComponents(rest.astype(np.uint8), connectivity=8)
    H, W = mask.shape
    # gather pixels per component
    ys, xs = np.nonzero(rl)
    lab = rl[ys, xs]
    order = np.argsort(lab, kind='stable')
    ys = ys[order]
    xs = xs[order]
    lab = lab[order]
    splits = np.searchsorted(lab, np.arange(1, nr + 1))
    edges = []
    for ci in range(1, nr):
        s, e = splits[ci - 1], splits[ci]
        py = ys[s:e]
        px = xs[s:e]
        pix = set(zip(px.tolist(), py.tolist()))

        # neighbours count within component
        def nbrs(p):
            x, y = p
            return [(x + dx, y + dy) for dy, dx in K8 if (x + dx, y + dy) in pix]

        remaining = set(pix)
        while remaining:
            ends = [p for p in remaining if len([q for q in nbrs(p) if q in remaining]) <= 1]
            start = ends[0] if ends else next(iter(remaining))
            path = [start]
            remaining.discard(start)
            cur = start
            while True:
                nx = [q for q in nbrs(cur) if q in remaining]
                if not nx:
                    break
                nx.sort(key=lambda q: abs(q[0] - cur[0]) + abs(q[1] - cur[1]))
                cur = nx[0]
                path.append(cur)
                remaining.discard(cur)
            if len(path) < 3 and len(pix) > 3:
                continue
            pts = np.array(path, np.int32)

            def jat(p):
                x, y = p
                for dy, dx in K8:
                    xx, yy = x + dx, y + dy
                    if 0 <= xx < W and 0 <= yy < H and jl[yy, xx] > 0:
                        return int(jl[yy, xx])
                return None

            a = jat(path[0])
            b = jat(path[-1])
            edges.append(dict(pts=pts, a=a, b=b, cyc=False))
    return edges, nodes


def edge_len(pts):
    if len(pts) < 2:
        return 0.0
    d = np.diff(pts.astype(float), axis=0)
    return float(np.hypot(d[:, 0], d[:, 1]).sum())


def end_dir(pts, at_start, k=15):
    """unit vector pointing outward from the polyline end"""
    p = pts.astype(float)
    if at_start:
        q = p[: min(len(p), k)]
        v = q[0] - q[-1]
    else:
        q = p[-min(len(p), k) :]
        v = q[-1] - q[0]
    n = np.hypot(*v)
    return v / n if n > 0 else np.array([0.0, 0.0])


def build_chains(edges, nodes, spur=22, max_turn=55):
    """prune spurs, then pair edges at junctions into chains. returns list of point arrays"""
    E = [dict(e) for e in edges]
    for e in E:
        e['L'] = edge_len(e['pts'])
    alive = [True] * len(E)
    for it in range(4):
        inc = {}
        for i, e in enumerate(E):
            if not alive[i]:
                continue
            for n in (e['a'], e['b']):
                if n is not None:
                    inc.setdefault(n, []).append(i)
        changed = False
        for n, lst in inc.items():
            if len(lst) < 3:
                continue
            sp = [i for i in lst if (E[i]['a'] is None) != (E[i]['b'] is None) and E[i]['L'] < spur]
            sp.sort(key=lambda i: E[i]['L'])
            rem = 0
            for i in sp:
                if len(lst) - rem <= 2:
                    break
                if not alive[i]:
                    continue
                alive[i] = False
                rem += 1
                changed = True
        if not changed:
            break
    E = [e for i, e in enumerate(E) if alive[i]]
    # incidence
    inc = {}
    for i, e in enumerate(E):
        if e['a'] is not None:
            inc.setdefault(e['a'], []).append((i, True))
        if e['b'] is not None:
            inc.setdefault(e['b'], []).append((i, False))
    # pair at nodes
    link = {}  # (edge, at_start) -> (edge, at_start)
    for n, lst in inc.items():
        cand = []
        for x in range(len(lst)):
            for y in range(x + 1, len(lst)):
                (i, si), (j, sj) = lst[x], lst[y]
                if i == j:
                    continue
                di = end_dir(E[i]['pts'], si, 25)
                dj = end_dir(E[j]['pts'], sj, 25)
                # continuing straight: outward dirs opposite
                ang = math.degrees(math.acos(max(-1, min(1, -float(di @ dj)))))
                if ang < max_turn:
                    cand.append((ang, (i, si), (j, sj)))
        cand.sort()
        used = set()
        for ang, a_, b_ in cand:
            if a_ in used or b_ in used:
                continue
            link[a_] = b_
            link[b_] = a_
            used.add(a_)
            used.add(b_)
    # walk chains
    visited = [False] * len(E)
    chains = []

    def walk(i, from_start):
        pts = []
        members = []
        cur = i
        entered_at_start = from_start
        while True:
            visited[cur] = True
            members.append(cur)
            p = E[cur]['pts']
            if not entered_at_start:
                p = p[::-1]
            pts.append(p)
            exit_key = (cur, not entered_at_start)
            nxt = link.get(exit_key)
            if nxt is None or visited[nxt[0]]:
                break
            cur, entered_at_start = nxt[0], nxt[1]
        return pts, members

    for i, e in enumerate(E):
        if visited[i]:
            continue
        # find an end of the chain
        cur = i
        guard = 0
        # go backwards from start
        k = (cur, True)
        seen = set([cur])
        while k in link and guard < 10000:
            j, sj = link[k]
            if j in seen:
                break
            seen.add(j)
            cur = j
            k = (j, not sj)
            guard += 1
        pts, _ = walk(cur, k[1])
        chains.append(np.vstack(pts))
    return chains


def join_gaps(chains, maxgap=28, maxang=40, lblmask=None, maxlbl=260, mask_frac=0.55):
    """greedily join chain endpoints. returns chains (list of dict pts, bridges list)"""
    C = [dict(pts=c.astype(float), bridges=[]) for c in chains]
    changed = True
    while changed:
        changed = False
        ends = []
        for i, c in enumerate(C):
            if c is None:
                continue
            p = c['pts']
            ends.append((i, True, p[0], end_dir(p, True, 20)))
            ends.append((i, False, p[-1], end_dir(p, False, 20)))
        if not ends:
            break
        P = np.array([e[2] for e in ends])
        tr = cKDTree(P)
        R = max(maxgap, maxlbl if lblmask is not None else 0)
        cands = []
        for x, y in tr.query_pairs(R):
            i, si, pi, di = ends[x]
            j, sj, pj, dj = ends[y]
            if i == j:
                continue
            v = pj - pi
            d = np.hypot(*v)
            if d < 1e-6:
                ang1 = ang2 = 0
            else:
                u = v / d
                ang1 = math.degrees(math.acos(max(-1, min(1, float(di @ u)))))
                ang2 = math.degrees(math.acos(max(-1, min(1, float(-dj @ u)))))
            angd = math.degrees(math.acos(max(-1, min(1, -float(di @ dj)))))
            ok = False
            lbl = False
            if d <= 6:
                ok = angd < 100
            elif d <= maxgap:
                ok = ang1 < maxang and ang2 < maxang
            elif lblmask is not None and d <= maxlbl:
                # fraction of straight segment inside label mask
                n = int(d) + 1
                xs = np.linspace(pi[0], pj[0], n).astype(int)
                ys = np.linspace(pi[1], pj[1], n).astype(int)
                f = lblmask[ys, xs].mean()
                ok = f >= mask_frac and ang1 < 30 and ang2 < 30 and edge_len(C[i]['pts']) >= 40 and edge_len(C[j]['pts']) >= 40
                lbl = True
            if ok:
                cands.append((d + 0.6 * (ang1 + ang2), x, y, d, lbl))
        cands.sort()
        usedE = set()
        for sc, x, y, d, lbl in cands:
            i, si, pi, di = ends[x]
            j, sj, pj, dj = ends[y]
            if (i, si) in usedE or (j, sj) in usedE:
                continue
            if C[i] is None or C[j] is None:
                continue
            # build joined
            a = C[i]['pts']
            b = C[j]['pts']
            A = a if not si else a[::-1]  # A ends at the joining end
            B = b if sj else b[::-1]  # B starts at joining end
            nA = len(A)
            bridges = []
            # convert bridge indexes
            for s, e, dd, lb in C[i]['bridges']:
                if si:
                    s, e = len(a) - 1 - e, len(a) - 1 - s
                bridges.append((s, e, dd, lb))
            bridges.append((nA - 1, nA, d, lbl))
            for s, e, dd, lb in C[j]['bridges']:
                if not sj:
                    s, e = len(b) - 1 - e, len(b) - 1 - s
                bridges.append((s + nA, e + nA, dd, lb))
            C[i] = dict(pts=np.vstack([A, B]), bridges=bridges)
            C[j] = None
            usedE.add((i, si))
            usedE.add((j, sj))
            usedE.add((i, not si))
            usedE.add((j, not sj))
            changed = True
        C = [c for c in C if c is not None]
    return C


def simplify(pts, tol=2.0):
    c = pts.reshape(-1, 1, 2).astype(np.float32)
    return cv2.approxPolyDP(c, tol, False).reshape(-1, 2)
