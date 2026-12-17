/* Office Agents front end.
 * Renders the isometric office map, walks agents around it on a nav grid, and talks to the local
 * server over a WebSocket (real CLI agents in PTYs, shown with xterm.js). */
(() => {
'use strict';

// ---------- constants ----------
const MAP_W = 2048, MAP_H = 1152;
const CHARS = ['base', 'hero', 'monster', 'skeleton'];
const DIRS = ['down', 'down_right', 'right', 'up_right', 'up'];
const FRAMES = { idle: 4, jump: 8 };
const CHAR_SCALE = 0.6;          // sprite scale on the map (sprites are 128px frames, ~45px of cube)
const FOOT = { x: 64, y: 89 };   // feet anchor inside a sprite frame
const K = CHAR_SCALE / 1.25;      // everything drawn around a character scales with it
let showLabels = true;
try { showLabels = localStorage.getItem('oa.labels') !== 'off'; } catch {}
const SPEED = 260;               // rushing back to work after a task (map px per second)
const CALM_SPEED = 95;           // relaxed leisure stroll
// How long (seconds) agents stay at a spot, by kind: [min, extra]
const STAY = { relax: [45, 45], arcade: [30, 30], pool: [30, 30], coffee: [20, 20], snack: [20, 20], music: [20, 20] };
const SUGGESTED_NAMES = ['Michael', 'Dwight', 'Jim', 'Pam', 'Angela', 'Kevin', 'Oscar'];
const FONT = 'ui-rounded, "SF Pro Rounded", "Trebuchet MS", system-ui, sans-serif';
const OUT = '#2b2118';
const DEBUG = new URLSearchParams(location.search).has('debug');
const $ = (id) => document.getElementById(id);

// ---------- loading ----------
const loadImg = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(i); i.src = src; });
const sprites = {}, faceURLs = {};
let bgImg, pieces = [], pieceById = {}, places, nav;

async function loadAll() {
  const jobs = [];
  for (const c of CHARS) {
    sprites[c] = {};
    for (const anim of ['idle', 'jump']) for (const d of DIRS) {
      const key = `${anim}_${d}`;
      sprites[c][key] = [];
      for (let i = 1; i <= FRAMES[anim]; i++) jobs.push(loadImg(`/sprites/${c}/${key}_${i}.png`).then((im) => sprites[c][key].push(im)));
    }
  }
  const [bg, pj, pl, navJson, navImg] = await Promise.all([
    loadImg('/map/background.png'),
    fetch('/map/pieces.json').then((r) => r.json()),
    fetch('/map/places.json').then((r) => r.json()),
    fetch('/map/nav.json').then((r) => r.json()),
    loadImg('/map/nav.png'),
    Promise.all(jobs),
  ]);
  bgImg = bg; places = pl;
  pieces = pj.pieces;
  await Promise.all(pieces.map((p) => loadImg(`/map/pieces/${p.id}.png`).then((im) => { p.img = im; pieceById[p.id] = p; })));
  // sprite frames were pushed in load order; make sure they are numerically ordered
  for (const c of CHARS) for (const k of Object.keys(sprites[c])) sprites[c][k].sort((a, b) => num(a.src) - num(b.src));
  for (const c of CHARS) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    cv.getContext('2d').drawImage(sprites[c].idle_down[0], 28, 28, 72, 72, 0, 0, 64, 64);
    faceURLs[c] = cv.toDataURL();
  }
  // nav grid
  const cv = document.createElement('canvas'); cv.width = navImg.width; cv.height = navImg.height;
  const cx = cv.getContext('2d'); cx.drawImage(navImg, 0, 0);
  const data = cx.getImageData(0, 0, cv.width, cv.height).data;
  nav = { cell: navJson.cell, w: navImg.width, h: navImg.height, walk: new Uint8Array(navImg.width * navImg.height), main: null };
  for (let i = 0; i < nav.walk.length; i++) nav.walk[i] = data[i * 4] > 127 ? 1 : 0;
  // flood fill the main region from the first seat
  const s0 = places.seats[2].pos; const start = Math.floor(s0[1] / nav.cell) * nav.w + Math.floor(s0[0] / nav.cell);
  nav.main = new Uint8Array(nav.walk.length); const st = [start]; nav.main[start] = 1;
  while (st.length) {
    const i = st.pop(), x = i % nav.w, y = (i / nav.w) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= nav.w || ny >= nav.h) continue;
      const j = ny * nav.w + nx; if (nav.walk[j] && !nav.main[j]) { nav.main[j] = 1; st.push(j); }
    }
  }
}
const num = (src) => parseInt(src.match(/_(\d+)\.png/)[1], 10);

// ---------- pathfinding ----------
const NB = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
const cellOf = (x, y) => [Math.min(nav.w - 1, Math.max(0, Math.floor(x / nav.cell))), Math.min(nav.h - 1, Math.max(0, Math.floor(y / nav.cell)))];
const cellCenter = (cx, cy) => ({ x: cx * nav.cell + nav.cell / 2, y: cy * nav.cell + nav.cell / 2 });
const isMain = (cx, cy) => cx >= 0 && cy >= 0 && cx < nav.w && cy < nav.h && nav.main[cy * nav.w + cx] === 1;
let ringOffsets = null;
function nearestMain(x, y) {
  if (!ringOffsets) {
    ringOffsets = [];
    for (let dy = -22; dy <= 22; dy++) for (let dx = -22; dx <= 22; dx++) ringOffsets.push([dx, dy, dx * dx + dy * dy]);
    ringOffsets.sort((a, b) => a[2] - b[2]);
  }
  const [cx, cy] = cellOf(x, y);
  for (const [dx, dy] of ringOffsets) if (isMain(cx + dx, cy + dy)) return [cx + dx, cy + dy];
  return null;
}
function lineClear(ax, ay, bx, by) {
  const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 4);
  for (let i = 0; i <= n; i++) {
    const t = i / n, [cx, cy] = cellOf(ax + (bx - ax) * t, ay + (by - ay) * t);
    if (!nav.walk[cy * nav.w + cx]) return false;
  }
  return true;
}
function astar(s, g) {
  const N = nav.w * nav.h, gs = new Float32Array(N).fill(Infinity), came = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
  const heap = [], push = (f, i) => { heap.push([f, i]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { let l = 2 * k + 1, r = l + 1, m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  const si = s[1] * nav.w + s[0], gi = g[1] * nav.w + g[0];
  gs[si] = 0; push(0, si);
  while (heap.length) {
    const [, i] = pop(); if (closed[i]) continue; closed[i] = 1;
    if (i === gi) break;
    const x = i % nav.w, y = (i / nav.w) | 0;
    for (const [dx, dy, c] of NB) {
      const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= nav.w || ny >= nav.h) continue;
      const j = ny * nav.w + nx; if (!nav.walk[j] || closed[j]) continue;
      if (dx && dy && (!nav.walk[y * nav.w + nx] || !nav.walk[ny * nav.w + x])) continue;   // no corner cutting
      const ng = gs[i] + c; if (ng < gs[j]) { gs[j] = ng; came[j] = i; const hx = Math.abs(nx - g[0]), hy = Math.abs(ny - g[1]); push(ng + Math.max(hx, hy) + 0.414 * Math.min(hx, hy), j); }
    }
  }
  if (!closed[gi]) return null;
  const out = []; for (let i = gi; i !== -1; i = came[i]) out.push([i % nav.w, (i / nav.w) | 0]);
  return out.reverse();
}
function planPath(from, to) {
  const a = nearestMain(from.x, from.y), b = nearestMain(to.x, to.y);
  if (!a || !b) return [{ x: to.x, y: to.y }];
  const cells = astar(a, b);
  if (!cells) return [{ x: to.x, y: to.y }];
  const pts = [{ x: from.x, y: from.y }, ...cells.map(([cx, cy]) => cellCenter(cx, cy)), { x: to.x, y: to.y }];
  // string pulling: keep only the corners that are really needed
  const out = []; let anchor = 0;
  while (anchor < pts.length - 1) {
    let far = anchor + 1;
    for (let k = pts.length - 1; k > anchor + 1; k--) if (lineClear(pts[anchor].x, pts[anchor].y, pts[k].x, pts[k].y)) { far = k; break; }
    out.push(pts[far]); anchor = far;
  }
  return out;
}

// ---------- agents ----------
const agents = new Map();
const envelopes = [];
let selectedId = null, time = 0;
const pendingInits = new Map();
const seatPos = (a) => places.seats[a.desk ?? 0];

function makeAgent(d, poof) {
  const seat = seatPos(d);
  return Object.assign(d, {
    x: seat.pos[0], y: seat.pos[1], dir: seat.dir, flip: seat.flip, mode: 'seated', path: [], goal: 'seat', spot: null,
    t: Math.random() * 10, hop: 0, hopT: 0, bubble: 0, bubbleKind: null, idleFor: 0, wanderAt: 6 + Math.random() * 8, linger: 0,
    appear: poof ? 0.7 : 0, persona: L.persona(d.name), say: null, thinkAt: 5 + Math.random() * 10, cool: 4, chat: null, round: null, replyIn: 0, term: null, fit: null, termEl: null, buffer: d.buffer || '',
  });
}
function freeSpot(a) { if (a.spot) { a.spot.by = null; a.spot = null; } }
function goTo(a, target) { a.path = planPath(a, target); a.mode = 'walking'; }
function goSeat(a, hurry) { freeSpot(a); a.round = null; a.hurry = !!hurry; a.goal = 'seat'; const s = seatPos(a); goTo(a, { x: s.pos[0], y: s.pos[1] }); }
function goSpot(a) {
  const open = places.spots.filter((s) => !s.by && !s.kind.startsWith('meet') && ![...agents.values()].some((o) => o !== a && Math.hypot(o.x - s.pos[0], o.y - s.pos[1]) < 60));
  if (!open.length) { a.idleFor = 0; a.wanderAt = 4 + Math.random() * 4; return; }
  const W = { arcade: 3, coffee: 3, relax: 2, snack: 2, pool: 2, music: 1 };
  const kinds = [...new Set(open.map((o) => o.kind))];
  let r = Math.random() * kinds.reduce((t, k) => t + (W[k] || 1), 0), kind = kinds[0];
  for (const k of kinds) { r -= W[k] || 1; if (r <= 0) { kind = k; break; } }
  const same = open.filter((o) => o.kind === kind);
  const s = same[Math.floor(Math.random() * same.length)];
  s.by = a.id; a.spot = s; a.goal = 'spot'; a.hurry = false; goTo(a, { x: s.pos[0], y: s.pos[1] });
}
const SECTORS = [['right', false], ['down_right', false], ['down', false], ['down_right', true], ['right', true], ['up_right', true], ['up', false], ['up_right', false]];
function setDir(a, dx, dy) { const i = ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8; a.dir = SECTORS[i][0]; a.flip = SECTORS[i][1]; }


// ---------- office life: thoughts, chats, lead rounds ----------
const L = window.OfficeLife;
const chats = [];
function say(a, text, kind = 'say') { a.say = { text, kind, left: Math.max(2.4, 1.2 + 0.055 * text.length), lines: null }; }
function think(a, kind) { say(a, L.thought(kind), 'think'); if (kind === 'arcade' && Math.random() < 0.4) { a.hop = 0.67; a.hopT = 0; } }
const active = (a) => a.status !== 'working' && a.status !== 'exited';
const canChat = (a) => a.mode === 'visiting' && a.spot && !a.chat && !a.round && active(a) && a.cool <= 0 && a.appear <= 0;
function startChat(a, b) {
  const conv = { a, b, turns: L.script(a.persona, b.persona), i: 0, wait: 0.6 };
  a.chat = b.chat = conv; a.say = b.say = null; chats.push(conv);
  setDir(a, b.x - a.x, b.y - a.y); setDir(b, a.x - b.x, a.y - b.y);
}
function endChat(conv, leaver) {
  for (const p of [conv.a, conv.b]) { if (p.chat === conv) { p.chat = null; p.cool = 25 + Math.random() * 20; } }
  if (leaver && agents.get(leaver.id) === leaver && active(leaver)) say(leaver, L.goodbye());
  chats.splice(chats.indexOf(conv), 1);
}
function tickChats(dt) {
  for (const conv of [...chats]) {
    const { a, b } = conv;
    const bad = [a, b].find((p) => agents.get(p.id) !== p || p.mode !== 'visiting' || !active(p));
    if (bad) { endChat(conv, bad); continue; }
    conv.wait -= dt;
    if (conv.wait > 0) continue;
    if (conv.i >= conv.turns.length) { endChat(conv, null); continue; }
    const t = conv.turns[conv.i++], who = t.who === 'A' ? a : b, other = who === a ? b : a;
    say(who, t.text); setDir(who, other.x - who.x, other.y - who.y);
    conv.wait = who.say.left + 0.4;
  }
}
let chatCheck = 0;
function maybeStartChats(dt) {
  chatCheck -= dt; if (chatCheck > 0) return; chatCheck = 1;
  const free = [...agents.values()].filter(canChat);
  for (let i = 0; i < free.length; i++) for (let j = i + 1; j < free.length; j++) {
    const a = free[i], b = free[j];
    if (canChat(a) && canChat(b) && Math.hypot(a.x - b.x, a.y - b.y) < 190 && Math.random() < 0.5) startChat(a, b);
  }
}
function startRounds(lead) {
  const t = [...agents.values()].filter((o) => o !== lead && o.mode === 'seated' && o.status !== 'exited');
  if (!t.length) return false;
  t.sort(() => Math.random() - 0.5);
  lead.round = { queue: t.slice(0, 2 + Math.floor(Math.random() * 2)), cur: null };
  nextRound(lead); return true;
}
function nextRound(a) {
  const r = a.round;
  while (r.queue.length) {
    const t = r.queue.shift(); if (t.mode !== 'seated' || agents.get(t.id) !== t) continue;
    r.cur = t; a.goal = 'round'; a.hurry = false; const s = seatPos(t); goTo(a, { x: s.pos[0] + 46, y: s.pos[1] + 34 }); return;
  }
  a.round = null; if (Math.random() < 0.6) goSpot(a); else goSeat(a);
}
function arriveRound(a) {
  const t = a.round.cur; a.mode = 'visiting'; a.linger = 6; setDir(a, t.x - a.x, t.y - a.y); say(a, L.greet());
  if (t.mode === 'seated' && t.status === 'idle') t.replyIn = 2.6;
}

function update(dt) {
  time += dt;
  for (const a of agents.values()) {
    a.t += dt; a.bubble = Math.max(0, a.bubble - dt); a.cool = Math.max(0, a.cool - dt);
    if (a.say) { a.say.left -= dt; if (a.say.left <= 0 || (a.status === 'working' && !a.chat)) a.say = null; }
    if (a.replyIn > 0) { a.replyIn -= dt; if (a.replyIn <= 0 && !a.say && a.mode === 'seated' && active(a)) say(a, L.greetReply()); } if (a.appear > 0) a.appear = Math.max(0, a.appear - dt);
    if (a.hop > 0) { a.hopT += dt; a.hop = Math.max(0, a.hop - dt); }
    const away = a.mode === 'visiting' || (a.mode === 'walking' && a.goal === 'spot');
    if ((a.status === 'working' || a.status === 'exited') && away) goSeat(a, true);

    if (a.mode === 'walking') {
      let step = (a.hurry ? SPEED : CALM_SPEED) * dt;
      while (step > 0 && a.path.length) {
        const p = a.path[0], dx = p.x - a.x, dy = p.y - a.y, dist = Math.hypot(dx, dy);
        if (dist < 0.5) { a.path.shift(); continue; }
        setDir(a, dx, dy);
        const m = Math.min(step, dist); a.x += (dx / dist) * m; a.y += (dy / dist) * m; step -= m;
        if (m === dist) a.path.shift();
      }
      if (!a.path.length) {
        if (a.goal === 'seat') { const s = seatPos(a); a.x = s.pos[0]; a.y = s.pos[1]; a.mode = 'seated'; a.dir = s.dir; a.flip = s.flip; a.idleFor = 0; a.wanderAt = 8 + Math.random() * 10; a.thinkAt = 4 + Math.random() * 8; }
        else if (a.goal === 'round') arriveRound(a);
        else { a.mode = 'visiting'; const st = STAY[a.spot.kind] || [25, 20]; a.linger = st[0] + Math.random() * st[1]; a.dir = a.spot.dir; a.flip = a.spot.flip; a.thinkAt = 2 + Math.random() * 3; }
      }
    } else if (a.mode === 'visiting') {
      if (a.chat) a.linger = Math.max(a.linger, 2);
      a.linger -= dt;
      if (a.spot && !a.say && !a.chat) { a.thinkAt -= dt; if (a.thinkAt <= 0) { think(a, a.spot.kind); a.thinkAt = 5 + Math.random() * 5; } }
      if (a.linger <= 0 && !a.chat) { if (a.round) nextRound(a); else goSeat(a); }
    } else if (a.mode === 'seated' && a.status === 'idle') {
      a.idleFor += dt;
      a.thinkAt -= dt; if (a.thinkAt <= 0 && !a.say) { think(a, 'desk'); a.thinkAt = 14 + Math.random() * 14; }
      if (a.idleFor > a.wanderAt) { if (!(a.isLead && Math.random() < 0.6 && startRounds(a))) goSpot(a); }
    } else a.idleFor = 0;
  }
  tickChats(dt); maybeStartChats(dt);
  for (let i = envelopes.length - 1; i >= 0; i--) {
    const e = envelopes[i]; e.t += dt;
    if (e.t >= e.dur) { envelopes.splice(i, 1); const to = agents.get(e.toId); if (to) { to.hop = 0.67; to.hopT = 0; to.bubble = 2.4; to.bubbleKind = 'mail'; } }
  }
}

// ---------- drawing ----------
const canvas = $('office'), ctx = canvas.getContext('2d'); canvas.style.touchAction = 'none';
let view = { s: 1, ox: 0, oy: 0, dpr: 1 };
let navLayer = null;
function resize() {
  const st = $('stage'), w = st.clientWidth, h = st.clientHeight, dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  applyView(w, h, dpr);
}
// Zoom/pan: zoomK multiplies the fit-to-window scale; pan is in screen px from the centered position.
const cam = { z: 1, px: 0, py: 0 };
function applyView(w, h, dpr) {
  w = w || $('stage').clientWidth; h = h || $('stage').clientHeight; dpr = dpr || view.dpr;
  const s0 = Math.min(w / MAP_W, h / MAP_H), s = s0 * cam.z, mw = MAP_W * s, mh = MAP_H * s;
  const lim = (m, v) => (m <= v ? 0 : (m - v) / 2 + 80);   // keep part of the map on screen
  cam.px = Math.max(-lim(mw, w), Math.min(lim(mw, w), cam.px)); cam.py = Math.max(-lim(mh, h), Math.min(lim(mh, h), cam.py));
  view = { s, ox: (w - mw) / 2 + cam.px, oy: (h - mh) / 2 + cam.py, dpr };
}
const zAfter = (ids) => Math.max(...ids.map((id) => (pieceById[id] ? pieceById[id].sortY : 0))) + 0.1;
function zOf(a) {
  const s = seatPos(a);
  if (a.mode === 'seated' || (a.mode === 'walking' && a.goal === 'seat' && Math.hypot(a.x - s.pos[0], a.y - s.pos[1]) < 70)) return zAfter(s.zAfter);
  const sp = a.spot;     // sitting on a sofa or bean bag: draw over that piece
  if (sp && sp.zAfter && (a.mode === 'visiting' || (a.mode === 'walking' && a.goal === 'spot' && Math.hypot(a.x - sp.pos[0], a.y - sp.pos[1]) < 60))) return zAfter(sp.zAfter);
  return a.y;
}
function rr(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); }
function label(c, text, x, y, size, color = '#fff6e6', weight = 'bold', align = 'center') {
  c.font = `${weight} ${size}px ${FONT}`; c.textAlign = align; c.textBaseline = 'middle';
  c.lineWidth = Math.max(3, size / 4); c.strokeStyle = OUT; c.lineJoin = 'round'; c.strokeText(text, x, y); c.fillStyle = color; c.fillText(text, x, y);
}
function drawAgent(c, a) {
  const moving = a.mode === 'walking' || a.hop > 0;
  let img;
  if (a.hop > 0 && a.mode !== 'walking') img = sprites[a.char][`jump_${a.dir}`][Math.min(7, Math.floor(a.hopT * 12))];
  else if (moving) img = sprites[a.char][`jump_${a.dir}`][Math.floor(a.t * (a.hurry ? 12 : 6.5)) % 8];
  else img = sprites[a.char][`idle_${a.dir}`][Math.floor(a.t * (a.status === 'working' ? 8 : 3.5)) % 4];
  if (!img) return;
  const bob = a.status === 'working' && !moving ? Math.sin(a.t * 18) * 1.6 : 0;
  c.save();
  c.fillStyle = 'rgba(0,0,0,.22)'; c.beginPath(); c.ellipse(a.x, a.y - 1, 26 * K + 3, 9 * K + 2, 0, 0, Math.PI * 2); c.fill();
  if (a.id === selectedId) { c.strokeStyle = '#e8a33d'; c.lineWidth = 4; c.beginPath(); c.ellipse(a.x, a.y - 1, 36 * K + 4, 13 * K + 3, 0, 0, Math.PI * 2); c.stroke(); }
  if (a.status === 'exited') { c.filter = 'grayscale(1)'; c.globalAlpha = 0.55; }
  if (a.appear > 0) c.globalAlpha *= 1 - a.appear / 0.7;
  c.translate(a.x, a.y + bob); if (a.flip) c.scale(-1, 1);
  c.drawImage(img, -FOOT.x * CHAR_SCALE, -FOOT.y * CHAR_SCALE, 128 * CHAR_SCALE, 128 * CHAR_SCALE);
  c.restore();
  if (a.appear > 0) {   // puff of smoke when someone is hired
    const k = 1 - a.appear / 0.7; c.save(); c.globalAlpha = 1 - k;
    for (let i = 0; i < 6; i++) { const ang = i * 1.05 + 0.4; c.fillStyle = '#fffaf0'; c.beginPath(); c.arc(a.x + Math.cos(ang) * 30 * k * K * 1.5, a.y - 18 + Math.sin(ang) * 22 * k * K * 1.5, 7 + 10 * k, 0, 7); c.fill(); }
    c.restore();
  }
}
function drawTag(c, a) {
  if (!showLabels) return;
  const col = { working: '#5fbf6a', idle: '#e8a33d', exited: '#d9534f' }[a.status] || '#a89a85';
  const y = a.y + 14, text = (a.isLead ? '★ ' : '') + a.name;
  c.font = `bold 15px ${FONT}`; const tw = c.measureText(text).width;
  c.beginPath(); c.arc(a.x - tw / 2 - 11, y, 5.5, 0, 7); c.fillStyle = col; c.fill(); c.lineWidth = 2; c.strokeStyle = OUT; c.stroke();
  label(c, text, a.x + 3, y, 15); label(c, a.role, a.x, y + 15, 11.5, '#e6d8bf', 'normal');
}
function drawSay(c, a) {
  const s = a.say, think = s.kind === 'think';
  c.font = `${think ? 'italic ' : ''}600 16px ${FONT}`;
  if (!s.lines) {
    const words = s.text.split(' '), lines = []; let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (cur && c.measureText(t).width > 190) { lines.push(cur); cur = w; } else cur = t; }
    lines.push(cur); s.lines = lines; s.w = Math.max(...lines.map((l) => c.measureText(l).width)) + 24;
  }
  const lh = 20, h = s.lines.length * lh + 14, w = s.w;
  let cx = Math.min(MAP_W - 8 - w / 2, Math.max(8 + w / 2, a.x)), top = Math.max(6, a.y - 70 - h);
  const fade = Math.min(1, s.left / 0.25);
  c.save(); c.globalAlpha = fade;
  rr(c, cx - w / 2, top, w, h, 14); c.fillStyle = '#fffaf0'; c.fill(); c.lineWidth = 3; c.strokeStyle = OUT; if (think) c.setLineDash([7, 4]); c.stroke(); c.setLineDash([]);
  const ty = top + h;
  if (think) { for (const [dx, dy, r] of [[-4, 8, 5], [-9, 18, 3.2]]) { c.beginPath(); c.arc(a.x + dx, ty + dy, r, 0, 7); c.fillStyle = '#fffaf0'; c.fill(); c.stroke(); } }
  else { const tx = Math.min(cx + w / 2 - 14, Math.max(cx - w / 2 + 14, a.x)); c.beginPath(); c.moveTo(tx - 7, ty - 1); c.lineTo(a.x - 3, ty + 14); c.lineTo(tx + 7, ty - 1); c.closePath(); c.fillStyle = '#fffaf0'; c.fill(); c.stroke(); c.beginPath(); c.moveTo(tx - 6, ty - 2); c.lineTo(tx + 6, ty - 2); c.strokeStyle = '#fffaf0'; c.lineWidth = 4; c.stroke(); }
  c.fillStyle = OUT; c.textAlign = 'center'; c.textBaseline = 'middle';
  s.lines.forEach((l, i) => c.fillText(l, cx, top + 7 + lh / 2 + i * lh));
  c.restore();
}
function drawBubble(c, a) {
  let kind = null;
  if (a.say && !(a.bubble > 0 && a.bubbleKind === 'mail')) return drawSay(c, a);
  if (a.bubble > 0 && a.bubbleKind === 'mail') kind = 'mail';
  else if (a.status === 'working' && a.mode === 'seated') kind = 'dots';
  else if (a.status === 'exited') kind = 'dead';
  else if (a.status === 'idle' && a.mode === 'seated') kind = 'zzz';
  if (!kind) return;
  const x = a.x + 16, y = a.y - 62, w = kind === 'dots' ? 54 : 50;
  c.save(); rr(c, x - 6, y - 16, w, 32, 14); c.fillStyle = '#fffaf0'; c.fill(); c.lineWidth = 3; c.strokeStyle = OUT; c.stroke();
  c.beginPath(); c.moveTo(x + 4, y + 14); c.lineTo(x - 8, y + 26); c.lineTo(x + 14, y + 14); c.fillStyle = '#fffaf0'; c.fill();
  c.fillStyle = OUT;
  if (kind === 'dots') for (let k = 0; k < 3; k++) { c.beginPath(); c.arc(x + 8 + k * 14, y - Math.max(0, Math.sin(time * 7 - k * 0.9)) * 5, 3.6, 0, 7); c.fill(); }
  else if (kind === 'mail') { rr(c, x + 2, y - 9, 30, 20, 3); c.fillStyle = '#fff'; c.fill(); c.stroke(); c.strokeStyle = '#c0453a'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(x + 2, y - 9); c.lineTo(x + 17, y + 3); c.lineTo(x + 32, y - 9); c.stroke(); }
  else { c.font = `800 17px ${FONT}`; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(kind === 'zzz' ? 'z z' : 'x_x', x + 6, y + Math.sin(time * 2 + a.t) * 2); }
  c.restore();
}
function drawEnvelope(c, e) {
  const k = Math.min(1, e.t / e.dur), ease = k * k * (3 - 2 * k);
  const x = e.from.x + (e.to.x - e.from.x) * ease, y = e.from.y + (e.to.y - e.from.y) * ease - Math.sin(Math.PI * ease) * 110;
  c.save(); c.translate(x, y); c.rotate(Math.sin(e.t * 9) * 0.18);
  rr(c, -20, -14, 40, 28, 3); c.fillStyle = '#fffdf6'; c.fill(); c.lineWidth = 3; c.strokeStyle = OUT; c.stroke();
  c.strokeStyle = '#c0453a'; c.lineWidth = 3; c.beginPath(); c.moveTo(-20, -14); c.lineTo(0, 3); c.lineTo(20, -14); c.stroke(); c.restore();
}
function buildNavLayer() {
  navLayer = document.createElement('canvas'); navLayer.width = MAP_W; navLayer.height = MAP_H;
  const c = navLayer.getContext('2d');
  for (let y = 0; y < nav.h; y++) for (let x = 0; x < nav.w; x++) {
    const i = y * nav.w + x; if (!nav.walk[i]) continue;
    c.fillStyle = nav.main[i] ? 'rgba(0,255,0,.28)' : 'rgba(255,0,0,.35)'; c.fillRect(x * nav.cell, y * nav.cell, nav.cell, nav.cell);
  }
}
function frame(now) {
  const dt = Math.min(0.05, (now - (frame.last || now)) / 1000); frame.last = now;
  update(dt);
  const k = view.s * view.dpr;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#0c0a08'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(k, 0, 0, k, view.ox * view.dpr, view.oy * view.dpr);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bgImg, 0, 0, MAP_W, MAP_H);
  if (DEBUG) { if (!navLayer) buildNavLayer(); ctx.drawImage(navLayer, 0, 0); }
  const list = pieces.map((p) => ({ z: p.sortY, p })).concat([...agents.values()].map((a) => ({ z: zOf(a), a })));
  list.sort((u, v) => u.z - v.z);
  for (const it of list) { if (it.p) ctx.drawImage(it.p.img, it.p.x, it.p.y); else drawAgent(ctx, it.a); }
  for (const e of envelopes) drawEnvelope(ctx, e);
  for (const a of [...agents.values()].sort((u, v) => u.y - v.y)) { drawTag(ctx, a); drawBubble(ctx, a); }
  if (DEBUG) {
    for (const s of places.seats) { ctx.fillStyle = '#ff0'; ctx.beginPath(); ctx.arc(s.pos[0], s.pos[1], 7, 0, 7); ctx.fill(); label(ctx, s.name, s.pos[0], s.pos[1] - 16, 13); }
    for (const s of places.spots) { ctx.fillStyle = '#0ff'; ctx.beginPath(); ctx.arc(s.pos[0], s.pos[1], 6, 0, 7); ctx.fill(); label(ctx, s.id, s.pos[0], s.pos[1] - 14, 12); }
    for (const a of agents.values()) if (a.path.length) { ctx.strokeStyle = '#f0f'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(a.x, a.y); for (const p of a.path) ctx.lineTo(p.x, p.y); ctx.stroke(); }
  }
  requestAnimationFrame(frame);
}

// ---------- picking ----------
function toWorld(ev) { const r = canvas.getBoundingClientRect(); return { x: (ev.clientX - r.left - view.ox) / view.s, y: (ev.clientY - r.top - view.oy) / view.s }; }
function pick(p) {
  for (const a of [...agents.values()].sort((u, v) => v.y - u.y)) if (Math.abs(p.x - a.x) < 30 && p.y > a.y - 70 && p.y < a.y + 26) return a;
  return null;
}
let drag = null, dragged = false;
canvas.addEventListener('pointerdown', (ev) => { if (ev.button !== 0) return; drag = { x: ev.clientX, y: ev.clientY, px: cam.px, py: cam.py }; dragged = false; });
window.addEventListener('pointermove', (ev) => {
  if (!drag) return; const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
  if (!dragged && Math.hypot(dx, dy) < 5) return; dragged = true; canvas.style.cursor = 'grabbing';
  cam.px = drag.px + dx; cam.py = drag.py + dy; applyView();
});
window.addEventListener('pointerup', () => { drag = null; });
canvas.addEventListener('wheel', (ev) => {
  ev.preventDefault();
  const r = canvas.getBoundingClientRect(), mx = ev.clientX - r.left, my = ev.clientY - r.top, before = toWorld(ev);
  cam.z = Math.max(1, Math.min(4, cam.z * Math.exp(-ev.deltaY * 0.0015)));
  applyView(); cam.px += mx - (view.ox + before.x * view.s); cam.py += my - (view.oy + before.y * view.s); applyView();
}, { passive: false });
canvas.addEventListener('dblclick', () => { cam.z = 1; cam.px = cam.py = 0; applyView(); });
canvas.addEventListener('click', (ev) => { if (dragged) { dragged = false; return; } const a = pick(toWorld(ev)); if (a) select(a.id); else closePanel(); });
canvas.addEventListener('mousemove', (ev) => { if (!drag) canvas.style.cursor = pick(toWorld(ev)) ? 'pointer' : 'default'; });

// ---------- terminals + panel ----------
function ensureTerm(a) {
  if (a.term) return;
  const el = document.createElement('div'); el.className = 'term show'; $('terms').appendChild(el);
  const term = new Terminal({ fontFamily: 'ui-monospace, Menlo, Consolas, monospace', fontSize: 13, cursorBlink: true, scrollback: 5000,
    theme: { background: '#120f0c', foreground: '#f1e7d6', cursor: '#e8a33d', selectionBackground: '#5a4527' } });
  const fit = new FitAddon.FitAddon(); term.loadAddon(fit); term.open(el);
  a.term = term; a.fit = fit; a.termEl = el;
  term.onData((d) => wsSend({ t: 'input', id: a.id, data: d }));
  term.onResize(({ cols, rows }) => wsSend({ t: 'resize', id: a.id, cols, rows }));
  if (a.buffer) { term.write(a.buffer); a.buffer = ''; }
}
function fitSelected() { const a = agents.get(selectedId); if (a && a.fit) { try { a.fit.fit(); } catch {} } }
function closePanel() { selectedId = null; $('panel').classList.remove('open'); renderRoster(); }
function select(id) {
  const a = agents.get(id); if (!a) return closePanel();
  selectedId = id;
  for (const o of agents.values()) if (o.termEl) o.termEl.classList.toggle('show', o.id === id);
  $('panelEmpty').hidden = true; $('panelBody').hidden = false; $('panel').classList.add('open');
  const isCh = a.builtin === 'classhub';
  $('terms').style.display = isCh ? 'none' : ''; $('msgForm').style.display = isCh ? 'none' : ''; $('chFrame').style.display = isCh ? 'block' : 'none';
  if (isCh) { if (!$('chFrame').getAttribute('src')) $('chFrame').src = '/classhub/popup.html?detached=1'; }
  else { ensureTerm(a); a.termEl.classList.add('show'); }
  $('headFace').src = faceURLs[a.char]; $('headName').textContent = a.name; $('headRole').textContent = a.role;
  $('headLead').hidden = !a.isLead; $('headCmd').textContent = `${a.cmd}  —  ${a.cwd}`; $('headCmd').title = $('headCmd').textContent;
  updateHeadStatus(a); renderRoster();
  $('msgInput').placeholder = `Send a task or message to ${a.name}…`;
  setTimeout(() => { fitSelected(); if (a.term) a.term.focus(); }, 240);
}
function updateHeadStatus(a) { if (a.id === selectedId) { const s = $('headStatus'); s.textContent = a.status; s.className = 'status ' + a.status; } }
function renderRoster() {
  const r = $('roster'); r.textContent = '';
  for (const a of agents.values()) {
    const b = document.createElement('button'); b.className = 'chip' + (a.id === selectedId ? ' sel' : ''); b.type = 'button';
    const img = document.createElement('img'); img.src = faceURLs[a.char]; img.alt = '';
    const dot = document.createElement('span'); dot.className = 'dot ' + a.status;
    b.append(img, document.createTextNode(a.name), dot); b.addEventListener('click', () => select(a.id)); r.appendChild(b);
  }
  $('empty').hidden = agents.size > 0;
}
new ResizeObserver(() => fitSelected()).observe($('terms'));
new ResizeObserver(resize).observe($('stage'));
$('closeBtn').addEventListener('click', closePanel);
function applyLabels() { const b = $('labelsBtn'); b.setAttribute('aria-pressed', String(!showLabels)); b.textContent = showLabels ? 'Hide names' : 'Show names'; try { localStorage.setItem('oa.labels', showLabels ? 'on' : 'off'); } catch {} }
$('labelsBtn').addEventListener('click', () => { showLabels = !showLabels; applyLabels(); });
applyLabels();
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('dlg').open) closePanel(); });
$('msgForm').addEventListener('submit', (e) => {
  e.preventDefault(); const text = $('msgInput').value.trim(); if (!text || !selectedId) return;
  wsSend({ t: 'mail', from: null, to: selectedId, text }); $('msgInput').value = '';
});
$('removeBtn').addEventListener('click', () => { const a = agents.get(selectedId); if (a && confirm(`Stop ${a.name} and remove them from the office?`)) wsSend({ t: 'kill', id: a.id }); });

// ---------- add-agent dialog ----------
let presets = [], defaultCwd = '', chosenChar = 'base';
const dlg = $('dlg'), form = $('addForm');
function renderFaces() {
  const box = $('faces'); box.textContent = '';
  for (const c of CHARS) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'face'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(c === chosenChar)); b.title = c;
    const img = document.createElement('img'); img.src = faceURLs[c]; img.alt = c; b.appendChild(img);
    b.addEventListener('click', () => { chosenChar = c; renderFaces(); }); box.appendChild(b);
  }
}
function openDialog() {
  if (agents.size >= places.seats.length) return toast(`The office is full (${places.seats.length} desks). Remove an agent first.`);
  const used = new Set([...agents.values()].map((a) => a.name));
  form.elements.name.value = SUGGESTED_NAMES.find((n) => !used.has(n)) || '';
  form.elements.role.value = agents.size === 0 ? 'Orchestrator' : 'Developer';
  form.elements.lead.checked = agents.size === 0;
  chosenChar = CHARS[agents.size % CHARS.length]; renderFaces();
  const sel = $('presetSel'); sel.textContent = '';
  for (const p of presets) { const o = document.createElement('option'); o.value = p.id; o.textContent = p.label + (p.available ? '' : '  (not found on PATH)'); sel.appendChild(o); }
  const first = presets.find((p) => p.available && p.id !== 'shell' && p.id !== 'demo' && p.id !== 'classhub') || presets.find((p) => p.id === 'demo'); if (first) sel.value = first.id;
  form.elements.teach.checked = teachDefault(sel.value); $('cwdInput').placeholder = defaultCwd || '~/projects/my-app';
  dlg.showModal(); form.elements.name.focus();
}
const isBuiltin = (id) => id === 'demo' || id === 'classhub';
const teachDefault = (id) => id !== 'shell' && !isBuiltin(id);
$('presetSel').addEventListener('change', () => { form.elements.teach.checked = teachDefault($('presetSel').value); });
$('addBtn').addEventListener('click', openDialog); $('emptyAdd').addEventListener('click', openDialog);
form.addEventListener('submit', (e) => {
  if (!e.submitter || e.submitter.value !== 'ok') return;
  const f = form.elements, name = f.name.value.trim(), role = f.role.value.trim() || 'Developer', cmd = f.cmd.value.trim();
  const reqId = 'r' + Date.now() + Math.random().toString(36).slice(2, 6);
  const others = [...agents.values()].map((a) => `${a.name} (${a.role})`);
  let text = '';
  if (f.teach.checked && !isBuiltin($('presetSel').value)) {
    text += `You are ${name}, ${role}, working in a shared office with teammates: ${others.length ? others.join(', ') : 'none yet'}. ` +
      `To message a teammate, run: curl -s -X POST $OFFICE_URL/api/send -H 'content-type: application/json' -H "x-office-token: $OFFICE_TOKEN" -d '{"from":"${name}","to":"TEAMMATE_NAME","text":"YOUR MESSAGE"}' . ` +
      `Messages from teammates arrive in your terminal prefixed with [message from NAME]. `;
    if (f.lead.checked) text += 'You are the lead: break the user\'s goals into tasks, delegate them to teammates by message, and report back to the user. ';
  }
  if (!isBuiltin($('presetSel').value)) text += f.init.value.trim();
  if (text.trim()) pendingInits.set(reqId, text.trim());
  wsSend({ t: 'spawn', reqId, name, role, char: chosenChar, preset: $('presetSel').value, cmd: cmd || undefined, cwd: f.cwd.value.trim() || undefined, isLead: f.lead.checked });
});

// ---------- demo team ----------
const DEMO_TEAM = [['Michael', 'Orchestrator', 'hero'], ['Dwight', 'Backend', 'monster'], ['Jim', 'Frontend', 'base'], ['Pam', 'Designer', 'base'], ['Angela', 'QA', 'skeleton'], ['Kevin', 'Researcher', 'hero'], ['Oscar', 'DevOps', 'monster']];
$('demoBtn').addEventListener('click', () => {
  const free = places.seats.length - agents.size;
  if (free <= 0) return toast('The office is full. Remove an agent first.');
  const used = new Set([...agents.values()].map((a) => a.name)); let hasLead = [...agents.values()].some((a) => a.isLead);
  const crew = DEMO_TEAM.filter(([n]) => !used.has(n)).slice(0, free);
  crew.forEach(([name, role, char], i) => setTimeout(() => {
    const lead = !hasLead && name === 'Michael'; if (lead) hasLead = true;
    wsSend({ t: 'spawn', name, role, char, preset: 'demo', isLead: lead });
  }, i * 350));
});

// ---------- networking ----------
let ws, queue = [];
function wsSend(m) { const s = JSON.stringify(m); if (ws && ws.readyState === 1) ws.send(s); else queue.push(s); }
function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, 4500); }
const YOU = { x: 1030, y: 1060 };   // where messages from "you" fly in from
function connect() {
  ws = new WebSocket(`ws://${location.host}/ws`);
  ws.onopen = () => { queue.forEach((s) => ws.send(s)); queue = []; };
  ws.onclose = () => setTimeout(connect, 1500);
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    switch (m.t) {
      case 'snapshot': {
        const seen = new Set();
        for (const d of m.agents) {
          seen.add(d.id); const old = agents.get(d.id);
          if (old) { Object.assign(old, { status: d.status, desk: d.desk }); if (old.term) { old.term.reset(); old.term.write(d.buffer || ''); } else old.buffer = d.buffer || ''; }
          else agents.set(d.id, makeAgent(d, false));
        }
        for (const id of [...agents.keys()]) if (!seen.has(id)) removeAgent(id);
        renderRoster(); break;
      }
      case 'spawned': {
        const a = makeAgent(m.agent, true); agents.set(a.id, a); renderRoster();
        if (m.reqId && pendingInits.has(m.reqId)) {
          const init = pendingInits.get(m.reqId); pendingInits.delete(m.reqId); select(a.id);
          setTimeout(() => wsSend({ t: 'mail', from: null, to: a.id, text: init }), 3500);
        } else if (m.reqId && !selectedId) select(a.id);
        break;
      }
      case 'output': { const a = agents.get(m.id); if (!a) break; if (a.term) a.term.write(m.data); else a.buffer = (a.buffer + m.data).slice(-120000); break; }
      case 'status': { const a = agents.get(m.id); if (!a) break; a.status = m.status; updateHeadStatus(a); renderRoster(); if (m.status === 'working') a.idleFor = 0; break; }
      case 'removed': removeAgent(m.id); break;
      case 'mail': {
        const to = agents.get(m.to); if (!to) break;
        // Only the agent that received the task rushes to its own desk; nobody else reacts.
        if (to.mode === 'visiting' || (to.mode === 'walking' && to.goal !== 'seat')) { say(to, L.rush()); goSeat(to, true); }
        const from = m.from && agents.get(m.from);
        envelopes.push({ from: from ? { x: from.x, y: from.y - 30 } : YOU, to: { x: to.x, y: to.y - 30 }, t: 0, dur: 1.2, toId: m.to }); break;
      }
      case 'error': toast(m.message); break;
    }
  };
}
function removeAgent(id) {
  const a = agents.get(id); if (!a) return; freeSpot(a);
  if (a.term) { a.term.dispose(); a.termEl.remove(); }
  agents.delete(id); if (selectedId === id) closePanel(); renderRoster();
}

// ---------- boot ----------
const DEMO = !!window.OFFICE_DEMO;
Promise.all([loadAll(), DEMO ? null : fetch('/api/presets').then((r) => r.json()).then((d) => { presets = d.presets; defaultCwd = d.defaultCwd; })]).then(() => {
  resize(); renderRoster(); if (!DEMO) connect(); requestAnimationFrame(frame);
  if (DEMO) DEMO_TEAM.forEach(([name, role, char], i) => setTimeout(() => {
    const d = { id: 'demo' + i, name, role, char, cmd: 'demo (no CLI attached)', cwd: '', status: 'idle', desk: i, isLead: i === 0, startedAt: Date.now(), exitCode: null, demo: true, buffer: 'Demo agent: no CLI attached.\r\n' };
    const a = makeAgent(d, true); agents.set(a.id, a); renderRoster();
  }, 400 + i * 350));
  const visit = (id, spotId) => { const a = agents.get(id), s = places.spots.find((q) => q.id === spotId); if (!a || !s) return; freeSpot(a); s.by = a.id; a.spot = s; a.goal = 'spot'; goTo(a, { x: s.pos[0], y: s.pos[1] }); };
  window.__office = { cam, applyView, setView: (x, y) => { const w = $('stage').clientWidth, h = $('stage').clientHeight, s0 = Math.min(w / MAP_W, h / MAP_H), s = s0 * cam.z; cam.px = 0; cam.py = 0; cam.px = w / 2 - x * s - (w - MAP_W * s) / 2; cam.py = h / 2 - y * s - (h - MAP_H * s) / 2; applyView(); }, agents, places, nav, select, planPath, pieceById, visit, view: () => view };
}).catch((e) => { console.error(e); toast('Failed to load the office map: ' + e.message); });
})();

// ---------- log out ----------
document.getElementById('logoutBtn').addEventListener('click', async () => { try { await fetch('/api/logout', { method: 'POST' }); } catch {} location.href = '/login.html'; });
