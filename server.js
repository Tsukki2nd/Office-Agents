// Office Agents server: spawns real CLI agents in PTYs and streams them to the browser.
// Binds to localhost only. Anything that can reach this port can run commands as you.
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { WebSocketServer } = require('ws');
const pty = require('node-pty');
const classhub = require('./classhub');

const lmsBrowser = require('./classhub-browser');

// Load API keys from .env (KEY=value per line). Real environment variables win.
try {
  for (const line of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    let v = m[2]; if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
} catch { /* no .env file: fine */ }

const IS_WIN = process.platform === 'win32';
const SHELL = IS_WIN ? 'powershell.exe' : process.env.SHELL || 'bash';
const PORT = parseInt(process.env.PORT || '4777', 10);
const HOST = '127.0.0.1';
const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const XTERM = path.join(ROOT, 'node_modules', '@xterm');
const SCROLLBACK_MAX = 120_000; // chars kept per agent for late joiners
const WORKING_WINDOW_MS = 1800; // output within this window => "working"
const WORKING_MIN_BYTES = 80;   // ...but only if at least this much arrived (ignores cursor blinks / tiny redraws)
const DEBUG = !!process.env.OFFICE_DEBUG;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8', '.map': 'application/json',
};

// Known CLI agents. `cmd` must be on PATH for the preset to be available.
const PRESETS = [
  { id: 'demo', label: 'Demo agent (no CLI)', cmd: null, args: [] },
  { id: 'classhub', label: 'Class Hub task agent (NAS verify + sheet)', cmd: null, args: [] },
  { id: 'claude', label: 'Claude Code', cmd: 'claude', args: [] },
  { id: 'codex', label: 'OpenAI Codex', cmd: 'codex', args: [] },
  { id: 'gemini', label: 'Gemini CLI', cmd: 'gemini', args: [] },
  { id: 'opencode', label: 'OpenCode', cmd: 'opencode', args: [] },
  { id: 'shell', label: 'Plain shell', cmd: SHELL, args: [] },
];

function onPath(cmd) {
  if (!cmd) return false;
  try {
    execFileSync(process.platform === 'win32' ? 'where' : 'which', [cmd], { stdio: 'ignore' });
    return true;
  } catch { return false; }
}

/** @type {Map<string, any>} */
const agents = new Map();
const clients = new Set();
let nextId = 1;

const send = (ws, msg) => { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); };
const broadcast = (msg) => { for (const ws of clients) send(ws, msg); };

const publicAgent = (a) => ({
  id: a.id, name: a.name, role: a.role, char: a.char, cmd: a.cmd, cwd: a.cwd,
  status: a.status, desk: a.desk, isLead: a.isLead, startedAt: a.startedAt, exitCode: a.exitCode,
  demo: !!a.demo, builtin: a.builtin || null,
});

function expandHome(p) {
  if (!p) return null;
  if (p === '~') return os.homedir();
  if (p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
  return path.resolve(p);
}

const MAX_DESKS = 7;
function freeDesk(prefer0) {
  const taken = new Set([...agents.values()].map((a) => a.desk));
  if (prefer0 && !taken.has(0)) return 0;
  for (let i = 1; i < MAX_DESKS; i++) if (!taken.has(i)) return i;
  return taken.has(0) ? null : 0;
}

function spawnAgent(opts) {
  const desk = freeDesk(!!opts.isLead);
  if (desk === null) return null;
  const id = 'a' + nextId++;
  const preset = PRESETS.find((p) => p.id === opts.preset);
  const cmd = (opts.cmd && opts.cmd.trim()) || (preset && preset.cmd) || SHELL;
  const args = Array.isArray(opts.args) ? opts.args.map(String) : (preset ? preset.args : []);
  let cwd = expandHome(opts.cwd) || path.join(ROOT, 'workspace');
  fs.mkdirSync(cwd, { recursive: true });

  const agent = {
    id,
    name: String(opts.name || `Agent ${id}`).slice(0, 24),
    role: String(opts.role || 'Developer').slice(0, 40),
    char: ['base', 'hero', 'monster', 'skeleton'].includes(opts.char) ? opts.char : 'base',
    cmd: [cmd, ...args].join(' '),
    cwd,
    status: 'starting',
    desk,
    isLead: !!opts.isLead,
    startedAt: Date.now(),
    lastOutput: 0,
    buffer: '',
    exitCode: null,
    term: null,
  };

  if (opts.preset === 'demo' || opts.preset === 'classhub') {
    agent.demo = true;
    if (opts.preset === 'classhub') {
      agent.builtin = 'classhub'; agent.chState = {}; agent.chQueue = Promise.resolve();
      agent.cmd = 'Class Hub panel (no AI model)';
      agent.status = 'idle';
      agent.buffer = '\x1b[1mClass Hub agent\x1b[0m\r\n' + classhub.HELP.map((l) => l + '\r\n').join('');
      agents.set(id, agent);
      return agent;
    }
    agent.cmd = 'demo (no CLI attached)';
    agent.status = 'idle';
    agent.buffer = '\x1b[2mDemo agent: no CLI attached. It just lives in the office.\r\nMessages sent to it show up here.\x1b[0m\r\n';
    agents.set(id, agent);
    return agent;
  }

  try {
    // Windows: go through cmd.exe so npm's .cmd launchers (opencode, codex...) can start.
    agent.term = pty.spawn(IS_WIN ? 'cmd.exe' : cmd, IS_WIN ? ['/d', '/c', cmd, ...args] : args, {
      name: 'xterm-256color',
      cols: opts.cols || 100,
      rows: opts.rows || 30,
      cwd,
      env: {
        ...process.env,
        TERM: 'xterm-256color',
        // Optional: give agents their own OpenCode database/data dir (see .env.example)
        ...(process.env.OFFICE_OPENCODE_DATA ? { XDG_DATA_HOME: path.resolve(ROOT, process.env.OFFICE_OPENCODE_DATA) } : {}),
        OFFICE_URL: `http://${HOST}:${PORT}`,
        OFFICE_TOKEN: AGENT_TOKEN,
        OFFICE_AGENT_ID: id,
        OFFICE_AGENT_NAME: agent.name,
      },
    });
  } catch (err) {
    agent.status = 'exited';
    agent.exitCode = -1;
    agent.buffer = `\r\n[could not start "${cmd}": ${err.message}]\r\n`;
    agents.set(id, agent);
    return agent;
  }

  agent.term.onData((data) => {
    const nowT = Date.now();
    (agent.chunks = agent.chunks || []).push([nowT, data.length]);
    agent.lastOutput = nowT;
    agent.buffer += data;
    if (agent.buffer.length > SCROLLBACK_MAX) agent.buffer = agent.buffer.slice(-SCROLLBACK_MAX);
    broadcast({ t: 'output', id, data });
  });
  agent.term.onExit(({ exitCode }) => {
    agent.status = 'exited';
    agent.exitCode = exitCode;
    broadcast({ t: 'status', id, status: 'exited', exitCode });
  });

  agents.set(id, agent);
  return agent;
}

// Activity-based status: recent output => working, otherwise idle.
setInterval(() => {
  const now = Date.now();
  for (const a of agents.values()) {
    if (a.status === 'exited' || a.demo) continue;
    if (a.chunks) { while (a.chunks.length && now - a.chunks[0][0] > WORKING_WINDOW_MS) a.chunks.shift(); }
    const recent = a.chunks ? a.chunks.reduce((t, c) => t + c[1], 0) : 0;
    // Hysteresis: starting to work needs real output; staying "working" only needs a trickle.
    const next = (a.status === 'working' ? recent > 0 : recent >= WORKING_MIN_BYTES) ? 'working' : 'idle';
    if (next !== a.status) {
      if (DEBUG) console.log(`[status] ${a.name}: ${a.status} -> ${next} (${recent} bytes/${WORKING_WINDOW_MS}ms)`);
      a.status = next;
      broadcast({ t: 'status', id: a.id, status: next });
    }
  }
}, 400);

function findAgent(ref) {
  if (!ref) return null;
  if (agents.has(ref)) return agents.get(ref);
  const lower = String(ref).toLowerCase();
  for (const a of agents.values()) if (a.name.toLowerCase() === lower) return a;
  return null;
}

// Class Hub agent: run one command at a time, show output in its drawer, "work" while it runs.
function runClassHub(agent, text) {
  const say = (t) => { const d = String(t).replace(/\n/g, '\r\n') + '\r\n'; agent.buffer += d; broadcast({ t: 'output', id: agent.id, data: d }); };
  say(`\x1b[36m> ${text}\x1b[0m`);
  agent.chQueue = agent.chQueue.then(async () => {
    agent.status = 'working'; broadcast({ t: 'status', id: agent.id, status: 'working' });
    try { await classhub.handle(agent.chState, text, say); }
    catch (e) { say(`\x1b[31mError: ${e.message}\x1b[0m`); }
    agent.status = 'idle'; broadcast({ t: 'status', id: agent.id, status: 'idle' });
  });
}

// Deliver a message into an agent's terminal and animate an envelope in the UI.
function deliver(fromRef, toRef, text) {
  const to = findAgent(toRef);
  if (!to || to.status === 'exited') return { ok: false, error: `no running agent "${toRef}"` };
  const from = findAgent(fromRef);
  const fromName = from ? from.name : (fromRef || 'You');
  const body = String(text).replace(/\r?\n/g, ' ').slice(0, 4000);
  const line = from ? `[message from ${fromName}] ${body}` : body;
  if (to.builtin === 'classhub') {
    runClassHub(to, body);
  } else if (!to.term) {
    // Demo agent: pretend to work on the task for a few seconds, then go back to leisure.
    to.status = 'working'; broadcast({ t: 'status', id: to.id, status: 'working' });
    clearTimeout(to.demoTimer);
    to.demoTimer = setTimeout(() => { if (to.status === 'working') { to.status = 'idle'; broadcast({ t: 'status', id: to.id, status: 'idle' }); } }, 9000);
    const shown = `\r\n\x1b[36m${line}\x1b[0m\r\n`;
    to.buffer += shown;
    broadcast({ t: 'output', id: to.id, data: shown });
  } else {
    to.term.write(line);
    setTimeout(() => to.term.write('\r'), 150); // separate Enter so TUIs treat it as a submit
  }
  broadcast({ t: 'mail', from: from ? from.id : null, to: to.id, text: body.slice(0, 120) });
  return { ok: true };
}

const allowedOrigin = (origin) => {
  if (!origin) return true; // non-browser clients (curl) have no Origin
  return origin === `http://${HOST}:${PORT}` || origin === `http://localhost:${PORT}`;
};

// ---- Login (hardcoded for now) ----
// Anything that can reach this server can run commands as you, so every page, API call and WebSocket needs a session.
const crypto = require('crypto');
const USERS = { ITJR: 'Ilovetalkstation', TSTL: 'Ilovetalkstation' }; // username (any case) -> password
const COOKIE = 'office_session';
const REMEMBER_MS = 30 * 24 * 3600 * 1000;
const AGENT_TOKEN = crypto.randomBytes(24).toString('hex'); // lets agents started here call /api/send (env OFFICE_TOKEN)
const SECRET = (() => {
  const f = path.join(ROOT, '.session-secret');
  try { return fs.readFileSync(f, 'utf8').trim(); } catch {}
  const s = crypto.randomBytes(32).toString('hex');
  try { fs.writeFileSync(f, s, { mode: 0o600 }); } catch {}
  return s;
})();
const sha = (x) => crypto.createHash('sha256').update(String(x)).digest();
const safeEq = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));
const mac = (p) => crypto.createHmac('sha256', SECRET).update(p).digest('base64url');
function checkLogin(u, p) {
  const name = Object.keys(USERS).find((k) => k.toLowerCase() === String(u || '').trim().toLowerCase());
  const okPass = safeEq(p || '', name ? USERS[name] : '\u0000');
  return name && okPass ? name : null;
}
const makeToken = (user, exp) => { const p = Buffer.from(`${user}|${exp}`).toString('base64url'); return `${p}.${mac(p)}`; };
function sessionUser(req) {
  const m = (req.headers.cookie || '').match(new RegExp('(?:^|;\\s*)' + COOKIE + '=([^;]+)'));
  if (!m) return null;
  const [p, sig] = m[1].split('.');
  if (!p || !sig || !safeEq(sig, mac(p))) return null;
  const [user, exp] = Buffer.from(p, 'base64url').toString().split('|');
  return USERS[user] !== undefined && Number(exp) > Date.now() ? user : null;
}
const fails = []; // recent failed logins (global: this is a single-user local app)
const tooManyFails = () => { const cut = Date.now() - 5 * 60 * 1000; while (fails.length && fails[0] < cut) fails.shift(); return fails.length >= 5; };

// ---- Class Hub routes (see public/classhub) ----
function readBody(req, limit, cb) {
  let b = '';
  req.on('data', (c) => { b += c; if (b.length > limit) req.destroy(); });
  req.on('end', () => { try { cb(null, JSON.parse(b || '{}')); } catch (e) { cb(e); } });
}
function classhubRoute(req, res, url) {
  const origin = req.headers.origin || '';
  const ownPage = allowedOrigin(origin) && origin && /application\/json/.test(req.headers['content-type'] || '');
  if (url.pathname === '/api/classhub/scan' && req.method === 'POST') {
    // Scan Active LMS Schedule: the server's own browser window reads the LMS schedule table.
    if (!ownPage) { res.writeHead(403); return res.end('forbidden'); }
    return lmsBrowser.scan(process.env).then(
      (r) => { res.writeHead(200, { 'content-type': MIME['.json'] }); res.end(JSON.stringify(r)); },
      (e) => { res.writeHead(502, { 'content-type': MIME['.json'] }); res.end(JSON.stringify({ error: e.message })); });
  }
  if (url.pathname === '/api/classhub/sheet' && req.method === 'POST') {
    if (!ownPage) { res.writeHead(403); return res.end('forbidden'); }
    return readBody(req, 200_000, (err, body) => {
      if (err || !body) { res.writeHead(400, { 'content-type': 'text/plain' }); return res.end('Bad request.'); }
      classhub.postSheetRaw(body, process.env).then(
        (text) => { res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }); res.end(text); },
        (e) => { res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' }); res.end(e.message); });
    });
  }
  res.writeHead(404); res.end('not found');
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${HOST}`);

  // Login / logout / who am I
  if (url.pathname === '/api/login' && req.method === 'POST') {
    if (!allowedOrigin(req.headers.origin) || !req.headers.origin || !/application\/json/.test(req.headers['content-type'] || '')) { res.writeHead(403); return res.end('forbidden'); }
    return readBody(req, 4_000, (err, b) => {
      const json = (code, obj, h = {}) => { res.writeHead(code, { 'content-type': MIME['.json'], ...h }); res.end(JSON.stringify(obj)); };
      if (err || !b) return json(400, { error: 'Bad request.' });
      if (tooManyFails()) return json(429, { error: 'Too many attempts. Wait a few minutes and try again.' });
      const user = checkLogin(b.username, b.password);
      if (!user) { fails.push(Date.now()); return json(401, { error: 'Incorrect username or password.' }); }
      const exp = Date.now() + (b.remember ? REMEMBER_MS : 12 * 3600 * 1000);
      const cookie = `${COOKIE}=${makeToken(user, exp)}; HttpOnly; SameSite=Strict; Path=/` + (b.remember ? `; Max-Age=${Math.floor(REMEMBER_MS / 1000)}` : '');
      json(200, { ok: true, user }, { 'set-cookie': cookie });
    });
  }
  if (url.pathname === '/api/logout' && req.method === 'POST') {
    res.writeHead(200, { 'content-type': MIME['.json'], 'set-cookie': `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0` });
    return res.end('{"ok":true}');
  }
  const me = sessionUser(req);
  if (url.pathname === '/api/me') { res.writeHead(me ? 200 : 401, { 'content-type': MIME['.json'] }); return res.end(JSON.stringify({ user: me })); }
  // Demo mode is fully client-side: only static files are public, never /api or the WebSocket.
  const DEMO_STATIC = ['/demo.html', '/app.js', '/lines.js', '/style.css'];
  const isLoginAsset = url.pathname === '/login.html' || url.pathname.startsWith('/login/') || DEMO_STATIC.includes(url.pathname) ||
    ((url.pathname.startsWith('/map/') || url.pathname.startsWith('/sprites/') || url.pathname.startsWith('/vendor/')) && req.method === 'GET');
  if (!me) {
    const agentCall = url.pathname === '/api/send' && req.headers['x-office-token'] && safeEq(req.headers['x-office-token'], AGENT_TOKEN);
    if (!isLoginAsset && !agentCall) {
      if (url.pathname.startsWith('/api/')) { res.writeHead(401, { 'content-type': MIME['.json'] }); return res.end('{"error":"login required"}'); }
      res.writeHead(302, { location: '/login.html' }); return res.end();
    }
  } else if (url.pathname === '/login.html') { res.writeHead(302, { location: '/' }); return res.end(); }
  if (url.pathname.startsWith('/api/classhub/')) return classhubRoute(req, res, url);

  if (url.pathname === '/api/presets') {
    const list = PRESETS.map((p) => ({ ...p, available: p.id === 'demo' || p.id === 'classhub' || onPath(p.cmd) }));
    res.writeHead(200, { 'content-type': MIME['.json'] });
    return res.end(JSON.stringify({ presets: list, defaultCwd: path.join(ROOT, 'workspace') }));
  }
  if (url.pathname === '/api/agents' && req.method === 'GET') {
    res.writeHead(200, { 'content-type': MIME['.json'] });
    return res.end(JSON.stringify([...agents.values()].map(publicAgent)));
  }
  if (url.pathname === '/api/send' && req.method === 'POST') {
    // Agents use this to message teammates:
    //   curl -s -X POST $OFFICE_URL/api/send -H 'content-type: application/json' \
    //        -d '{"from":"'$OFFICE_AGENT_NAME'","to":"Dwight","text":"please review X"}'
    if (!allowedOrigin(req.headers.origin) || !/application\/json/.test(req.headers['content-type'] || '')) {
      res.writeHead(403); return res.end('forbidden');
    }
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 20000) req.destroy(); });
    req.on('end', () => {
      try {
        const { from, to, text } = JSON.parse(body);
        const r = deliver(from, to, text);
        res.writeHead(r.ok ? 200 : 404, { 'content-type': MIME['.json'] });
        res.end(JSON.stringify(r));
      } catch {
        res.writeHead(400); res.end('bad request');
      }
    });
    return;
  }

  if (url.pathname === '/demo.html') {
    const bg = url.searchParams.get('bg') === '1';
    const inject = `<script>window.OFFICE_DEMO=true;</script><style>
#addBtn,#demoBtn,#removeBtn,#msgForm,#emptyAdd,#empty{display:none!important}
${bg ? '.topbar,.panel,#panel{display:none!important}html,body{pointer-events:none!important;overflow:hidden}' : ''}</style>`;
    return fs.readFile(path.join(PUBLIC, 'index.html'), 'utf8', (err, html) => {
      if (err) { res.writeHead(404); return res.end('not found'); }
      html = html.replace('</head>', inject + '</head>').replace('>Log out<', '>Exit demo<');
      res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-store' }); res.end(html);
    });
  }

  // Static files
  let file;
  if (url.pathname.startsWith('/vendor/')) {
    file = path.join(XTERM, url.pathname.slice('/vendor/'.length));
    if (!file.startsWith(XTERM)) { res.writeHead(403); return res.end(); }
  } else {
    const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
    file = path.join(PUBLIC, rel);
    if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  // Cross-site WebSocket hijacking guard: a PTY server must only talk to its own page.
  if (new URL(req.url, `http://${HOST}`).pathname !== '/ws' || !allowedOrigin(req.headers.origin) || !req.headers.origin || !sessionUser(req)) {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws));
});

wss.on('connection', (ws) => {
  clients.add(ws);
  send(ws, {
    t: 'snapshot',
    agents: [...agents.values()].map((a) => ({ ...publicAgent(a), buffer: a.buffer })),
  });

  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    const a = m.id ? agents.get(m.id) : null;
    switch (m.t) {
      case 'spawn': {
        const agent = spawnAgent(m);
        if (!agent) { send(ws, { t: 'error', message: `The office is full (${MAX_DESKS} desks). Remove an agent first.` }); break; }
        broadcast({ t: 'spawned', reqId: m.reqId || null, agent: { ...publicAgent(agent), buffer: agent.buffer } });
        break;
      }
      case 'input': if (a && a.term && a.status !== 'exited') a.term.write(String(m.data)); break;
      case 'resize':
        if (a && a.term && a.status !== 'exited') {
          try { a.term.resize(Math.max(20, m.cols | 0), Math.max(5, m.rows | 0)); } catch {}
        }
        break;
      case 'kill':
        if (a) {
          try { a.term && a.term.kill(); } catch {}
          agents.delete(a.id);
          broadcast({ t: 'removed', id: a.id });
        }
        break;
      case 'mail': {
        const r = deliver(m.from, m.to, m.text);
        if (!r.ok) send(ws, { t: 'error', message: r.error });
        break;
      }
    }
  });
  ws.on('close', () => clients.delete(ws));
});

process.on('SIGINT', () => { for (const a of agents.values()) try { a.term && a.term.kill(); } catch {} process.exit(0); });
process.on('SIGTERM', () => { for (const a of agents.values()) try { a.term && a.term.kill(); } catch {} process.exit(0); });

server.listen(PORT, HOST, () => console.log(`Office Agents running at http://${HOST}:${PORT}`));
