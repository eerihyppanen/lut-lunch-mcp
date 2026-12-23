# LUT Lunch menu history (data branch)

This branch holds the daily lunch menu history used by
[lut-lunch-mcp](https://github.com/eerihyppanen/lut-lunch-mcp). It is written automatically by
the `Collect history` GitHub Actions workflow on `main`. The only edits by hand are the corrections
listed below.

## Contents

| Path | What it is |
|---|---|
| `days/YYYY/MM/YYYY-MM-DD.json` | One file per day: every restaurant's menu, or why it had none (weekend, holiday, failed collection). The source of truth. The MCP server reads the days it needs. |
| `history.json` | All days combined, regenerated on every run: the whole dataset in one readable file. |
| `stats.json` | A compact index of every dish served (each distinct dish once, days referring to it by number), regenerated on every run. The MCP server reads it for statistics and to know which days are recorded. |

All files carry `"schema": 1`. The day files and `history.json` are described in
[the phase 2 design](https://github.com/eerihyppanen/lut-lunch-mcp/blob/main/docs/specs/2026-10-24-phase-2-history-design.md#4-data-format),
`stats.json` in
[the phase 3 design](https://github.com/eerihyppanen/lut-lunch-mcp/blob/main/docs/specs/2026-10-26-phase-3-remote-design.md#41-statsjson).

Since 0.3.3 a day without a menu can also have a `closed` field: the restaurant announced that it was
closed, with the first and last day of the break in `from` and `through` (both `null` when it gave no
dates). The field is described in
[the 0.3.3 design](https://github.com/eerihyppanen/lut-lunch-mcp/blob/main/docs/specs/2026-12-22-v0.3.3-closures-design.md#design).

## Corrections

- 2026-12-23: Yolo's closure notices had been recorded as dishes on 2026-10-31 and 2026-12-18. The
  first is now a public holiday; the second and the recorded days after it are closed for the
  break of 2026-12-18 to 2027-01-10.

## Sources and attribution

Menus by [Kampusravintolat](https://www.kampusravintolat.fi/) (LUT Buffet),
[Compass Group / Food & Co](https://www.compass-group.fi/ravintolat-ja-ruokalistat/foodco/kaupungit/lappeenranta/bistro-skinnarila/)
(Bistro Skinnarila) and [Aalef](https://www.aalef.fi/) (Yolo); collected by lut-lunch-mcp.
Only what the server needs is stored: dish and course names, prices, diet labels and allergens.

Diet and allergen labels come from the restaurants and can change. People with allergies should
confirm at the restaurant.

History starts on the first day the collector ran; the restaurants' own sites do not publish past
menus.
