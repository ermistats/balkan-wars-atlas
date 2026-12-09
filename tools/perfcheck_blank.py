"""perfcheck_blank.py (3.20): from a perfcheck report, the share of the map's on-screen area that shows the bare
backdrop (nothing painted) in each screenshot. Usage: python tools/perfcheck_blank.py <out dir>"""
import json
import os
import re
import sys

from PIL import Image


def main(d):
    rep = json.load(open(os.path.join(d, 'report.json'), encoding='utf-8'))
    dpr = rep.get('dpr', 1)
    worst = 0
    for name, r in rep['results'].items():
        cov = r.get('cov') or {}
        if 'world' not in cov:
            print(f'{name:24s} no coverage data')
            continue
        im = Image.open(os.path.join(d, r['shot'])).convert('RGB')
        bd = tuple(int(x) for x in re.findall(r'\d+', cov['bd'])[:3])
        x0, y0, x1, y1 = cov['world']
        ui = cov['ui']
        tot = blank = 0
        step = 6
        for y in range(int(y0), int(y1), step):
            for x in range(int(x0), int(x1), step):
                if any(a <= x <= c and b <= y <= e for a, b, c, e in ui):
                    continue
                px = im.getpixel((min(im.width - 1, int(x * dpr)), min(im.height - 1, int(y * dpr))))
                tot += 1
                if all(abs(px[i] - bd[i]) <= 24 for i in range(3)):
                    blank += 1
        share = blank / tot if tot else 0
        worst = max(worst, share)
        stale = ''
        if r.get('ref') and os.path.exists(os.path.join(d, r['ref'])):
            ref = Image.open(os.path.join(d, r['ref'])).convert('RGB')
            n = dif = 0
            for y in range(int(y0), int(y1), step):
                for x in range(int(x0), int(x1), step):
                    if any(a <= x <= c and b <= y <= e for a, b, c, e in ui):
                        continue
                    p = (min(im.width - 1, int(x * dpr)), min(im.height - 1, int(y * dpr)))
                    a, b = im.getpixel(p), ref.getpixel(p)
                    n += 1
                    if sum(abs(a[i] - b[i]) for i in range(3)) > 60:
                        dif += 1
            sv = dif / n if n else 0
            worst = max(worst, sv)
            stale = f'  differs after a full repaint {100 * sv:5.1f}%'
        print(f'{name:24s} S={cov.get("S", 0):.3f}  map area sampled {tot:6d}  blank {100 * share:5.1f}%{stale}')
    print(f'worst blank share: {100 * worst:.1f}%')
    return 1 if worst > .02 else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1]))
