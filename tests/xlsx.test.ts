import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { readSheet } from '../src/core/xlsx';
import { makeXlsx } from './fixtures';

/** Rewrites or adds parts of a fixture, for XML that makeXlsx does not produce. */
function patch(bytes: Uint8Array, parts: Record<string, (xml: string) => string>): Uint8Array {
  const files = unzipSync(bytes);
  for (const [path, edit] of Object.entries(parts)) {
    files[path] = strToU8(edit(files[path] ? strFromU8(files[path]) : ''));
  }
  return zipSync(files);
}

const SHEET1 = 'xl/worksheets/sheet1.xml';

describe('readSheet', () => {
  it('reads strings and numbers by row and column', () => {
    const s = readSheet(makeXlsx({ Log: [['Date', 'Details'], [46357, 'Task A']] }), 'Log');
    expect(s.get(2)!.get('A')).toBe(46357);
    expect(s.get(2)!.get('B')).toBe('Task A');
  });

  it('includes hidden rows', () => {
    const bytes = patch(makeXlsx({ Log: [['Date'], [46357]] }), {
      [SHEET1]: (xml) => xml.replace('<row r="2">', '<row r="2" hidden="1">'),
    });
    expect(readSheet(bytes, 'Log').get(2)!.get('A')).toBe(46357);
  });

  it('reads shared strings', () => {
    const bytes = patch(makeXlsx({ Log: [[0]] }), {
      [SHEET1]: (xml) =>
        xml.replace(
          '<c r="A1"><v>0</v></c>',
          '<c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c>',
        ),
      'xl/sharedStrings.xml': () =>
        '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<si><t>Task A</t></si><si><r><t>Task </t></r><r><t>B</t></r></si></sst>',
    });
    const row = readSheet(bytes, 'Log').get(1)!;
    expect(row.get('A')).toBe('Task A');
    expect(row.get('B')).toBe('Task B');
  });

  it('reads formula strings and leaves out empty cells', () => {
    const bytes = patch(makeXlsx({ Log: [[0]] }), {
      [SHEET1]: (xml) =>
        xml.replace('<c r="A1"><v>0</v></c>', '<c r="A1" t="str"><f>"x"</f><v>x</v></c><c r="B1" s="1"/>'),
    });
    const row = readSheet(bytes, 'Log').get(1)!;
    expect(row.get('A')).toBe('x');
    expect(row.has('B')).toBe(false);
  });

  it('reads the sheet with the given name, not the first', () => {
    const s = readSheet(makeXlsx({ Other: [['wrong']], Log: [['Task A']] }), 'Log');
    expect(s.get(1)!.get('A')).toBe('Task A');
  });

  it('rejects malformed XML inside the file', () => {
    const bytes = patch(makeXlsx({ Log: [['Task A'], ['Task B']] }), {
      [SHEET1]: (xml) => xml.slice(0, xml.indexOf('<row r="2">')),
    });
    expect(() => readSheet(bytes, 'Log')).toThrow('not an Excel (.xlsx) file');
  });

  it('names the missing sheet', () => {
    expect(() => readSheet(makeXlsx({ Other: [] }), 'Log')).toThrow('Sheet "Log" not found');
  });

  it('rejects a file that is not xlsx', () => {
    expect(() => readSheet(new Uint8Array([1, 2, 3]), 'Log')).toThrow('not an Excel (.xlsx) file');
  });

  it('rejects a zip that is not xlsx', () => {
    const zip = zipSync({ 'note.txt': strToU8('hello') });
    expect(() => readSheet(zip, 'Log')).toThrow('not an Excel (.xlsx) file');
  });
});
