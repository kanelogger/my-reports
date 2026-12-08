(() => {
  "use strict";
  const pinnedGroup = document.getElementById("pinned-reports");
  if (!pinnedGroup) return;

  const archive = pinnedGroup.closest("main");
  const pinnedList = pinnedGroup.querySelector("ul");
  const notice = archive.querySelector(".pin-notice");
  const groups = archive.querySelectorAll(".group");
  const rows = new Map();
  for (const row of archive.querySelectorAll(".report-row")) {
    const href = row.querySelector(".card").getAttribute("href");
    const button = row.querySelector(".pin-toggle");
    // Keep the original slot even when several neighboring reports move.
    const slot = document.createComment("report");
    row.before(slot);
    rows.set(href, { row, button, slot });
    button.disabled = true;
    button.hidden = false;
  }

  const defaults = [
    "ai-collaboration-prompts/",
    "Impeccable 中文手册.html",
    "Herdr完全指南.html",
    "OMP完全指南.html",
  ]
    .map(path => "./reports/" + path.split("/").map(encodeURIComponent).join("/"))
    .filter(href => rows.has(href));
  const store = createReportPinStore(defaults);
  let pins;
  let temporary = false;

  function render(hrefs) {
    const selected = new Set(hrefs.filter(href => rows.has(href)));
    pins = [...selected];
    const focused = document.activeElement;
    const keyboardFocus = focused?.matches(":focus-visible");

    for (const [href, { row, button, slot }] of rows) {
      const pinned = selected.has(href);
      button.setAttribute("aria-pressed", String(pinned));
      button.title = pinned ? "取消置顶" : "置顶";
      if (!pinned && row.parentElement === pinnedList) slot.after(row);
    }
    pins.forEach((href, index) => {
      const { row } = rows.get(href);
      const next = pinnedList.children[index] || null;
      if (row !== next) pinnedList.insertBefore(row, next);
    });
    for (const group of groups) {
      const count = group.querySelector("ul").childElementCount;
      group.querySelector("h2 em").textContent = count + " 份";
      group.hidden = count === 0;
    }
    if (archive.contains(focused) && document.activeElement !== focused) {
      focused.focus({ preventScroll: !keyboardFocus });
    }
  }

  function useTemporaryPins() {
    temporary = true;
    notice.textContent = "浏览器存储暂时不可用，置顶更改仅在本页有效。";
  }
  async function restore() {
    if (temporary) return;
    try {
      render(await store.read());
    } catch {
      useTemporaryPins();
    }
  }
  async function toggle(href) {
    const add = !pins.includes(href);
    if (!temporary) {
      try {
        render(await store.setPinned(href, add));
        return;
      } catch {
        useTemporaryPins();
      }
    }
    render(add ? [...pins, href] : pins.filter(pin => pin !== href));
  }

  render(defaults);
  // Enable editing once the displayed state matches the saved preferences.
  let pending = restore().then(() => {
    for (const { button } of rows.values()) button.disabled = false;
  });
  archive.addEventListener("click", event => {
    const button = event.target.closest(".pin-toggle");
    if (!button) return;
    const href = button.closest(".report-row").querySelector(".card").getAttribute("href");
    pending = pending.then(() => toggle(href));
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") pending = pending.then(restore);
  });
})();
