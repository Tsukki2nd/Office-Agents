#!/usr/bin/env python3
"""Recompute seat and seat-spot positions (desk chairs, stools, beanbags, sofas) from the piece positions in
public/map/pieces.json, keeping the hand-placed spots (coffee, pool, music, meeting) and carve lines in tools/places.json."""
import json, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = {p['id']: p for p in json.load(open(os.path.join(ROOT, 'public/map/pieces.json')))['pieces']}
pl = json.load(open(os.path.join(ROOT, 'tools/places.json')))
old = {s['id']: s for s in pl['spots']}
cx = lambda i: P[i]['x'] + P[i]['w'] / 2
chair = lambda i: [round(cx(i)), round(P[i]['y'] + 0.58 * P[i]['h'])]
stool = lambda i: [round(cx(i)), round(P[i]['y'] + 0.18 * P[i]['h'] + 7)]
at = lambda i, fx, fy: [round(P[i]['x'] + fx * P[i]['w']), round(P[i]['y'] + fy * P[i]['h'])]
seat = lambda n, name, c, d, f, z: {'id': n, 'name': name, 'pos': chair(c), 'dir': d, 'flip': f, 'zAfter': z}
pl['seats'] = [
    seat(0, 'Library desk', 'lib_chair', 'down_right', True, ['lib_chair']),
    seat(1, 'Desk 1', 'chair_d1', 'up_right', True, ['desk1', 'chair_d1']),
    seat(2, 'Desk 2', 'chair_d2', 'up_right', True, ['desk2', 'chair_d2']),
    seat(3, 'Desk 3', 'chair_d4', 'up_right', True, ['desk4', 'chair_d4']),
    seat(4, 'Desk 4', 'chair_d3', 'up_right', True, ['desk3', 'chair_d3']),
    seat(5, 'Reception', 'rec_chair', 'down_right', False, ['rec_chair']),
    seat(6, 'Server room', 'srv_chair', 'up_right', False, ['srv_chair', 'srv_desk'])]
keep = [s for s in pl['spots'] if s['kind'] in ('coffee', 'pool', 'music', 'meeting')]
for k in range(1, 5):
    keep.append({'id': 'arcade%d' % k, 'kind': 'arcade', 'pos': stool('stool_arc%d' % k), 'dir': 'up_right', 'flip': True, 'zAfter': ['stool_arc%d' % k]})
for k in range(1, 4):
    keep.append({'id': 'bar%d' % k, 'kind': 'snack', 'pos': stool('stool_bar%d' % k), 'dir': 'up_right', 'flip': True, 'zAfter': ['kitchen_bar', 'stool_bar%d' % k]})
for sid, pid, fx, fy in [('bean1', 'bean_yellow', .5, .75), ('bean2', 'bean_cyan', .5, .70), ('bean3', 'bean_purple', .5, .72), ('bean4', 'bean_orange', .5, .72),
                         ('sofa1a', 'sofa1', .30, .76), ('sofa1b', 'sofa1', .70, .60), ('sofa2a', 'sofa2', .31, .76), ('sofa2b', 'sofa2', .69, .60)]:
    keep.append({'id': sid, 'kind': 'relax', 'pos': at(pid, fx, fy), 'dir': old[sid]['dir'], 'flip': old[sid]['flip'], 'zAfter': [pid]})
pl['spots'] = keep
json.dump(pl, open(os.path.join(ROOT, 'tools/places.json'), 'w'), indent=1)
print('seats and spots updated')
