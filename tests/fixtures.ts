import { strToU8, unzipSync, zipSync } from 'fflate';
import type { Cell } from '../src/core/xlsx';

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const DOC_RELS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG_RELS = 'http://schemas.openxmlformats.org/package/2006/relationships';

const escapeXml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function cellXml(value: Cell, ref: string): string {
  if (value === null) return '';
  if (typeof value === 'number') return `<c r="${ref}"><v>${value}</v></c>`;
  return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
}

function sheetXml(rows: Cell[][]): string {
  const body = rows
    .map((row, r) => {
      const cells = row.map((v, c) => cellXml(v, String.fromCharCode(65 + c) + (r + 1)));
      return `<row r="${r + 1}">${cells.join('')}</row>`;
    })
    .join('');
  return `${XML}<worksheet xmlns="${MAIN}"><sheetData>${body}</sheetData></worksheet>`;
}

/** Builds a minimal made-up xlsx. Columns run A to Z. */
export function makeXlsx(sheets: Record<string, Cell[][]>): Uint8Array {
  const names = Object.keys(sheets);
  const workbook = names
    .map((n, i) => `<sheet name="${escapeXml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
    .join('');
  const rels = names
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="${DOC_RELS}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
    )
    .join('');
  const files: Record<string, Uint8Array> = {
    'xl/workbook.xml': strToU8(
      `${XML}<workbook xmlns="${MAIN}" xmlns:r="${DOC_RELS}"><sheets>${workbook}</sheets></workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': strToU8(`${XML}<Relationships xmlns="${PKG_RELS}">${rels}</Relationships>`),
  };
  names.forEach((n, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(sheets[n]));
  });
  return zipSync(files);
}

export const TEMPLATE_HEADERS = Array.from({ length: 17 }, (_, i) => `Header ${i + 1}`);

/** A made-up filled upload file: 17 headers and one data row with a styled date cell. */
export function makeTemplate(): Uint8Array {
  const columns = [...'ABCDEFGHIJKLMNOPQ'];
  const header = columns
    .map((c, i) => `<c r="${c}1"${i ? '' : ' s="1"'} t="s"><v>${i}</v></c>`)
    .join('');
  const strings = [...TEMPLATE_HEADERS, '01.01.2026'].map((s) => `<si><t>${s}</t></si>`).join('');
  const sheet =
    `${XML}\r\n<worksheet xmlns="${MAIN}"><dimension ref="A1:Q2"/><cols><col min="1" max="1" width="11" style="1"/></cols>` +
    `<sheetData><row r="1" spans="1:17">${header}</row>` +
    '<row r="2" spans="1:17"><c r="A2" s="1" t="s"><v>17</v></c></row>' +
    '</sheetData><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>';

  const files = unzipSync(makeXlsx({ ZDA: [] }));
  files['xl/worksheets/sheet1.xml'] = strToU8(sheet);
  files['xl/sharedStrings.xml'] = strToU8(
    `${XML}\n<sst xmlns="${MAIN}" count="18" uniqueCount="18">${strings}</sst>`,
  );
  files['xl/styles.xml'] = strToU8(
    `${XML}<styleSheet xmlns="${MAIN}"><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="49"/></cellXfs></styleSheet>`,
  );
  return zipSync(files);
}
