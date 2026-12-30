import type { Code, Kind, LogEntry, Warning } from './types';
import { readSheet, type Cell } from './xlsx';

const FIRST_DATA_ROW = 5;
const KINDS: Kind[] = ['Work', 'Spread', 'Leave', 'Holiday'];
const EXCEL_EPOCH = Date.UTC(1899, 11, 30);
const DAY_MS = 86_400_000;
// 2000-01-01. A smaller serial is a mistyped number, like 1.12 for 1 December.
const FIRST_SERIAL = (Date.UTC(2000, 0, 1) - EXCEL_EPOCH) / DAY_MS;

const str = (cell: Cell | undefined): string => String(cell ?? '').trim();

const isoDate = (serial: number): string =>
  new Date(EXCEL_EPOCH + Math.floor(serial) * DAY_MS).toISOString().slice(0, 10);

/** Whole minutes between two day fractions. Rounding removes float drift. */
const minutesBetween = (from: number, to: number): number => Math.round((to - from) * 1440);

/** Hours between two day fractions, rounded up to 0.5. */
export function roundHours(from: number, to: number): number {
  return Math.ceil(minutesBetween(from, to) / 30) / 2;
}

export const taskKey = (name: string): string => name.trim().toLowerCase();

// Reads only A, D, E and F: the other columns hold formulas.
function parseLog(bytes: Uint8Array): { entries: LogEntry[]; warnings: Warning[] } {
  const entries: LogEntry[] = [];
  const warnings: Warning[] = [];
  let date: string | undefined;
  const spans: { row: number; date: string; from: number; to: number }[] = [];

  for (const [row, cells] of readSheet(bytes, 'Log')) {
    if (row < FIRST_DATA_ROW) continue;
    const [day, task, from, to] = ['A', 'D', 'E', 'F'].map((column) => cells.get(column));
    if ([day, task, from, to].every((cell) => str(cell) === '')) continue;

    // A blank date keeps the one above; a date that is not a plausible serial clears it.
    if (str(day) !== '') {
      date = typeof day === 'number' && day >= FIRST_SERIAL ? isoDate(day) : undefined;
    }

    if (!date) {
      warnings.push({ row, message: 'Date?' });
    } else if (typeof from !== 'number' || typeof to !== 'number') {
      warnings.push({ row, date, message: 'No time' });
    } else if (from < 0 || to > 1 || minutesBetween(from, to) <= 0) {
      warnings.push({ row, date, message: 'Check time' });
    } else {
      entries.push({ row, date, details: str(task), hours: roundHours(from, to) });
      // Times that only touch (10:00 to 10:00) are not an overlap.
      for (const other of spans) {
        if (
          other.date === date &&
          minutesBetween(from, other.to) > 0 &&
          minutesBetween(other.from, to) > 0
        ) {
          warnings.push({ row, date, message: `Overlap with row ${other.row}` });
        }
      }
      spans.push({ row, date, from, to });
    }
  }
  return { entries, warnings };
}

function parseCodes(bytes: Uint8Array): { codes: Map<string, Code>; warnings: Warning[] } {
  const codes = new Map<string, Code>();
  const warnings: Warning[] = [];
  for (const [row, cells] of readSheet(bytes, 'Codes')) {
    if (row < FIRST_DATA_ROW) continue;
    const [task, chargeCode, type, btId, description, remark, kind] = [
      'A', 'B', 'C', 'D', 'E', 'F', 'G',
    ].map((column) => str(cells.get(column)));
    const key = taskKey(task);
    // The first row of a repeated task wins.
    if (!key || codes.has(key)) continue;
    const known = KINDS.find((k) => k.toLowerCase() === kind.toLowerCase());
    if (kind && !known) {
      warnings.push({ message: `Task ${task}: unknown Kind "${kind}", treated as Work` });
    }
    codes.set(key, {
      task,
      chargeCode,
      type,
      btId,
      description,
      remark,
      kind: known ?? 'Work',
    });
  }
  return { codes, warnings };
}

export function parseWorkbook(bytes: Uint8Array): {
  entries: LogEntry[];
  codes: Map<string, Code>;
  warnings: Warning[];
} {
  const log = parseLog(bytes);
  const { codes, warnings } = parseCodes(bytes);
  return { entries: log.entries, codes, warnings: [...log.warnings, ...warnings] };
}
