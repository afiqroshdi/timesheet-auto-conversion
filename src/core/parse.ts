import type { Code, Kind, LogEntry, Warning } from './types';
import { readSheet, type Cell } from './xlsx';

const FIRST_DATA_ROW = 5;
const KINDS: Kind[] = ['Work', 'Spread', 'Leave', 'Holiday'];
const EXCEL_EPOCH = Date.UTC(1899, 11, 30);
const DAY_MS = 86_400_000;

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

  for (const [row, cells] of readSheet(bytes, 'Log')) {
    if (row < FIRST_DATA_ROW) continue;
    const [day, task, from, to] = ['A', 'D', 'E', 'F'].map((column) => cells.get(column));
    if ([day, task, from, to].every((cell) => str(cell) === '')) continue;

    // A blank date keeps the one above; a date that is not a number clears it.
    if (str(day) !== '') date = typeof day === 'number' ? isoDate(day) : undefined;

    if (!date) {
      warnings.push({ row, message: 'Date?' });
    } else if (typeof from !== 'number' || typeof to !== 'number') {
      warnings.push({ row, date, message: 'No time' });
    } else if (minutesBetween(from, to) <= 0) {
      warnings.push({ row, date, message: 'Check time' });
    } else {
      entries.push({ row, date, details: str(task), hours: roundHours(from, to) });
    }
  }
  return { entries, warnings };
}

function parseCodes(bytes: Uint8Array): Map<string, Code> {
  const codes = new Map<string, Code>();
  for (const [row, cells] of readSheet(bytes, 'Codes')) {
    if (row < FIRST_DATA_ROW) continue;
    const [task, chargeCode, type, btId, description, remark, kind] = [
      'A', 'B', 'C', 'D', 'E', 'F', 'G',
    ].map((column) => str(cells.get(column)));
    const key = taskKey(task);
    // The first row of a repeated task wins.
    if (!key || codes.has(key)) continue;
    codes.set(key, {
      task,
      chargeCode,
      type,
      btId,
      description,
      remark,
      kind: KINDS.find((k) => k.toLowerCase() === kind.toLowerCase()) ?? 'Work',
    });
  }
  return codes;
}

export function parseWorkbook(bytes: Uint8Array): {
  entries: LogEntry[];
  codes: Map<string, Code>;
  warnings: Warning[];
} {
  const { entries, warnings } = parseLog(bytes);
  return { entries, codes: parseCodes(bytes), warnings };
}
