"""common.py: where the pipeline keeps its files, and the helpers its steps share.

The pipeline turns photographs of a printed wall map into the vector layers in ../vectors. Everything between the two
lives in a work folder that is not in the repository:
  ATLAS_PHOTOS  the photographs (default: pipeline/photos)
  ATLAS_WORK    intermediate files (default: pipeline/work)
All coordinates are pixels of the merged map, 12400 x 9447, x to the right, y down."""

import json
import os
from pathlib import Path

import cv2
import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
PHOTOS = Path(os.environ.get('ATLAS_PHOTOS', HERE / 'photos'))
WORK = Path(os.environ.get('ATLAS_WORK', HERE / 'work'))
WORK.mkdir(parents=True, exist_ok=True)
OUT = WORK / 'vectors'  # the raw layers; ../vectors holds them after the corrections described in README.md
OUT.mkdir(exist_ok=True)
MERGED = WORK / 'merged.png'

H, WID = 9447, 12400
# the frame of the main map, and the two boxes printed over its corners (a small inset map, the legend)
FRAME = (3095, 1015, 11895, 8830)
INSET_BOX = (0, 4440, 3800, 9447)
LEGEND_BOX = (10465, 7630, 12400, 9447)


def img():
    """the merged map, BGR (07_prepare.py)"""
    return np.load(WORK / 'img.npy', mmap_mode='r')


def lab():
    """the merged map in CIELAB: L 0-255, a and b offset by 128 (OpenCV's 8 bit form)"""
    return np.load(WORK / 'lab.npy', mmap_mode='r')


def labels():
    """the names read off the print (06_labels.py): id, c(ategory), t(ext as printed), b(ox), a(rea)"""
    with open(WORK / 'labels.json', encoding='utf-8') as f:
        return [{'id': it['id'], 'c': it['cat'], 't': it['text'], 'b': it['box'], 'a': it['area']} for it in json.load(f)]


def _rect(m, box, s, value):
    x0, y0, x1, y1 = box
    cv2.rectangle(m, (int(x0 * s), int(y0 * s)), (int(x1 * s), int(y1 * s)), value, -1)


def main_mask(scale=1):
    """1 inside the main map's frame, 0 outside it and under the inset and the legend"""
    m = np.zeros((int(round(H / scale)), int(round(WID / scale))), np.uint8)
    _rect(m, FRAME, 1 / scale, 1)
    _rect(m, INSET_BOX, 1 / scale, 0)
    _rect(m, LEGEND_BOX, 1 / scale, 0)
    return m


def label_mask(scale=1, pad=4, cats=None):
    """1 under the printed names of the main map"""
    m = np.zeros((int(round(H / scale)), int(round(WID / scale))), np.uint8)
    for it in labels():
        if it['a'] == 'main' and (not cats or it['c'] in cats):
            x0, y0, x1, y1 = it['b']
            _rect(m, (x0 - pad, y0 - pad, x1 + pad, y1 + pad), 1 / scale, 1)
    return m


def feat(geom, props):
    return {'type': 'Feature', 'geometry': geom, 'properties': props}


def save(name, features):
    s = json.dumps({'type': 'FeatureCollection', 'features': features}, ensure_ascii=False, separators=(',', ':'))
    (OUT / name).write_text(s, encoding='utf-8')
    print(name, len(features), 'features', len(s) // 1024, 'KB')
