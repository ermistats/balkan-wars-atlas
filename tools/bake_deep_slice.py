"""bake_deep_slice.py (3.22): cut the shots of tools/bake_deep.mjs (one folder per Chrome) into one squares folder.
   python tools/bake_deep_slice.py <out dir> <shots dir> [<shots dir> ...]
   meta.json: levels, tile, dpr, ext, rect (the region covered), key (bakeKey without the focus), placed (names per level)."""
import json, os, shutil, sys
from PIL import Image


def main(out, shot_dirs):
    tmp = out + '_new'
    shutil.rmtree(tmp, ignore_errors=True)
    meta, n = None, 0
    for sd in shot_dirs:
        m = json.load(open(os.path.join(sd, 'shots.json'), encoding='utf-8'))
        f = m['focus']['main']
        if meta is None:
            meta = {'levels': m['levels'], 'tile': m['tile'], 'dpr': m['dpr'], 'ext': 'webp', 'rect': f['rect'],
                    'key': f['key'].split('|', 1)[1], 'placed': f.get('placed', {})}
        px = m['tile'] * m['dpr']
        for s in m['shots']:
            im = Image.open(os.path.join(sd, s['file'])).convert('RGB')
            d = os.path.join(tmp, str(s['L']))
            os.makedirs(d, exist_ok=True)
            for dj in range(s['nj']):
                for di in range(s['ni']):
                    im.crop((di * px, dj * px, (di + 1) * px, (dj + 1) * px)).save(
                        os.path.join(d, f"{s['i'] + di}_{s['j'] + dj}.webp"), 'WEBP', quality=82, method=4)
                    n += 1
    json.dump(meta, open(os.path.join(tmp, 'meta.json'), 'w', encoding='utf-8'), indent=1)
    shutil.rmtree(out, ignore_errors=True)
    os.replace(tmp, out)
    for sd in shot_dirs:
        shutil.rmtree(sd, ignore_errors=True)
    print(f'{n} squares written to {out}')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2:])
