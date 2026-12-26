"""bake_patch.py: cut shots taken again (tools/bake.mjs --only) into the squares folders, in place.
   python tools/bake_patch.py <far squares dir> <near squares dir> <shots dir> [<shots dir> ...] [--put list.json]
   A square is replaced only when the new one agrees better with the other zoom levels (bake_check.py) than the one there:
   a retake that came out worse (Chrome sometimes shoots before it has drawn) never spoils a good square.
   --put: the drawing itself changed there, so the squares listed ([L, i, j]) are replaced whatever the vote says."""
import json, os, sys
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bake_check import cells, share, vote


def main(far, near, shot_dirs, put=None):
    if put is None:
        got, mid, org = vote([far, near])
        was = {(L, i, j): share(v, mid, i, j, org) for L, i, j, v in got}
    n = kept = 0
    for sd in shot_dirs:
        p = os.path.join(sd, 'shots.json')
        if not os.path.exists(p):
            continue
        with open(p, encoding='utf-8') as f:
            m = json.load(f)
        px = m['tile'] * m['dpr']
        for s in m['shots']:
            im, L = Image.open(os.path.join(sd, s['file'])).convert('RGB'), s['L']
            for dj in range(s['nj']):
                for di in range(s['ni']):
                    i, j = s['i'] + di, s['j'] + dj
                    new = im.crop((di * px, dj * px, (di + 1) * px, (dj + 1) * px))
                    if (L, i, j) not in put if put is not None else share(cells(new, L), mid, i, j, org) >= was.get((L, i, j), 2):
                        kept += 1
                        continue
                    new.save(os.path.join(far if L > 0 else near, str(L), f'{i}_{j}.webp'), 'WEBP', quality=82, method=4)
                    n += 1
    print(f'{n} squares replaced, {kept} kept' + (' (the old one was as good or better)' if put is None else ' (outside the area)'))


if __name__ == '__main__':
    args, put = sys.argv[1:], None
    if '--put' in args:
        k = args.index('--put')
        with open(args[k + 1], encoding='utf-8') as fh:
            put = {tuple(t[:3]) for t in json.load(fh)}
        del args[k:k + 2]
    main(args[0], args[1], args[2:], put)
