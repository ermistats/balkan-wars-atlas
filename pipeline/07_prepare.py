"""07_prepare.py: the merged map as memory-mapped arrays, in BGR and in CIELAB, for the tracing steps.

Colour decides almost everything from here on (sea, countries, armies), and in Lab the lightness a shadow changes is apart
from the hue the printer chose."""

import cv2
import numpy as np

from common import MERGED, WORK

im = cv2.imread(str(MERGED))
np.save(WORK / 'img.npy', im)
np.save(WORK / 'lab.npy', cv2.cvtColor(im, cv2.COLOR_BGR2LAB))
print(im.shape)
