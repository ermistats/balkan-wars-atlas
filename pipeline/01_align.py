"""01_align.py: put every photograph on one canvas.

The map hangs on a wall and was photographed in pieces by a drone camera, some shots upside down and none square to the
paper. The shot that shows the whole map is squared up first, by a homography from the four corners of the printed
frame to a rectangle of the frame's true proportions (1.4505 : 1). Every other shot is matched to that reference with
SIFT features at quarter scale, Lowe's ratio test and a homography from USAC_MAGSAC, a robust estimator that needs no
inlier threshold tuned per photograph.

  python 01_align.py [photo ids]      -> work/homographies.json, work/warp_<id>.jpg (to look at)"""

import json
import os
import sys
import time

import cv2
import numpy as np

from common import PHOTOS, WORK

cv2.setNumThreads(os.cpu_count())
REFERENCE = '0733'  # the shot with the whole map in it, taken upside down

# --- the canvas: the printed outer frame of the map, measured on the reference (turned by 180 degrees) ---
frame = np.float32([[3743, 1425], [11076, 1149], [11263, 6239], [3913, 6481]])
FW = 11600
FH = int(round(FW / 1.4505))
ML, MR, MT, MB = 400, 400, 950, 500
CW, CH = FW + ML + MR, FH + MT + MB
dst = np.float32([[ML, MT], [ML + FW, MT], [ML + FW, MT + FH], [ML, MT + FH]])
H_rect = cv2.getPerspectiveTransform(frame, dst)
# base image is rotated 180 from file: file coords -> rotated coords
Wb, Hb = 12288, 6912
R180 = np.array([[-1, 0, Wb - 1], [0, -1, Hb - 1], [0, 0, 1]], np.float64)
H_base = H_rect @ R180  # reference file -> canvas

ids = sys.argv[1:] or ['0730', '0732', '0733', '0734', '0735', '0736', '0737', '0738', '0739', '0740', '0741', '0742']
files = {i: next(PHOTOS.glob(f'*_{i}_*.[jJ][pP][gG]')).name for i in ids}

# reference at 1/4 scale
ref = cv2.imread(str(PHOTOS / files[REFERENCE]), cv2.IMREAD_REDUCED_COLOR_2)
S2 = np.diag([2.0, 2.0, 1.0])
q = 4.0
Sq = np.diag([1 / q, 1 / q, 1.0])
H_ref_q = Sq @ H_base @ S2  # half-res file -> quarter canvas
refq = cv2.warpPerspective(ref, H_ref_q, (int(CW / q), int(CH / q)), flags=cv2.INTER_AREA)
cv2.imwrite(str(WORK / 'ref_q.jpg'), refq)
sift = cv2.SIFT_create(nfeatures=40000)
rg = cv2.cvtColor(refq, cv2.COLOR_BGR2GRAY)
kr, dr = sift.detectAndCompute(rg, None)
print('ref kps', len(kr), flush=True)
flann = cv2.FlannBasedMatcher(dict(algorithm=1, trees=5), dict(checks=64))

out = {'canvas': [CW, CH], 'frame_rect': [ML, MT, FW, FH], 'H': {}}
for i in ids:
    t = time.time()
    im = cv2.imread(str(PHOTOS / files[i]), cv2.IMREAD_REDUCED_GRAYSCALE_4)  # quarter-res file
    k, d = sift.detectAndCompute(im, None)
    m = flann.knnMatch(d, dr, k=2)
    good = [a for a, b in m if a.distance < 0.75 * b.distance]
    ps = np.float32([k[a.queryIdx].pt for a in good])
    pr = np.float32([kr[a.trainIdx].pt for a in good])
    Hq, inl = cv2.findHomography(ps, pr, cv2.USAC_MAGSAC, 2.0, maxIters=20000, confidence=0.9999)
    n = int(inl.sum())
    # file full-res -> canvas full-res
    Hf = np.diag([q, q, 1.0]) @ Hq @ np.diag([1 / 4, 1 / 4, 1.0])
    out['H'][i] = {'file': files[i], 'H': Hf.tolist(), 'inliers': n, 'matches': len(good)}
    # residual
    pp = cv2.perspectiveTransform(ps[inl.ravel() == 1][None], Hq)[0]
    res = np.linalg.norm(pp - pr[inl.ravel() == 1], axis=1)
    print(
        i,
        'kps',
        len(k),
        'good',
        len(good),
        'inliers',
        n,
        'median res(q px) %.2f' % np.median(res),
        '%.1fs' % (time.time() - t),
        flush=True,
    )
    small = cv2.imread(str(PHOTOS / files[i]), cv2.IMREAD_REDUCED_COLOR_4)
    w = cv2.warpPerspective(small, Hq, (refq.shape[1], refq.shape[0]))
    cv2.imwrite(str(WORK / f'warp_{i}.jpg'), cv2.resize(w, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA))
(WORK / 'homographies.json').write_text(json.dumps(out, indent=1))
