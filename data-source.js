// Data loading: tries a live Google Sheets CSV export first (if configured),
// falls back to the bundled data/events.csv. See README.md to enable live mode.

const GOOGLE_SHEET_CSV_URL = ""; // e.g. "https://docs.google.com/spreadsheets/d/<ID>/export?format=csv&gid=<GID>"
const FALLBACK_CSV_PATH = "data/events.csv";

const EXPECTED_COLUMNS = [
  "Date", "Start Time", "Casino", "Series", "Event", "Game", "Buy-in",
  "Blind Levels", "Starting Stack", "S-Points", "Guarantee", "Rake %",
  "Special", "Notes", "Structure Url",
];

/** Parses RFC4180-ish CSV text (quoted fields, escaped quotes, embedded commas/newlines). */
function parseCSV(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (c === '"' && next === '"') { field += '"'; i++; }
      else if (c === '"') { inQuotes = false; }
      else { field += c; }
      continue;
    }

    if (c === '"') { inQuotes = true; }
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\r") { /* skip */ }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else { field += c; }
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }

  return rows.filter((r) => r.length > 1 || (r.length === 1 && r[0] !== ""));
}

function toNumber(value) {
  if (value == null) return null;
  const cleaned = String(value).replace(/[^0-9.\-]/g, "");
  if (cleaned === "" || cleaned === "-") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function parseMoney(value) {
  if (!value || value.trim() === "" || value.trim() === "---") return null;
  return toNumber(value);
}

function parsePercent(value) {
  if (!value || value.trim() === "") return null;
  return toNumber(value);
}

function parseStartTimeMinutes(value) {
  const m = /^(\d{1,2}):(\d{2})$/.exec((value || "").trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function classifyTimeOfDay(value, minutes) {
  if (!value || value.trim() === "") return "";
  if (/^tbd$/i.test(value.trim())) return "tbd";
  if (minutes == null) return "";
  if (minutes < 12 * 60) return "morning";
  if (minutes < 17 * 60) return "afternoon";
  return "evening";
}

function firstNumberInRange(value) {
  const m = /(\d+(?:\.\d+)?)/.exec(value || "");
  return m ? Number(m[1]) : null;
}

const RESTART_RE = /--\s*restart\s*--/i;
const LATE_REG_RE = /late\s*reg/i;
const RE_ENTRY_RE = /re-?\s*entr/i;
const DAYS_RE = /\((\d+)\s*-?\s*day/i;
const DAY_N_RE = /\bday\s*(\d+)\b/i;

function deriveDays(eventName) {
  const paren = DAYS_RE.exec(eventName || "");
  if (paren) return Number(paren[1]);
  // "Day 2" alone implies a multi-day event but doesn't tell us the total length;
  // treat as "2+ days" by reporting the day number we *can* see.
  const dayN = DAY_N_RE.exec(eventName || "");
  if (dayN) return Number(dayN[1]);
  return null;
}

/** Builds a stable id from row content so selections survive reloads of the same dataset. */
function makeId(row, index) {
  const key = [row.Date, row["Start Time"], row.Casino, row.Event, row["Buy-in"]].join("|");
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0;
  }
  return `evt_${Math.abs(hash)}_${index}`;
}

/** Converts a raw CSV row object into a normalized, filter-ready event record. */
function normalizeEvent(row, index) {
  const startTime = (row["Start Time"] || "").trim();
  const startTimeMinutes = parseStartTimeMinutes(startTime);
  const eventName = (row.Event || "").trim();
  const notes = (row.Notes || "").trim();
  const special = (row.Special || "").trim();
  const guaranteeRaw = (row.Guarantee || "").trim();
  const blindLevelsRaw = (row["Blind Levels"] || "").trim();

  return {
    id: makeId(row, index),
    date: (row.Date || "").trim(),
    startTime,
    startTimeMinutes,
    timeOfDay: classifyTimeOfDay(startTime, startTimeMinutes),
    casino: (row.Casino || "").trim(),
    series: (row.Series || "").trim(),
    event: eventName,
    game: (row.Game || "").trim(),
    buyin: toNumber(row["Buy-in"]) ?? 0,
    blindLevels: blindLevelsRaw,
    blindLevelsMin: firstNumberInRange(blindLevelsRaw),
    startingStack: toNumber(row["Starting Stack"]) ?? 0,
    sPoints: toNumber(row["S-Points"]) ?? 0,
    guarantee: guaranteeRaw,
    guaranteeNum: parseMoney(guaranteeRaw),
    rake: (row["Rake %"] || "").trim(),
    rakePct: parsePercent(row["Rake %"]),
    special,
    notes,
    structureUrl: (row["Structure Url"] || "").trim(),
    isRestart: RESTART_RE.test(eventName),
    isLateReg: LATE_REG_RE.test(notes) || LATE_REG_RE.test(eventName),
    isReEntry: RE_ENTRY_RE.test(notes) || RE_ENTRY_RE.test(eventName),
    days: deriveDays(eventName),
  };
}

function rowsToObjects(rows) {
  if (!rows.length) return [];
  const header = rows[0].map((h) => h.trim());
  const looksRight = EXPECTED_COLUMNS.every((col) => header.includes(col));
  if (!looksRight) {
    throw new Error("CSV header does not match the expected event schema");
  }
  return rows.slice(1)
    .filter((r) => r.some((cell) => cell !== ""))
    .map((r) => {
      const obj = {};
      header.forEach((col, i) => { obj[col] = r[i] ?? ""; });
      return obj;
    });
}

async function fetchCSV(url) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to fetch ${url}: HTTP ${res.status}`);
  return res.text();
}

/**
 * Loads events, preferring a live Google Sheets export (if GOOGLE_SHEET_CSV_URL is set)
 * and falling back to the bundled CSV on any failure.
 * Returns { events, source } where source is "live" or "bundled".
 */
async function loadEvents() {
  if (GOOGLE_SHEET_CSV_URL) {
    try {
      const text = await fetchCSV(GOOGLE_SHEET_CSV_URL);
      const rows = rowsToObjects(parseCSV(text));
      return { events: rows.map(normalizeEvent), source: "live" };
    } catch (err) {
      console.warn("Live Google Sheets fetch failed, falling back to bundled CSV:", err);
    }
  }

  const text = await fetchCSV(FALLBACK_CSV_PATH);
  const rows = rowsToObjects(parseCSV(text));
  return { events: rows.map(normalizeEvent), source: "bundled" };
}
