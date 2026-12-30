# Timesheet auto conversion

A web app that converts a work log spreadsheet into the SAP ZDA upload file. It runs entirely in
the browser: no backend, and no data is sent anywhere.

**Status:** designed and planned, not built yet.

## Planned features

- Read the `Log` and `Codes` sheets of the work log, including rows hidden by a filter.
- Calculate hours from From/To, rounded up to 0.5.
- Merge entries with the same date and task, hand "Spread" hours to other work, and top up days
  to 8 h.
- Split a row over 4 h into rows of at most 4 h.
- Warn about weekends, and block the download if a row has no charge code.
- Write the upload file from a template without changing its styles.
- Edit the rules on a settings screen, with JSON export and import.

## Documents

- [Design](docs/superpowers/specs/2026-12-29-timesheet-conversion-design.md)
- [Implementation plan](docs/superpowers/plans/2026-12-29-timesheet-conversion.md)

## Data

Real spreadsheets are never committed. `.gitignore` excludes `*.xlsx`, `*.xlsm` and the local
reference folder.
