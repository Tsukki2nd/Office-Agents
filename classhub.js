// "Class Hub" task agent: does what the Talkstation Class Hub browser extension does, without a browser.
//   nas <folder> [M/D/YYYY]  count videos in each teacher subfolder of a NAS date folder (e.g. 11-12)
//   verify                   post that scan to the Google Sheet and show Verified / Not Synced / Excess CVI
//   tl <M/D/YYYY> | <team> | NAME=count, ...   stage class counts taken from the LMS schedule page
//   sync                     post the staged LMS counts to the sheet (tl_sync)
// The LMS page itself needs your logged-in browser, so scraping it stays in the extension.
// Sheet URL / token come from .env (CLASSHUB_SHEET_URL, CLASSHUB_TOKEN); NAS base from CLASSHUB_NAS_DIR.
const fs = require('fs');
const path = require('path');

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const TEMP_PREFIXES = ['.', '~'];
const VIDEO_EXTS = new Set(['.mp4', '.mkv', '.avi', '.mov', '.wmv', '.flv', '.webm', '.m4v', '.mpg', '.mpeg']);
const FOLDER_RE = /^([\p{L}\p{M}\s'.\-]+?)\s*(\d+)?(?:\s*\((\d+)\))?\s*(COMPLETE|INCOMPLETE)?$/iu;
const TIMEOUT_MS = 30000;

const fmtDate = (m, d, y) => `${m}/${d}/${y}`;
function parseDate(str) {
  const x = String(str).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!x) return null;
  const m = +x[1], d = +x[2], y = +x[3];
  const p = new Date(y, m - 1, d);
  return p.getFullYear() === y && p.getMonth() === m - 1 && p.getDate() === d ? { m, d, y } : null;
}
function guessYear(m, d, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return new Date(now.getFullYear(), m - 1, d) > today ? now.getFullYear() - 1 : now.getFullYear();
}
function classify(counted, scanned) {
  if (!Number.isFinite(counted) || !Number.isFinite(scanned)) return null;
  if (counted === scanned) return 'Verified';
  return counted < scanned ? 'Not Synced' : 'Excess CVI';
}

function parseTeacherFolder(name) {
  const m = name.match(FOLDER_RE);
  let teacher, n2 = '', complete = false;
  if (m) {
    teacher = m[1].trim().toUpperCase();
    n2 = m[3] ? m[3] : (m[2] || '');
    complete = /^COMPLETE$/i.test(m[4] || '');
  } else teacher = name.replace(/\d.*$/, '').trim().toUpperCase();
  return { teacher, n2, complete };
}

function scanNas(dir) {
  const counts = {}, list = [];
  const subs = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory());
  for (const e of subs) {
    let vids = 0;
    for (const c of fs.readdirSync(path.join(dir, e.name), { withFileTypes: true })) {
      if (!c.isFile() || TEMP_PREFIXES.some((p) => c.name.startsWith(p))) continue;
      if (VIDEO_EXTS.has(path.extname(c.name).toLowerCase())) vids++;
    }
    const { teacher, n2, complete } = parseTeacherFolder(e.name);
    if (!teacher) continue;
    counts[teacher] = { actual: vids, complete, folderExpected: n2 };
    const exp = parseInt(n2, 10);
    list.push({ teacher, actual: vids, expected: isNaN(exp) ? null : exp, folder: e.name });
  }
  list.sort((a, b) => a.teacher.localeCompare(b.teacher));
  return { counts, list };
}

// Returns the sheet's raw reply text. Throws Error with a readable message on failure.
async function postSheetRaw(payload, env = process.env) {
  const url = env.CLASSHUB_SHEET_URL;
  if (!url || !/^https?:\/\//.test(url)) throw new Error('CLASSHUB_SHEET_URL is not set in .env');
  const body = { ...payload, requestId: require('crypto').randomUUID() };
  if (env.CLASSHUB_TOKEN) body.token = env.CLASSHUB_TOKEN;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { method: 'POST', body: JSON.stringify(body), signal: ctrl.signal });
    if (!res.ok) throw new Error(`Server responded with HTTP ${res.status}`);
    return await res.text();
  } catch (e) {
    if (e.name === 'AbortError') throw new Error(`Timed out after ${TIMEOUT_MS / 1000}s. The sheet may or may not have been updated; check before retrying.`);
    throw e;
  } finally { clearTimeout(t); }
}

async function postSheet(payload, env = process.env) {
  const text = await postSheetRaw(payload, env);
  try { return JSON.parse(text); } catch { throw new Error(`Unexpected server response: ${text.slice(0, 160)}`); }
}

const HELP = [
  'Class Hub commands:',
  '  nas <folder> [M/D/YYYY]   count videos per teacher folder (folder may be a name like 11-12 under CLASSHUB_NAS_DIR)',
  '  verify                    send the last NAS scan to the Google Sheet',
  '  tl <M/D/YYYY> | <team> | NAME=count, NAME=count   stage class counts from the LMS page',
  '  sync                      send the staged LMS counts to the sheet',
  '  status | help',
];

/** Handle one command. `out(text)` prints a line to the agent's drawer. Returns when finished. */
async function handle(state, text, out, env = process.env) {
  const [cmd, ...restArr] = text.trim().split(/\s+/);
  const rest = text.trim().slice(cmd.length).trim();
  switch ((cmd || '').toLowerCase()) {
    case '': case 'help': case '?': HELP.forEach(out); return;
    case 'status':
      out(`NAS scan: ${state.nas ? `${state.nas.folderName} (${state.nas.list.length} teachers) date ${state.nas.date}` : 'none'}`);
      out(`LMS counts staged: ${state.tl ? `${state.tl.team} ${state.tl.date} (${Object.keys(state.tl.teachers).length} teachers)` : 'none'}`);
      out(`Sheet URL: ${env.CLASSHUB_SHEET_URL ? 'configured' : 'NOT set (.env CLASSHUB_SHEET_URL)'}`);
      return;
    case 'nas': {
      // optional trailing date, rest is the folder path (may contain spaces)
      const dm = rest.match(/\s(\d{1,2}\/\d{1,2}\/\d{4})$/);
      const folderArg = (dm ? rest.slice(0, dm.index) : rest).replace(/^["']|["']$/g, '').trim();
      const base = env.CLASSHUB_NAS_DIR || '';
      if (!folderArg) { out('Usage: nas <folder> [M/D/YYYY]'); return; }
      const dir = path.isAbsolute(folderArg) || !base ? path.resolve(folderArg) : path.join(base, folderArg);
      if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) { out(`Folder not found: ${dir}`); return; }
      const folderName = path.basename(dir);
      const fm = folderName.match(/^(\d{1,2})-(\d{1,2})$/);
      let date;
      if (dm) { if (!parseDate(dm[1])) { out('Invalid date. Use M/D/YYYY.'); return; } date = fmtDate(...Object.values(parseDate(dm[1]))); }
      else if (fm) date = fmtDate(+fm[1], +fm[2], guessYear(+fm[1], +fm[2]));
      else { const n = new Date(); date = fmtDate(n.getMonth() + 1, n.getDate(), n.getFullYear()); }
      const { counts, list } = scanNas(dir);
      if (!list.length) { out(`No teacher subfolders found inside "${folderName}".`); return; }
      state.nas = { folderName, date, counts, list };
      const total = list.reduce((s, x) => s + x.actual, 0);
      out(`Scanned ${list.length} teacher folders in "${folderName}" for ${date}: ${total} videos`);
      for (const x of list) {
        const flag = x.expected !== null && x.expected !== x.actual ? `  <- folder label says ${x.expected}` : '';
        out(`  ${x.teacher.padEnd(20)} ${String(x.actual).padStart(3)} vids${flag}`);
      }
      out(`Check the date (${date}), then type: verify`);
      return;
    }
    case 'verify': {
      if (!state.nas) { out('Nothing scanned yet. Run: nas <folder>'); return; }
      const p = parseDate(state.nas.date);
      const r = await postSheet({ date: state.nas.date, shortDate: fmtDate(p.m, p.d, String(p.y).slice(-2)), monthName: MONTHS[p.m - 1], counts: state.nas.counts }, env);
      if (r.error) { out(`Sheet error: ${r.error}`); return; }
      if (!Array.isArray(r.results)) { out(`Unexpected reply: ${JSON.stringify(r).slice(0, 200)}`); return; }
      const tally = { Verified: 0, 'Not Synced': 0, 'Excess CVI': 0, Other: 0 };
      for (const x of r.results) {
        const counted = Number(x.counted), scanned = x.scanned === '' || x.scanned == null ? NaN : Number(x.scanned);
        const status = x.status || classify(counted, scanned) || 'No scanned count';
        tally[status in tally ? status : 'Other']++;
        out(`  ${String(x.teacher).padEnd(20)} ${Number.isFinite(counted) ? counted : '?'} vids / ${Number.isFinite(scanned) ? scanned : '?'} classes  ${status}`);
      }
      if ((r.notFound || []).length) out(`Not found on sheet: ${r.notFound.join(', ')}`);
      out(`Sheet updated: ${tally.Verified} Verified, ${tally['Not Synced']} Not Synced, ${tally['Excess CVI']} Excess CVI${tally.Other ? `, ${tally.Other} other` : ''}.`);
      return;
    }
    case 'tl': {
      const m = rest.match(/^(\d{1,2}\/\d{1,2}\/\d{4})\s*\|?\s*(.*)$/);
      if (!m || !parseDate(m[1])) { out('Usage: tl <M/D/YYYY> | <team> | NAME=count, NAME=count'); return; }
      const parts = m[2].split('|').map((x) => x.trim());
      const pairsText = parts[parts.length - 1];
      const team = parts.length > 1 ? parts[0] || 'Unknown Team' : 'Unknown Team';
      const teachers = {};
      for (const x of pairsText.matchAll(/([^=,]+?)\s*=\s*(\d+)/g)) teachers[x[1].trim()] = parseInt(x[2], 10);
      if (!Object.keys(teachers).length) { out('No NAME=count pairs found.'); return; }
      const p = parseDate(m[1]);
      state.tl = { date: fmtDate(p.m, p.d, p.y), shortDate: fmtDate(p.m, p.d, String(p.y).slice(-2)), monthName: MONTHS[p.m - 1], team, teachers };
      const total = Object.values(teachers).reduce((s, n) => s + n, 0);
      out(`Staged ${Object.keys(teachers).length} teachers for ${team} on ${state.tl.date}: ${total} classes. Type: sync`);
      return;
    }
    case 'sync': {
      if (!state.tl) { out('Nothing staged. Run: tl <M/D/YYYY> <team> NAME=count ...'); return; }
      const r = await postSheet({ action: 'tl_sync', ...state.tl }, env);
      if (r.error) { out(`Sheet error: ${r.error}`); return; }
      if (!Array.isArray(r.written)) { out(`Server reported ${r.updated} teachers but gave no write details. Check the sheet.`); return; }
      const failed = r.written.filter((w) => !w.ok);
      const where = `[${r.tab}] in "${r.spreadsheet}" (date at ${r.dateCell})`;
      if (!r.written.length) out(`Date found at ${r.dateCell}, but no teacher names matched, nothing written.`);
      else if (failed.length) out(`Write NOT confirmed for ${failed.map((w) => `${w.teacher} (${w.cell})`).join(', ')} on ${where}.`);
      else out(`Wrote and confirmed ${r.written.length} teachers on ${where}.${(r.mismatches || []).length ? ` Not found on sheet: ${r.mismatches.join(', ')}` : ''}`);
      return;
    }
    default: out(`Unknown command "${cmd}". Type help.`);
  }
}

module.exports = { handle, postSheetRaw, scanNas, parseTeacherFolder, classify, parseDate, guessYear, HELP };
