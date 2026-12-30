import { strFromU8, unzipSync } from 'fflate';

export type Cell = string | number | null;

const NOT_XLSX = 'This is not an Excel (.xlsx) file';
const DOC_RELS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function unzip(bytes: Uint8Array): Record<string, Uint8Array> {
  try {
    return unzipSync(bytes);
  } catch {
    throw new Error(NOT_XLSX);
  }
}

function parseXml(files: Record<string, Uint8Array>, path: string): Document {
  const data = files[path];
  if (!data) throw new Error(NOT_XLSX);
  const doc = new DOMParser().parseFromString(strFromU8(data), 'application/xml');
  // DOMParser does not throw on malformed XML; it returns a parsererror element.
  if (doc.getElementsByTagNameNS('*', 'parsererror').length) throw new Error(NOT_XLSX);
  return doc;
}

// Matches on the local name, so files with a namespace prefix (x:row) work too.
const tags = (node: Document | Element, name: string): Element[] =>
  Array.from(node.getElementsByTagNameNS('*', name));

/** Text of a shared or inline string: all text runs, without phonetic hints. */
const text = (node: Element): string =>
  tags(node, 't')
    .filter((t) => t.parentElement?.localName !== 'rPh')
    .map((t) => t.textContent ?? '')
    .join('');

/** Zip path of the worksheet with the given name. */
export function sheetPath(files: Record<string, Uint8Array>, sheetName: string): string {
  const sheet = tags(parseXml(files, 'xl/workbook.xml'), 'sheet').find(
    (s) => s.getAttribute('name') === sheetName,
  );
  if (!sheet) throw new Error(`Sheet "${sheetName}" not found`);

  const id = sheet.getAttributeNS(DOC_RELS, 'id');
  const target = tags(parseXml(files, 'xl/_rels/workbook.xml.rels'), 'Relationship')
    .find((r) => r.getAttribute('Id') === id)
    ?.getAttribute('Target');
  if (!target) throw new Error(NOT_XLSX);
  return target.startsWith('/') ? target.slice(1) : `xl/${target}`;
}

function cellValue(cell: Element, shared: string[]): Cell {
  const type = cell.getAttribute('t');
  if (type === 'inlineStr') return text(cell);
  const v = tags(cell, 'v')[0]?.textContent;
  if (v == null || v === '') return null;
  if (type === 's') return shared[Number(v)] ?? null;
  if (type === 'str' || type === 'e') return v;
  return Number(v);
}

/** Reads one sheet as row number, then column letter. Empty cells are left out. */
export function readSheet(bytes: Uint8Array, sheetName: string): Map<number, Map<string, Cell>> {
  const files = unzip(bytes);
  const sheet = parseXml(files, sheetPath(files, sheetName));
  const shared = files['xl/sharedStrings.xml']
    ? tags(parseXml(files, 'xl/sharedStrings.xml'), 'si').map(text)
    : [];

  const rows = new Map<number, Map<string, Cell>>();
  for (const row of tags(sheet, 'row')) {
    const cells = new Map<string, Cell>();
    for (const cell of tags(row, 'c')) {
      const column = cell.getAttribute('r')?.replace(/\d+$/, '');
      const value = cellValue(cell, shared);
      if (column && value !== null) cells.set(column, value);
    }
    rows.set(Number(row.getAttribute('r')), cells);
  }
  return rows;
}
