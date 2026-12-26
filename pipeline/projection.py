"""projection.py: longitude and latitude to map pixels, for everything drawn beyond the printed sheet.

The polynomial of 10_georeference.py follows its 18 crossings and nothing else. This is a real projection fitted to the
print:
  1. a Lambert conformal conic and an affine map, by least squares over a grid of standard parallels and central meridians,
     with outliers dropped by a robust limit (3.5 x 1.4826 x the median error) and refitted four times. The control points
     are every town of the map whose real position is known, 300 of them, plus the graticule's crossings at weight 8;
  2. a smooth local correction: the residuals of those points, averaged with a Gaussian kernel (sigma 700 px), so the
     transform follows the small distortions of the print and of the photographs where the print is. It fades with the
     distance from the sheet (2200 px), and far away the plain projection holds.

  python pipeline/projection.py       prints the fit, reading only files of this repository"""

import json
import os

import numpy as np

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
MAIN_RECT = (3095, 1015, 12950, 11800)
SIGMA, TAPER, GRID_W = 700.0, 2200.0, 8.0
r = np.radians


def lcc(lon, lat, p1, p2, l0, f0=40.0):
    lon, lat = np.asarray(lon, float), np.asarray(lat, float)
    p1, p2, f0 = r(p1), r(p2), r(f0)
    n = (
        np.sin(p1)
        if abs(p1 - p2) < 1e-9
        else np.log(np.cos(p1) / np.cos(p2)) / np.log(np.tan(np.pi / 4 + p2 / 2) / np.tan(np.pi / 4 + p1 / 2))
    )
    F = np.cos(p1) * np.tan(np.pi / 4 + p1 / 2) ** n / n
    rho = F / np.tan(np.pi / 4 + r(lat) / 2) ** n
    rho0 = F / np.tan(np.pi / 4 + f0 / 2) ** n
    th = n * r(lon - l0)
    return np.stack([rho * np.sin(th), rho0 - rho * np.cos(th)], -1)


def control_points():
    D = json.load(open(os.path.join(ROOT, 'history/dossiers.json'), encoding='utf-8'))
    T = json.load(open(os.path.join(ROOT, 'vectors/towns.geojson'), encoding='utf-8'))['features']
    town = {}
    for f in T:
        if f['properties'].get('area', 'main') != 'main':
            continue
        for i in f['properties'].get('label_ids') or []:
            town[i] = f['geometry']['coordinates']
    P, L, W, N = [], [], [], []
    for k, d in D.items():
        t = d.get('type') or ''
        if d.get('lat') is None or 'country' in t or 'region' in t:
            continue
        for i in d.get('label_ids') or []:
            if i in town:
                P.append(town[i])
                L.append([float(d['lon']), float(d['lat'])])
                W.append(1.0)
                N.append(k)
                break
    g = json.load(open(os.path.join(ROOT, 'vectors/georef.json'), encoding='utf-8'))
    for c in g['control_points']:
        P.append(c['px'])
        L.append([c['lon'], c['lat']])
        W.append(GRID_W)
        N.append('grid %s,%s' % (c['lon'], c['lat']))
    return np.array(P, float), np.array(L, float), np.array(W), N


def _rect_dist(xy):
    x0, y0, x1, y1 = MAIN_RECT
    dx = np.maximum(np.maximum(x0 - xy[..., 0], 0), xy[..., 0] - x1)
    dy = np.maximum(np.maximum(y0 - xy[..., 1], 0), xy[..., 1] - y1)
    return np.hypot(dx, dy)


class Transform:
    def __init__(self, verbose=False):
        P, L, W, N = control_points()
        keep = np.ones(len(P), bool)
        for it in range(4):
            best = None
            for p1 in np.arange(30, 46, 1.0):
                for p2 in np.arange(p1, 52, 1.0):
                    for l0 in np.arange(18, 30, 1.0):
                        X = lcc(L[:, 0], L[:, 1], p1, p2, l0)
                        A = np.c_[X, np.ones(len(X))]
                        sw = np.sqrt(W * keep)[:, None]
                        C, *_ = np.linalg.lstsq(A * sw, P * sw, rcond=None)
                        e = np.hypot(*(A @ C - P).T)
                        rms = np.sqrt((W * keep * e**2).sum() / (W * keep).sum())
                        if best is None or rms < best[0]:
                            best = (rms, p1, p2, l0, C, e)
            rms, p1, p2, l0, C, e = best
            keep = (e < max(3.5 * 1.4826 * np.median(e[keep]), 160)) | (W > 1)
            if verbose:
                print('fit %d: rms %.1f px, LCC %g/%g, l0 %g, %d of %d points kept' % (it, rms, p1, p2, l0, keep.sum(), len(P)))
        self.p = (p1, p2, l0)
        self.C = C
        X = self.base(L)
        self.cx, self.cres, self.cw = X[keep], (P - X)[keep], W[keep]
        self.fit_err = np.hypot(*(self(L) - P).T)
        self.keep = keep
        self.names = N
        if verbose:
            print(
                'after the local correction: median %.1f px, 90%% %.1f px (all points)'
                % (np.median(self.fit_err), np.percentile(self.fit_err, 90))
            )

    def base(self, ll):
        ll = np.asarray(ll, float)
        X = lcc(ll[..., 0], ll[..., 1], *self.p)
        return X @ self.C[:2] + self.C[2]

    def corr(self, xy):
        xy = np.asarray(xy, float)
        flat = xy.reshape(-1, 2)
        out = np.zeros_like(flat)
        for s in range(0, len(flat), 4000):
            q = flat[s : s + 4000]
            d2 = ((q[:, None, :] - self.cx[None]) ** 2).sum(-1)
            k = np.exp(-d2 / (2 * SIGMA**2)) * self.cw[None]
            ks = k.sum(1)
            v = (k @ self.cres) / np.maximum(ks, 1e-12)[:, None]
            v *= (ks / (ks + 0.05))[:, None]  # thin support (few points around): less correction
            out[s : s + 4000] = v
        taper = np.exp(-((_rect_dist(flat) / TAPER) ** 2))[:, None]
        return (out * taper).reshape(xy.shape)

    def __call__(self, ll):
        b = self.base(ll)
        return b + self.corr(b)


if __name__ == '__main__':
    T = Transform(verbose=True)
    for k in np.argsort(-T.fit_err)[:8]:
        print('  %-28s %5.0f px' % (T.names[k], T.fit_err[k]))
