"""bake_slice.py: cut the shots of tools/bake.mjs (one folder per Chrome) into one folder of map squares, {level}/{i}_{j}.webp.
   python tools/bake_slice.py <squares dir> <shots dir> [<shots dir> ...]
   meta.json: levels, tile (css px), dpr, ext, rect (the region covered, map px), key (what the map showed: the app uses the
   squares only while its own key is the same, map.js bakeKey) and placed (the names drawn at each level).
   The shots are deleted once they are cut."""
import json, os, shutil, sys
from concurrent.futures import ProcessPoolExecutor
from PIL import Image


def cut(job):
    path, s, px, out = job
    im = Image.open(path).convert('RGB')
    d = os.path.join(out, str(s['L']))
    os.makedirs(d, exist_ok=True)
    for dj in range(s['nj']):
        for di in range(s['ni']):
            im.crop((di * px, dj * px, (di + 1) * px, (dj + 1) * px)).save(
                os.path.join(d, f"{s['i'] + di}_{s['j'] + dj}.webp"), 'WEBP', quality=82, method=4)
    return s['nj'] * s['ni']


def main(out, shot_dirs):
    tmp = out + '_new'
    shutil.rmtree(tmp, ignore_errors=True)
    meta, jobs = None, []
    for sd in shot_dirs:
        with open(os.path.join(sd, 'shots.json'), encoding='utf-8') as f:
            m = json.load(f)
        jobs += [(os.path.join(sd, s['file']), s, m['tile'] * m['dpr'], tmp) for s in m.pop('shots')]
        meta = meta or m
    with ProcessPoolExecutor(max_workers=min(8, os.cpu_count() or 1)) as ex:
        n = sum(ex.map(cut, jobs, chunksize=8))
    with open(os.path.join(tmp, 'meta.json'), 'w', encoding='utf-8') as f:
        json.dump(meta, f, indent=1)
    shutil.rmtree(out, ignore_errors=True)
    os.replace(tmp, out)
    for sd in shot_dirs:
        shutil.rmtree(sd, ignore_errors=True)
    print(f'{n} squares written to {out}')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2:])
