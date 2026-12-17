// Sheet calls go through the Office Agents server (/api/classhub/sheet), which holds the URL and token.
const REQUEST_TIMEOUT_MS = 30000;

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];
const TEMP_NAME_PREFIXES = [".", "~"]; // hidden / macOS "._" / Office temp files
const VIDEO_EXTS = new Set([".mp4", ".mkv", ".avi", ".mov", ".wmv", ".flv", ".webm", ".m4v", ".mpg", ".mpeg"]);

// Icons
const ICONS = {
  scan: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>`,
  folder: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>`,
  upload: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line></svg>`,
  check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>`,
  alert: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>`,
  spinner: `<svg class="spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-6.219-8.56"></path></svg>`,
  search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>`
};

// State
let scrapedData = null;
let nasScanState = null;
let lastActiveTabId = "tl-panel";
const urlParams = new URLSearchParams(window.location.search);
const isDetachedWindow = urlParams.get("detached") === "1";

// UI Elements
const statusBanner = document.getElementById("statusBanner");
const versionBtn = document.getElementById("versionBtn");
const detachBtn = document.getElementById("detachBtn");
const scanBtn = document.getElementById("scanBtn");
const syncBtn = document.getElementById("syncBtn");
const pickFolderBtn = document.getElementById("pickFolderBtn");
const verifySubmitBtn = document.getElementById("verifySubmitBtn");

// Progress Bar Elements
const nasProgressCard = document.getElementById("nasProgressCard");
const nasProgressTitle = document.getElementById("nasProgressTitle");
const nasProgressCount = document.getElementById("nasProgressCount");
const nasProgressFill = document.getElementById("nasProgressFill");
const nasProgressSub = document.getElementById("nasProgressSub");

if (isDetachedWindow && detachBtn) {
  detachBtn.style.display = "none";
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[ch]));
}

// Messages are plain text; never inject them as HTML.
function showStatus(type, message) {
  const icon = type === "success" ? ICONS.check : ICONS.alert;
  statusBanner.className = `status-banner ${type}`;
  statusBanner.innerHTML = icon;
  const div = document.createElement("div");
  div.textContent = message;
  statusBanner.appendChild(div);
}

// Dates are always M/D/YYYY with no zero padding (matches the Google Sheet).
function formatDate(m, d, y) {
  return `${m}/${d}/${y}`;
}

// Parse "M/D/YYYY" (padding optional). Returns {m, d, y} or null if invalid.
function parseDateString(str) {
  const match = String(str).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return null;
  const m = parseInt(match[1], 10), d = parseInt(match[2], 10), y = parseInt(match[3], 10);
  const probe = new Date(y, m - 1, d);
  if (probe.getFullYear() !== y || probe.getMonth() !== m - 1 || probe.getDate() !== d) return null;
  return { m, d, y };
}

// Folder "11-12" has no year: use this year, or last year if that date would be in the future
// (e.g. a "12-31" folder scanned on Jan 1).
function guessYear(m, d) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return new Date(now.getFullYear(), m - 1, d) > today ? now.getFullYear() - 1 : now.getFullYear();
}

// POST to the Apps Script with timeout, HTTP check, and token. Returns the response text.
async function postToSheet(payload) {
  const body = { ...payload, requestId: crypto.randomUUID() };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch("/api/classhub/sheet", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    const text = await res.text();
    if (!res.ok) throw new Error(text || `Server responded with HTTP ${res.status}`);
    return text;
  } catch (err) {
    if (err.name === "AbortError") {
      throw new Error(`Timed out after ${REQUEST_TIMEOUT_MS / 1000}s. The sheet may or may not have been updated; check before retrying.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function clearStatus() {
  statusBanner.className = "status-banner";
  statusBanner.innerHTML = "";
}

function setButtonContent(btn, iconSvg, text, disabled = false) {
  btn.disabled = disabled;
  btn.innerHTML = `${iconSvg}<span>${text}</span>`;
}

function getInitials(name) {
  return name.trim().slice(0, 2).toUpperCase();
}

function updateNasProgress(show, title = "", sub = "", current = 0, total = 0) {
  if (!show) {
    nasProgressCard.classList.remove("active");
    return;
  }
  nasProgressCard.classList.add("active");
  nasProgressTitle.innerText = title;
  nasProgressSub.innerText = sub;

  if (total > 0) {
    nasProgressFill.classList.remove("indeterminate");
    const pct = Math.min(100, Math.round((current / total) * 100));
    nasProgressFill.style.width = `${pct}%`;
    nasProgressCount.innerText = `${current} / ${total}`;
  } else {
    nasProgressFill.classList.add("indeterminate");
    nasProgressFill.style.width = "45%";
    nasProgressCount.innerText = "";
  }
}


// Verification rule (counted = videos on NAS, scanned = classes scanned on the sheet):
//   equal -> Verified | fewer videos -> Not Synced | more videos -> Excess CVI
const VERIFY_STATUS = {
  VERIFIED: "Verified",
  NOT_SYNCED: "Not Synced",
  EXCESS: "Excess CVI"
};

function classifyVerification(counted, scanned) {
  if (!Number.isFinite(counted) || !Number.isFinite(scanned)) return null;
  if (counted === scanned) return VERIFY_STATUS.VERIFIED;
  return counted < scanned ? VERIFY_STATUS.NOT_SYNCED : VERIFY_STATUS.EXCESS;
}

function statusClass(status) {
  if (status === VERIFY_STATUS.VERIFIED) return "verified";
  if (status === VERIFY_STATUS.NOT_SYNCED) return "not-synced";
  if (status === VERIFY_STATUS.EXCESS) return "excess";
  return "unknown";
}

// Renders per-teacher results returned by the Apps Script:
//   { results: [{ teacher, counted, scanned, status? }], notFound?: [..], error? }
function renderVerifyResults(results, notFound = []) {
  const rows = results.map(r => {
    const counted = Number(r.counted);
    const scanned = r.scanned === "" || r.scanned == null ? NaN : Number(r.scanned);
    const status = r.status || classifyVerification(counted, scanned) || "No scanned count";
    return { teacher: String(r.teacher), counted, scanned, status };
  });
  const tally = { Verified: 0, "Not Synced": 0, "Excess CVI": 0, Other: 0 };
  rows.forEach(r => { tally[r.status in tally ? r.status : "Other"]++; });

  const rowsHtml = rows.map(r => `
    <div class="row-item">
      <div class="teacher-info">
        <div class="avatar">${escapeHtml(getInitials(r.teacher))}</div>
        <div class="teacher-text"><span class="teacher-name">${escapeHtml(r.teacher)}</span></div>
      </div>
      <div class="nas-controls">
        <span class="verify-nums">${Number.isFinite(r.counted) ? r.counted : "?"} vids / ${Number.isFinite(r.scanned) ? r.scanned : "?"} classes</span>
        <span class="status-chip ${statusClass(r.status)}">${escapeHtml(r.status)}</span>
      </div>
    </div>`).join("");

  const missing = notFound.length
    ? `<div class="verify-nums" style="margin-top:6px;white-space:normal">Not found on sheet: ${escapeHtml(notFound.join(", "))}</div>` : "";

  const old = document.getElementById("verifyResultsCard");
  if (old) old.remove();
  const card = document.createElement("div");
  card.id = "verifyResultsCard";
  card.className = "verify-card";
  card.innerHTML = `
    <div class="section-title">Verification Results</div>
    <div class="verify-chips">
      <span class="status-chip verified">${tally["Verified"]} Verified</span>
      <span class="status-chip not-synced">${tally["Not Synced"]} Not Synced</span>
      <span class="status-chip excess">${tally["Excess CVI"]} Excess CVI</span>
      ${tally.Other ? `<span class="status-chip unknown">${tally.Other} Not yet done</span>` : ""}
    </div>
    <div class="list-card">${rowsHtml}</div>${missing}`;
  document.getElementById("it-results").appendChild(card);
  return tally;
}

// Initialize Default Button Labels
setButtonContent(scanBtn, ICONS.scan, "Scan Active LMS Schedule");
setButtonContent(syncBtn, ICONS.upload, "Submit Counts to Sheet");
setButtonContent(pickFolderBtn, ICONS.folder, "Select NAS Date Folder");
setButtonContent(verifySubmitBtn, ICONS.check, "Verify & Update Sheet");

// Navigation: Switch between TL Schedule, IT NAS Verify, and About Panel
function activateTab(targetId) {
  document.querySelectorAll(".tab, .panel").forEach(el => el.classList.remove("active"));
  versionBtn.classList.remove("active");

  const matchingTab = document.querySelector(`.tab[data-target="${targetId}"]`);
  if (matchingTab) {
    matchingTab.classList.add("active");
    lastActiveTabId = targetId;
  }

  document.getElementById(targetId).classList.add("active");
  clearStatus();
}

document.querySelectorAll(".tab").forEach(tab => {
  tab.addEventListener("click", () => activateTab(tab.dataset.target));
});

// If opened as a detached window for IT NAS Verify, jump straight to IT tab
if (urlParams.get("tab") === "it-panel") {
  activateTab("it-panel");
}

// Pop-out button to keep extension open in a standalone window
// Pop-out is not needed: the Office Agents drawer is already a stable window.

// Clickable Version Badge (v2.6) -> Toggles About Panel
versionBtn.addEventListener("click", () => {
  const aboutPanel = document.getElementById("about-panel");
  if (aboutPanel.classList.contains("active")) {
    activateTab(lastActiveTabId);
  } else {
    document.querySelectorAll(".tab, .panel").forEach(el => el.classList.remove("active"));
    aboutPanel.classList.add("active");
    versionBtn.classList.add("active");
    clearStatus();
  }
});

document.getElementById("backFromAboutBtn").addEventListener("click", () => {
  activateTab(lastActiveTabId);
});

// =========================================================================
// TAB 1: TEAM LEADER LMS SCAN & SYNC
// =========================================================================
// Scan Active LMS Schedule: the office server's own browser window reads the LMS schedule page.
function setScanIdle() {
  setButtonContent(scanBtn, ICONS.scan, "Scan Active LMS Schedule", false);
}
scanBtn.addEventListener("click", async () => {
  clearStatus();
  setButtonContent(scanBtn, ICONS.spinner, "Scanning LMS Schedule...", true);
  try {
    const res = await fetch("/api/classhub/scan", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || j.error) showStatus("error", j.error || `Office server answered HTTP ${res.status}`);
    else if (j.state === "ok") handleLms(j.data);
    else showStatus("warning", j.message);
  } catch (err) {
    showStatus("error", `Scan error: ${err.message}`);
  } finally {
    setScanIdle();
  }
});

function updateTlTotal() {
  const inputs = document.querySelectorAll(".tl-count-input");
  const total = Array.from(inputs).reduce((sum, el) => sum + (parseInt(el.value, 10) || 0), 0);
  const totalEl = document.getElementById("tl-total-num");
  if (totalEl) totalEl.innerText = total;
}

function renderTlResults(data) {
  const container = document.getElementById("tl-results");
  const entries = Object.entries(data.teachers);
  const initialTotal = entries.reduce((sum, [, count]) => sum + count, 0);

  const rowsHtml = entries.map(([name, count]) => `
    <div class="row-item" data-search="${escapeHtml(name.toLowerCase())}">
      <div class="teacher-info">
        <div class="avatar">${escapeHtml(getInitials(name))}</div>
        <div class="teacher-text">
          <span class="teacher-name">${escapeHtml(name)}</span>
        </div>
      </div>
      <div class="stepper">
        <button type="button" class="step-btn" data-dir="-1">&minus;</button>
        <input type="number" min="0" class="step-input tl-count-input" data-name="${escapeHtml(name)}" value="${Number(count) || 0}">
        <button type="button" class="step-btn" data-dir="1">&#43;</button>
      </div>
    </div>
  `).join("");

  container.innerHTML = `
    <div class="summary-grid">
      <div class="summary-meta">
        <div class="summary-title">
          <span>${escapeHtml(data.team)}</span>
        </div>
        <div class="summary-sub">
          <span class="pill-tag">${escapeHtml(data.date)}</span>
          <span>${escapeHtml(data.monthName)} &bull; ${entries.length} Teachers</span>
        </div>
      </div>
      <div class="stat-box">
        <span class="stat-num" id="tl-total-num">${initialTotal}</span>
        <span class="stat-label">Classes</span>
      </div>
    </div>

    <div class="search-box">
      ${ICONS.search}
      <input type="text" id="tlSearchInput" class="search-input" placeholder="Filter teacher name..." />
    </div>

    <div class="list-card" id="tlListCard">${rowsHtml}</div>
  `;

  container.querySelectorAll(".step-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const input = btn.parentElement.querySelector(".tl-count-input");
      const delta = parseInt(btn.dataset.dir, 10);
      input.value = Math.max(0, (parseInt(input.value, 10) || 0) + delta);
      updateTlTotal();
    });
  });

  container.querySelectorAll(".tl-count-input").forEach(input => {
    input.addEventListener("input", updateTlTotal);
  });

  document.getElementById("tlSearchInput").addEventListener("input", (e) => {
    const q = e.target.value.trim().toLowerCase();
    container.querySelectorAll("#tlListCard .row-item").forEach(row => {
      row.style.display = row.dataset.search.includes(q) ? "flex" : "none";
    });
  });

  syncBtn.style.display = "flex";
}

syncBtn.addEventListener("click", async () => {
  setButtonContent(syncBtn, ICONS.spinner, "Syncing to Google Sheet...", true);
  clearStatus();

  const finalTeachers = {};
  document.querySelectorAll(".tl-count-input").forEach(input => {
    const val = parseInt(input.value, 10);
    finalTeachers[input.dataset.name] = isNaN(val) ? 0 : Math.max(0, val);
  });

  const payload = {
    action: "tl_sync",
    date: scrapedData.date,
    shortDate: scrapedData.shortDate,
    monthName: scrapedData.monthName,
    team: scrapedData.team,
    teachers: finalTeachers
  };

  try {
    const text = await postToSheet(payload);
    let result;
    try {
      result = JSON.parse(text);
    } catch (_) {
      showStatus("error", `Unexpected server response: ${text.slice(0, 160)}`);
      return;
    }

    if (result.error) {
      showStatus("error", result.error);
    } else if (!Array.isArray(result.written)) {
      showStatus(
        "warning",
        `Server reported ${result.updated} teachers on [${result.tab}] but gave no write details. Redeploy the latest TL_sync.gs as a new version, then check the sheet.`
      );
    } else {
      const failed = result.written.filter(w => !w.ok);
      const where = `[${result.tab}] in "${result.spreadsheet}" (date found at ${result.dateCell})`;
      if (result.written.length === 0) {
        showStatus("warning", `Date found at ${result.dateCell} on ${where}, but no teacher names matched, so nothing was written.`);
      } else if (failed.length > 0) {
        showStatus("error", `Write NOT confirmed for ${failed.map(w => `${w.teacher} (${w.cell})`).join(", ")} on ${where}.`);
      } else if (result.mismatches?.length > 0) {
        showStatus("warning", `Wrote and confirmed ${result.written.length} teachers on ${where}. Not found on sheet: ${result.mismatches.join(", ")}`);
      } else {
        showStatus("success", `Wrote and confirmed ${result.written.length} teachers on ${where}.`);
      }
    }
  } catch (err) {
    showStatus("error", `Connection failed: ${err.message}`);
  } finally {
    setButtonContent(syncBtn, ICONS.upload, "Submit Counts to Sheet", false);
  }
});

// =========================================================================
// TAB 2: IT NAS VIDEO VERIFICATION (With Live Progress Indicator)
// =========================================================================
pickFolderBtn.addEventListener("click", async () => {
  // If running inside the fragile toolbar popup, pop it out into a persistent window
  // so Windows File Explorer doesn't auto-close the extension when selecting a folder.
  await runNasFolderScan();
});

async function runNasFolderScan() {
  clearStatus();
  const dateOverrideBox = document.getElementById("dateOverrideBox");
  dateOverrideBox.style.display = "none";

  setButtonContent(pickFolderBtn, ICONS.spinner, "Opening Folder Picker...", true);
  updateNasProgress(true, "Waiting for folder selection...", "Choose a date folder (e.g., 11-12) in the dialog...");

  try {
    const dirHandle = await window.showDirectoryPicker({ mode: "read" });
    const folderName = dirHandle.name.trim();

    setButtonContent(pickFolderBtn, ICONS.spinner, `Scanning "${folderName}"...`, true);
    updateNasProgress(true, `Reading "${folderName}"...`, "Discovering teacher subfolders...");

    // Pre-fill the (always editable) date from the folder name, e.g. "11-12" -> 11/12/<year>
    const dateMatch = folderName.match(/^(\d{1,2})-(\d{1,2})$/);
    let prefill;
    if (dateMatch) {
      const m = parseInt(dateMatch[1], 10);
      const d = parseInt(dateMatch[2], 10);
      prefill = formatDate(m, d, guessYear(m, d));
    } else {
      const now = new Date();
      prefill = formatDate(now.getMonth() + 1, now.getDate(), now.getFullYear());
    }
    dateOverrideBox.style.display = "block";
    document.getElementById("manualDateInput").value = prefill;
    dateOverrideBox.querySelector("strong").textContent = dateMatch
      ? "Target Date (check the year)"
      : "Custom Folder Name Detected";

    // First pass: collect all teacher directory handles so we can show an exact X / Y progress bar
    const subDirs = [];
    for await (const entry of dirHandle.values()) {
      if (entry.kind === "directory") {
        subDirs.push(entry);
      }
    }

    if (subDirs.length === 0) {
      updateNasProgress(false);
      setButtonContent(pickFolderBtn, ICONS.folder, "Select NAS Date Folder", false);
      showStatus("warning", `No teacher subfolders found inside "${folderName}".`);
      return;
    }

    const countsPayload = {};
    const displayList = [];

    // Second pass: scan each teacher folder and update the live progress bar
    for (let i = 0; i < subDirs.length; i++) {
      const entry = subDirs[i];
      const fName = entry.name;

      updateNasProgress(
        true,
        `Scanning Teacher Folders...`,
        `Reading folder: ${fName}`,
        i + 1,
        subDirs.length
      );

      let vCount = 0;
      for await (const child of entry.values()) {
        if (child.kind === "file") {
          if (TEMP_NAME_PREFIXES.some(p => child.name.startsWith(p))) continue;
          const dotIdx = child.name.lastIndexOf(".");
          const ext = dotIdx !== -1 ? child.name.slice(dotIdx).toLowerCase() : "";
          if (VIDEO_EXTS.has(ext)) {
            vCount++;
          }
        }
      }

      const folderRegex = /^([\p{L}\p{M}\s'.\-]+?)\s*(\d+)?(?:\s*\((\d+)\))?\s*(COMPLETE|INCOMPLETE)?$/iu;
      const match = fName.match(folderRegex);

      let teacher = "";
      let n2 = "";
      let isComplete = false; // teacher marked the folder "COMPLETE" (note only; does not change the status)

      if (match) {
        teacher = match[1].trim().toUpperCase();
        n2 = match[3] ? match[3] : (match[2] || "");
        isComplete = /^COMPLETE$/i.test(match[4] || "");
      } else {
        teacher = fName.replace(/\d.*$/, "").trim().toUpperCase();
      }

      if (!teacher) continue;

      countsPayload[teacher] = {
        actual: vCount,
        complete: isComplete,
        folderExpected: n2
      };

      const expectedNum = parseInt(n2, 10);
      const hasFolderDiscrepancy = !isNaN(expectedNum) && expectedNum !== vCount;

      displayList.push({
        teacher,
        actual: vCount,
        expectedNum: isNaN(expectedNum) ? null : expectedNum,
        hasFolderDiscrepancy,
        fullFolderName: fName
      });
    }

    displayList.sort((a, b) => a.teacher.localeCompare(b.teacher));

    nasScanState = {
      folderName,
      counts: countsPayload,
      displayList
    };

    renderItResults(nasScanState);
    showStatus("success", `Scanned ${displayList.length} teacher folders in "${folderName}".`);
  } catch (err) {
    if (err.name !== "AbortError") {
      showStatus("error", `Failed to scan folder: ${err.message}`);
    }
  } finally {
    updateNasProgress(false);
    setButtonContent(pickFolderBtn, ICONS.folder, "Select NAS Date Folder", false);
  }
}

// Auto-trigger folder picker if window just popped out from the toolbar
if (urlParams.get("autorun") === "1") {
  setTimeout(() => {
    runNasFolderScan();
  }, 150);
}

function renderItResults(state) {
  const container = document.getElementById("it-results");
  const totalVids = state.displayList.reduce((sum, item) => sum + item.actual, 0);

  const rowsHtml = state.displayList.map(item => `
    <div class="row-item" data-search="${escapeHtml(item.teacher.toLowerCase())} ${escapeHtml(item.fullFolderName.toLowerCase())}">
      <div class="teacher-info">
        <div class="avatar">${escapeHtml(getInitials(item.teacher))}</div>
        <div class="teacher-text">
          <span class="teacher-name">${escapeHtml(item.teacher)}</span>
          <span class="folder-sub" title="${escapeHtml(item.fullFolderName)}">${escapeHtml(item.fullFolderName)}</span>
        </div>
      </div>
      <div class="nas-controls">
        <span class="vid-count-badge ${item.hasFolderDiscrepancy ? "mismatch" : ""}" title="${item.expectedNum !== null ? `Folder label expects ${item.expectedNum}` : "Actual video files"}">
          ${item.actual} vids
        </span>
      </div>
    </div>
  `).join("");

  container.innerHTML = `
    <div class="summary-grid">
      <div class="summary-meta">
        <div class="summary-title">
          <span>Folder: ${escapeHtml(state.folderName)}</span>
        </div>
        <div class="summary-sub">
          <span>${state.displayList.length} Folders</span>
        </div>
      </div>
      <div class="stat-box">
        <span class="stat-num">${totalVids}</span>
        <span class="stat-label">Videos</span>
      </div>
    </div>

    <div class="search-box">
      ${ICONS.search}
      <input type="text" id="itSearchInput" class="search-input" placeholder="Filter teacher or folder..." />
    </div>

    <div class="list-card" id="itListCard">${rowsHtml}</div>
  `;

  document.getElementById("itSearchInput").addEventListener("input", (e) => {
    const q = e.target.value.trim().toLowerCase();
    container.querySelectorAll("#itListCard .row-item").forEach(row => {
      row.style.display = row.dataset.search.includes(q) ? "flex" : "none";
    });
  });

  verifySubmitBtn.style.display = "flex";
}

verifySubmitBtn.addEventListener("click", async () => {
  setButtonContent(verifySubmitBtn, ICONS.spinner, "Verifying with Google Sheet...", true);
  clearStatus();

  const parsed = parseDateString(document.getElementById("manualDateInput").value);
  if (!parsed) {
    showStatus("error", "Enter a valid date as M/D/YYYY (e.g., 11/12/2026).");
    setButtonContent(verifySubmitBtn, ICONS.check, "Verify & Update Sheet", false);
    return;
  }
  const dateStr = formatDate(parsed.m, parsed.d, parsed.y);
  const monthName = MONTH_NAMES[parsed.m - 1];

  const payload = {
    date: dateStr,
    shortDate: formatDate(parsed.m, parsed.d, String(parsed.y).slice(-2)), // M/D/YY, same as the LMS flow
    monthName,
    counts: nasScanState.counts
  };

  try {
    const textResponse = await postToSheet(payload);

    let parsedResponse = null;
    try { parsedResponse = JSON.parse(textResponse); } catch (_) {}

    if (parsedResponse && Array.isArray(parsedResponse.results)) {
      const tally = renderVerifyResults(parsedResponse.results, parsedResponse.notFound || []);
      const problems = tally["Not Synced"] + tally["Excess CVI"] + tally.Other;
      showStatus(
        problems > 0 || parsedResponse.notFound?.length ? "warning" : "success",
        `Sheet updated: ${tally["Verified"]} Verified, ${tally["Not Synced"]} Not Synced, ${tally["Excess CVI"]} Excess CVI` + (tally.Other ? `, ${tally.Other} other.` : ".")
      );
    } else if (parsedResponse?.error) {
      showStatus("error", parsedResponse.error);
    } else {
      showStatus(textResponse.startsWith("ERROR") ? "error" : "success", textResponse);
    }
  } catch (err) {
    showStatus("error", `Connection failed: ${err.message}`);
  } finally {
    setButtonContent(verifySubmitBtn, ICONS.check, "Verify & Update Sheet", false);
  }
});

// ===== Office Agents bridge =====
function handleLms(data) {
  if (!data || data.error) {
    showStatus("error", (data && data.error) || "No LMS data received.");
    return;
  }
  setScanIdle();
  activateTab("tl-panel");
  scrapedData = data;
  renderTlResults(scrapedData);
  if (!data.legendFound) {
    showStatus("warning", "Couldn't find the 'Canceled / Change Schedule' legend; cancelled classes were detected by color guess. Double-check the counts.");
  } else {
    showStatus("success", `Received ${Object.keys(data.teachers || {}).length} teachers for ${data.team} on ${data.date}.`);
  }
}

// Click the "Talkstation Class Hub" title to go back to the start of the current tab.
const initialTlHtml = document.getElementById("tl-results").innerHTML;
const initialItHtml = document.getElementById("it-results").innerHTML;
function resetMain() {
  setScanIdle();
  scrapedData = null;
  nasScanState = null;
  document.getElementById("tl-results").innerHTML = initialTlHtml;
  document.getElementById("it-results").innerHTML = initialItHtml;
  syncBtn.style.display = "none";
  verifySubmitBtn.style.display = "none";
  document.getElementById("dateOverrideBox").style.display = "none";
  updateNasProgress(false);
  setButtonContent(syncBtn, ICONS.upload, "Submit Counts to Sheet");
  setButtonContent(verifySubmitBtn, ICONS.check, "Verify & Update Sheet");
  setButtonContent(pickFolderBtn, ICONS.folder, "Select NAS Date Folder");
  activateTab(lastActiveTabId);
}
const homeBtn = document.getElementById("homeBtn");
homeBtn.addEventListener("click", resetMain);
homeBtn.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); resetMain(); } });
