#!/usr/bin/env python3
"""Build the map from three aligned layers (tools/layers/): bare.png (2048x1152), furniture.png and seats.png
(transparent PNGs, any size with the same aspect). Writes background.png, pieces/*.png, pieces.json and
tools/out/furniture_block.npy. Seeds for splitting merged objects live in tools/layer_seeds.json."""
import json, os, shutil
import numpy as np, cv2
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MAP = os.path.join(ROOT, 'public', 'map'); OUT = os.path.join(ROOT, 'tools', 'out'); LAY = os.path.join(ROOT, 'tools', 'layers')
os.makedirs(OUT, exist_ok=True)
shutil.rmtree(os.path.join(MAP, 'pieces'), ignore_errors=True); os.makedirs(os.path.join(MAP, 'pieces'))
W, H = 2048, 1152
cfg = json.load(open(os.path.join(ROOT, 'tools', 'layer_seeds.json')))

def load(name):   # premultiplied downscale so edges don't pick up the transparent pixels' colour
    a = np.array(Image.open(os.path.join(LAY, name)).convert('RGBA')).astype(np.float32)
    a[..., :3] *= a[..., 3:4] / 255.0
    sm = np.array(Image.fromarray(a.astype(np.uint8), 'RGBA').resize((W, H), Image.LANCZOS)).astype(np.float32)
    al = sm[..., 3:4] / 255.0
    rgb = np.where(al > 0.004, sm[..., :3] / np.maximum(al, 0.004), 0)
    return np.concatenate([np.clip(rgb, 0, 255), sm[..., 3:4]], 2).astype(np.uint8)

bare = np.array(Image.open(os.path.join(LAY, 'bare.png')).convert('RGB'))
F, S = load('furniture.png'), load('seats.png')
fm, sm_ = F[..., 3] > 24, S[..., 3] > 24

def comps(mask):
    lab, n = ndi.label(ndi.binary_dilation(mask, iterations=2)); return lab * mask, n
def comp_at(lab, x, y, r=6):
    win = lab[max(0, y - r):y + r + 1, max(0, x - r):x + r + 1]; v = win[win > 0]
    return int(np.bincount(v).argmax()) if v.size else 0

def watershed(layer, mask, groups):
    """groups: list of (key, [points]); returns dict key -> boolean mask (restricted to `mask`)."""
    markers = np.zeros((H, W), np.int32); markers[~mask] = 1
    keys = [k for k, _ in groups]
    for i, (k, pts) in enumerate(groups):
        for x, y in pts: cv2.circle(markers, (x, y), 4, 2 + i, -1)
    al = layer[..., 3:4].astype(np.float32) / 255.0
    flat = (layer[..., :3] * al + np.array([255, 0, 255], np.float32) * (1 - al)).astype(np.uint8)   # strong edge against transparency
    img = cv2.GaussianBlur(flat[:, :, ::-1].copy(), (3, 3), 0)
    ws = cv2.watershed(img, markers.copy())
    # anything inside the region that ended up unlabelled / leaked to the outside goes to the nearest seed region
    ok = (ws >= 2) & mask
    idx = ndi.distance_transform_edt(~ok, return_distances=False, return_indices=True)
    ws2 = ws[idx[0], idx[1]]
    return {k: (ws2 == 2 + i) & mask for i, k in enumerate(keys)}

pieces = []     # (id, layer, mask, role)
fg_masks, floor_masks = {}, {}
flab, fn = comps(fm)
used = set()
for name, pts in cfg['whole_fg'].items():
    c = comp_at(flab, *pts[0]); assert c, name; used.add(c); fg_masks[name] = flab == c
bgcomps = set()
for x, y in cfg['whole_bg']:
    c = comp_at(flab, x, y); assert c, ('bg', x, y); bgcomps.add(c)
for sp in cfg['split']:
    first = [p for g in ('fg', 'floor') for pts in sp.get(g, {}).values() for p in pts][0]
    c = comp_at(flab, *first); assert c, sp; used.add(c)
    region = flab == c
    groups = [(('fg', k), v) for k, v in sp.get('fg', {}).items()] + [(('floor', k), v) for k, v in sp.get('floor', {}).items()]
    if sp.get('bg'): groups.append((('bg', 0), sp['bg']))
    res = watershed(F, region, groups)
    for (kind, k), m in res.items():
        if kind == 'fg': fg_masks[k] = m
        elif kind == 'floor': floor_masks[k] = m
# every other furniture component: wall decor / small stuff -> baked into the background
fg_union = np.zeros((H, W), bool)
for m in fg_masks.values(): fg_union |= m
bg_furn = fm & ~fg_union
floor_union = np.zeros((H, W), bool)
for m in floor_masks.values(): floor_union |= m

# seats layer: every component is a piece; merged ones are split with seeds
slab, sn = comps(sm_)
seat_masks = {}
for sp in cfg.get('seat_split', []):
    c = comp_at(slab, *list(sp.values())[0][0]); region = slab == c
    res = watershed(S, region, [(k, v) for k, v in sp.items()])
    seat_masks.update(res); slab[region] = 0
for c in range(1, sn + 1):
    m = slab == c
    if m.sum() < 120: continue
    ys, xs = np.nonzero(m); seat_masks['seat_%d_%d' % (xs.min(), ys.min())] = m

def emit(pid, layer, m):
    m = ndi.binary_opening(m, iterations=1) | (m & ndi.binary_erosion(m, iterations=2))
    lab, k = ndi.label(m)
    if k == 0: print('EMPTY', pid); return
    if k > 1: sizes = ndi.sum(m, lab, range(1, k + 1)); m = lab == (1 + int(np.argmax(sizes)))
    ys, xs = np.nonzero(m); y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    rgba = layer[y0:y1, x0:x1].copy(); rgba[..., 3] = np.where(m[y0:y1, x0:x1], layer[y0:y1, x0:x1, 3], 0)
    Image.fromarray(rgba, 'RGBA').save(os.path.join(MAP, 'pieces', pid + '.png'))
    pieces.append({'id': pid, 'x': int(x0), 'y': int(y0), 'w': int(x1 - x0), 'h': int(y1 - y0), 'area': int(m.sum()), 'sortY': int(y1), 'seat': pid in seat_masks})
for k, m in fg_masks.items(): emit(k, F, m)
for k, m in seat_masks.items(): emit(k, S, m)

# give semantic names to seat pieces (by a point inside them) and force a few draw-order relations
def piece_at(x, y):
    for p in pieces:
        if p['seat'] and p['x'] <= x < p['x'] + p['w'] and p['y'] <= y < p['y'] + p['h']:
            im = Image.open(os.path.join(MAP, 'pieces', p['id'] + '.png'))
            if im.getchannel('A').getpixel((min(x - p['x'], p['w'] - 1), min(y - p['y'], p['h'] - 1))) > 20: return p
    return None
for nm, (x, y) in cfg.get('rename', {}).items():
    p = piece_at(x, y)
    if not p:
        # fall back: nearest seat piece centre
        best = min((q for q in pieces if q['seat']), key=lambda q: (q['x'] + q['w'] / 2 - x) ** 2 + (q['y'] + q['h'] / 2 - y) ** 2)
        p = best
    os.rename(os.path.join(MAP, 'pieces', p['id'] + '.png'), os.path.join(MAP, 'pieces', nm + '.png')); p['id'] = nm
byid = {p['id']: p for p in pieces}
for later, earlier in cfg.get('after', []):
    byid[later]['sortY'] = max(byid[later]['sortY'], byid[earlier]['sortY'] + 1)

# background = bare floor + rugs + wall decor/cabinets baked in
bgimg = bare.copy().astype(np.float32)
base_mask = (bg_furn | floor_union)
a = (F[..., 3:4].astype(np.float32) / 255.0) * base_mask[..., None]
# baked furniture that ran over the glass/railing is pulled back from it: ["x0","y0","x1","y1",dx,dy] regions
Fa = F[..., :3].astype(np.float32)
moved = []
for x0, y0, x1, y1, dx, dy in cfg.get('bake_shift', []):
    R = np.zeros(a.shape[:2], bool); R[y0:y1, x0:x1] = True
    R &= a[..., 0] > 0
    moved.append((R, dx, dy))
    a = a * (~R)[..., None]
bgimg = bgimg * (1 - a) + Fa * a
for R, dx, dy in moved:
    ys, xs = np.nonzero(R)
    ys2, xs2 = ys + dy, xs + dx
    ok = (ys2 >= 0) & (ys2 < R.shape[0]) & (xs2 >= 0) & (xs2 < R.shape[1])
    al = (F[ys[ok], xs[ok], 3].astype(np.float32) / 255.0)[:, None]
    bgimg[ys2[ok], xs2[ok]] = bgimg[ys2[ok], xs2[ok]] * (1 - al) + Fa[ys[ok], xs[ok]] * al
    a[ys2[ok], xs2[ok], 0] = np.maximum(a[ys2[ok], xs2[ok], 0], al[:, 0])
# glass panels / railing frames stand in FRONT of baked shelves & cabinets: put the bare railing pixels back on top
import cv2
hsv = cv2.cvtColor(bare, cv2.COLOR_RGB2HSV)
hh, Sa, V = hsv[..., 0].astype(int), hsv[..., 1].astype(int), hsv[..., 2].astype(int)
rail = ((hh >= 60) & (hh <= 120) & (Sa > 25)) | ((Sa < 45) & (V > 150)) | ((hh >= 40) & (hh < 90) & (Sa > 60) & (V < 140))
roi = np.zeros(rail.shape, bool)
for x0, y0, x1, y1 in cfg.get('rail_front', []): roi[y0:y1, x0:x1] = True
restore = rail & roi & (a[..., 0] > 0.05)
restore = cv2.dilate(restore.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool) & rail & roi
bgimg[restore] = bare[restore]
Image.fromarray(bgimg.astype(np.uint8)).save(os.path.join(MAP, 'background.png'))
Image.fromarray(bare).save(os.path.join(MAP, 'bare.png'))
# pieces the layers placed on walls/railings are nudged onto free floor (see "move" in layer_seeds.json)
for pid, (dx, dy) in cfg.get('move', {}).items():
    if pid in byid: byid[pid]['x'] += dx; byid[pid]['y'] += dy; byid[pid]['sortY'] += dy
block = (bg_furn & ~floor_union)
for p in pieces:
    al = np.array(Image.open(os.path.join(MAP, 'pieces', p['id'] + '.png')))[..., 3] > 24
    y0, x0 = max(p['y'], 0), max(p['x'], 0)
    block[y0:p['y'] + p['h'], x0:p['x'] + p['w']] |= al[y0 - p['y']:, x0 - p['x']:][:H - y0, :W - x0]
np.save(os.path.join(OUT, 'furniture_block.npy'), block)
json.dump({'width': W, 'height': H, 'pieces': pieces}, open(os.path.join(MAP, 'pieces.json'), 'w'), indent=1)

# review overlay
comp = Image.fromarray(bgimg.astype(np.uint8)).convert('RGBA')
for p in sorted(pieces, key=lambda p: p['sortY']):
    comp.alpha_composite(Image.open(os.path.join(MAP, 'pieces', p['id'] + '.png')), (p['x'], p['y']))
d = ImageDraw.Draw(comp)
for p in pieces:
    d.rectangle([p['x'], p['y'], p['x'] + p['w'], p['y'] + p['h']], outline=(255, 255, 255, 255)); d.text((p['x'] + 2, p['y'] + 2), p['id'] + ' ' + str(p['sortY']), fill=(255, 255, 0, 255))
comp.convert('RGB').save(os.path.join(OUT, 'components.png'))
print(len(pieces), 'pieces')
for p in pieces: print(p['id'], p['x'], p['y'], p['w'], p['h'], p['sortY'])
