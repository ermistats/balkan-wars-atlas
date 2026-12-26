"""terrain_build.py: the ground of each battle story in 3D. For the region of the map a story shows (all its
steps' frames, with a margin), an elevation grid laid out on the map's own pixels: each grid point is taken back from
the map to lon/lat through the story's own fit (battle_build.make_proj, the same that placed the story on the map, so
the ground lines up with the drawing), and its height read from the open Terrain Tiles (AWS Open Data, terrarium PNGs:
SRTM, GMTED, ETOPO; https://registry.opendata.aws/terrain-tiles/). The sea is held flat at 0 m.

Out: history/terrain/<story id>.png (heights as 16 bit in red and green: v = round((h + 500) * 4)) and
history/terrain/index.json ({id: {rect, nx, ny, mpp, min, max}}; rect in map px, mpp metres per map px).
The downloaded tiles are kept in a cache folder outside the repository (--cache DIR, default %TEMP%/terrarium).
Usage: python tools/terrain_build.py [--only id,id] [--cache DIR]"""
import json
import math
import os
import sys
import time
import urllib.request

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import battle_build as BB  # noqa: E402

J = BB.J
CELL_M = 250           # the grid's spacing on the ground, in metres ...
CELLS = (256, 600)     # ... with the longer side between these many points (a mesh of ~300 000 vertices at most)
MARGIN = .45           # around the union of the frames, as a share of its size on each side
URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
GC = BB.GEO


def ll2px_v(lon, lat):
    u, v = (lon - 24) / 4, (lat - 41) / 4
    t = [np.ones_like(u), u, v, u * u, u * v, v * v]
    return sum(k * x for k, x in zip(GC['px_x'], t)), sum(k * x for k, x in zip(GC['px_y'], t))


def forward(fit, lon, lat):
    """the story's projection (battle_build.make_proj, without the snapping to printed towns), on arrays"""
    P_, Q_, gx, gy, mx, my, res, cl = fit
    x, y = ll2px_v(lon, lat)
    X, Y = P_ * (x - gx) - Q_ * (y - gy) + mx, Q_ * (x - gx) + P_ * (y - gy) + my
    tw, sx, sy = np.ones_like(X), np.zeros_like(X), np.zeros_like(X)
    for alon, alat, rx, ry in res:
        w = 3 * np.exp(-((np.hypot((alon - lon) * cl, alat - lat)) / .07) ** 2)
        tw += w; sx += w * rx; sy += w * ry
    return X + sx / tw, Y + sy / tw


def inverse(fit, X, Y, lon0, lat0):
    """map px -> lon/lat by Newton's method from a first guess"""
    lon, lat = np.full_like(X, lon0, dtype=float), np.full_like(X, lat0, dtype=float)
    # first guess and fixed step: the smooth part of the fit (without the pull onto the towns) at the centre
    e = 1e-3
    sm = fit[:6] + ([], fit[7])
    x0, y0 = forward(sm, np.array([lon0]), np.array([lat0]))
    xa, ya = forward(sm, np.array([lon0 + e]), np.array([lat0]))
    xb, yb = forward(sm, np.array([lon0]), np.array([lat0 + e]))
    A = np.array([[(xa - x0)[0] / e, (xb - x0)[0] / e], [(ya - y0)[0] / e, (yb - y0)[0] / e]])
    Ai = np.linalg.inv(A)
    x0, y0 = forward(fit, np.array([lon0]), np.array([lat0]))
    dx, dy = X - x0[0], Y - y0[0]
    lon = lon0 + Ai[0, 0] * dx + Ai[0, 1] * dy
    lat = lat0 + Ai[1, 0] * dx + Ai[1, 1] * dy
    best, bl, bt = np.full(X.shape, np.inf), lon.copy(), lat.copy()
    for k in range(40):
        fx, fy = forward(fit, lon, lat)
        rx, ry = X - fx, Y - fy
        er = np.hypot(rx, ry)
        m = er < best
        best[m], bl[m], bt[m] = er[m], lon[m], lat[m]
        d = .8 if k < 20 else .4
        lon = lon + d * (Ai[0, 0] * rx + Ai[0, 1] * ry)
        lat = lat + d * (Ai[1, 0] * rx + Ai[1, 1] * ry)
    lon, lat = bl, bt
    # then, where that left a point off (the printed map is drawn freely and the pull onto its towns can fold it a
    # little: a town 250 px off its true place), Newton steps with the local derivative, each step cut short until it brings the point closer (and never
    # more than 0.05 deg), keeping each point's best answer
    fx, fy = forward(fit, lon, lat)
    err = np.hypot(X - fx, Y - fy)
    for _ in range(15):
        ax, ay = forward(fit, lon + e, lat)
        bx, by = forward(fit, lon, lat + e)
        a, b, c, d = (ax - fx) / e, (bx - fx) / e, (ay - fy) / e, (by - fy) / e
        det = a * d - b * c
        det = np.where(np.abs(det) < 1e-9, 1e-9, det)
        rx, ry = X - fx, Y - fy
        dl, dt = (d * rx - b * ry) / det, (-c * rx + a * ry) / det
        n = np.hypot(dl, dt); k = np.minimum(1, .05 / np.maximum(n, 1e-12)); dl, dt = dl * k, dt * k
        done = np.zeros(X.shape, bool)
        for _h in range(8):
            nl, nt = lon + dl, lat + dt
            gx, gy = forward(fit, nl, nt)
            ne = np.hypot(X - gx, Y - gy)
            ok = (ne < err) & ~done
            lon, lat, err = np.where(ok, nl, lon), np.where(ok, nt, lat), np.where(ok, ne, err)
            fx, fy = np.where(ok, gx, fx), np.where(ok, gy, fy)
            done |= ok
            dl, dt = dl / 2, dt / 2
            if done.all():
                break
        if np.percentile(err, 99.9) < .05:
            break
    fx, fy = forward(fit, lon, lat)
    e = np.hypot(fx - X, fy - Y)
    return lon, lat, (float(np.percentile(e, 99)), float(e.max()))


class Tiles:
    def __init__(self, cache):
        self.cache, self.mem, self.got = cache, {}, 0

    def get(self, z, x, y):
        k = (z, x, y)
        if k in self.mem:
            return self.mem[k]
        p = os.path.join(self.cache, str(z), str(x), f'{y}.png')
        if not os.path.exists(p):
            os.makedirs(os.path.dirname(p), exist_ok=True)
            for n in range(4):
                try:
                    req = urllib.request.Request(URL.format(z=z, x=x, y=y), headers={'User-Agent': 'map-viewer-terrain/1.0'})
                    data = urllib.request.urlopen(req, timeout=30).read()
                    break
                except Exception:  # noqa: BLE001 - try again, then give up on the tile
                    if n == 3:
                        print('failed:', URL.format(z=z, x=x, y=y)); raise
                    time.sleep(1 + n)
            with open(p, 'wb') as f:
                f.write(data)
            self.got += 1
        a = np.asarray(Image.open(p).convert('RGB'), dtype=np.float64)
        h = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
        self.mem[k] = h
        return h

    def sample(self, lon, lat, z):
        n = 2 ** z
        fx = (lon + 180) / 360 * n * 256
        fy = (1 - np.log(np.tan(np.radians(lat)) + 1 / np.cos(np.radians(lat))) / math.pi) / 2 * n * 256
        out = np.zeros_like(fx)
        x0, y0 = np.floor(fx - .5).astype(int), np.floor(fy - .5).astype(int)
        tx, ty = fx - .5 - x0, fy - .5 - y0
        val = lambda X, Y: self._px(X, Y, z)
        out = (val(x0, y0) * (1 - tx) * (1 - ty) + val(x0 + 1, y0) * tx * (1 - ty) + val(x0, y0 + 1) * (1 - tx) * ty + val(x0 + 1, y0 + 1) * tx * ty)
        return out

    def _px(self, X, Y, z):
        out = np.zeros(X.shape)
        TX, TY = X // 256, Y // 256
        for tx, ty in set(zip(TX.ravel().tolist(), TY.ravel().tolist())):
            m = (TX == tx) & (TY == ty)
            out[m] = self.get(z, tx, ty)[Y[m] - ty * 256, X[m] - tx * 256]
        return out


def main():
    args = sys.argv[1:]
    only, cache = None, os.path.join(os.environ.get('TEMP', '/tmp'), 'terrarium')
    if '--only' in args:
        k = args.index('--only'); only = set(args[k + 1].split(',')); del args[k:k + 2]
    if '--cache' in args:
        k = args.index('--cache'); cache = args[k + 1]; del args[k:k + 2]
    if args:                                  # this run downloads tiles and rewrites the grids: never on a mistyped option
        sys.exit(__doc__)
    built = {s['id'][3:]: s for s in BB.load(J('history', 'battle_stories.json'))['stories']}
    ip = J('history', 'terrain', 'index.json')
    index = BB.load(ip) if os.path.exists(ip) else {}
    T = Tiles(cache)
    for sid, st in built.items():
        if only and sid not in only:
            continue
        src = BB.load(J('history', 'battle_stories', 'src', sid + '.json'))
        pts = [(float(p['lon']), float(p['lat'])) for p in src.get('places', [])]
        pts += [(float(u['lon']), float(u['lat'])) for s in src.get('steps', []) for u in s.get('units', []) if u.get('lon') is not None]
        proj = BB.make_proj(pts)
        fr = [s['frame'] for s in st['steps'] if s.get('frame')]
        x0, y0 = min(f[0] for f in fr), min(f[1] for f in fr)
        x1, y1 = max(f[2] for f in fr), max(f[3] for f in fr)
        w, h = max(x1 - x0, 300), max(y1 - y0, 300)
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        # a margin all round, and never narrower than about 4:3, so a tilted view keeps ground in the distance
        W, H = w * (1 + 2 * MARGIN), h * (1 + 2 * MARGIN)
        W, H = max(W, H * .75), max(H, W * .75)
        rect = [round(cx - W / 2), round(cy - H / 2), round(cx + W / 2), round(cy + H / 2)]
        W, H = rect[2] - rect[0], rect[3] - rect[1]
        # the spacing: about CELL_M on the ground (metres per px from the centre of the region, by the georeference)
        la, lb, _ = inverse(proj.fit, np.array([[cx, cx + 100.0, cx]]), np.array([[cy, cy, cy + 100.0]]), *[sum(q) / len(pts) for q in zip(*pts)])
        c0 = math.cos(math.radians(lb[0, 0]))
        m100 = (math.hypot((la[0, 1] - la[0, 0]) * c0, lb[0, 1] - lb[0, 0]) + math.hypot((la[0, 2] - la[0, 0]) * c0, lb[0, 2] - lb[0, 0])) / 2 * 111320
        cells = max(CELLS[0], min(CELLS[1], int(math.ceil(max(W, H) * m100 / 100 / CELL_M)) + 1))
        step = max(W, H) / (cells - 1)
        nx, ny = int(round(W / step)) + 1, int(round(H / step)) + 1
        X, Y = np.meshgrid(np.linspace(rect[0], rect[2], nx), np.linspace(rect[1], rect[3], ny))
        lon0, lat0 = sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)
        lon, lat, err = inverse(proj.fit, X, Y, lon0, lat0)
        # metres per map px, at the middle (along both axes)
        i, j = ny // 2, nx // 2
        cl = math.cos(math.radians(lat[i, j]))
        dxm = math.hypot((lon[i, j + 1] - lon[i, j]) * cl, lat[i, j + 1] - lat[i, j]) * 111320 / step
        dym = math.hypot((lon[i + 1, j] - lon[i, j]) * cl, lat[i + 1, j] - lat[i, j]) * 111320 / step
        mpp = (dxm + dym) / 2
        cell_m = step * mpp
        z = max(6, min(12, int(math.ceil(math.log2(156543 * cl / (cell_m / 2))))))
        hgt = np.maximum(T.sample(lon, lat, z), 0)
        v = np.clip(np.round((hgt + 500) * 4), 0, 65535).astype(np.uint32)
        img = np.zeros((ny, nx, 3), np.uint8)
        img[..., 0] = v >> 8; img[..., 1] = v & 255
        Image.fromarray(img, 'RGB').save(J('history', 'terrain', sid + '.png'), optimize=True)
        index[sid] = {'rect': rect, 'nx': nx, 'ny': ny, 'mpp': round(mpp, 2), 'min': round(float(hgt.min())), 'max': round(float(hgt.max())), 'z': z}
        print(f'{sid}: {nx}x{ny}, {W}x{H} px, {mpp:.0f} m/px, cell {cell_m:.0f} m, z{z}, {hgt.min():.0f}-{hgt.max():.0f} m, inverse err p99 {err[0]:.1f} px max {err[1]:.0f}, tiles fetched so far {T.got}')
    with open(ip, 'w', encoding='utf-8') as f:
        json.dump({k: index[k] for k in sorted(index)}, f, separators=(',', ':'))


if __name__ == '__main__':
    main()
