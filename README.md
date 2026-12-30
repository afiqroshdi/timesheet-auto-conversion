# Timesheet auto conversion

A web app that converts a work log spreadsheet into the SAP ZDA upload file. It runs entirely in
the browser: no backend, and no data is sent anywhere.

## Online

<https://afiqroshdi.github.io/timesheet-auto-conversion/>

Every push to `main` builds and publishes the site. Your files still stay in your browser.

## Run

Needs Node.js 22.22.2 or later in the 22 line, 24.15 or later in the 24 line, or 26 or later.

```sh
npm install
npm run dev
```

Open the address that the command prints.

| Command | Purpose |
|---|---|
| `npm run build` | Type check and build into `dist/` |
| `npm run preview` | Serve the built app |
| `npm test` | Run the tests |

## Use

1. **Work log:** drop it on the page or pick it. It is an `.xlsx` file with two sheets, each with
   its data from row 5:
   - `Log`: A Date, D Details, E From, F To. A blank date repeats the one above. Rows hidden by a
     filter are included.
   - `Codes`: A Task, B Charge code, C Type, D BT Id, E Description, F Remark, G Kind (`Work`,
     `Spread`, `Leave` or `Holiday`).
2. **Upload template:** pick a filled ZDA upload file, for example last month's. A template without
   data rows is refused. You pick it once: the browser remembers it.
3. Check the date range, the warnings and the rows. Then press **Download**.

## Rules

- **Date range:** the month of the latest log entry, unless you set other dates.
- **Hours:** To minus From, rounded up to 0.5 for each log entry. An entry without a date or time,
  or with To not after From, is skipped with a warning.
- **Overlap:** two entries on one date with overlapping times get a warning. Both are still converted.
- **Task match:** the Details text is matched to a task in `Codes`, ignoring case.
- **Merge:** rows with the same date, charge code, BT Id and description become one row.
- **Spread:** an entry of kind `Spread` is not uploaded. The top-up gives its hours to other work
  on that day. You are warned about hours that are not covered.
- **Top-up:** a day with at least 6 h logged is raised to 8 h on its longest work row. Leave and
  holiday rows are never raised.
- **Weekends:** each weekend day is listed. You can include or exclude it.
- **Split:** a row over 4 h has a **Split** button. It makes rows of at most 4 h, and can be undone.
- **Missing charge code:** the download is blocked until every row has one.

On the **Settings** screen you can switch merge, spread and top-up off, change the two top-up
numbers and set a default date range. Settings can be exported and imported as JSON.

## Data

- Your files are read in the browser. The built app also blocks network connections with a Content
  Security Policy.
- The settings and the upload template are kept in the browser's local storage. The template holds
  the data of the file you picked.
- Real spreadsheets are never committed. `.gitignore` excludes `*.xlsx`, `*.xlsm` and the local
  reference folder.

## Tests

The tests use made-up data. One more test compares December 2026 against local reference files in
`reference for claude/`, and is skipped when they are absent.

## Documents

- [Design](docs/superpowers/specs/2026-12-29-timesheet-conversion-design.md)
- [Implementation plan](docs/superpowers/plans/2026-12-29-timesheet-conversion.md)
