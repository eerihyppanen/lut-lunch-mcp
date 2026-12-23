# Changelog

All notable changes to this project. Versions follow [semantic versioning](https://semver.org).

## 0.3.3 (2026-12-23)

### Added

- Closures: when a restaurant announces that it is closed, `get_menu` and `find_dishes` give the
  reason `closed`, with `closed_from` and `closed_through` when it announced the dates. Yolo's
  breaks show on every day they cover, holidays and weekends included, however far ahead.

### Fixed

- Yolo's closure notices are no longer read as dishes. "Closed; we will reopen on January 11" was
  offered as a vegetarian lunch, and the days counted as open in the history and statistics.
- Only Yolo's own section of the page is read. Days listed by another restaurant on the same page
  were taken for Yolo's. If Yolo's section is missing, that is reported as a source error.
- The recorded history is corrected: Yolo was closed on 2026-10-31 and from 2026-12-18.

### Changed

- History day files can carry a `closed` field with the dates of a closure. The schema version is
  unchanged: versions before 0.3.3 ignore the field and show "nothing listed for this day".

## 0.3.2 (2026-11-14)

### Fixed

- Yolo while closed (e.g. over Christmas): a page that lists no serving days at all now reads as
  "not published yet" and is recorded as nothing listed, instead of a source error every day and
  a failing collection. Day headings whose dates can't be read, or a page without its menu
  sections, are still a source error.
- LUT Buffet: an unexpected response from the menu list is reported as a source error instead of
  silently reading as "nothing published".
- An empty allergen list from LUT Buffet's source counts as unknown, not as "checked and free of
  all 14": unknown is never safe.
- `stats.json` is validated more strictly (dates, their order, first and last date, duplicate
  restaurants), and a restaurant or diet label this version doesn't know is skipped instead of
  making the history unavailable. Statistics grouped by month can no longer hang on an invalid
  date.
- Remote server: a failing rate-limit binding no longer turns requests into errors.
- Releases: the post-deploy smoke test checks that the new version is the one serving, and the
  deploy workflow only deploys from `main` and version tags.

### Changed

- Dependencies updated within their ranges (MCP SDK 1.32.2 and development tools); the runtime
  dependencies have no known vulnerabilities.

## 0.3.1 (2026-10-26)

### Fixed

- Remote server: the rate limit is 600 requests per minute per client address instead of 60.
  Claude and ChatGPT connectors call from their vendors' shared servers, so one address carries
  everyone using the same assistant, and 60 could have blocked them all at busy times.
- Remote server: each request gets its own requests to the menu sources and history, sharing only
  the cache, so a request can no longer hang waiting for a download another request started.
- README: rebuild the history files by deleting `history.json` only.

## 0.3.0 (2026-10-26)

### Added

- Remote server on Cloudflare Workers: add `https://lut-lunch-mcp.eerihyppanen-lut-lunch-mcp.workers.dev/mcp` as a connector in Claude or
  ChatGPT, no install. Same four tools.
- The Worker starts the daily history collection at 06:30, 08:30 and 10:30 UTC, within seconds
  instead of GitHub's hours-late schedule (which stays as a backup).

## 0.2.2 (2026-10-26)

### Changed

- The server reads the day files it needs and a compact `stats.json` index instead of the whole
  `history.json`, so past days and `menu_stats` need far less downloading and work; `menu_stats`
  over three years of history takes a few milliseconds.
- The collector also writes `stats.json` to the data branch.
- `LUT_LUNCH_HISTORY_URL` now names the data branch base URL; a URL ending in `history.json` still
  works.

## 0.2.1 (2026-10-25)

### Fixed

- In the evening, when Yolo's page has already moved on to the next days, today shows the menu
  recorded that morning instead of "weekend" or "nothing listed".
- A past day whose collection failed is fetched live again while the source still lists it.
- A past day that can't be answered because the history download failed now says
  `history_unavailable` instead of blaming the restaurant's source.
- `menu_stats` checks that `from` is not after `to` before downloading the history, and no
  longer prints an empty line when no group falls in the period.
- The history download no longer delays today's menus when past days are asked for too; both
  are fetched in parallel.

### Changed

- The collector also runs at 08:30 UTC and fills in menus missing from earlier days of the week,
  since GitHub can skip scheduled runs (only days with a recovered menu, from the first recorded
  day on). It updates `history.json` incrementally.
- The collector records "not published yet" as nothing listed and a date the source no longer
  covers as not collected, so the history needs no interpretation when read.

## 0.2.0 (2026-10-24)

### Added

- Menu history: a daily GitHub Actions collector records every restaurant's menu (or why it had
  none) to the `data` branch, and the server downloads it on demand (`LUT_LUNCH_HISTORY_URL`
  overrides the location).
- `menu_stats` tool: how often and when dishes matching a word or diet were served, counts per
  restaurant, month or weekday, and the most common dishes.
- `get_menu` and `find_dishes` answer past dates from the recorded history.

## 0.1.1 (2026-10-24)

### Fixed

- Yolo dishes with allergen codes in their name, e.g. "Suklaamousse/suklaakakku(L,MU)", now count as
  containing those allergens (here: egg).
- A source that answers with data the server can't read (for example after a site redesign) is now
  reported as `source_error` instead of `source_unavailable`, and no longer says "try again later".
- `find_dishes` names the public holiday for days without data (`holiday_name`), as `get_menu`
  already did.
- `list_restaurants` reports LUT Buffet's allergen coverage as `partial`: most dishes have a full
  list, some have none.
- Dates accept `Today` / `tomorrow` regardless of case and spaces, and only years 2000–2100.

### Changed

- "Today" is computed from date parts instead of relying on one locale's date format.
- Development: tests no longer print the server's expected outage logs; the core lint rule also
  blocks bare Node imports and Node globals; `npm version` keeps `src/version.ts` in sync.

## 0.1.0 (2026-10-23)

First release: a local stdio MCP server for LUT University Skinnarila campus lunch menus
(LUT Buffet, Bistro Skinnarila, Yolo) with the tools `get_menu`, `find_dishes` and
`list_restaurants`.
