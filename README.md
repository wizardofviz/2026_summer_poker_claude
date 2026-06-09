# 2026 Summer Las Vegas Poker Events Finder

A single-page app for browsing, filtering, and exporting the ~1,850 poker
tournaments running across Las Vegas casinos in summer 2026. Built as a
plain HTML/CSS/JS app — no build step, no dependencies.

## Running it locally

Browsers block `fetch()` of local files when you open `index.html` directly
(`file://...`), so serve the folder over HTTP instead. From this directory,
run any of:

```sh
python -m http.server 8420
# or
npx serve .
```

Then open `http://localhost:8420` in your browser.

## Updating the data

The app loads tournament data from `data/events.csv`. To refresh it, replace
that file with an updated export that has the same columns:

```
Date, Start Time, Casino, Series, Event, Game, Buy-in, Blind Levels,
Starting Stack, S-Points, Guarantee, Rake %, Special, Notes, Structure Url
```

A few formatting conventions the app expects:
- `Date`: `YYYY-MM-DD`, `Start Time`: 24-hour `HH:MM` (or `TBD`)
- `Buy-in` / `Starting Stack` / `S-Points`: plain numbers
- `Blind Levels`: a number of minutes, or a slash-separated range like `40/60`
- `Guarantee`: a dollar string like `$150,000`, or `---` for none
- `Rake %`: a percentage string like `13.3%`
- Multi-day / restart / late-registration / re-entry info isn't (currently)
  in its own column — the app derives it by scanning `Event` and `Notes` for
  patterns like `--Restart--`, `(2Day)`, `Day 2`, `re-entr...`, `late reg...`

> **Known data gap:** the bundled dataset doesn't contain any "late
> registration" information in `Event` or `Notes`, so the **"Late
> Registration only"** filter will currently show zero results — that's
> the data, not a bug. It'll start working automatically the moment a
> data export includes that text somewhere the app scans.

## Enabling live Google Sheets data

By default the app reads the bundled `data/events.csv`. If you want it to
pull live from a Google Sheet instead:

1. In Google Sheets, go to **File → Share → Share with others** and set
   the link to **"Anyone with the link" → Viewer** (or **File → Share →
   Publish to web**). The sheet must be publicly viewable — the app fetches
   it directly from the browser with no login.
2. Build the CSV-export URL for the specific tab you want:
   `https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/export?format=csv&gid=<GID>`
   (the `<SPREADSHEET_ID>` and `<GID>` are both visible in the sheet's URL
   bar when that tab is open).
3. Open `data-source.js` and set:
   ```js
   const GOOGLE_SHEET_CSV_URL = "https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/export?format=csv&gid=<GID>";
   ```

The app will try the live URL first on every load and silently fall back to
`data/events.csv` if the fetch fails (private sheet, offline, etc.) — so it's
safe to set this and leave it; nothing breaks if the sheet later goes private.

## Features

- **Filters** (combine with AND): date range, free-text search (event /
  series / game / casino / notes), casino, event type / series, game type,
  special tags (bounty, seniors, turbo, …), buy-in / starting stack / blind
  level / S-Points / rake / guarantee ranges, time of day, days of
  tournament, hide restarts, late-registration-only, re-entries-only
- **Live stats**: event count and total buy-ins recompute as you filter
- **Sortable table** — click any column header to sort, click again to
  reverse
- **Detail popup** — click the "i" button on any row for the full record
  (series, rake, special tags, notes, and a link to the structure sheet PDF
  when available)
- **Selection + export** — check events to build a shortlist (persisted in
  `localStorage`, survives refresh and filter changes), then "Export
  selected to CSV" to download them
- **Mobile layout** — below 768px the table becomes a stacked card list

## File structure

```
index.html       Markup shell (header/stats, filter bar, table, modal)
styles.css       All styling, including the @768px mobile card layout
data-source.js   CSV parsing + loadEvents() (live-Sheet-then-bundled-CSV)
app.js           App state, filtering, rendering, selection/export, modal
data/events.csv  Bundled dataset (replace to update)
```
