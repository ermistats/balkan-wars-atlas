"""bake_check.py (3.22): find baked squares that came out wrong (a shot taken before Chrome had drawn the map: paper only,
   or a layer missing). Each square is compared, blurred to its broad colours, with the same place in a coarser level
   of the same set, which is drawn from other shots; a square far from it is listed.
   python tools/bake_check.py <squares dir> <focus|-> <coarse squares dir> <coarse level> [levels]
     e.g. tools/bake_check.py tiles_dig_plain_deep - tiles_dig_plain/main 1 0,-1
          tools/bake_check.py tiles_dig/main - tiles_dig/main 5 1,2,3,4
   Prints one line per suspect square, "L i j score", and writes them to <squares dir>/suspects.json."""
import json, os, sys
from PIL import Image, ImageFilter, ImageStat

G = 8          # compare on a G x G grid of mean colours


def grid(im):
    return list(im.convert('RGB').resize((G, G), Image.BOX).get_flattened_data()) if hasattr(Image.Image, 'get_flattened_data') else list(im.convert('RGB').resize((G, G), Image.BOX).getdata())


def score(fim, coarse, CL, L, i, j, cache, tile=256):
    """How far square (L, i, j) of image fim is from the same place in level CL of the squares folder coarse:
       above 18 it is suspect; None when that place has no coarse square."""
    span, cspan = tile * 2 ** L, tile * 2 ** CL
    x0, y0 = i * span, j * span
    ci, cj = x0 // cspan, y0 // cspan
    key = (coarse, CL, ci, cj)
    if key not in cache:
        p = os.path.join(coarse, str(CL), f'{ci}_{cj}.webp')
        cache[key] = Image.open(p).convert('RGB') if os.path.exists(p) else None
    c = cache[key]
    if c is None:
        return None
    px = c.width / cspan
    box = (int((x0 - ci * cspan) * px), int((y0 - cj * cspan) * px), int((x0 - ci * cspan + span) * px), int((y0 - cj * cspan + span) * px))
    if box[2] - box[0] < 2:
        return None
    fim = fim.convert('RGB')
    a = grid(fim.filter(ImageFilter.BoxBlur(6)))
    cb = c.crop(box)
    b = grid(cb)
    # a shot taken before anything was drawn: bare paper, flat, where the coarse level has lines or names
    fs, cs = ImageStat.Stat(fim.convert('L')).stddev[0], ImageStat.Stat(cb.convert('L')).stddev[0]
    if fs < 4.5 and cs > 9:
        # plus how far its colour is from the coarse place: an open sea under a big name is flat too, but sea-coloured
        mf, mc = ImageStat.Stat(fim).mean, ImageStat.Stat(cb).mean
        return 50 + cs + sum(abs(x - y) for x, y in zip(mf, mc))
    # a missing colour layer turns the land colours and the sea into bare paper: colour lost against the coarse
    # level, cell by cell (names and lines add dark strokes, not colour, so they hardly count)
    loss = sorted(max(0, (max(q) - min(q)) - (max(p) - min(p))) for p, q in zip(a, b))
    # the sea is pale and less coloured than the paper: lost sea shows as lost blue (blue minus red)
    blue = sorted(max(0, (q[2] - q[0]) - (p[2] - p[0])) for p, q in zip(a, b))
    return max(sum(loss[-G * 2:]), sum(blue[-G * 2:]) * .6) / (G * 2)   # the worst quarter of the cells: a block missing in part of a square counts


def main(sq, coarse, CL, levels):
    cache, out = {}, []
    for L in levels:
        d = os.path.join(sq, str(L))
        if not os.path.isdir(d):
            continue
        for fn in os.listdir(d):
            if not fn.endswith('.webp'):
                continue
            i, j = map(int, fn[:-5].split('_'))
            sc = score(Image.open(os.path.join(d, fn)), coarse, CL, L, i, j, cache)
            if sc is not None and sc > 18:
                out.append((L, i, j, round(sc, 1)))
    out.sort(key=lambda t: -t[3])
    for t in out:
        print(*t)
    json.dump(out, open(os.path.join(sq, 'suspects.json'), 'w'))
    print(f'{len(out)} suspects')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[3], int(sys.argv[4]), [int(x) for x in (sys.argv[5] if len(sys.argv) > 5 else '0,-1').split(',')])
