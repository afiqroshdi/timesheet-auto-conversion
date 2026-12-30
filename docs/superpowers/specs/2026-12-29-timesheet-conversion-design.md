# Timesheet conversion web app: design

Date: 2026-12-29. Status: approved.

## Intent

Turn the work log `Zeiterfassung_v3.xlsx` into the SAP ZDA upload file, in the browser, without
the monthly manual preparation. The data stays on the machine.

## Goals

- Load the log, review the result, download a valid upload file.
- Rules are editable, saved in the browser, with JSON export and import.
- The upload file keeps the structure of the working template.
- A modern liquid glass look.

## Non-goals and anti-goals

- No backend, accounts or upload to SAP.
- No editing of the work log in the app.
- Failure: data sent anywhere, styles rewritten in the upload file, a row without a charge code
  in a downloaded file, real spreadsheets in git, or glass effects that make the tables hard to read.

## Constraints

- Everything runs in the browser. No external fonts, scripts, images or analytics.
- Conversion logic is separate from the UI and has unit tests.
- Real spreadsheets stay out of git. Test fixtures are made up.

## Approaches

| Approach | Trade-off |
|---|---|
| **A. TypeScript, Vite, small zip library (chosen)** | Only rows and shared strings are rewritten, so styles stay byte for byte. The app reads the XML itself. |
| B. Spreadsheet library | Less code, but it rewrites styles. The request rules that out. |
| C. One hand-written HTML file | No build step, but the logic is awkward to unit test. |

## Input

- `Log` sheet: header on row 4, data from row 5. A Date, B Day, C Project, D Details, E From, F To.
  Times are day fractions.
- A blank Date repeats the one above. Rows hidden by a filter are included.
- `Codes` sheet: header on row 4. A Task, B Charge code, C Type, D BT Id, E Description, F Remark,
  G Kind (Work, Spread, Leave, Holiday), H Status.
- Task matching ignores case. An empty description falls back to the Details text.
- Hours come from From and To, rounded up to 0.5. Cached formula values are not used.
- An entry without times is skipped with a warning.

## Rules

| Rule | Behaviour |
|---|---|
| Date range | Only entries inside the range are converted. |
| Merge | Same date, charge code, BT Id and description become one row. |
| Spread | The row is not uploaded. Its hours go to other work that day. |
| Top-up | A day with at least 6 h logged is raised to 8 h on the longest work entry. On/off, both numbers editable. A tie goes to the first entry. Leave and holidays are never topped up. |
| Weekends | Each one is warned about and can be included or excluded. |
| Split | A row over 4 h has a Split button, because only some charge codes have the limit. It turns the row into rows of at most 4 h: 7 h becomes 4 + 3, and 9 h becomes 4 + 4 + 1. All other fields are copied. Split runs after merge and top-up, so the day total does not change. It can be undone. |
| Missing charge code | The download is blocked. This includes a task that is not in `Codes`. |

How Spread hours are shared follows the workbook's `Calc` sheet.

## Output

- The template is the December upload file. The user picks it once and the browser remembers it.
- Sheet `ZDA`, columns A to Q, shared strings. Dates are text `DD.MM.YYYY` with style `s="1"`.
- A date, B type, C BT Id, H charge code, K description, L hours (number), P charge code, Q remark.
  All other cells are empty shared strings.

## Screens

```
  Convert                                  Settings
 +--------------------------------------+ +----------------------------+
 | [ Convert | Settings ]               | | Top-up      (on)  6 h  8 h |
 |--------------------------------------| | Merge       (on)           |
 | Drop log file      Template: loaded  | | Date range defaults        |
 | From [ 01.12 ]  To [ 31.12 ]         | | [ Export JSON ] [ Import ] |
 |--------------------------------------| +----------------------------+
 | ! 2 weekend days   [include] [skip]  |
 | Date   Task      Code   Hours        |
 | ...    ...       ...    7   [Split]  |
 |--------------------------------------|
 | 23 days, 184 h          [ Download ] |
 +--------------------------------------+
```

## Look

- Liquid glass: translucent, blurred panels with a bright edge highlight and soft depth, over a
  slowly shifting colour background. Rounded shapes, pill buttons and a floating tab bar.
- Refraction at panel edges where the browser supports it (Chromium). Elsewhere, plain blur.
- Tables sit on a more opaque layer so numbers stay readable. Text contrast meets WCAG AA.
- Light and dark follow the system. Reduced motion and reduced transparency are respected.

## Testing

- Unit tests for parsing, rounding, each rule and the output XML, on made-up fixtures.
- A December 2026 comparison reads the local reference files and is skipped if they are absent.
- Known difference: on 16 December the rules put the 0.5 h top-up on the longest entry (2 to 2.5 h).
  The manual output put it on the second longest (1.5 to 2 h). The rule stays.
- Tests run only after the owner agrees.

## Left to the builder

Module layout, zip library choice, colour palette and exact glass values.
