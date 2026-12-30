# Timesheet Conversion Web App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A browser-only app that turns `Zeiterfassung_v3.xlsx` into the SAP ZDA upload file.

**Architecture:** Pure logic in `src/core/` (read xlsx, parse, convert, split, write), UI in `src/ui/` on top. The writer replaces only the rows and shared strings of a template upload file; every other zip entry is copied unchanged.

**Tech Stack:** TypeScript, Vite, fflate (zip), Vitest with the jsdom environment (`DOMParser`). No UI framework.

**Spec:** `docs/superpowers/specs/2026-12-29-timesheet-conversion-design.md`

## Global Constraints

- **Ask the owner before every test run, commit and push.** The run and commit steps below wait for that answer.
- Everything runs in the browser. No external fonts, scripts, images or analytics.
- `src/core/` imports nothing from `src/ui/` and touches no `window`, `document` or `localStorage`.
- Real spreadsheets never go in git. Fixtures and examples in tests are made up. No real task names or charge codes in code or tests.
- Hours round up to 0.5 per log entry. Cached formula values are never used.
- Split maximum is 4 h.
- A download is impossible while any row has no charge code.

## Review Focus

1. `To` at or before `From` (work past midnight): the entry is skipped with a warning, never negative hours. (Task 2)
2. A date typed as text: warning, and the blank-date rows below it must not take the earlier date. (Task 2)
3. The wrong file picked as log or template: a readable message, not a crash. (Tasks 1, 5)
4. The header-only `ZDA Upload Template.xlsx` picked as template: refused, because it lacks the text date style. (Task 5)
5. `&`, `<`, `>` in a description: escaped, the file still opens. (Task 5)

## File Structure

| File | Responsibility |
|---|---|
| `src/core/types.ts` | Shared types |
| `src/core/xlsx.ts` | Read a sheet from xlsx bytes |
| `src/core/parse.ts` | `Log` and `Codes` sheets to typed data |
| `src/core/convert.ts` | Rules: range, merge, spread, top-up, weekends, missing code |
| `src/core/split.ts` | Split rows over 4 h |
| `src/core/writeUpload.ts` | Build the upload file from the template |
| `src/core/settings.ts` | Defaults and JSON import validation |
| `src/ui/storage.ts` | `localStorage` for settings and template |
| `src/ui/convertPage.ts`, `src/ui/settingsPage.ts` | The two screens |
| `src/main.ts`, `index.html`, `src/ui/glass.css` | Shell and look |
| `tests/fixtures.ts` | Builds made-up xlsx bytes |

---

### Task 1: Project setup and xlsx reader

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `src/core/xlsx.ts`, `tests/fixtures.ts`, `tests/xlsx.test.ts`
- Modify: `.gitignore` (add `node_modules/`, `dist/`)

**Interfaces:**
- Produces:
  - `type Cell = string | number | null`
  - `readSheet(bytes: Uint8Array, sheetName: string): Map<number, Map<string, Cell>>` (row number, then column letter)
  - `sheetPath(files: Record<string, Uint8Array>, sheetName: string): string`
  - `makeXlsx(sheets: Record<string, Cell[][]>): Uint8Array` in `tests/fixtures.ts`; strings are written as `inlineStr`, as in the real log.

- [ ] **Step 1: Set up.** `npm init -y`, `npm install fflate`, `npm install -D typescript vite vitest jsdom`. Scripts: `dev`, `build` (`tsc --noEmit && vite build`), `preview`, `test` (`vitest run`). `vite.config.ts` sets `base: './'` and `test.environment: 'jsdom'`.

- [ ] **Step 2: Write the failing test**

```ts
it('reads strings and numbers by row and column', () => {
  const s = readSheet(makeXlsx({ Log: [['Date', 'Details'], [46357, 'Task A']] }), 'Log');
  expect(s.get(2)!.get('A')).toBe(46357);
  expect(s.get(2)!.get('B')).toBe('Task A');
});
it('includes hidden rows', () => { /* fixture row with hidden="1" is present in the result */ });
it('reads shared strings', () => { /* t="s" cell resolves to its text */ });
it('names the missing sheet', () => {
  expect(() => readSheet(makeXlsx({ Other: [] }), 'Log')).toThrow('Sheet "Log" not found');
});
it('rejects a file that is not xlsx', () => {
  expect(() => readSheet(new Uint8Array([1, 2, 3]), 'Log')).toThrow('not an Excel (.xlsx) file');
});
```

- [ ] **Step 3: Run** `npx vitest run tests/xlsx.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement** with `unzipSync` and `DOMParser`. Find the sheet through `xl/workbook.xml` and its rels. Handle `t="s"`, `t="inlineStr"`, `t="str"` and numbers.
- [ ] **Step 5: Run again.** Expected: PASS.
- [ ] **Step 6: Commit** `feat: read xlsx sheets`

### Task 2: Parse the log and codes

**Files:**
- Create: `src/core/types.ts`, `src/core/parse.ts`, `tests/parse.test.ts`

**Interfaces:**
- Consumes: `readSheet`
- Produces:

```ts
export type Kind = 'Work' | 'Spread' | 'Leave' | 'Holiday';
export interface LogEntry { row: number; date: string /* YYYY-MM-DD */; details: string; hours: number; }
export interface Code { task: string; chargeCode: string; type: string; btId: string; description: string; remark: string; kind: Kind; }
export interface Warning { row?: number; date?: string; message: string; }
export function parseWorkbook(bytes: Uint8Array): { entries: LogEntry[]; codes: Map<string, Code>; warnings: Warning[] };
export function roundHours(from: number, to: number): number; // day fractions
export const taskKey = (name: string): string => name.trim().toLowerCase();
```

Columns: `Log` data from row 5, A Date (Excel serial, epoch 1899-12-30), D Details, E From, F To. `Codes` data from row 5, A to G as in the spec; H is ignored. Numeric BT Id becomes a string. An empty or unknown kind is `Work`.

- [ ] **Step 1: Write the failing tests**

```ts
it('rounds up to half an hour', () => {
  expect(roundHours(9 / 24, 9.5 / 24)).toBe(0.5);
  expect(roundHours(9 / 24, (9 * 60 + 31) / 1440)).toBe(1);
  expect(roundHours(0.375, 0.7083333333333334)).toBe(8); // no float drift to 8.5
});
it('repeats the date above a blank date', () => { /* two rows, second blank: same ISO date */ });
it('skips an entry without times and warns', () => { /* message 'No time' */ });
it('skips To at or before From and warns', () => { /* message 'Check time' */ });
it('warns on a text date and does not carry the earlier date past it', () => {
  // rows: 46357, then "1.12.", then blank date. Only the first is an entry; two warnings, 'Date?'
});
it('matches tasks ignoring case', () => { expect(codes.get(taskKey('TASK a'))!.chargeCode).toBe('X-1'); });
```

Fully empty rows are ignored silently.

- [ ] **Step 2: Run** `npx vitest run tests/parse.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `roundHours` rounds to whole minutes first (`Math.round((to - from) * 1440)`), then `Math.ceil(minutes / 30) / 2`.
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: parse work log and codes`

### Task 3: Conversion rules

**Files:**
- Create: `src/core/convert.ts`, `src/core/settings.ts`, `tests/convert.test.ts`, `tests/settings.test.ts`

**Interfaces:**
- Consumes: `parseWorkbook` output, `taskKey`
- Produces:

```ts
export interface Settings {
  from: string | null; to: string | null; // null = month of the latest log entry
  merge: boolean; spread: boolean;
  topUp: { enabled: boolean; minLogged: number; target: number };
  excludedWeekends: string[]; // ISO dates
}
export const DEFAULT_SETTINGS: Settings; // null, null, true, true, {true, 6, 8}, []
export function parseSettings(json: string): Settings; // throws Error on bad input

export interface OutputRow { id: string; date: string; type: string; btId: string; chargeCode: string;
  description: string; remark: string; hours: number; kind: Kind; task: string; }
export interface ConvertResult { rows: OutputRow[]; warnings: Warning[];
  weekends: string[]; missing: string[]; from: string; to: string; }
export function convert(entries: LogEntry[], codes: Map<string, Code>, s: Settings): ConvertResult;
```

Behaviour, taken from the workbook's `Calc` sheet:

- Description is the code's description, or the Details text if empty.
- Type is the code's type. If empty: `B` with a BT Id, else `O`.
- Unknown task: kind `Work`, empty charge code, listed in `missing`. Spread tasks never count as missing while spread is on.
- Merge key and `id`: `date|chargeCode|btId|description`. Type, remark, kind and task come from the first entry. With merge off, `id` also ends with `|<log row>`.
- Rows keep the order of their first entry in the log.
- Spread on: Spread entries produce no row, but still count as logged hours.
- Top-up: if logged hours (all entries) >= `minLogged` and uploaded hours < `target`, add the difference to the longest `Work` row. A tie goes to the first. No `Work` row: no top-up.
- Spread hours reach other work only through the top-up. If a day has more Spread hours than the top-up added, warn `<n> h of Spread not given to other work` with the date.
- `weekends` lists Saturdays and Sundays in range that have entries, including excluded ones. Excluded dates produce no rows.

- [ ] **Step 1: Write the failing tests** (helper: `entry(date, details, hours)`)

| Test | Input on one day | Expected |
|---|---|---|
| merges same task | A 2, A 3 | one row, 5 h |
| merge off | A 2, A 3 | two rows with different `id` |
| spread through top-up | A 5, Spread 2 | A 8 h, no warning |
| spread left over | A 8, Spread 1 | A 8 h, warning `1 h of Spread` |
| below minimum | A 5.5 | 5.5 h |
| at minimum | A 6 | 8 h |
| longest work | A 2, B 4 | B 6 h |
| tie | A 3, B 3 | A 5 h, B 3 h |
| leave never topped | Leave 4, A 2 | Leave 4 h, A 4 h |
| leave only | Leave 6 | 6 h |
| top-up off | A 6 | 6 h |
| missing code | Unknown 2 | `missing` is `['Unknown']` |

Also: entries outside `from`/`to` are dropped; default range is the whole month of the latest entry; an excluded Saturday has no rows but is in `weekends`; `parseSettings(JSON.stringify(DEFAULT_SETTINGS))` equals the default; `parseSettings('{"merge":"yes"}')` and `parseSettings('x')` throw.

- [ ] **Step 2: Run** `npx vitest run tests/convert.test.ts tests/settings.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `parseSettings` fills absent fields from the default and rejects wrong types.
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: conversion rules and settings`

### Task 4: Split rows over 4 h

**Files:**
- Create: `src/core/split.ts`, `tests/split.test.ts`

**Interfaces:**
- Consumes: `OutputRow`
- Produces: `export const SPLIT_MAX = 4;` and `applySplits(rows: OutputRow[], splitIds: ReadonlySet<string>): OutputRow[]`. Parts keep the original `id`, so the UI can undo.

- [ ] **Step 1: Write the failing tests:** ids in the set turn 7 into `[4, 3]` and 9 into `[4, 4, 1]`; 4 stays `[4]`; an id not in the set stays 7; parts are consecutive and equal in all fields but `hours`; input is not mutated.
- [ ] **Step 2: Run** `npx vitest run tests/split.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** with `flatMap`.
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: split rows over four hours`

### Task 5: Write the upload file

**Files:**
- Create: `src/core/writeUpload.ts`, `tests/writeUpload.test.ts`
- Modify: `tests/fixtures.ts` (add `makeTemplate(): Uint8Array`, a `ZDA` sheet with the 17 headers, one data row with `s="1"` on A2, shared strings)

**Interfaces:**
- Consumes: `OutputRow`, `sheetPath`
- Produces: `checkTemplate(bytes: Uint8Array): void` (throws) and `writeUpload(template: Uint8Array, rows: OutputRow[]): Uint8Array`.

Exact output form:

```xml
<row r="2" spans="1:17"><c r="A2" s="1" t="s"><v>17</v></c><c r="B2" t="s"><v>18</v></c>...<c r="L2"><v>2</v></c>...</row>
```

- A date `DD.MM.YYYY`, B type, C BT Id, H charge code, K description, L hours, P charge code, Q remark. D, E, F, G, I, J, M, N, O point at the empty string `<si><t/></si>`.
- Keep row 1 and the 17 header strings. Append other strings in first-use order, row by row. Set `count` to all string cells and `uniqueCount` to the list length.
- Add `xml:space="preserve"` to strings with leading or trailing space.
- Set `<dimension ref="A1:Q{last}"/>`.
- Edit the XML as text (replace `sheetData` content), not through an XML serializer. Copy all other zip entries byte for byte.

- [ ] **Step 1: Write the failing tests:** row XML matches the form above; `count` and `uniqueCount` are right; `A&B <c>` round-trips through `readSheet`; `xl/styles.xml` bytes are unchanged; dimension updated; `checkTemplate` throws `not a ZDA upload file` without a `ZDA` sheet, and `use a filled upload file as template` when row 2 has no styled A cell; `writeUpload` throws `row without charge code` if any `chargeCode` is empty.
- [ ] **Step 2: Run** `npx vitest run tests/writeUpload.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** with `unzipSync` and `zipSync`.
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: write ZDA upload file`

### Task 6: User interface

**Files:**
- Create: `index.html`, `src/main.ts`, `src/ui/storage.ts`, `src/ui/convertPage.ts`, `src/ui/settingsPage.ts`, `tests/ui.test.ts`
- Modify: `vite.config.ts`

**Interfaces:**
- Consumes: everything above
- Produces:
  - `loadSettings(): Settings`, `saveSettings(s: Settings): void`, `loadTemplate(): Uint8Array | null`, `saveTemplate(b: Uint8Array): void` (base64 in `localStorage`; unreadable stored settings fall back to the default)
  - `renderConvertPage(root: HTMLElement): void`, `renderSettingsPage(root: HTMLElement): void`

Behaviour:

- Tabs switch pages by URL hash (`#convert`, `#settings`).
- Convert page: log file picker and drop zone, template picker (checked with `checkTemplate` before saving), From/To, include/exclude per weekend, warnings list, table (Date, Task, Charge code, Hours, Split), footer with day count, total hours and Download.
- A row over 4 h has a **Split** button. A split row has **Undo split** on its first part. Split choices reset when a new log is loaded.
- Download is disabled with a reason shown when: no template, no rows, or `missing` is not empty (list the task names).
- File name: `ZDA Upload <Month> <Year>.xlsx` from the range start, English month names.
- Settings page: merge, spread, top-up on/off and both numbers, default From/To, Export JSON, Import JSON (bad file shows the error, keeps current settings).
- All cell text is set with `textContent`, never `innerHTML`.
- The build adds `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'">` through a `transformIndexHtml` plugin with `apply: 'build'`.

- [ ] **Step 1: Write the failing tests** (jsdom, fixtures): a 7 h row shows `Split`, a click gives rows `4` and `3`, `Undo split` gives `7`; a missing code disables Download and names the task; settings survive `saveSettings` then `loadSettings`.
- [ ] **Step 2: Run** `npx vitest run tests/ui.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the pages with plain DOM calls.
- [ ] **Step 4: Run again,** then `npm run build`. Expected: PASS and no type errors.
- [ ] **Step 5: Commit** `feat: convert and settings screens`

### Task 7: Liquid glass look

**Files:**
- Create: `src/ui/glass.css`
- Modify: `index.html`, `src/main.ts`

**Interfaces:**
- Produces: classes `.glass` (panel), `.glass-solid` (table layer), `.pill` (button), `.tabbar`.

- [ ] **Step 1: Style.** Slowly drifting gradient background. `.glass`: translucent fill, `backdrop-filter: blur() saturate()`, bright inner edge, soft shadow, large radius. Floating `.tabbar`. System font stack. Edge refraction through an inline SVG `feDisplacementMap` filter, applied only when `CSS.supports('backdrop-filter', 'url(#x)')` and the browser is Chromium; otherwise plain blur.
- [ ] **Step 2: Accessibility.** Light and dark by `prefers-color-scheme`; no animation under `prefers-reduced-motion`; opaque panels under `prefers-reduced-transparency`; visible focus ring; `.glass-solid` text contrast at least 4.5:1 in both themes.
- [ ] **Step 3: Check** `npm run build` passes. Then ask the owner to look at `npm run preview`, or for permission to check in a browser.
- [ ] **Step 4: Commit** `feat: liquid glass look`

### Task 8: December 2026 comparison and README

**Files:**
- Create: `tests/december.test.ts`, `README.md`

**Interfaces:**
- Consumes: `parseWorkbook`, `convert`, `writeUpload`, `readSheet`, local files in `reference for claude/`

- [ ] **Step 1: Write the test.** `describe.skipIf(!existsSync(...))`. Assertions hold no real names or codes.
  - Rebuild: read the rows of the December upload file, pass them to `writeUpload` with that file as template, and expect `sheet1.xml` and `sharedStrings.xml` to equal the originals.
  - Compare: convert the log for `2026-12-01` to `2026-12-31`. Compare rows per date, ignoring order. Expect the only differing date to be `2026-12-16`, with two rows off by +0.5 and -0.5 h.
- [ ] **Step 2: Run** `npx vitest run`. Expected: PASS. Any other difference: stop and explain it to the owner, do not adjust the assertion.
- [ ] **Step 3: README.** How to run (`npm install`, `npm run dev`), which files to pick, the rules, that data stays in the browser.
- [ ] **Step 4: Commit** `test: compare December 2026 output`
