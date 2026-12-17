#!/usr/bin/env python3
"""Split the full office map into a bare background plus per-object furniture pieces.

Usage: python3 tools/build_map.py
Reads  public/map/full.png and public/map/bare.png (same size, same camera).
Writes public/map/pieces/pNN.png (RGBA, cropped) and public/map/pieces.json,
plus tools/out/components.png (labelled overlay for review).
"""
import json, os, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MAP = os.path.join(ROOT, 'public', 'map')
OUT = os.path.join(ROOT, 'tools', 'out')
os.makedirs(os.path.join(MAP, 'pieces'), exist_ok=True)
os.makedirs(OUT, exist_ok=True)

full = Image.open(os.path.join(MAP, 'full.png')).convert('RGB')
bare = Image.open(os.path.join(MAP, 'bare.png')).convert('RGB')
assert full.size == bare.size, 'maps must have identical dimensions'
W, H = full.size

a = ndi.gaussian_filter(np.asarray(full).astype(float), (1.2, 1.2, 0))
b = ndi.gaussian_filter(np.asarray(bare).astype(float), (1.2, 1.2, 0))
diff = np.abs(a - b).sum(2)

mask = diff > 80
mask = ndi.binary_opening(mask, structure=np.ones((3, 3)), iterations=2)   # drop thin edge noise
mask = ndi.binary_closing(mask, structure=np.ones((3, 3)), iterations=4)   # join object interiors
mask = ndi.binary_fill_holes(mask)
mask = ndi.binary_dilation(mask, structure=np.ones((3, 3)), iterations=2)  # keep outlines

import cv2
cfg = json.load(open(os.path.join(ROOT, 'tools', 'objects.json')))
names = list(cfg['fg'].keys())
for poly in cfg.get('force', []):
    tmp = np.zeros((H, W), np.uint8); cv2.fillPoly(tmp, [np.array(poly, np.int32)], 1); mask |= tmp.astype(bool)
markers = np.zeros((H, W), np.int32)
markers[~mask] = 1                                   # background
BG_ID = 2
floor_names = list(cfg.get('floor', {}).keys())
FLOOR_BASE = 3 + len(names)
for x, y in cfg['bg']:
    cv2.circle(markers, (x, y), 5, BG_ID, -1)
for j, nme in enumerate(floor_names):
    for x, y in cfg['floor'][nme]:
        cv2.circle(markers, (x, y), 5, FLOOR_BASE + j, -1)
for i, nme in enumerate(names):
    for x, y in cfg['fg'][nme]:
        cv2.circle(markers, (x, y), 5, 3 + i, -1)
img = cv2.GaussianBlur(np.asarray(full)[:, :, ::-1].copy(), (3, 3), 0)
ws = cv2.watershed(img, markers.copy())
ws[ws < 0] = 1

fa = np.asarray(full)
pieces = []
for i, nme in enumerate(names):
    m = (ws == 3 + i) & mask
    m = ndi.binary_opening(m, iterations=1)
    lab, k = ndi.label(m)
    if k == 0:
        print('EMPTY', nme); continue
    if k > 1:   # keep the largest island
        sizes = ndi.sum(m, lab, range(1, k + 1)); m = lab == (1 + int(np.argmax(sizes)))
    m = ndi.binary_dilation(m, iterations=1)
    ys, xs = np.where(m)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    rgba = np.dstack([fa[y0:y1, x0:x1], (m[y0:y1, x0:x1] * 255).astype(np.uint8)])
    Image.fromarray(rgba, 'RGBA').save(os.path.join(MAP, 'pieces', nme + '.png'))
    pieces.append({'id': nme, 'x': int(x0), 'y': int(y0), 'w': int(x1 - x0), 'h': int(y1 - y0),
                   'area': int(m.sum()), 'sortY': int(y1)})

# everything in the diff that is not a foreground piece is wall decor / floor decor: bake into the background
fgmask = np.isin(ws, [3 + i for i in range(len(names))])
floormask = np.isin(ws, [FLOOR_BASE + j for j in range(len(floor_names))]) & mask
np.save(os.path.join(OUT, 'furniture_block.npy'), mask & ~ndi.binary_dilation(floormask, iterations=5))   # blocks walking (rugs do not)
bgmask = ndi.binary_dilation(mask & ~fgmask, iterations=1)
bg = np.asarray(bare).copy(); bg[bgmask] = fa[bgmask]
Image.fromarray(bg).save(os.path.join(MAP, 'background.png'))

with open(os.path.join(MAP, 'pieces.json'), 'w') as f:
    json.dump({'width': W, 'height': H, 'pieces': pieces}, f, indent=1)

# review overlays
rng = np.random.default_rng(3)
ov = np.asarray(full).copy().astype(float)
col = np.zeros((H, W, 3))
for i in range(len(names)):
    col[ws == 3 + i] = rng.integers(60, 255, 3)
col[(ws == BG_ID) & mask] = (120, 120, 120)
ov = np.where((fgmask | ((ws == BG_ID) & mask))[..., None], 0.45 * ov + 0.55 * col, ov).astype(np.uint8)
ovi = Image.fromarray(ov); d = ImageDraw.Draw(ovi)
for p in pieces:
    d.rectangle([p['x'], p['y'], p['x'] + p['w'], p['y'] + p['h']], outline=(255, 255, 255), width=1)
    d.text((p['x'] + 3, p['y'] + 3), p['id'], fill=(255, 255, 0))
ovi.save(os.path.join(OUT, 'components.png'))
Image.fromarray((mask * 255).astype(np.uint8)).save(os.path.join(OUT, 'mask.png'))
print(len(pieces), 'pieces')
for p in pieces:
    print(p['id'], p['x'], p['y'], p['w'], p['h'], p['area'])
