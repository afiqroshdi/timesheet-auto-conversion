import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { OutputRow } from '../src/core/convert';
import { checkTemplate, writeUpload } from '../src/core/writeUpload';
import { readSheet } from '../src/core/xlsx';
import { makeTemplate, makeXlsx, TEMPLATE_HEADERS } from './fixtures';

const row = (over: Partial<OutputRow> = {}): OutputRow => ({
  id: 'x',
  date: '2026-03-05',
  type: 'B',
  btId: '100',
  chargeCode: 'CODE-1',
  description: 'Made-up work',
  remark: 'Note',
  hours: 2,
  kind: 'Work',
  task: 'Made-up work',
  ...over,
});

const part = (bytes: Uint8Array, path: string) => strFromU8(unzipSync(bytes)[path]);
const sheet = (bytes: Uint8Array) => part(bytes, 'xl/worksheets/sheet1.xml');
const strings = (bytes: Uint8Array) => part(bytes, 'xl/sharedStrings.xml');

/** The made-up template with one text replacement in one part. */
function edited(path: string, find: string | RegExp, replace: string): Uint8Array {
  const files = unzipSync(makeTemplate());
  files[path] = strToU8(strFromU8(files[path]).replace(find, replace));
  return zipSync(files);
}

// Shared string index per column A to Q; L is the number.
const rowXml = (r: number, indices: number[], hours: number) => {
  const cells = [...'ABCDEFGHIJKLMNOPQ'].map((c, i) => {
    if (c === 'L') return `<c r="L${r}"><v>${hours}</v></c>`;
    const style = c === 'A' ? ' s="1"' : '';
    return `<c r="${c}${r}"${style} t="s"><v>${indices[i < 11 ? i : i - 1]}</v></c>`;
  });
  return `<row r="${r}" spans="1:17">${cells.join('')}</row>`;
};

describe('writeUpload', () => {
  const rows = [row(), row({ btId: '', type: 'O', description: 'Other', remark: '', hours: 0.5 })];

  it('replaces only the data rows and the dimension', () => {
    const template = makeTemplate();
    const before = sheet(template);
    const header = before.match(/<row r="1".*?<\/row>/)![0];

    // Strings: 17 date, 18 B, 19 100, 20 empty, 21 code, 22 description, 23 Note, 24 O, 25 Other
    const first = rowXml(2, [17, 18, 19, 20, 20, 20, 20, 21, 20, 20, 22, 20, 20, 20, 21, 23], 2);
    const second = rowXml(3, [17, 24, 20, 20, 20, 20, 20, 21, 20, 20, 25, 20, 20, 20, 21, 20], 0.5);

    expect(sheet(writeUpload(template, rows))).toBe(
      before
        .replace('A1:Q2', 'A1:Q3')
        .replace(/<sheetData>.*<\/sheetData>/, `<sheetData>${header}${first}${second}</sheetData>`),
    );
  });

  it('keeps the headers, appends strings in first-use order and counts them', () => {
    const template = makeTemplate();
    const head = strings(template).split('<sst')[0];
    const appended = ['05.03.2026', 'B', '100', null, 'CODE-1', 'Made-up work', 'Note', 'O', 'Other'];
    const body = [...TEMPLATE_HEADERS, ...appended]
      .map((s) => (s === null ? '<si><t/></si>' : `<si><t>${s}</t></si>`))
      .join('');

    expect(strings(writeUpload(template, rows))).toBe(
      `${head}<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="49" uniqueCount="26">${body}</sst>`,
    );
  });

  it('escapes markup characters and preserves outer spaces', () => {
    const out = writeUpload(makeTemplate(), [row({ description: 'A&B <c>', remark: ' pad ' })]);

    expect(strings(out)).toContain('<si><t>A&amp;B &lt;c&gt;</t></si>');
    expect(strings(out)).toContain('<si><t xml:space="preserve"> pad </t></si>');
    const read = readSheet(out, 'ZDA').get(2)!;
    expect(read.get('K')).toBe('A&B <c>');
    expect(read.get('Q')).toBe(' pad ');
  });

  it('copies every other zip entry unchanged', () => {
    const template = makeTemplate();
    const before = unzipSync(template);
    const after = unzipSync(writeUpload(template, rows));
    const changed = ['xl/worksheets/sheet1.xml', 'xl/sharedStrings.xml'];

    expect(Object.keys(after)).toEqual(Object.keys(before));
    expect(after['xl/styles.xml']).toEqual(before['xl/styles.xml']);
    for (const path of Object.keys(before).filter((p) => !changed.includes(p))) {
      expect(after[path]).toEqual(before[path]);
    }
  });

  it('refuses a row without a charge code', () => {
    expect(() => writeUpload(makeTemplate(), [row(), row({ chargeCode: '' })])).toThrow(
      'row without charge code',
    );
  });
});

describe('checkTemplate', () => {
  const sheetFile = 'xl/worksheets/sheet1.xml';

  it('accepts a filled upload file', () => {
    expect(() => checkTemplate(makeTemplate())).not.toThrow();
  });

  it.each([
    ['not a zip', strToU8('plain text')],
    ['no ZDA sheet', makeXlsx({ Other: [['a']] })],
    ['a ZDA sheet without the headers', makeXlsx({ ZDA: [['a']] })],
  ])('refuses %s', (_, bytes) => {
    expect(() => checkTemplate(bytes)).toThrow('not a ZDA upload file');
  });

  it.each([
    ['no row 2', edited(sheetFile, /<row r="2".*?<\/row>/, '')],
    ['an unstyled date cell', edited(sheetFile, '<c r="A2" s="1"', '<c r="A2"')],
  ])('refuses a template with %s', (_, bytes) => {
    expect(() => checkTemplate(bytes)).toThrow('use a filled upload file as template');
    expect(() => writeUpload(bytes, [row()])).toThrow('use a filled upload file as template');
  });
});
