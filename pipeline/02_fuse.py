"""02_fuse.py: merge the aligned photographs into one sharp image.

A homography is exact only for a flat sheet. The print bulges and the lens bends, so after alignment the photographs
still disagree by up to dozens of pixels. Per photograph:
  1. mesh flow: SIFT matches against the reference give scattered displacements; five rounds of comparing each with its
     neighbourhood throw out the bad ones, and Gaussian splatting at two scales turns the rest into a dense field;
  2. refinement: phase correlation of 96 px windows, three rounds, for what is left;
  3. a gain map that brings its light to the reference's, and a penalty where a shadow falls on the paper;
  4. a weight per pixel: band-pass energy (sharpness) to the 6th power x shadow x distance from the photo's edge x local
     normalised correlation with the reference (a doubled or shifted patch scores low).
The weights are not blended: averaging photographs that disagree by a pixel or two blurs the lettering. Each spot goes to
the one photograph with the best weight, with a seam about 10 px wide.

  python 02_fuse.py [reference.png] [out.png]
Run twice: the first result is a better reference for the second round than the single photograph was."""

import json
import os
import sys
import time

import cv2
import numpy as np

from common import MERGED, PHOTOS, WORK

cv2.setNumThreads(os.cpu_count())
REFERENCE = '0733'
BLURRED = ('0740', '0741')  # aligned, but shaken: never the best at any spot
cfg = json.loads((WORK / 'homographies.json').read_text())
CW, CH = cfg['canvas']
REF = sys.argv[1] if len(sys.argv) > 1 else None  # a better reference, the size of the canvas
OUT = sys.argv[2] if len(sys.argv) > 2 else str(MERGED)
ids = [k for k in cfg['H'].keys() if k not in BLURRED]
h2 = (CW // 2, CH // 2)
h8 = (CW // 8, CH // 8)
ROWS = 1024


def masked_blur(img, m, s):
    a = cv2.GaussianBlur(img * m[..., None] if img.ndim == 3 else img * m, (0, 0), s)
    b = cv2.GaussianBlur(m, (0, 0), s)
    return a / np.maximum(b, 1e-4)[..., None] if img.ndim == 3 else a / np.maximum(b, 1e-4)


# ---------- reference at half res ----------
if REF:
    ref2 = cv2.resize(cv2.imread(REF), h2, interpolation=cv2.INTER_AREA)
else:
    b = cfg['H'][REFERENCE]
    im = cv2.imread(str(PHOTOS / b['file']))
    H = np.array(b['H'])
    ref2 = cv2.warpPerspective(im, np.diag([0.5, 0.5, 1]) @ H, h2, flags=cv2.INTER_AREA)
    del im
ref8 = cv2.resize(ref2, h8, interpolation=cv2.INTER_AREA).astype(np.float32)
refL8 = ref8.mean(2)

refgray2 = cv2.cvtColor(ref2, cv2.COLOR_BGR2GRAY)
sift = cv2.SIFT_create(contrastThreshold=0.02)
kr, dr = sift.detectAndCompute(refgray2, None)
prk = np.float32([k.pt for k in kr])
print('ref kps', len(kr), flush=True)
flann = cv2.FlannBasedMatcher(dict(algorithm=1, trees=5), dict(checks=50))
rgf2 = refgray2.astype(np.float32)
rg4 = cv2.resize(refgray2, (CW // 4, CH // 4), interpolation=cv2.INTER_AREA).astype(np.float32)


def splat(pts, vals, shape, cell, sig):
    gh, gw = shape[0] // cell + 1, shape[1] // cell + 1
    ix = np.clip((pts[:, 0] / cell).astype(int), 0, gw - 1)
    iy = np.clip((pts[:, 1] / cell).astype(int), 0, gh - 1)
    A = np.zeros((gh, gw, 2), np.float32)
    W = np.zeros((gh, gw), np.float32)
    np.add.at(A, (iy, ix), vals)
    np.add.at(W, (iy, ix), 1)
    return cv2.GaussianBlur(A, (0, 0), sig), cv2.GaussianBlur(W, (0, 0), sig)


def mesh_flow(g2, m2):
    k, d = sift.detectAndCompute(g2, (m2 > 0).astype(np.uint8) * 255)
    mm = flann.knnMatch(d, dr, k=2)
    good = [a for a, b in mm if a.distance < 0.8 * b.distance]
    ps = np.float32([k[a.queryIdx].pt for a in good])
    pr = prk[[a.trainIdx for a in good]]
    disp = ps - pr
    keep = np.linalg.norm(disp, axis=1) < 250
    pr, disp = pr[keep], disp[keep]
    cell = 16
    # robust: compare each match with its neighbourhood (median-ish via iterated mean), iterate
    for it in range(5):
        A, W = splat(pr, disp, g2.shape, cell, 4)
        F = A / np.maximum(W, 1e-6)[..., None]
        ix = np.clip((pr[:, 0] / cell).astype(int), 0, F.shape[1] - 1)
        iy = np.clip((pr[:, 1] / cell).astype(int), 0, F.shape[0] - 1)
        dev = np.linalg.norm(disp - F[iy, ix], axis=1)
        thr = [40, 15, 6, 3, 1.5][it]
        pr, disp = pr[dev < thr], disp[dev < thr]
    A1, W1 = splat(pr, disp, g2.shape, cell, 2.5)
    A2, W2 = splat(pr, disp, g2.shape, cell, 12)
    F1 = A1 / np.maximum(W1, 1e-6)[..., None]
    F2 = A2 / np.maximum(W2, 1e-6)[..., None]
    al = np.clip(W1 / 0.6, 0, 1)[..., None]
    F = F1 * al + F2 * (1 - al)
    F[W2 < 1e-3] = 0
    return cv2.resize(F, (g2.shape[1], g2.shape[0]), interpolation=cv2.INTER_LINEAR), len(pr)


REFHP = None


def refine(g2, m2, flow, iters=3, T=96, S=40):
    global REFHP
    if REFHP is None:
        r = refgray2.astype(np.float32)
        REFHP = r - cv2.GaussianBlur(r, (0, 0), 6)
    H2, W2 = g2.shape
    gx, gy = np.meshgrid(np.arange(W2, dtype=np.float32), np.arange(H2, dtype=np.float32))
    win = cv2.createHanningWindow((T, T), cv2.CV_32F)
    gf = g2.astype(np.float32)
    for it in range(iters):
        sw = cv2.remap(gf, gx + flow[..., 0], gy + flow[..., 1], cv2.INTER_LINEAR)
        sw = sw - cv2.GaussianBlur(sw, (0, 0), 6)
        mw = cv2.remap(m2, gx + flow[..., 0], gy + flow[..., 1], cv2.INTER_NEAREST)
        pts, vals = [], []
        for y in range(0, H2 - T, S):
            for x in range(0, W2 - T, S):
                if mw[y : y + T, x : x + T].min() < 1:
                    continue
                a = REFHP[y : y + T, x : x + T]
                b = sw[y : y + T, x : x + T]
                if a.std() < 4 or b.std() < 4:
                    continue
                (dx, dy), r = cv2.phaseCorrelate(a, b, win)
                if r > 0.12 and abs(dx) < 30 and abs(dy) < 30:
                    pts.append((x + T / 2, y + T / 2))
                    vals.append((dx, dy))
        if len(pts) < 20:
            break
        pts = np.float32(pts)
        vals = np.float32(vals)
        # robust: drop tiles disagreeing with neighbours
        for thr in (8, 3):
            A, Wt = splat(pts, vals, g2.shape, S, 1.5)
            F = A / np.maximum(Wt, 1e-6)[..., None]
            ix = np.clip((pts[:, 0] / S).astype(int), 0, F.shape[1] - 1)
            iy = np.clip((pts[:, 1] / S).astype(int), 0, F.shape[0] - 1)
            ok = np.linalg.norm(vals - F[iy, ix], axis=1) < thr
            pts, vals = pts[ok], vals[ok]
        A, Wt = splat(pts, vals, g2.shape, S, 1.2)
        F = A / np.maximum(Wt, 1e-6)[..., None] * np.clip(Wt / 0.3, 0, 1)[..., None]  # fade to 0 where no evidence
        upd = cv2.resize(F, (W2, H2), interpolation=cv2.INTER_LINEAR)
        flow = flow + upd
        print('   refine it', it, 'tiles', len(pts), 'mean |d| %.2f' % float(np.linalg.norm(vals, axis=1).mean()), flush=True)
    return flow


def lncc(a, b, s):
    a = a - cv2.GaussianBlur(a, (0, 0), 8)
    b = b - cv2.GaussianBlur(b, (0, 0), 8)
    return cv2.GaussianBlur(a * b, (0, 0), s) / np.sqrt(
        cv2.GaussianBlur(a * a, (0, 0), s) * cv2.GaussianBlur(b * b, (0, 0), s) + 1e-3
    )


W4 = {}
cache = {}
stats = {}


def proc(i, need_w):
    """one photograph, warped onto the canvas at full size; with need_w its weight map (1/4 size) instead"""
    t = time.time()
    e = cfg['H'][i]
    src = cv2.imread(str(PHOTOS / e['file']))
    H = np.array(e['H'])
    Hinv = np.linalg.inv(H)
    # --- coarse warp at half res, flow vs reference ---
    w2 = cv2.warpPerspective(src, np.diag([0.5, 0.5, 1]) @ H, h2, flags=cv2.INTER_AREA)
    m2 = cv2.warpPerspective(np.ones(src.shape[:2], np.uint8), np.diag([0.5, 0.5, 1]) @ H, h2, flags=cv2.INTER_NEAREST).astype(
        np.float32
    )
    m2 = cv2.erode(m2, np.ones((41, 41), np.uint8))
    g2 = cv2.cvtColor(w2, cv2.COLOR_BGR2GRAY)
    if i in cache:
        fs, nm = cache[i]
        flow = cv2.resize(fs, (g2.shape[1], g2.shape[0]), interpolation=cv2.INTER_LINEAR)
    else:
        flow, nm = mesh_flow(g2, m2)  # ref(x) ~ src_warp(x + flow)
        if i != REFERENCE or REF:
            flow = refine(g2, m2, flow)
        cache[i] = (cv2.resize(flow, (g2.shape[1] // 4, g2.shape[0] // 4), interpolation=cv2.INTER_AREA), nm)
    fm = np.linalg.norm(flow, axis=2)
    stats[i] = dict(matches=nm, flow_med=float(np.median(fm[m2 > 0])), flow_p95=float(np.percentile(fm[m2 > 0], 95)))
    # --- tone gain + shadow penalty at 1/8 ---
    w8 = cv2.resize(w2, h8, interpolation=cv2.INTER_AREA).astype(np.float32)
    m8 = cv2.resize(m2, h8, interpolation=cv2.INTER_AREA)
    m8b = (m8 > 0.99).astype(np.float32)
    gain8 = masked_blur(ref8, m8b, 25) / np.maximum(masked_blur(w8, m8b, 25), 1)
    gain8 = np.clip(gain8, 0.4, 3.0)
    L8 = masked_blur(w8.mean(2), m8b, 6) / np.maximum(masked_blur(refL8, m8b, 6), 1)
    med = np.median(L8[m8b > 0])
    shadow8 = np.clip((L8 / med - 0.75) / 0.15, 0, 1)  # local dimming >25% vs own level => penalise
    # --- full-res remap in row chunks ---
    fl_full_x = cv2.resize(flow[..., 0], (CW, CH), interpolation=cv2.INTER_LINEAR) * 2
    fl_full_y = cv2.resize(flow[..., 1], (CW, CH), interpolation=cv2.INTER_LINEAR) * 2
    gain = cv2.resize(gain8, (CW, CH), interpolation=cv2.INTER_LINEAR)
    wfull = np.zeros((CH, CW, 3), np.float32)
    valid = np.zeros((CH, CW), np.uint8)
    ones = np.full(src.shape[:2], 255, np.uint8)
    xs = np.arange(CW, dtype=np.float32)
    for y0 in range(0, CH, ROWS):
        y1 = min(CH, y0 + ROWS)
        X = xs[None, :] + fl_full_x[y0:y1]
        Y = np.arange(y0, y1, dtype=np.float32)[:, None] + fl_full_y[y0:y1]
        d = Hinv[2, 0] * X + Hinv[2, 1] * Y + Hinv[2, 2]
        mx = ((Hinv[0, 0] * X + Hinv[0, 1] * Y + Hinv[0, 2]) / d).astype(np.float32)
        my = ((Hinv[1, 0] * X + Hinv[1, 1] * Y + Hinv[1, 2]) / d).astype(np.float32)
        wfull[y0:y1] = cv2.remap(src, mx, my, cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_CONSTANT).astype(np.float32) * gain[y0:y1]
        valid[y0:y1] = cv2.remap(ones, mx, my, cv2.INTER_NEAREST, borderMode=cv2.BORDER_CONSTANT)
    del fl_full_x, fl_full_y, gain, src
    # --- sharpness (band energy) ---
    g = wfull.mean(2)
    band = cv2.GaussianBlur(g, (0, 0), 0.8) - cv2.GaussianBlur(g, (0, 0), 2.5)
    en4 = cv2.resize(band * band, (CW // 4, CH // 4), interpolation=cv2.INTER_AREA)
    en4 = cv2.GaussianBlur(en4, (0, 0), 6)
    del g, band
    sh4 = cv2.resize(shadow8, (CW // 4, CH // 4), interpolation=cv2.INTER_LINEAR)
    v4 = (cv2.resize(valid, (CW // 4, CH // 4), interpolation=cv2.INTER_AREA) >= 254).astype(np.uint8)
    fe4 = np.clip(cv2.distanceTransform(v4, cv2.DIST_L2, 5) / 50.0 - 0.3, 0, 1)
    del valid
    if not need_w:
        return wfull, None
    sg4 = cv2.resize(wfull.mean(2), (CW // 4, CH // 4), interpolation=cv2.INTER_AREA)
    ncc = lncc(sg4, rg4, 10)
    sg2 = cv2.resize(wfull.mean(2), h2, interpolation=cv2.INTER_AREA)
    n2 = lncc(sg2, rgf2, 12)  # finer: catches camera-shake doubles and ~10px misalignment
    del sg2
    n2q = cv2.resize(n2, (CW // 4, CH // 4), interpolation=cv2.INTER_AREA)
    q4 = np.clip((np.minimum(ncc, n2q) - 0.6) / 0.3, 0, 1) ** 3
    stats[i]['ncc2_med'] = float(np.median(n2q[v4 > 0]))
    q4[cv2.GaussianBlur(np.abs(rg4 - cv2.GaussianBlur(rg4, (0, 0), 8)), (0, 0), 10) < 1.5] = 1  # featureless paper: can't judge
    stats[i]['ncc_med'] = float(np.median(ncc[v4 > 0]))
    w4 = (en4 / 10.0 + 1e-3) ** 6 * (sh4 + 1e-3) * fe4 * (q4 + 1e-3)
    print(i, stats[i], '%.0fs' % (time.time() - t), flush=True)
    return None, w4


for i in ids:
    _, W4[i] = proc(i, True)
# winner-take-all labels on smoothed weights, narrow feather
lw = np.stack([np.log(cv2.GaussianBlur(W4[i], (0, 0), 3) + 1e-30) for i in ids])
for k, i in enumerate(ids):
    lw[k][W4[i] <= 0] = -1e9
lab = np.argmax(lw, 0)
win = cv2.resize(lab.astype(np.int16), (CW // 8, CH // 8), interpolation=cv2.INTER_NEAREST)
num = np.zeros((CH, CW, 3), np.float32)
den = np.zeros((CH, CW), np.float32)
for idx, i in enumerate(ids):
    oh = (lab == idx).astype(np.float32)
    if oh.sum() == 0:
        continue
    oh = cv2.GaussianBlur(oh, (0, 0), 2.5) * (W4[i] > 0)  # ~10 px full-res feather, never outside valid
    wfull, _ = proc(i, False)
    wf = cv2.resize(oh, (CW, CH), interpolation=cv2.INTER_LINEAR)
    num += wfull * wf[..., None]
    den += wf
    del wfull, wf
    print('blend', i, flush=True)

out = num / np.maximum(den, 1e-37)[..., None]
out[den <= 1e-37] = 0
print('zero-weight px inside canvas:', int((den <= 1e-37).sum()))
cv2.imwrite(OUT, np.clip(out, 0, 255).astype(np.uint8))
# which photograph won where
pal = np.uint8(
    [
        [60, 60, 200],
        [60, 200, 60],
        [200, 60, 60],
        [0, 200, 200],
        [200, 0, 200],
        [200, 200, 0],
        [120, 120, 255],
        [120, 255, 120],
        [255, 120, 120],
        [0, 120, 255],
        [255, 0, 120],
        [120, 0, 255],
    ]
)
wm = pal[np.clip(win, 0, 11)]
for k, i in enumerate(ids):
    cv2.putText(wm, i, (10, 40 + 35 * k), 0, 1, pal[k].tolist(), 2)
cv2.imwrite(OUT.replace('.png', '_winners.png'), wm)
with open(OUT.replace('.png', '_stats.json'), 'w') as f:
    json.dump(stats, f, indent=1)
