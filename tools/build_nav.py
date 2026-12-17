#!/usr/bin/env python3
"""Build the walkable-area grid used for pathfinding.

walkable = floor colour in bare.png  +  stair polygons  -  furniture (full-vs-bare diff, rugs excluded)
then eroded by the character radius and sampled on a coarse grid.
Writes public/map/nav.png (1 byte per cell, 255 = walkable) and tools/out/nav_overlay.png.
Usage: python3 tools/build_nav.py
"""
import json, os
import numpy as np, cv2
from PIL import Image
from scipy import ndimage as ndi

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MAP = os.path.join(ROOT, 'public', 'map'); OUT = os.path.join(ROOT, 'tools', 'out')
CELL = 8          # px per nav cell
RADIUS = 7        # character footprint radius in map px
FOOT = 40         # depth of an object's floor footprint, measured up from the bottom of its silhouette

bgr = cv2.imread(os.path.join(MAP, 'bare.png')); H, W = bgr.shape[:2]
hsv = cv2.cvtColor(cv2.GaussianBlur(bgr, (5, 5), 0), cv2.COLOR_BGR2HSV).astype(int)
hue, sat, val = hsv[..., 0] * 2, hsv[..., 1], hsv[..., 2]
wood = (sat >= 140) & (hue >= 22) & (hue <= 44) & (val >= 110)
tile = (hue >= 10) & (hue <= 23) & (sat >= 100) & (sat <= 165) & (val >= 150)
floor = ndi.binary_closing(ndi.binary_opening(wood | tile, iterations=2), iterations=3)

# stairs are the only links between the raised areas and the main floor
STAIRS = {
    'S1': [(690, 513), (740, 513), (751, 527), (763, 548), (700, 583), (690, 573)],
    'S2': [(990, 500), (1063, 537), (1063, 570), (1040, 580), (972, 533), (975, 522)],
    'S3': [(1223, 567), (1303, 600), (1303, 623), (1270, 643), (1203, 602), (1205, 590)],
    'S4': [(1068, 380), (1140, 417), (1137, 450), (1120, 465), (1045, 425), (1055, 400)],
}
poly = np.zeros((H, W), np.uint8)
for pts in STAIRS.values():
    cv2.fillPoly(poly, [np.array(pts, np.int32)], 1)
poly = ndi.binary_dilation(poly.astype(bool), iterations=12).astype(np.uint8)   # overlap the floor at both ends
floor |= poly.astype(bool)

silhouette = np.load(os.path.join(OUT, 'furniture_block.npy'))
# only the bottom FOOT pixels of every vertical run of furniture touch the floor; the rest is tall body
below = np.zeros((H, W), np.int32)
for y in range(H - 2, -1, -1):
    below[y] = np.where(silhouette[y + 1], below[y + 1] + 1, 0)
block = silhouette & (below < FOOT)
# Desks, sofas, tables and the like are solid all the way up: nobody walks "through" a monitor.
FULL_BLOCK = ['lib_desk', 'srv_desk', 'srv_table', 'mtg_table', 'desk1', 'desk2', 'desk3', 'desk4', 'reception', 'rec_partition',
              'sofa1', 'sofa2', 'sofa3', 'coffee_table', 'pool_table', 'kitchen_bar', 'jukebox']
_pm = json.load(open(os.path.join(MAP, 'pieces.json')))['pieces']
full = np.zeros((H, W), bool)
for pc in _pm:
    if pc['id'] in FULL_BLOCK:
        a_ = np.array(Image.open(os.path.join(MAP, 'pieces', pc['id'] + '.png')).convert('RGBA'))[:, :, 3] > 40
        full[pc['y']:pc['y'] + a_.shape[0], pc['x']:pc['x'] + a_.shape[1]] |= a_[:H - pc['y'], :W - pc['x']]
block |= ndi.binary_dilation(full, iterations=4)
walk = floor & ~block
walk = ndi.binary_opening(walk, iterations=1)
# keep stairs open even where furniture masks graze them
walk |= poly.astype(bool) & ~block
core = ndi.binary_erosion(walk, structure=cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * RADIUS + 1, 2 * RADIUS + 1)).astype(bool))

places = json.load(open(os.path.join(ROOT, 'tools', 'places.json')))
cv = np.zeros((H, W), np.uint8)
for c in places.get('carve', []):
    cv2.polylines(cv, [np.array(c['pts'], np.int32)], False, 1, c['w'])
for s in places['seats'] + places['spots']:
    cv2.circle(cv, tuple(s['pos']), 22, 1, -1)
_lab, _n = ndi.label(core)
_sizes = ndi.sum(core, _lab, range(1, _n + 1))
main = _lab == (1 + int(np.argmax(_sizes)))
# Pockets of floor cut off by solid furniture (e.g. the strip behind the desk row) get one door each.
def door_from(pts):
    best = None
    for (x0, y0) in pts:
        for k in range(32):
            ang = k * np.pi / 16; crossed = 0
            for d in range(0, 200, 2):
                x, y = int(x0 + np.cos(ang) * d), int(y0 + np.sin(ang) * d)
                if not (0 <= x < W and 0 <= y < H): break
                if main[y, x]:
                    if d > 0 and (best is None or (crossed, d) < best[0]): best = ((crossed, d), x0, y0, x, y)
                    break
                if not core[y, x]: crossed += 1
    return best
for i in range(1, _n + 1):
    if _lab is None or i == 1 + int(np.argmax(_sizes)) or _sizes[i - 1] < 400: continue
    ys, xs = np.nonzero(_lab == i)
    pts = list(zip(xs[::25], ys[::25]))
    b = door_from(pts)
    if b: cv2.line(cv, (int(b[1]), int(b[2])), (int(b[3]), int(b[4])), 1, 18)
# Re-label with the pocket doors included, then give every seat/spot that is still cut off its own door.
core |= cv.astype(bool)
_lab, _n = ndi.label(core)
_sizes = ndi.sum(core, _lab, range(1, _n + 1))
main = _lab == (1 + int(np.argmax(_sizes)))
for s_ in places['seats'] + places['spots']:
    x0, y0 = s_['pos']
    if main[y0, x0]: continue
    b = None
    for k_ in range(32):
        ang = k_ * np.pi / 16; crossed = 0
        for d in range(0, 320, 2):
            x, y = int(x0 + np.cos(ang) * d), int(y0 + np.sin(ang) * d)
            if not (0 <= x < W and 0 <= y < H): break
            if main[y, x]:
                if d > 0 and (b is None or (crossed, d) < b[0]): b = ((crossed, d), x, y)
                break
            if not core[y, x]: crossed += 1
    if b: cv2.line(cv, (x0, y0), (b[1], b[2]), 1, 22)
core |= cv.astype(bool) & (floor | True)
gh, gw = H // CELL, W // CELL
grid = core[CELL // 2::CELL, CELL // 2::CELL][:gh, :gw]
Image.fromarray((grid * 255).astype(np.uint8)).save(os.path.join(MAP, 'nav.png'))
json.dump({'cell': CELL, 'w': gw, 'h': gh, 'radius': RADIUS}, open(os.path.join(MAP, 'nav.json'), 'w'))

# connectivity report from a point known to be open floor in the main area
lab, n = ndi.label(grid)
sizes = ndi.sum(grid, lab, range(1, n + 1)); main = 1 + int(np.argmax(sizes))
print('grid', gw, 'x', gh, ' regions:', n, ' main-region cells:', int((lab == main).sum()), 'of', int(grid.sum()))

ov = bgr.copy()
def up(a):
    r = cv2.resize(a.astype(np.uint8), (gw * CELL, gh * CELL), interpolation=cv2.INTER_NEAREST).astype(bool)
    o = np.zeros((H, W), bool); o[:r.shape[0], :r.shape[1]] = r; return o
reach = up(lab == main); other = up(grid) & ~reach
def tint(m, bgr_col, a=0.6): ov[m] = (ov[m] * (1 - a) + np.array(bgr_col) * a).astype(np.uint8)
tint(floor & ~block & ~up(grid), (0, 230, 255), 0.45)   # yellow = open floor too close to an obstacle
tint(block & floor, (255, 80, 0), 0.6)       # blue = furniture blocks the floor
tint(reach, (0, 220, 0), 0.5)                # green = reachable by walking
tint(other, (0, 0, 255), 0.6)                # red = walkable but cut off from the main area
cv2.imwrite(os.path.join(OUT, 'nav_overlay.png'), ov)

# reachability + drawing of seats and idle spots
json.dump(places, open(os.path.join(MAP, 'places.json'), 'w'))
def nearest_main(x, y, maxd=200):
    best = None
    for dy in range(-maxd // CELL, maxd // CELL + 1):
        for dx in range(-maxd // CELL, maxd // CELL + 1):
            cx, cy = x // CELL + dx, y // CELL + dy
            if 0 <= cx < gw and 0 <= cy < gh and lab[cy, cx] == main:
                d = np.hypot(dx * CELL, dy * CELL)
                if best is None or d < best[0]:
                    best = (d, cx * CELL + CELL // 2, cy * CELL + CELL // 2)
    return best
items = [('seat %d' % s['id'], s['pos']) for s in places['seats']] + [(s['id'], s['pos']) for s in places['spots']]
for name, (x, y) in items:
    nm = nearest_main(x, y)
    col = (0, 255, 255) if nm and nm[0] < 40 else (0, 0, 255) if not nm or nm[0] > 90 else (0, 165, 255)
    cv2.circle(ov, (x, y), 9, col, -1); cv2.circle(ov, (x, y), 9, (0, 0, 0), 2)
    cv2.putText(ov, str(name), (x + 10, y - 8), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 2)
    print(f'{str(name):10s} {x:5d},{y:5d}  nearest open floor: ' + (f'{nm[0]:.0f}px at ({nm[1]},{nm[2]})' if nm else 'NONE within 200px'))
cv2.imwrite(os.path.join(OUT, 'nav_overlay.png'), ov)
