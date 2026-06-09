const STORAGE_KEY = "poker2026.selection.v1";
const MOBILE_QUERY = window.matchMedia("(max-width: 768px)");

const els = {
  statCount: document.getElementById("stat-count"),
  statTotal: document.getElementById("stat-total"),
  statSelected: document.getElementById("stat-selected"),
  toggleFilters: document.getElementById("toggle-filters"),
  filterGrid: document.getElementById("filter-grid"),
  resetFilters: document.getElementById("reset-filters"),
  hideRestarts: document.getElementById("filter-hide-restarts"),
  lateReg: document.getElementById("filter-late-reg"),
  reEntry: document.getElementById("filter-re-entry"),
  savedOnly: document.getElementById("filter-saved-only"),
  dateFrom: document.getElementById("filter-date-from"),
  dateTo: document.getElementById("filter-date-to"),
  search: document.getElementById("filter-search"),
  buyinMin: document.getElementById("filter-buyin-min"),
  buyinMax: document.getElementById("filter-buyin-max"),
  stackMin: document.getElementById("filter-stack-min"),
  stackMax: document.getElementById("filter-stack-max"),
  levelsMin: document.getElementById("filter-levels-min"),
  levelsMax: document.getElementById("filter-levels-max"),
  spointsMin: document.getElementById("filter-spoints-min"),
  spointsMax: document.getElementById("filter-spoints-max"),
  rakeMin: document.getElementById("filter-rake-min"),
  rakeMax: document.getElementById("filter-rake-max"),
  guaranteeMin: document.getElementById("filter-guarantee-min"),
  guaranteeMax: document.getElementById("filter-guarantee-max"),
  guaranteeOnly: document.getElementById("filter-guarantee-only"),
  timeOfDay: document.getElementById("filter-time-of-day"),
  tbody: document.getElementById("events-tbody"),
  cardsList: document.getElementById("cards-list"),
  emptyState: document.getElementById("empty-state"),
  selectAll: document.getElementById("select-all"),
  selectionBar: document.getElementById("selection-bar"),
  selectionCount: document.getElementById("selection-count"),
  clearSelection: document.getElementById("clear-selection"),
  exportCsv: document.getElementById("export-csv"),
  modalBackdrop: document.getElementById("modal-backdrop"),
  modalTitle: document.getElementById("modal-title"),
  modalDetails: document.getElementById("modal-details"),
  modalNotes: document.getElementById("modal-notes"),
  modalStructureLink: document.getElementById("modal-structure-link"),
  modalClose: document.getElementById("modal-close"),
};

const MULTISELECT_CONFIGS = [
  { key: "casino", field: "casino", label: "casinos", options: (events) => uniqueSorted(events.map((e) => e.casino).filter(Boolean)) },
  { key: "series", field: "series", label: "series", options: (events) => uniqueSorted(events.map((e) => e.series).filter(Boolean)) },
  { key: "game", field: "game", label: "games", options: (events) => uniqueSorted(events.map((e) => e.game).filter(Boolean)) },
  { key: "special", field: "special", label: "tags", options: (events) => uniqueSorted(events.map((e) => e.special).filter(Boolean)) },
  {
    key: "days",
    field: "days",
    label: "lengths",
    options: (events) => uniqueSorted(events.map((e) => e.days).filter((d) => d != null)).map(String),
    formatLabel: (v) => `${v}-day`,
  },
];

const state = {
  events: [],
  selection: loadSelection(),
  multiselect: {}, // key -> Set of selected option strings
  sort: { key: "date", dir: "asc" },
};

MULTISELECT_CONFIGS.forEach((cfg) => { state.multiselect[cfg.key] = new Set(); });

init();

async function init() {
  wireStaticListeners();

  let loaded;
  try {
    loaded = await loadEvents();
  } catch (err) {
    els.emptyState.hidden = false;
    els.emptyState.textContent = `Could not load tournament data: ${err.message}`;
    console.error(err);
    return;
  }

  state.events = loaded.events;
  if (loaded.source === "bundled" && GOOGLE_SHEET_CSV_URL) {
    console.info("Live Google Sheet unavailable — using bundled data/events.csv instead.");
  }

  setupDateBounds();
  MULTISELECT_CONFIGS.forEach(setupMultiselect);
  render();
}

// ---------- Static UI wiring ----------

function wireStaticListeners() {
  els.toggleFilters.addEventListener("click", () => {
    const isHidden = els.filterGrid.hasAttribute("hidden");
    if (isHidden) els.filterGrid.removeAttribute("hidden");
    else els.filterGrid.setAttribute("hidden", "");
    els.toggleFilters.setAttribute("aria-expanded", String(isHidden));
    els.toggleFilters.textContent = isHidden ? "Hide Filters" : "Show Filters";
  });

  els.resetFilters.addEventListener("click", resetFilters);

  const debouncedRender = debounce(render, 150);

  [
    els.dateFrom, els.dateTo, els.search,
    els.buyinMin, els.buyinMax, els.stackMin, els.stackMax,
    els.levelsMin, els.levelsMax, els.spointsMin, els.spointsMax,
    els.rakeMin, els.rakeMax, els.guaranteeMin, els.guaranteeMax,
  ].forEach((input) => input.addEventListener("input", debouncedRender));

  [els.hideRestarts, els.lateReg, els.reEntry, els.savedOnly, els.guaranteeOnly, els.timeOfDay]
    .forEach((input) => input.addEventListener("change", render));

  els.selectAll.addEventListener("change", () => {
    const visible = getFilteredSortedEvents();
    if (els.selectAll.checked) visible.forEach((e) => state.selection.add(e.id));
    else visible.forEach((e) => state.selection.delete(e.id));
    persistSelection();
    render();
  });

  els.clearSelection.addEventListener("click", () => {
    state.selection.clear();
    persistSelection();
    render();
  });

  els.exportCsv.addEventListener("click", exportSelectedToCSV);

  els.modalClose.addEventListener("click", closeModal);
  els.modalBackdrop.addEventListener("click", (e) => {
    if (e.target === els.modalBackdrop) closeModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !els.modalBackdrop.hidden) closeModal();
  });

  document.querySelectorAll("th.sortable").forEach((th) => {
    th.addEventListener("click", () => {
      const key = th.dataset.sort;
      if (state.sort.key === key) {
        state.sort.dir = state.sort.dir === "asc" ? "desc" : "asc";
      } else {
        state.sort = { key, dir: "asc" };
      }
      render();
    });
  });

  MOBILE_QUERY.addEventListener("change", render);

  // Close any open multiselect panel on outside click.
  document.addEventListener("click", (e) => {
    document.querySelectorAll(".multiselect-panel:not([hidden])").forEach((panel) => {
      const btn = panel.previousElementSibling;
      if (!panel.contains(e.target) && e.target !== btn) {
        panel.setAttribute("hidden", "");
        btn.classList.remove("is-active");
      }
    });
  });
}

function setupDateBounds() {
  if (!state.events.length) return;
  const dates = state.events.map((e) => e.date).filter(Boolean).sort();
  els.dateFrom.min = dates[0];
  els.dateFrom.max = dates[dates.length - 1];
  els.dateTo.min = dates[0];
  els.dateTo.max = dates[dates.length - 1];
}

function resetFilters() {
  [els.dateFrom, els.dateTo, els.search, els.buyinMin, els.buyinMax,
   els.stackMin, els.stackMax, els.levelsMin, els.levelsMax,
   els.spointsMin, els.spointsMax, els.rakeMin, els.rakeMax,
   els.guaranteeMin, els.guaranteeMax].forEach((i) => { i.value = ""; });
  [els.hideRestarts, els.lateReg, els.reEntry, els.savedOnly, els.guaranteeOnly]
    .forEach((i) => { i.checked = false; });
  els.timeOfDay.value = "";
  MULTISELECT_CONFIGS.forEach((cfg) => {
    state.multiselect[cfg.key].clear();
    syncMultiselectUI(cfg);
  });
  render();
}

// ---------- Multi-select dropdowns ----------

function setupMultiselect(cfg) {
  const btn = document.querySelector(`.multiselect-btn[data-target="${cfg.key}"]`);
  const panel = document.querySelector(`.multiselect-panel[data-panel="${cfg.key}"]`);
  const options = cfg.options(state.events);

  const actions = document.createElement("div");
  actions.className = "multiselect-panel__actions";
  const selectAllBtn = document.createElement("button");
  selectAllBtn.type = "button";
  selectAllBtn.textContent = "Select all";
  const clearBtn = document.createElement("button");
  clearBtn.type = "button";
  clearBtn.textContent = "Clear";
  actions.append(selectAllBtn, clearBtn);
  panel.appendChild(actions);

  options.forEach((value) => {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.value = value;
    input.addEventListener("change", () => {
      if (input.checked) state.multiselect[cfg.key].add(value);
      else state.multiselect[cfg.key].delete(value);
      syncMultiselectButtonLabel(cfg, btn, options.length);
      render();
    });
    const span = document.createElement("span");
    span.textContent = cfg.formatLabel ? cfg.formatLabel(value) : value;
    label.append(input, span);
    panel.appendChild(label);
  });

  selectAllBtn.addEventListener("click", () => {
    options.forEach((v) => state.multiselect[cfg.key].add(v));
    syncMultiselectUI(cfg);
    render();
  });
  clearBtn.addEventListener("click", () => {
    state.multiselect[cfg.key].clear();
    syncMultiselectUI(cfg);
    render();
  });

  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    const isHidden = panel.hasAttribute("hidden");
    document.querySelectorAll(".multiselect-panel").forEach((p) => p.setAttribute("hidden", ""));
    document.querySelectorAll(".multiselect-btn").forEach((b) => b.classList.remove("is-active"));
    if (isHidden) {
      panel.removeAttribute("hidden");
      btn.classList.add("is-active");
    }
  });

  syncMultiselectButtonLabel(cfg, btn, options.length);
}

function syncMultiselectUI(cfg) {
  const panel = document.querySelector(`.multiselect-panel[data-panel="${cfg.key}"]`);
  const btn = document.querySelector(`.multiselect-btn[data-target="${cfg.key}"]`);
  const selected = state.multiselect[cfg.key];
  panel.querySelectorAll('input[type="checkbox"]').forEach((input) => {
    input.checked = selected.has(input.value);
  });
  syncMultiselectButtonLabel(cfg, btn, panel.querySelectorAll('input[type="checkbox"]').length);
}

function syncMultiselectButtonLabel(cfg, btn, total) {
  const n = state.multiselect[cfg.key].size;
  if (n === 0) btn.textContent = `All ${cfg.label}`;
  else if (n === total) btn.textContent = `All ${cfg.label} (${n})`;
  else btn.textContent = `${n} ${cfg.label} selected`;
}

// ---------- Filtering ----------

function getFilterState() {
  return {
    dateFrom: els.dateFrom.value || null,
    dateTo: els.dateTo.value || null,
    search: els.search.value.trim().toLowerCase(),
    buyinMin: numOrNull(els.buyinMin.value),
    buyinMax: numOrNull(els.buyinMax.value),
    stackMin: numOrNull(els.stackMin.value),
    stackMax: numOrNull(els.stackMax.value),
    levelsMin: numOrNull(els.levelsMin.value),
    levelsMax: numOrNull(els.levelsMax.value),
    spointsMin: numOrNull(els.spointsMin.value),
    spointsMax: numOrNull(els.spointsMax.value),
    rakeMin: numOrNull(els.rakeMin.value),
    rakeMax: numOrNull(els.rakeMax.value),
    guaranteeMin: numOrNull(els.guaranteeMin.value),
    guaranteeMax: numOrNull(els.guaranteeMax.value),
    guaranteeOnly: els.guaranteeOnly.checked,
    timeOfDay: els.timeOfDay.value,
    hideRestarts: els.hideRestarts.checked,
    lateRegOnly: els.lateReg.checked,
    reEntryOnly: els.reEntry.checked,
    savedOnly: els.savedOnly.checked,
  };
}

const FILTER_PREDICATES = [
  (e, f) => !f.dateFrom || e.date >= f.dateFrom,
  (e, f) => !f.dateTo || e.date <= f.dateTo,
  (e, f) => inRange(e.buyin, f.buyinMin, f.buyinMax),
  (e, f) => inRange(e.startingStack, f.stackMin, f.stackMax),
  (e, f) => inRangeOrUnknown(e.blindLevelsMin, f.levelsMin, f.levelsMax),
  (e, f) => inRange(e.sPoints, f.spointsMin, f.spointsMax),
  (e, f) => inRangeOrUnknown(e.rakePct, f.rakeMin, f.rakeMax),
  (e, f) => !f.guaranteeOnly || e.guaranteeNum != null,
  (e, f) => inRangeOrUnknown(e.guaranteeNum, f.guaranteeMin, f.guaranteeMax, !f.guaranteeOnly),
  (e, f) => !f.timeOfDay || e.timeOfDay === f.timeOfDay,
  (e, f) => !f.hideRestarts || !e.isRestart,
  (e, f) => !f.lateRegOnly || e.isLateReg,
  (e, f) => !f.reEntryOnly || e.isReEntry,
  (e, f) => !f.savedOnly || state.selection.has(e.id),
  (e, f) => !state.multiselect.casino.size || state.multiselect.casino.has(e.casino),
  (e, f) => !state.multiselect.series.size || state.multiselect.series.has(e.series),
  (e, f) => !state.multiselect.game.size || state.multiselect.game.has(e.game),
  (e, f) => !state.multiselect.special.size || state.multiselect.special.has(e.special),
  (e, f) => !state.multiselect.days.size || (e.days != null && state.multiselect.days.has(String(e.days))),
  (e, f) => !f.search || matchesSearch(e, f.search),
];

function matchesSearch(e, term) {
  return e.event.toLowerCase().includes(term)
    || e.series.toLowerCase().includes(term)
    || e.game.toLowerCase().includes(term)
    || e.casino.toLowerCase().includes(term)
    || e.notes.toLowerCase().includes(term);
}

function inRange(value, min, max) {
  if (min != null && value < min) return false;
  if (max != null && value > max) return false;
  return true;
}

/** Like inRange, but events with no value (null) pass through unless allowUnknown is false. */
function inRangeOrUnknown(value, min, max, allowUnknown = true) {
  if (value == null) return allowUnknown || (min == null && max == null);
  return inRange(value, min, max);
}

function getFilteredSortedEvents() {
  const filters = getFilterState();
  let result = state.events.filter((e) => FILTER_PREDICATES.every((pred) => pred(e, filters)));
  result = sortEvents(result, state.sort);
  return result;
}

function sortEvents(events, sort) {
  const dir = sort.dir === "asc" ? 1 : -1;
  const key = sort.key;
  return [...events].sort((a, b) => {
    let av, bv;
    switch (key) {
      case "date":
        av = `${a.date} ${a.startTime}`; bv = `${b.date} ${b.startTime}`; break;
      case "casino": av = a.casino; bv = b.casino; break;
      case "event": av = a.event; bv = b.event; break;
      case "buyin": av = a.buyin; bv = b.buyin; break;
      case "levels": av = a.blindLevelsMin ?? -1; bv = b.blindLevelsMin ?? -1; break;
      case "startTime": av = a.startTimeMinutes ?? -1; bv = b.startTimeMinutes ?? -1; break;
      case "stack": av = a.startingStack; bv = b.startingStack; break;
      case "spoints": av = a.sPoints; bv = b.sPoints; break;
      case "guarantee": av = a.guaranteeNum ?? -1; bv = b.guaranteeNum ?? -1; break;
      default: av = a.date; bv = b.date;
    }
    if (av < bv) return -1 * dir;
    if (av > bv) return 1 * dir;
    return 0;
  });
}

// ---------- Rendering ----------

function render() {
  const visible = getFilteredSortedEvents();
  updateStats(visible);
  updateSortIndicators();

  if (MOBILE_QUERY.matches) {
    renderCards(visible);
    els.cardsList.hidden = false;
  } else {
    renderTable(visible);
    els.cardsList.hidden = true;
  }

  els.emptyState.hidden = visible.length !== 0;
  updateSelectAllState(visible);
  updateSelectionBar();
}

function updateStats(visible) {
  els.statCount.textContent = visible.length.toLocaleString();
  const total = visible.reduce((sum, e) => sum + (e.buyin || 0), 0);
  els.statTotal.textContent = `$${total.toLocaleString()}`;
  els.statSelected.textContent = state.selection.size.toLocaleString();
}

function updateSortIndicators() {
  document.querySelectorAll("th.sortable").forEach((th) => {
    if (th.dataset.sort === state.sort.key) th.dataset.dir = state.sort.dir;
    else delete th.dataset.dir;
  });
}

function renderTable(events) {
  els.tbody.innerHTML = "";
  const frag = document.createDocumentFragment();
  events.forEach((e) => frag.appendChild(buildRow(e)));
  els.tbody.appendChild(frag);
}

function buildRow(e) {
  const tr = document.createElement("tr");
  tr.dataset.id = e.id;
  if (e.special) tr.classList.add("is-special");
  if (state.selection.has(e.id)) tr.classList.add("is-selected");

  tr.appendChild(checkboxCell(e));

  tr.appendChild(textCell(e.date));
  tr.appendChild(textCell(e.casino));
  tr.appendChild(eventNameCell(e));
  tr.appendChild(textCell(e.buyin ? `$${e.buyin.toLocaleString()}` : "—"));
  tr.appendChild(textCell(e.blindLevels || "—"));
  tr.appendChild(textCell(e.startTime || "—"));
  tr.appendChild(textCell(e.startingStack ? e.startingStack.toLocaleString() : "—"));
  tr.appendChild(textCell(e.sPoints ? e.sPoints.toLocaleString() : "—"));
  tr.appendChild(textCell(e.guarantee && e.guarantee !== "---" ? e.guarantee : "—"));
  tr.appendChild(infoCell(e));

  return tr;
}

function checkboxCell(e) {
  const td = document.createElement("td");
  td.className = "col-check";
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = state.selection.has(e.id);
  input.addEventListener("change", () => {
    if (input.checked) state.selection.add(e.id);
    else state.selection.delete(e.id);
    persistSelection();
    render();
  });
  td.appendChild(input);
  return td;
}

function eventNameCell(e) {
  const td = document.createElement("td");
  td.className = "event-name";
  if (e.isRestart) {
    const span = document.createElement("span");
    span.className = "event-name__restart";
    span.textContent = "Restart — ";
    td.appendChild(span);
  }
  td.appendChild(document.createTextNode(stripRestartPrefix(e.event)));
  if (e.special) {
    const tag = document.createElement("span");
    tag.className = "event-name__tag";
    tag.textContent = e.special;
    td.appendChild(tag);
  }
  return td;
}

function stripRestartPrefix(name) {
  return name.replace(RESTART_LABEL_RE, "").trim();
}
const RESTART_LABEL_RE = /^--\s*restart\s*--\s*/i;

function textCell(text) {
  const td = document.createElement("td");
  td.textContent = text;
  return td;
}

function infoCell(e) {
  const td = document.createElement("td");
  td.className = "col-info";
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "icon-btn";
  btn.title = "View details";
  btn.textContent = "i";
  btn.addEventListener("click", () => openModal(e));
  td.appendChild(btn);
  return td;
}

function renderCards(events) {
  els.cardsList.innerHTML = "";
  const frag = document.createDocumentFragment();
  events.forEach((e) => frag.appendChild(buildCard(e)));
  els.cardsList.appendChild(frag);
}

function buildCard(e) {
  const li = document.createElement("li");
  li.className = "event-card";
  if (e.special) li.classList.add("is-special");

  const checkWrap = document.createElement("div");
  checkWrap.className = "event-card__check";
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = state.selection.has(e.id);
  input.addEventListener("change", () => {
    if (input.checked) state.selection.add(e.id);
    else state.selection.delete(e.id);
    persistSelection();
    render();
  });
  checkWrap.appendChild(input);

  const title = document.createElement("div");
  title.className = "event-card__title";
  title.textContent = (e.isRestart ? "Restart — " : "") + stripRestartPrefix(e.event)
    + (e.special ? ` · ${e.special}` : "");

  const meta = document.createElement("div");
  meta.className = "event-card__meta";
  const bits = [
    `${e.date}${e.startTime ? " · " + e.startTime : ""}`,
    e.casino,
    e.buyin ? `$${e.buyin.toLocaleString()} buy-in` : null,
    e.guarantee && e.guarantee !== "---" ? `${e.guarantee} GTD` : null,
    e.blindLevels ? `${e.blindLevels} min levels` : null,
  ].filter(Boolean);
  bits.forEach((bit) => {
    const span = document.createElement("span");
    span.textContent = bit;
    meta.appendChild(span);
  });

  const infoWrap = document.createElement("div");
  infoWrap.className = "event-card__info";
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "icon-btn";
  btn.title = "View details";
  btn.textContent = "i";
  btn.addEventListener("click", () => openModal(e));
  infoWrap.appendChild(btn);

  li.append(checkWrap, title, meta, infoWrap);
  return li;
}

function updateSelectAllState(visible) {
  if (!visible.length) {
    els.selectAll.checked = false;
    els.selectAll.indeterminate = false;
    return;
  }
  const selectedCount = visible.filter((e) => state.selection.has(e.id)).length;
  els.selectAll.checked = selectedCount === visible.length;
  els.selectAll.indeterminate = selectedCount > 0 && selectedCount < visible.length;
}

function updateSelectionBar() {
  els.selectionCount.textContent = state.selection.size.toLocaleString();
  els.exportCsv.disabled = state.selection.size === 0;
  els.clearSelection.disabled = state.selection.size === 0;
}

// ---------- Modal ----------

function openModal(e) {
  els.modalTitle.textContent = stripRestartPrefix(e.event) + (e.isRestart ? " (Restart)" : "");
  els.modalDetails.innerHTML = "";

  const rows = [
    ["Date", e.date],
    ["Start time", e.startTime || "—"],
    ["Casino", e.casino],
    ["Series", e.series || "—"],
    ["Game", e.game || "—"],
    ["Buy-in", e.buyin ? `$${e.buyin.toLocaleString()}` : "—"],
    ["Guarantee", e.guarantee && e.guarantee !== "---" ? e.guarantee : "—"],
    ["Starting stack", e.startingStack ? e.startingStack.toLocaleString() : "—"],
    ["Blind levels", e.blindLevels ? `${e.blindLevels} min` : "—"],
    ["Rake", e.rake || "—"],
    ["S-Points", e.sPoints ? e.sPoints.toLocaleString() : "—"],
    ["Special", e.special || "—"],
    ["Late registration", e.isLateReg ? "Yes (see notes)" : "Not specified"],
    ["Re-entries", e.isReEntry ? "Yes (see notes)" : "Not specified"],
  ];
  rows.forEach(([label, value]) => {
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    dd.textContent = value;
    els.modalDetails.append(dt, dd);
  });

  els.modalNotes.textContent = e.notes ? `Notes: ${e.notes}` : "";

  if (e.structureUrl) {
    els.modalStructureLink.href = e.structureUrl;
    els.modalStructureLink.hidden = false;
  } else {
    els.modalStructureLink.hidden = true;
    els.modalStructureLink.removeAttribute("href");
  }

  els.modalBackdrop.hidden = false;
}

function closeModal() {
  els.modalBackdrop.hidden = true;
}

// ---------- Selection persistence & export ----------

function loadSelection() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function persistSelection() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...state.selection]));
  } catch {
    /* localStorage unavailable (e.g. private browsing) — selection just won't persist */
  }
}

const EXPORT_COLUMNS = [
  ["Date", (e) => e.date],
  ["Start Time", (e) => e.startTime],
  ["Casino", (e) => e.casino],
  ["Series", (e) => e.series],
  ["Event", (e) => e.event],
  ["Game", (e) => e.game],
  ["Buy-in", (e) => e.buyin],
  ["Blind Levels", (e) => e.blindLevels],
  ["Starting Stack", (e) => e.startingStack],
  ["S-Points", (e) => e.sPoints],
  ["Guarantee", (e) => e.guarantee],
  ["Rake %", (e) => e.rake],
  ["Special", (e) => e.special],
  ["Notes", (e) => e.notes],
  ["Structure Url", (e) => e.structureUrl],
];

function csvEscape(value) {
  const s = value == null ? "" : String(value);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function exportSelectedToCSV() {
  const selected = state.events.filter((e) => state.selection.has(e.id));
  if (!selected.length) return;

  const sorted = sortEvents(selected, { key: "date", dir: "asc" });
  const lines = [EXPORT_COLUMNS.map(([name]) => csvEscape(name)).join(",")];
  sorted.forEach((e) => {
    lines.push(EXPORT_COLUMNS.map(([, get]) => csvEscape(get(e))).join(","));
  });

  const blob = new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `selected-poker-events-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ---------- Small utilities ----------

function uniqueSorted(arr) {
  return [...new Set(arr)].sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));
}

function numOrNull(value) {
  if (value === "" || value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function debounce(fn, wait) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}
