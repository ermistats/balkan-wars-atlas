"""05_labels.py: the transcription and the candidate boxes become the list of names.

The OCR read 808 of the 1,043 regions, many with wrong letters, so the text itself comes from a transcription checked
against the print. This step gives every line of it a tight box:
  - a candidate that holds several names ("a || b") is split at the widest empty gaps of its ink profile, sideways or
    downwards, whichever separates better;
  - boxes are shrunk to the ink; a box drawn for a name the classifier missed is snapped to the glyphs wholly inside it,
    so a border or a river crossing the box does not stretch it;
  - pieces of one name are merged when the union stays compact;
  - a date (printed in red beside the place an army reached) is tied to its place: just under the name, else to its
    right, else the nearest.
Categories: C town, P country, M mountain, S sea or lake, R river, I island, D date, G graticule, E region, B other.

  in:  work/merged.png, work/ocr/candidates.json, work/ocr/transcription.txt "<candidate> <category> <text>[ || ...]",
       work/ocr/extra_boxes.txt "<category> <x0> <y0> <x1> <y1> <text>[ ## note]"
  out: work/labels.json"""

import json
import re
from collections import Counter

import cv2
import numpy as np

from common import MERGED, WORK

OCR = WORK / 'ocr'
im = cv2.imread(str(MERGED))
H, W = im.shape[:2]
L = cv2.cvtColor(im, cv2.COLOR_BGR2Lab)[..., 0].astype(np.float32)
C = json.loads((OCR / 'candidates.json').read_text())


def ink(x0, y0, x1, y1):
    m = 20
    X0, Y0, X1, Y1 = max(0, x0 - m), max(0, y0 - m), min(W, x1 + m), min(H, y1 + m)
    p = L[Y0:Y1, X0:X1]
    bg = cv2.GaussianBlur(cv2.dilate(p, np.ones((15, 15), np.uint8)), (0, 0), 6)
    k = (bg - p > 30).astype(np.uint8)
    return k[y0 - Y0 : y1 - Y0, x0 - X0 : x1 - X0]


def tight(b):
    x0, y0, x1, y1 = b
    k = ink(x0, y0, x1, y1)
    ys, xs = np.nonzero(k)
    if len(xs) < 5:
        return b
    return [x0 + int(xs.min()), y0 + int(ys.min()), x0 + int(xs.max()) + 1, y0 + int(ys.max()) + 1]


def gaps(profile):
    """empty runs (start, end) strictly inside the profile"""
    e = profile == 0
    out = []
    i = 0
    n = len(e)
    while i < n:
        if e[i]:
            j = i
            while j < n and e[j]:
                j += 1
            if i > 0 and j < n:
                out.append((i, j))
            i = j
        else:
            i += 1
    return out


def split(b, n):
    x0, y0, x1, y1 = b
    k = ink(x0, y0, x1, y1)
    best = None
    for ax in (0, 1):  # 0: split along x (side by side), 1: along y (stacked)
        prof = k.sum(axis=0 if ax == 0 else 1)
        tot = len(prof)
        cs = np.cumsum(prof)
        T = cs[-1] + 1e-6
        cand = [r for r in gaps(prof) if 0.12 < cs[r[0]] / T < 0.88 and r[0] > 0.12 * tot and r[1] < 0.88 * tot]
        g = sorted(cand, key=lambda r: r[1] - r[0], reverse=True)[: n - 1]
        if len(g) < n - 1:
            continue
        score = min(r[1] - r[0] for r in g)
        if best is None or score > best[0]:
            best = (score, ax, sorted(g))
    if best is None:  # fall back: equal slices along the long side
        ax = 0 if (x1 - x0) >= (y1 - y0) else 1
        L_ = (x1 - x0) if ax == 0 else (y1 - y0)
        cuts = [(int(L_ * i / n), int(L_ * i / n)) for i in range(1, n)]
    else:
        _, ax, cuts = best
    edges = [0] + [c for g in cuts for c in g] + [(x1 - x0) if ax == 0 else (y1 - y0)]
    parts = []
    for i in range(n):
        a, z = edges[2 * i], edges[2 * i + 1]
        bb = [x0 + a, y0, x0 + z, y1] if ax == 0 else [x0, y0 + a, x1, y0 + z]
        parts.append(tight(bb))
    return parts


# ---------- read transcriptions ----------
items = []


def add(cat, text, b, src):
    items.append(dict(cat=cat, text=text.strip(), box=[int(v) for v in b], src=src, note=''))


for line in open(OCR / 'transcription.txt', encoding='utf-8'):
    line = line.strip()
    if not line:
        continue
    m = re.match(r'(\d+)\s+(\S)\s*(.*)$', line)
    k, cat, rest = int(m.group(1)), m.group(2), m.group(3)
    if cat in 'X':
        continue
    b = C[k][:4]
    if '||' in line:
        parts = [p.strip() for p in (cat + ' ' + rest).split('||')]
        boxes = split(b, len(parts))
        for p, bb in zip(parts, boxes):
            add(p[0], p[2:], bb, f'c{k}')
    else:
        add(cat, rest, tight(b) if cat != 'Y' else b, f'c{k}')


# ---------- boxes for the names the classifier missed ----------
def snap(b):
    """shrink a drawn box to the glyphs fully inside it (drops lines that cross it)"""
    x0, y0, x1, y1 = b
    e = 8
    X0, Y0, X1, Y1 = max(0, x0 - e), max(0, y0 - e), min(W, x1 + e), min(H, y1 + e)
    k = ink(X0, Y0, X1, Y1)
    n, cc, st, _ = cv2.connectedComponentsWithStats(k, connectivity=8)
    keep = [
        i
        for i in range(1, n)
        if st[i, 4] >= 6 and st[i, 0] > 0 and st[i, 1] > 0 and st[i, 0] + st[i, 2] < X1 - X0 and st[i, 1] + st[i, 3] < Y1 - Y0
    ]
    if not keep:
        return b
    xs0 = min(st[i, 0] for i in keep)
    ys0 = min(st[i, 1] for i in keep)
    xs1 = max(st[i, 0] + st[i, 2] for i in keep)
    ys1 = max(st[i, 1] + st[i, 3] for i in keep)
    nb = [X0 + xs0, Y0 + ys0, X0 + xs1, Y0 + ys1]
    # never shrink to a sliver of the drawn box (text partly faint / coloured)
    if (nb[2] - nb[0]) < 0.5 * (x1 - x0) or (nb[3] - nb[1]) < 0.4 * (y1 - y0):
        return b
    # glyphs touching a line that crosses the drawn edge were dropped above: grow back along the
    # text line (never past the drawn box) while ink continues without a letter-sized gap
    w_, h_ = nb[2] - nb[0], nb[3] - nb[1]
    if w_ >= 0.8 * h_:
        a, z = nb[1] + int(0.2 * h_) - Y0, nb[3] - int(0.2 * h_) - Y0
        prof = k[max(0, a) : max(a + 1, z)].sum(axis=0) >= 2
        g = max(4, int(0.3 * h_))
        lo_lim, hi_lim = max(0, x0 - X0), min(len(prof), x1 - X0)

        def walk(i, step, lim):
            last, empty = None, 0
            while i >= lim if step < 0 else i < lim:
                if prof[i]:
                    last, empty = i, 0
                else:
                    empty += 1
                    if empty >= g:
                        break
                i += step
            return last

        lo = walk(nb[0] - X0 - 1, -1, lo_lim)
        hi = walk(nb[2] - X0, 1, hi_lim)
        if lo is not None:
            nb[0] = X0 + lo
        if hi is not None:
            nb[2] = X0 + hi + 1
    return [int(v) for v in nb]


drawn = []
for line in open(OCR / 'extra_boxes.txt', encoding='utf-8'):
    line = line.strip()
    if not line or line.startswith('#'):
        continue
    m = re.match(r'(\S)\s+(-?\d+)\s+(-?\d+)\s+(-?\d+)\s+(-?\d+)\s+(.*)$', line)
    cat, b, text = m.group(1), [int(v) for v in m.group(2, 3, 4, 5)], m.group(6)
    note = ''
    fp = None
    if '##' in text:
        text, note = [q.strip() for q in text.split('##', 1)]
    if note.startswith('place='):
        fp, note = note[6:].split(';')[0], (note.split(';', 1)[1].strip() if ';' in note else '')
    if cat not in 'Y':
        b = snap(b)
    drawn.append(dict(cat=cat, text=text, box=b, src='drawn', note=note, **({'force_place': fp} if fp else {})))


# a drawn box replaces the automatic boxes of the same label that it overlaps
def near(a, b, d):
    return max(max(a[0], b[0]) - min(a[2], b[2]), max(a[1], b[1]) - min(a[3], b[3])) < d


items = [
    it
    for it in items
    if not any(mm['cat'] == it['cat'] and mm['text'] == it['text'] and near(mm['box'], it['box'], 300) for mm in drawn)
]
items += drawn


# ---------- merge fragments of one label ----------
def gapd(a, b):
    dx = max(0, max(a[0], b[0]) - min(a[2], b[2]))
    dy = max(0, max(a[1], b[1]) - min(a[3], b[3]))
    return max(dx, dy)


changed = True
while changed:
    changed = False
    for i in range(len(items)):
        for j in range(i + 1, len(items)):
            a, b = items[i], items[j]
            if a['cat'] != b['cat'] or a['text'] != b['text'] or a['cat'] in 'DY':
                continue
            hh = max(
                min(a['box'][3] - a['box'][1], a['box'][2] - a['box'][0]),
                min(b['box'][3] - b['box'][1], b['box'][2] - b['box'][0]),
            )
            U = [
                min(a['box'][0], b['box'][0]),
                min(a['box'][1], b['box'][1]),
                max(a['box'][2], b['box'][2]),
                max(a['box'][3], b['box'][3]),
            ]
            ar = lambda q: (q[2] - q[0]) * (q[3] - q[1])
            if gapd(a['box'], b['box']) < max(4 * hh, 150) and ar(U) < 3 * (ar(a['box']) + ar(b['box'])):
                a['box'] = U
                a['src'] += ',' + b['src']
                a['note'] = a['note'] or b['note']
                items.pop(j)
                changed = True
                break
        if changed:
            break
# drop exact duplicate dates (same text, overlapping)
out = []
for it in items:
    if it['cat'] == 'D' and any(o['cat'] == 'D' and o['text'] == it['text'] and gapd(o['box'], it['box']) < 20 for o in out):
        o = next(o for o in out if o['cat'] == 'D' and o['text'] == it['text'] and gapd(o['box'], it['box']) < 20)
        if it['src'] == 'drawn':
            o['box'], o['src'] = it['box'], 'drawn'
            continue
        if o['src'] == 'drawn':
            continue
        o['box'] = [
            min(o['box'][0], it['box'][0]),
            min(o['box'][1], it['box'][1]),
            max(o['box'][2], it['box'][2]),
            max(o['box'][3], it['box'][3]),
        ]
        continue
    out.append(it)
items = out


# ---------- map area ----------
def area(b):
    cx, cy = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
    if cy < 900:
        return 'title'
    if cy < 4450 and cx > 3040:
        return 'main'
    if cy >= 4450 and cx > 3780:
        return 'main'
    if cy < 2250:
        return 'title'
    if cy < 4450:
        return 'inset1878'
    return 'inset1913'


for it in items:
    it['area'] = area(it['box'])

# ---------- dates -> the place they belong to (dates sit just below / beside the name) ----------
towns = [t for t in items if t['cat'] in 'CIE']
for it in items:
    if it['cat'] != 'D':
        continue
    d = it['box']
    hd = d[3] - d[1]
    best, bd = None, 1e9
    for t in towns:
        if t['area'] != it['area']:
            continue
        b = t['box']
        ht = b[3] - b[1]
        dx = max(0, max(b[0], d[0]) - min(b[2], d[2]))
        dy = d[1] - b[3]
        if -0.6 * ht < dy < 2.5 * hd + 10:
            sc = dx + 0.5 * abs(dy)  # under the name
        elif abs((d[1] + d[3]) / 2 - (b[1] + b[3]) / 2) < ht and d[0] >= b[2] - 10:
            sc = 40 + dx  # right of the name
        else:
            sc = 200 + gapd(b, d)
        if sc < bd:
            best, bd = t, sc
    if best is not None and bd < 320:
        it['place'] = best['text']
    if it.get('force_place'):
        it['place'] = it.pop('force_place')
    it['uncertain'] = '?' in it['text']

for i, it in enumerate(items):
    it['id'] = i
(WORK / 'labels.json').write_text(json.dumps(items, ensure_ascii=False, indent=0), encoding='utf-8')
print(len(items), Counter(i['cat'] for i in items), Counter(i['area'] for i in items))
