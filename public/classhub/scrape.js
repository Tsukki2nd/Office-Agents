(() => {
  const MONTH_NAMES = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];

  // 1. Parse date from the LMS date input (use the live .value, not the HTML attribute)
  const dateInput = Array.from(document.querySelectorAll('input[type="text"]'))
    .find(el => /^\d{4}-\d{1,2}-\d{1,2}$/.test((el.value || "").trim()));
  let rawDate = dateInput ? dateInput.value.trim() : "";
  if (!rawDate) {
    const now = new Date();
    rawDate = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
  }
  const [yyyy, mm, dd] = rawDate.split("-");
  const mNum = parseInt(mm, 10);
  const dNum = parseInt(dd, 10);

  // 2. Parse team name (prefer the <select> in the same form as the date input)
  const teamSelect = dateInput?.closest("form")?.querySelector("select") || document.querySelector("select");
  const teamName = teamSelect?.selectedOptions?.[0]?.text.trim() || "Unknown Team";

  // 3. Capture the reference gray style from the legend ("Canceled/ Change Schedule")
  let grayBgImage = null;
  let grayBgColor = null;
  let legendFound = false;

  document.querySelectorAll('input[type="button"], button').forEach(btn => {
    const text = (btn.value || btn.innerText || "").trim();
    if (text.includes("Canceled")) {
      const style = window.getComputedStyle(btn);
      grayBgImage = style.backgroundImage;
      grayBgColor = style.backgroundColor;
      legendFound = true;
    }
  });

  const isGrayButton = (btn) => {
    const style = window.getComputedStyle(btn);

    if (grayBgImage && grayBgImage !== "none" && style.backgroundImage === grayBgImage) {
      return true;
    }
    if (grayBgColor && style.backgroundColor === grayBgColor && (!style.backgroundImage || style.backgroundImage === "none")) {
      return true;
    }

    // Parse every rgb()/rgba() color of the button background (computed styles are always rgb/rgba)
    const rgbMatches = `${style.backgroundImage} ${style.backgroundColor}`.match(/rgba?\(\s*\d+[^)]*\)/g);
    const opaqueColors = (rgbMatches || []).map(rgb => {
      const nums = rgb.match(/[\d.]+/g).map(Number);
      return { r: nums[0], g: nums[1], b: nums[2], a: nums.length > 3 ? nums[3] : 1 };
    }).filter(col => col.a > 0);

    // White buttons (white / near-white, including white-to-light-gray gradients) are not classes.
    // A fully transparent button with no image is also blank white on the page.
    const isLightNeutral = (col) =>
      Math.abs(col.r - col.g) <= 10 && Math.abs(col.g - col.b) <= 10 && Math.abs(col.r - col.b) <= 10 && col.r >= 225;
    if (opaqueColors.length > 0 && opaqueColors.every(isLightNeutral)) return true;
    if (opaqueColors.length === 0 && (!style.backgroundImage || style.backgroundImage === "none")) return true;

    // Fallback heuristic: neutral mid-gray colors
    if (rgbMatches) {
      for (const rgb of rgbMatches) {
        const nums = rgb.match(/[\d.]+/g).map(Number);
        const [r, g, b] = nums;
        const alpha = nums.length > 3 ? nums[3] : 1;
        if (alpha === 0) continue; // fully transparent, ignore
        const isNeutral = Math.abs(r - g) <= 10 && Math.abs(g - b) <= 10 && Math.abs(r - b) <= 10;
        const isMidGray = r > 60 && r < 215;
        if (isNeutral && isMidGray) return true;
      }
    }
    return false;
  };

  // Visual column index of a cell, honoring colspan of the cells before it
  const colPosition = (cell) => {
    let pos = 0;
    for (const sib of cell.parentElement.children) {
      if (sib === cell) break;
      pos += sib.colSpan || 1;
    }
    return pos;
  };

  // 4. Map table headers to teacher columns
  const headers = document.querySelectorAll("table.mws-table thead th.center");
  if (headers.length === 0) {
    return { error: "Schedule table not found. Open the Talkstation LMS team schedule page." };
  }

  const teachers = {};
  const colIndexMap = {};

  headers.forEach((th) => {
    const pos = colPosition(th);
    if (pos === 0) return; // time column
    const rawName = (th.querySelector("a")?.innerText || th.innerText).trim();
    if (rawName) {
      teachers[rawName] = 0;
      colIndexMap[pos] = rawName;
    }
  });

  // 5. Count valid class buttons per teacher
  document.querySelectorAll("table.mws-table tbody tr").forEach(row => {
    row.querySelectorAll("td").forEach((cell) => {
      const teacherName = colIndexMap[colPosition(cell)];
      if (!teacherName) return;

      cell.querySelectorAll('input[type="button"].mws-button').forEach(btn => {
        if (!isGrayButton(btn)) {
          teachers[teacherName]++;
        }
      });
    });
  });

  return {
    // M/D/YYYY (no zero padding) -- matches the Google Sheet
    date: `${mNum}/${dNum}/${yyyy}`,
    shortDate: `${mNum}/${dNum}/${yyyy.slice(-2)}`,
    monthName: MONTH_NAMES[mNum - 1] || "",
    team: teamName,
    teachers,
    legendFound
  };
})();
