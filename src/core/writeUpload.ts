import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { OutputRow } from './convert';
import { sheetPath } from './xlsx';

const NOT_UPLOAD = 'not a ZDA upload file';
const NOT_FILLED = 'use a filled upload file as template';
const STRINGS = 'xl/sharedStrings.xml';
const HEADERS = 17;

// The template is edited as text: an XML serializer would rewrite the parts that must stay as they are.
const SHEET_DATA = /<sheetData>[\s\S]*<\/sheetData>/;
const HEADER_ROW = /<row r="1"[^>]*>[\s\S]*?<\/row>/;
const SHARED_CELL = /<c [^>]*t="s"[^>]*><v>(\d+)<\/v>/g;
const SHARED_ITEM = /<si\/>|<si>[\s\S]*?<\/si>/g;

function openTemplate(bytes: Uint8Array) {
  let files: Record<string, Uint8Array>;
  let path: string;
  try {
    files = unzipSync(bytes);
    path = sheetPath(files, 'ZDA');
  } catch {
    throw new Error(NOT_UPLOAD);
  }
  if (!files[path] || !files[STRINGS]) throw new Error(NOT_UPLOAD);

  const sheet = strFromU8(files[path]);
  const strings = strFromU8(files[STRINGS]);
  const header = SHEET_DATA.exec(sheet)?.[0].match(HEADER_ROW)?.[0] ?? '';
  const headerStrings = strings.match(SHARED_ITEM)?.slice(0, HEADERS) ?? [];
  const refs = [...header.matchAll(SHARED_CELL)].map((m) => Number(m[1]));
  if (refs.length !== HEADERS || headerStrings.length !== HEADERS || refs.some((i) => i >= HEADERS)) {
    throw new Error(NOT_UPLOAD);
  }

  // The date column is text; its style comes from the filled row 2.
  const dateStyle = /<c r="A2"[^>]*? s="([1-9]\d*)"/.exec(sheet)?.[1];
  if (!dateStyle) throw new Error(NOT_FILLED);

  return { files, path, sheet, strings, header, headerStrings, dateStyle };
}

/** Throws if the file cannot be used as the upload template. */
export function checkTemplate(bytes: Uint8Array): void {
  openTemplate(bytes);
}

function sharedItem(value: string): string {
  if (value === '') return '<si><t/></si>';
  const space = value.trim() === value ? '' : ' xml:space="preserve"';
  const escaped = value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<si><t${space}>${escaped}</t></si>`;
}

/** The 17 columns A to Q of one row. A number stays a number, text becomes a shared string. */
function columns(row: OutputRow): (string | number)[] {
  const date = row.date.split('-').reverse().join('.');
  const { type, btId, chargeCode, description, hours, remark } = row;
  return [
    date, type, btId, '', '', '', '', chargeCode, '', '',
    description, hours, '', '', '', chargeCode, remark,
  ];
}

/** Returns a copy of the template with its data rows replaced by the given rows. */
export function writeUpload(template: Uint8Array, rows: OutputRow[]): Uint8Array {
  if (rows.some((r) => !r.chargeCode)) throw new Error('row without charge code');
  const { files, path, sheet, strings, header, headerStrings, dateStyle } = openTemplate(template);

  const items = [...headerStrings];
  const indices = new Map<string, number>();
  const indexOf = (value: string): number => {
    let index = indices.get(value);
    if (index === undefined) {
      index = items.push(sharedItem(value)) - 1;
      indices.set(value, index);
    }
    return index;
  };

  const body = rows.map((row, i) => {
    const r = i + 2;
    const cells = columns(row).map((value, c) => {
      const column = String.fromCharCode(65 + c);
      if (typeof value === 'number') return `<c r="${column}${r}"><v>${value}</v></c>`;
      const style = c === 0 ? ` s="${dateStyle}"` : '';
      return `<c r="${column}${r}"${style} t="s"><v>${indexOf(value)}</v></c>`;
    });
    return `<row r="${r}" spans="1:${HEADERS}">${cells.join('')}</row>`;
  });

  // All columns but the hours in L are strings.
  const count = HEADERS + rows.length * (HEADERS - 1);
  // Replacements are functions so that "$" in a description is taken literally.
  const newSheet = sheet
    .replace(/<dimension ref="[^"]*"\/>/, () => `<dimension ref="A1:Q${rows.length + 1}"/>`)
    .replace(SHEET_DATA, () => `<sheetData>${header}${body.join('')}</sheetData>`);
  const newStrings = strings
    .replace(/ count="\d+"/, () => ` count="${count}"`)
    .replace(/ uniqueCount="\d+"/, () => ` uniqueCount="${items.length}"`)
    .replace(/<si[\s\S]*<\/si>|<si\/>/, () => items.join(''));

  return zipSync({ ...files, [path]: strToU8(newSheet), [STRINGS]: strToU8(newStrings) });
}
