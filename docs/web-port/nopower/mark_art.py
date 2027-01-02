# Writes the proposals for the mark of the buildings without electricity into the
# graphics pack, for a picture of the page only. Refer to ../nopower.md.
# Afterwards: git checkout -- packs/standalone-graphics
#
# python3 mark_art.py <graphics folder> <proposal 1|2|3>
import sys
import numpy as np
from PIL import Image

folder, choice = sys.argv[1], int(sys.argv[2])
YELLOW, LIGHT = (255, 249, 6), (64, 16, 3)
today = np.array(Image.open(f"{folder}/masters/1386.png").convert("RGBA"))
bolt = (today == (*LIGHT, 255)).all(2)
rest = today.copy()
rest[bolt] = 0


def grown(shape):
    wide = np.pad(shape, 1)
    return np.any([np.roll(wide, (dy, dx), (0, 1)) for dy in (-1, 0, 1) for dx in (-1, 0, 1)], axis=0)[1:-1, 1:-1]


if choice == 2:
    shape = np.roll(bolt, 1, 0)
elif choice == 3:
    shape = np.zeros_like(bolt)
    for y, x in zip(*np.nonzero(bolt)):
        shape[1 + y * 2 : 3 + y * 2, x * 2 - 15 : x * 2 - 13] = True
else:
    shape = bolt

for name, color in [("masters/1386", YELLOW)] + [(f"animation/1386/{i}", YELLOW if i < 4 else LIGHT) for i in range(8)]:
    art = rest.copy()
    if choice > 1:
        art[grown(shape)] = (0, 0, 0, 255)
    art[shape] = (*color, 255)
    Image.fromarray(art).save(f"{folder}/{name}.png")
