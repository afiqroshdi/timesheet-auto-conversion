// @ts-expect-error The project has no Node types, and two calls do not justify the dependency.
import { existsSync, readFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { convert, type OutputRow } from '../src/core/convert';
import { parseWorkbook } from '../src/core/parse';
import { DEFAULT_SETTINGS } from '../src/core/settings';
import { writeUpload } from '../src/core/writeUpload';
import { readSheet } from '../src/core/xlsx';

// Compares against real local files that are never committed. Failure messages must hold
// only dates, counts, positions and hour differences: never cell contents.

const DIR = 'reference for claude';
const LOG = `${DIR}/Zeiterfassung_v3.xlsx`;
const UPLOAD = `${DIR}/ZDA Upload December 2026.xlsx`;

const bytes = (path: string): Uint8Array => new Uint8Array(readFileSync(path));

type Row = Pick<
  OutputRow,
  'date' | 'type' | 'btId' | 'chargeCode' | 'description' | 'remark' | 'hours'
>;

/** The data rows of an upload file. */
function uploadRows(file: Uint8Array): Row[] {
  return [...readSheet(file, 'ZDA')]
    .filter(([number]) => number > 1)
    .map(([, cells]) => {
      const text = (column: string) => String(cells.get(column) ?? '');
      return {
        date: text('A').split('.').reverse().join('-'),
        type: text('B'),
        btId: text('C'),
        chargeCode: text('H'),
        description: text('K'),
        hours: Number(cells.get('L')),
        remark: text('Q'),
      };
    });
}

/** Position of the first differing character, -1 if equal. */
function firstDifference(a: string, b: string): number {
  if (a === b) return -1;
  let i = 0;
  while (a[i] === b[i]) i++;
  return i;
}

/** Everything that identifies a row apart from its hours. */
const key = (r: Row): string =>
  JSON.stringify([r.type, r.btId, r.chargeCode, r.description, r.remark]);

/**
 * Compares the rows of one date, ignoring order. `off` holds app minus manual hours of rows
 * that differ only in hours, `onlyApp` and `onlyManual` the hours of rows without a partner.
 */
function compare(app: Row[], manual: Row[]) {
  const appLeft = [...app];
  const onlyManual = manual.filter((m) => {
    const i = appLeft.findIndex((a) => key(a) === key(m) && a.hours === m.hours);
    if (i >= 0) appLeft.splice(i, 1);
    return i < 0;
  });

  const off: number[] = [];
  const unpaired: number[] = [];
  for (const m of onlyManual) {
    const i = appLeft.findIndex((a) => key(a) === key(m));
    if (i < 0) unpaired.push(m.hours);
    else off.push(appLeft.splice(i, 1)[0].hours - m.hours);
  }
  return { off: off.sort((a, b) => a - b), onlyApp: appLeft.map((a) => a.hours), onlyManual: unpaired };
}

describe.skipIf(!existsSync(LOG) || !existsSync(UPLOAD))('December 2026 reference files', () => {
  it('rebuilds the upload file from its own rows', () => {
    const template = bytes(UPLOAD);
    const rows = uploadRows(template).map(
      (r): OutputRow => ({ ...r, id: '', task: '', kind: 'Work' }),
    );
    expect(rows.length).toBeGreaterThan(0);

    const before = unzipSync(template);
    const after = unzipSync(writeUpload(template, rows));
    for (const path of ['xl/worksheets/sheet1.xml', 'xl/sharedStrings.xml']) {
      expect(firstDifference(strFromU8(after[path]), strFromU8(before[path])), path).toBe(-1);
    }
  });

  it('matches the manual upload except for the known top-up on 16 December', () => {
    const { entries, codes } = parseWorkbook(bytes(LOG));
    const settings = { ...DEFAULT_SETTINGS, from: '2026-12-01', to: '2026-12-31' };
    const app = convert(entries, codes, settings).rows;
    const manual = uploadRows(bytes(UPLOAD));

    const dates = [...new Set([...app, ...manual].map((r) => r.date))].sort();
    const differences = dates.flatMap((date) => {
      const on = (rows: Row[]) => rows.filter((r) => r.date === date);
      const result = compare(on(app), on(manual));
      const same = !result.off.length && !result.onlyApp.length && !result.onlyManual.length;
      return same ? [] : [{ date, ...result }];
    });

    expect(differences).toEqual([
      { date: '2026-12-16', off: [-0.5, 0.5], onlyApp: [], onlyManual: [] },
    ]);
  });
});
