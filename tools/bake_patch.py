"""bake_patch.py (3.22): cut re-shot shots (tools/bake.mjs --only ... --noslice) into an existing squares folder, in place.
   python tools/bake_patch.py <shots dir> <squares dir> [deep] [--vs <coarse squares dir|-> <coarse level|+1>]
   deep: the folder holds {L}/{i}_{j}.webp (tiles_dig_deep); otherwise {focus}/{L}/{i}_{j}.webp (tiles_dig).
   --vs: a square is replaced only when the new one is closer to the coarser level (tools/bake_check.py score) than the
   one there: a retake that came out worse (Chrome sometimes shoots before it has drawn) never spoils a good square.
   "-" is the same folder (its {focus}); "+1" the next level up."""
import json, os, sys
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bake_check import score

args = sys.argv[1:]
vs = None
if '--vs' in args:
    k = args.index('--vs'); vs = (args[k + 1], args[k + 2]); del args[k:k + 3]
shots, out = args[0], args[1]
deep = len(args) > 2 and args[2] == 'deep'
if not os.path.exists(os.path.join(shots, 'shots.json')):
    sys.exit(print(f'no shots in {shots}'))      # a batch with nothing to retake
m = json.load(open(os.path.join(shots, 'shots.json'), encoding='utf-8'))
px, n, kept, cache = m['tile'] * m['dpr'], 0, 0, {}
for s in m['shots']:
    im = Image.open(os.path.join(shots, s['file'])).convert('RGB')
    d = os.path.join(out, str(s['L'])) if deep else os.path.join(out, s['focus'], str(s['L']))
    os.makedirs(d, exist_ok=True)
    if vs:
        co = os.path.join(out, s['focus']) if vs[0] == '-' else vs[0]
        CL = s['L'] + 1 if vs[1] == '+1' else int(vs[1])
    for dj in range(s['nj']):
        for di in range(s['ni']):
            i, j = s['i'] + di, s['j'] + dj
            new = im.crop((di * px, dj * px, (di + 1) * px, (dj + 1) * px))
            f = os.path.join(d, f"{i}_{j}.webp")
            if vs and os.path.exists(f):
                sn = score(new, co, CL, s['L'], i, j, cache)
                so = score(Image.open(f), co, CL, s['L'], i, j, cache)
                if sn is not None and so is not None and sn >= so:
                    kept += 1
                    continue
            new.save(f, 'WEBP', quality=82, method=4)
            n += 1
print(f'{n} squares replaced in {out}' + (f', {kept} kept (the old one was as good or better)' if vs else ''))
