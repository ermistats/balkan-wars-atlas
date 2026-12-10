"""bake_slice.py (3.21): cut the shots from tools/bake.mjs into map squares and write tiles_dig/ with its meta.json.
   python tools/bake_slice.py <shots dir> <tiles_dig dir>"""
import json, os, shutil, sys
from PIL import Image

def main(shots, out):
    meta = json.load(open(os.path.join(shots, 'shots.json'), encoding='utf-8'))
    px = meta['tile'] * meta['dpr']
    tmp = out + '_new'
    shutil.rmtree(tmp, ignore_errors=True)
    n = 0
    for s in meta['shots']:
        im = Image.open(os.path.join(shots, s['file'])).convert('RGB')
        for dj in range(s['nj']):
            for di in range(s['ni']):
                d = os.path.join(tmp, s['focus'], str(s['L']))
                os.makedirs(d, exist_ok=True)
                im.crop((di * px, dj * px, (di + 1) * px, (dj + 1) * px)).save(os.path.join(d, f"{s['i'] + di}_{s['j'] + dj}.webp"), 'WEBP', quality=82, method=4)
                n += 1
    del meta['shots']
    json.dump(meta, open(os.path.join(tmp, 'meta.json'), 'w', encoding='utf-8'), indent=1)
    shutil.rmtree(out, ignore_errors=True)
    os.replace(tmp, out)
    print(f'{n} squares written to {out}')

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
