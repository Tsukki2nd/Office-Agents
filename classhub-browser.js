// Class Hub LMS scan without any extension: the office server drives its own Chrome/Edge window (own profile, so
// you log in to the LMS once and it stays logged in). The scan reads the schedule table with the same code as the
// Class Hub extension (lms-scrape.js).
const fs = require('fs');
const path = require('path');

const SCRAPE_SRC = fs.readFileSync(path.join(__dirname, 'lms-scrape.js'), 'utf8').trim().replace(/;$/, '');
const PROFILE = path.join(__dirname, '.classhub-profile'); // holds the LMS login: never share or commit it

let ctxPromise = null;
let queue = Promise.resolve();

async function launch(env) {
  let pw;
  try { pw = require('playwright-core'); } catch { throw new Error('playwright-core is not installed. Run "npm install" in the office-agents folder and restart.'); }
  const headless = env.CLASSHUB_HEADLESS === '1'; // tests only
  const base = { headless, viewport: headless ? { width: 1280, height: 800 } : null, args: ['--no-first-run'] };
  const attempts = env.CLASSHUB_BROWSER_PATH
    ? [{ executablePath: env.CLASSHUB_BROWSER_PATH }]
    : (env.CLASSHUB_BROWSER ? [env.CLASSHUB_BROWSER] : (process.platform === 'win32' ? ['msedge', 'chrome'] : ['chrome', 'msedge'])).map((channel) => ({ channel }));
  let lastErr;
  for (const a of attempts) {
    try {
      const ctx = await pw.chromium.launchPersistentContext(PROFILE, { ...base, ...a });
      ctx.on('close', () => { ctxPromise = null; });
      return ctx;
    } catch (e) { lastErr = e; }
  }
  throw new Error(`Could not start Edge or Chrome for the LMS scan (${String(lastErr && lastErr.message).split('\n')[0]}). Install one, or set CLASSHUB_BROWSER=chrome|msedge in .env.`);
}

const hasTable = (pg) => pg.evaluate(() => !!document.querySelector('table.mws-table thead th.center')).catch(() => false);
const scrapePage = (pg) => pg.evaluate(`(() => { return ${SCRAPE_SRC}; })()`);

async function doScan(env) {
  if (!ctxPromise) ctxPromise = launch(env).catch((e) => { ctxPromise = null; throw e; });
  const ctx = await ctxPromise;
  const pages = ctx.pages();
  for (const pg of pages) if (await hasTable(pg)) return { state: 'ok', data: await scrapePage(pg) };

  // No schedule page open yet: open (or reuse) an LMS tab and bring the window forward.
  let tab = pages.find((p) => p.url() && p.url() !== 'about:blank');
  let opened = false;
  if (!tab) {
    tab = pages[0] || (await ctx.newPage());
    if (env.CLASSHUB_LMS_URL) await tab.goto(env.CLASSHUB_LMS_URL, { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => {});
    opened = true;
    if (await hasTable(tab)) return { state: 'ok', data: await scrapePage(tab) };
  }
  await tab.bringToFront().catch(() => {});
  const where = env.CLASSHUB_LMS_URL || opened ? 'The Class Hub browser window is open.' : 'The Class Hub browser window is already open.';
  return {
    state: 'open',
    message: `${where} Log in to the LMS if asked, open the team schedule and pick the team and date, then click Scan Active LMS Schedule again.` +
      (env.CLASSHUB_LMS_URL ? '' : ' (Tip: set CLASSHUB_LMS_URL in .env so it opens the LMS for you.)')
  };
}

function scan(env = process.env) {
  const run = queue.then(() => doScan(env).catch(async (e) => {
    // The window may have been closed while we were using it: start fresh next time.
    if (/closed|Target page|has been closed/i.test(String(e && e.message))) { ctxPromise = null; }
    throw e;
  }));
  queue = run.catch(() => {});
  return run;
}

async function close() { if (ctxPromise) { try { await (await ctxPromise).close(); } catch {} ctxPromise = null; } }

module.exports = { scan, close };
