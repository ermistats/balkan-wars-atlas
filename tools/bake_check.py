"""bake_check.py: find baked squares that came out wrong: when Chrome runs out of memory for its raster tiles it leaves
   some out (bare paper, or land without its colour in part of a square).
   Every place on the map is drawn at up to seven zoom levels, each from its own shot, so the levels vote: the map is cut
   into cells of 64 map px, each level gives the cell's median colour (names and lines hardly move a median), and a square
   is flagged when enough of its cells differ from the middle value of all levels.
   python tools/bake_check.py <far squares dir> [<near squares dir>] [--list <out.json>]
   Prints one line per suspect square, "folder L i j share", worst first."""
import json, os, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from PIL import Image

CELL = 64            # map px
FAR_OFF = 13         # a cell differs: some channel this far (0..255) from the levels' middle value
# a square is suspect when this share of its cells differ: more where it has few cells (a big letter can fill one) and at
# the farthest levels, where names cover much of the ground
SHARE = {-1: .75, 0: .3, 1: .15, 2: .1, 3: .1, 4: .35, 5: .35}


def cells(im, L):
    """The square's median colours, one per cell: an array [rows, cols, rgb]."""
    a = np.asarray(im.convert('RGB'))
    n = 256 * 2 ** L // CELL if L >= 0 else 2          # cells per side (level -1: 2, level 5: 128)
    c = a.shape[0] // n
    st = max(1, c // 32)                               # a few hundred samples a cell are plenty
    a = a[:n * c, :n * c].reshape(n, c, n, c, 3)[:, ::st, :, ::st]
    return np.median(a, axis=(1, 3)).astype(np.int16)


def read(job):
    path, L, i, j = job
    with Image.open(path) as im:
        return L, i, j, cells(im, L)


def squares(d):
    for L in os.listdir(d):
        if os.path.isdir(os.path.join(d, L)):
            for fn in os.listdir(os.path.join(d, L)):
                if fn.endswith('.webp'):
                    i, j = map(int, fn[:-5].split('_'))
                    yield os.path.join(d, L, fn), int(L), i, j


def vote(dirs):
    """The cells of every level on one grid, and their middle value: ({level: grid}, middle, (x0, y0) in cells)."""
    jobs = [q for d in dirs for q in squares(d)]
    with ProcessPoolExecutor(max_workers=min(10, os.cpu_count() or 1)) as ex:
        got = list(ex.map(read, jobs, chunksize=32))
    ext = [(i * v.shape[0], j * v.shape[0], (i + 1) * v.shape[0], (j + 1) * v.shape[0]) for L, i, j, v in got]
    x0, y0 = min(e[0] for e in ext), min(e[1] for e in ext)
    w, h = max(e[2] for e in ext) - x0, max(e[3] for e in ext) - y0
    grids = {}
    for L, i, j, v in got:
        g = grids.setdefault(L, np.full((h, w, 3), np.nan, np.float32))
        n = v.shape[0]
        g[j * n - y0:(j + 1) * n - y0, i * n - x0:(i + 1) * n - x0] = v
    import warnings
    with warnings.catch_warnings():
        warnings.simplefilter('ignore')               # places no level covers
        mid = np.nanmedian(np.stack(list(grids.values())), axis=0)
    return got, mid, (x0, y0)


def share(v, mid, i, j, org):
    """The share of the square's cells that differ from the middle value."""
    n = v.shape[0]
    x, y = i * n - org[0], j * n - org[1]
    m = mid[y:y + n, x:x + n]
    return float((np.abs(v[:m.shape[0], :m.shape[1]] - m).max(axis=2) > FAR_OFF).mean())


def main(argv):
    listing = None
    if '--list' in argv:
        k = argv.index('--list'); listing = argv[k + 1]; del argv[k:k + 2]
    got, mid, org = vote(argv)
    out = []
    for L, i, j, v in got:
        s = share(v, mid, i, j, org)
        if s >= SHARE.get(L, .1):
            out.append((L, i, j, round(s, 2)))
    out.sort(key=lambda t: -t[3])
    for L, i, j, s in out:
        print(argv[0] if L > 0 else argv[-1], L, i, j, s)
    if listing:
        with open(listing, 'w') as f:
            json.dump(out, f)
    print(f'{len(out)} suspects of {len(got)} squares')


if __name__ == '__main__':
    main(sys.argv[1:])
