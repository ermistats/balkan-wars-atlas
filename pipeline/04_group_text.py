"""04_group_text.py: join the regions that sit on one line of text into candidate names.

Two boxes belong to one name when their heights are alike (within 1.45x), they overlap vertically by 60% of the lower one
and the gap between them is under 1.25 letter heights. Union-find does the rest.

  in: work/ocr/regions.json   out: work/ocr/candidates.json [x0, y0, x1, y1, parts]"""

import json

import numpy as np

from common import WORK

OCR = WORK / 'ocr'
regions = json.loads((OCR / 'regions.json').read_text(encoding='utf-8'))
boxes = [[r['x'], r['y'], r['x'] + r['w'], r['y'] + r['h']] for r in regions]
B = np.array(boxes, float)
N = len(B)
par = list(range(N))


def find(i):
    while par[i] != i:
        par[i] = par[par[i]]
        i = par[i]
    return i


hgt = B[:, 3] - B[:, 1]
order = np.argsort(B[:, 0])  # left to right, so the inner loop can stop early
for ii in range(N):
    i = order[ii]
    for jj in range(ii + 1, N):
        j = order[jj]
        if B[j, 0] - B[i, 2] > 2.0 * max(hgt[i], hgt[j]):
            if B[j, 0] > B[i, 2] + 600:
                break
            continue
        hi, hj = hgt[i], hgt[j]
        if max(hi, hj) / max(1, min(hi, hj)) > 1.45:
            continue
        ov = min(B[i, 3], B[j, 3]) - max(B[i, 1], B[j, 1])
        if ov < 0.6 * min(hi, hj):
            continue
        gap = B[j, 0] - B[i, 2]
        if gap < 1.25 * min(hi, hj) and gap > -0.5 * min(hi, hj):
            par[find(i)] = find(j)
groups = {}
for i in range(N):
    groups.setdefault(find(i), []).append(i)
cands = []
for k, mem in groups.items():
    bb = B[mem]
    cands.append([int(bb[:, 0].min()), int(bb[:, 1].min()), int(bb[:, 2].max()), int(bb[:, 3].max()), len(mem)])
cands.sort(key=lambda c: (c[1] // 900, c[0]))
(OCR / 'candidates.json').write_text(json.dumps(cands))
print('label candidates', len(cands))
