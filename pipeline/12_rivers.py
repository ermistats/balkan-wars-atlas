"""12_rivers.py: the rivers, traced from a line two or three pixels wide.

The ink is a dark brown hardly different from the paper, so the threshold is local: 20 levels darker than a 21 px median.
Whatever is as thick as a letter or an army route is removed, names are masked except for lines that pass through them, the
graticule's straight lines are found by Hough transform and erased, and lines that hardly bend are dropped (rivers meander,
roads and borders do not). Work is done in 1500 px tiles with an overlap.

  out: rivers.geojson"""

import cv2
import numpy as np

from shapely.geometry import LineString, box as sbox

from common import WORK, feat, lab, labels, main_mask, save
from tracer import build_chains, edge_len, join_gaps, simplify, skeleton_graph

lab_ = lab()
H, Wd = lab_.shape[:2]
S = 2
full = np.zeros((H, Wd), np.uint8)
T = 1500
for y0 in range(0, H, T):
    for x0 in range(0, Wd, T):
        y1 = min(H, y0 + T + 40)
        x1 = min(Wd, x0 + T + 40)
        ya = max(0, y0 - 40)
        xa = max(0, x0 - 40)
        c = np.asarray(lab_[ya:y1, xa:x1]).astype(np.int16)
        L = c[..., 0]
        a = c[..., 1] - 128
        b = c[..., 2] - 128
        bg = cv2.medianBlur(L.astype(np.uint8), 21).astype(np.int16)
        m = (((bg - L) > 20) & (np.abs(a) < 12) & (b > 4)).astype(np.uint8)
        # drop thick stuff (text strokes, symbols, army lines)
        th = cv2.morphologyEx(m, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))
        m[cv2.dilate(th, np.ones((3, 3), np.uint8)) > 0] = 0
        full[y0 : min(H, y0 + T), x0 : min(Wd, x0 + T)] = m[
            y0 - ya : y0 - ya + min(T, H - y0), x0 - xa : x0 - xa + min(T, Wd - x0)
        ]
mm = cv2.erode(main_mask(1), np.ones((41, 41), np.uint8))[:H, :Wd]
full *= mm
for l in labels():
    if l['a'] != 'main':
        continue
    x0, y0, x1, y1 = [int(v) for v in l['b']]
    x0 -= 4
    y0 -= 4
    x1 += 4
    y1 += 4
    x0 = max(0, x0)
    y0 = max(0, y0)
    sub = full[y0:y1, x0:x1]
    if sub.size == 0:
        continue
    n, cc = cv2.connectedComponents(sub, connectivity=8)
    bord = np.unique(np.concatenate([cc[0], cc[-1], cc[:, 0], cc[:, -1]]))
    keep = np.zeros(n, bool)
    keep[bord] = True
    keep[0] = False
    full[y0:y1, x0:x1] = keep[cc].astype(np.uint8)
for k in ('navy', 'teal', 'red'):
    t = cv2.imread(str(WORK / f'mt_{k}.png'), 0)
    full[cv2.dilate(t, np.ones((15, 15), np.uint8)) > 0] = 0
# half res via max-pool
h, w = H // S, Wd // S
dm = full[: h * S, : w * S].reshape(h, S, w, S).max(axis=(1, 3))
water = (cv2.imread(str(WORK / 'water_half.png'), 0) > 0).astype(np.uint8)[:h, :w]
dm[cv2.dilate(water, np.ones((9, 9), np.uint8)) > 0] = 0
# remove long straight lines (graticule)
hl = cv2.HoughLinesP(dm * 255, 1, np.pi / 720, 150, minLineLength=250, maxLineGap=15)
rm = np.zeros_like(dm)
if hl is not None:
    for x1, y1, x2, y2 in hl.reshape(-1, 4):
        cv2.line(rm, (int(x1), int(y1)), (int(x2), int(y2)), 1, 5)
print('hough lines', 0 if hl is None else len(hl))
dm[rm > 0] = 0
n, cl, st, _ = cv2.connectedComponentsWithStats(dm, connectivity=8)
keep = np.maximum(st[:, 2], st[:, 3]) >= 25
keep[0] = False
dm = keep[cl].astype(np.uint8)
edges, nodes = skeleton_graph(dm)
ch = build_chains(edges, nodes, spur=10, max_turn=60)
J = join_gaps(ch, maxgap=22, maxang=40)
lines = []
for c in J:
    p = c['pts'] * S
    if edge_len(p) < 400:
        continue
    sp = simplify(p, 2.0)
    if len(sp) < 2:
        continue
    ls = LineString(sp)
    # wiggliness: rivers meander; dashed borders/roads are straighter
    if len(simplify(p, 10.0)) <= 3 and ls.length > 300:
        continue
    lines.append(ls)
print('lines', len(lines))
Rl = [l for l in labels() if l['a'] == 'main' and l['c'] == 'R']
assign = {}
for l in Rl:
    bx = sbox(*l['b'])
    d = [ls.distance(bx) for ls in lines]
    i = int(np.argmin(d))
    if d[i] < 70:
        assign.setdefault(i, []).append(l)
feats = []
for i, ls in enumerate(lines):
    ll = assign.get(i, [])
    conf = round(min(0.75, 0.4 + ls.length / 6000 + (0.15 if ll else 0)), 2)
    feats.append(
        feat(
            {'type': 'LineString', 'coordinates': [[int(round(x)), int(round(y))] for x, y in ls.coords]},
            {
                'layer': 'rivers',
                'kind': 'river',
                'name': ' / '.join(dict.fromkeys(l['t'] for l in ll)) or None,
                'color': '#4a7fb5',
                'label_ids': [l['id'] for l in ll],
                'confidence': conf,
            },
        )
    )
print('rivers', len(feats), 'named', sum(1 for f in feats if f['properties']['name']))
print('names without a line', [l['t'] for l in Rl if not any(l['id'] in f['properties']['label_ids'] for f in feats)])
save('rivers.geojson', feats)
