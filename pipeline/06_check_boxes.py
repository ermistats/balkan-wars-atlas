"""06_check_boxes.py: does every box hold its whole name?

A second reading, this time knowing the answer: a generous crop around each name is scaled so its letters are about 64 px
tall and read again; the words that match the known text (difflib ratio of 0.6 or more, on the same line) show where the
name really starts and ends. Boxes that stop short of it by more than 0.3 letter heights are listed.

  python 06_check_boxes.py make    -> work/ocr/fit/<id>.png, to be read by the same OCR into work/ocr/fit/ocr.json
  python 06_check_boxes.py fit     -> work/ocr/fit.json and the list"""

import difflib
import json
import re
import shutil
import sys
import unicodedata

import cv2
import numpy as np

from common import MERGED, WORK

OCR = WORK / 'ocr'
D = OCR / 'fit'
im = cv2.imread(str(MERGED))
H, W = im.shape[:2]
L = json.loads((WORK / 'labels.json').read_text(encoding='utf-8'))
FINAL_SIGMA, SIGMA = '\u03c2', '\u03c3'  # Greek writes a final s differently


def norm(s):
    s = unicodedata.normalize('NFD', s)
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    return s.lower().replace(FINAL_SIGMA, SIGMA)


if sys.argv[1] == 'make':
    shutil.rmtree(D, ignore_errors=True)
    D.mkdir(parents=True)
    meta = {}
    for it in L:
        if it['cat'] in 'YGLH':
            continue
        x0, y0, x1, y1 = it['box']
        w, h = x1 - x0, y1 - y0
        if h > 1.3 * w:
            continue  # vertical text: not read
        X0, Y0, X1, Y1 = (
            max(0, x0 - int(1.8 * h) - 10),
            max(0, y0 - int(0.45 * h) - 6),
            min(W, x1 + int(1.8 * h) + 10),
            min(H, y1 + int(0.45 * h) + 6),
        )
        # scale so a single text line is ~64 px tall (multi-line labels: estimate line count from the text)
        nl = it['text'].count('(') and (h > 1.6 * (w / max(1, len(it['text']))) * 1.7) and 2 or 1
        s = float(np.clip(64 * nl / h, 0.4, 4))
        c = cv2.resize(im[Y0:Y1, X0:X1], None, fx=s, fy=s, interpolation=cv2.INTER_CUBIC if s > 1 else cv2.INTER_AREA)
        c = cv2.copyMakeBorder(c, 30, 30, 30, 30, cv2.BORDER_REPLICATE)
        cv2.imwrite(str(D / f'{it["id"]:04d}.png'), c)
        meta[it['id']] = [X0, Y0, s]
    (D / 'meta.json').write_text(json.dumps(meta))
    print(len(meta), 'crops')

elif sys.argv[1] == 'fit':
    meta = json.loads((D / 'meta.json').read_text())
    R = json.loads((D / 'ocr.json').read_text(encoding='utf-8-sig'))
    words = {}
    for ln in R:
        k = int(ln['tile'][:4])
        X0, Y0, s = meta[str(k)]
        for w in ln['words'] if isinstance(ln['words'], list) else [ln['words']]:
            words.setdefault(k, []).append(
                (
                    w['t'],
                    X0 + (w['x'] - 30) / s,
                    Y0 + (w['y'] - 30) / s,
                    X0 + (w['x'] + w['w'] - 30) / s,
                    Y0 + (w['y'] + w['h'] - 30) / s,
                )
            )
    out = []
    for it in L:
        if str(it['id']) not in meta:
            continue
        toks = [norm(t) for t in re.split(r'[\s/]+', it['text'].replace('(', ' ').replace(')', ' ')) if t]
        full = norm(re.sub(r'\s', '', it['text']))
        x0, y0, x1, y1 = it['box']
        h = y1 - y0
        best = None
        got = []
        for t, a, b, c, d in words.get(it['id'], []):
            nt = norm(t).strip('()')
            if len(nt) < 1:
                continue
            sc = max(difflib.SequenceMatcher(None, nt, tk).ratio() for tk in toks)
            if nt in full and len(nt) >= 3:
                sc = max(sc, 0.9)
            # must overlap the label's line band
            ov = min(d, y1) - max(b, y0)
            if sc >= 0.6 and ov > 0.4 * min(d - b, h) and (len(nt) >= 2 or sc == 1):
                got.append((t, sc, a, b, c, d))
        if not got:
            out.append(dict(id=it['id'], text=it['text'], box=it['box'], ocr=None))
            continue
        U = [min(g[2] for g in got), min(g[3] for g in got), max(g[4] for g in got), max(g[5] for g in got)]
        out.append(dict(id=it['id'], text=it['text'], box=it['box'], ocr=[int(v) for v in U], words=[g[0] for g in got]))
    (OCR / 'fit.json').write_text(json.dumps(out, ensure_ascii=False), encoding='utf-8')
    n = sum(1 for o in out if o['ocr'])
    flag = [
        o
        for o in out
        if o['ocr']
        and (
            o['box'][0] - o['ocr'][0] > 0.3 * (o['box'][3] - o['box'][1])
            or o['ocr'][2] - o['box'][2] > 0.3 * (o['box'][3] - o['box'][1])
        )
    ]
    print(len(out), 'checked,', n, 'OCR-matched,', len(flag), 'extend past box')
    for o in flag:
        print(o['id'], o['text'], o['box'], '->', o['ocr'], o['words'])
