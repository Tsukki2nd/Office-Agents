// UI polish only: sliding tab indicator, panel direction, ripples, list/stat animations, avatar colors.
// Does not touch scan/sync logic (popup.js).
(() => {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // 1. Sliding indicator behind the active tab
  const tabs = document.querySelector(".tabs");
  if (tabs) {
    const indicator = document.createElement("div");
    indicator.className = "tab-indicator hidden";
    tabs.prepend(indicator);
    tabs.classList.add("has-indicator");

    const move = () => {
      const active = tabs.querySelector(".tab.active");
      if (!active) { if (!indicator.classList.contains("hidden")) indicator.classList.add("hidden"); return; }
      indicator.style.width = `${active.offsetWidth}px`;
      indicator.style.transform = `translateX(${active.offsetLeft}px)`;
      if (indicator.classList.contains("hidden")) indicator.classList.remove("hidden");
    };
    // Ignore our own indicator's class changes, otherwise move() re-triggers itself forever
    new MutationObserver(records => {
      if (records.some(r => r.target !== indicator)) move();
    }).observe(tabs, { subtree: true, attributes: true, attributeFilter: ["class"] });
    requestAnimationFrame(move);
    window.addEventListener("load", move);
  }

  // 2. Panels slide in from the side they sit on
  const order = ["tl-panel", "it-panel", "about-panel"];
  let lastIndex = 0;
  const panels = document.querySelectorAll(".panel");
  const panelObserver = new MutationObserver(records => {
    for (const rec of records) {
      const panel = rec.target;
      if (!panel.classList.contains("active")) continue;
      const idx = order.indexOf(panel.id);
      if (idx === -1) continue;
      panel.style.setProperty("--dir", idx === lastIndex ? 0 : idx > lastIndex ? 1 : -1);
      lastIndex = idx;
    }
  });
  panels.forEach(p => panelObserver.observe(p, { attributes: true, attributeFilter: ["class"] }));

  // 3. Ripple on interactive elements
  document.addEventListener("pointerdown", e => {
    if (reduceMotion) return;
    const el = e.target.closest(".btn, .step-btn, .icon-btn, .badge-ver, .tab");
    if (!el || el.disabled) return;
    const rect = el.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height) * 2;
    const dot = document.createElement("span");
    dot.className = "ripple";
    dot.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - rect.left - size / 2}px;top:${e.clientY - rect.top - size / 2}px`;
    el.appendChild(dot);
    dot.addEventListener("animationend", () => dot.remove());
  });

  // 4. Animate freshly rendered content (lists, stat numbers, avatars)
  const hueOf = (text) => {
    let h = 0;
    for (const ch of text) h = (h * 31 + ch.codePointAt(0)) % 360;
    return h;
  };

  const countUp = (el) => {
    const target = parseInt(el.textContent, 10);
    if (reduceMotion || isNaN(target) || target === 0) return;
    const node = el.firstChild;
    if (!node) return;
    const start = performance.now();
    const duration = 550;
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      node.nodeValue = String(Math.round(target * eased));
      if (t < 1) requestAnimationFrame(tick);
      else node.nodeValue = String(target);
    };
    node.nodeValue = "0";
    requestAnimationFrame(tick);
  };

  // matches on the node itself plus its descendants
  const all = (root, sel) => [...(root.matches(sel) ? [root] : []), ...root.querySelectorAll(sel)];

  const enhance = (root) => {
    all(root, ".avatar").forEach(a => {
      if (!a.dataset.h) {
        a.dataset.h = "1";
        a.style.setProperty("--h", hueOf(a.textContent.trim()));
      }
    });
    all(root, ".list-card").forEach(list => {
      list.classList.add("enter");
      setTimeout(() => list.classList.remove("enter"), 900);
    });
    all(root, ".stat-num").forEach(countUp);
  };

  new MutationObserver(records => {
    for (const rec of records) {
      rec.addedNodes.forEach(node => {
        if (node.nodeType === 1) enhance(node);
      });
    }
  }).observe(document.body, { childList: true, subtree: true });
})();
