import { taskKey } from './parse';
import type { Settings } from './settings';
import type { Code, Kind, LogEntry, Warning } from './types';

export interface OutputRow {
  id: string;
  date: string;
  type: string;
  btId: string;
  chargeCode: string;
  description: string;
  remark: string;
  hours: number;
  kind: Kind;
  task: string;
}

export interface ConvertResult {
  rows: OutputRow[];
  warnings: Warning[];
  weekends: string[];
  missing: string[];
  /** Uploaded rows that hold spreadsheet error text. Any entry blocks the download. */
  errors: string[];
  from: string;
  to: string;
}

const isWeekend = (date: string): boolean => [0, 6].includes(new Date(date).getUTCDay());

const ERROR_TEXTS = ['#N/A', '#REF!', '#VALUE!', '#DIV/0!', '#NAME?', '#NUM!', '#NULL!'];

/** The row fields that come from free cells and reach the upload, with their Codes headings. */
const TEXT_FIELDS = [
  ['type', 'type'],
  ['btId', 'BT Id'],
  ['description', 'description'],
  ['remark', 'remark'],
] as const;

const round2 = (hours: number): number => Math.round(hours * 100) / 100;

/** First and last day of the month of a YYYY-MM-DD date. */
function monthOf(date: string): [string, string] {
  if (!date) return ['', ''];
  const [year, month] = date.split('-').map(Number);
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return [`${date.slice(0, 7)}-01`, `${date.slice(0, 7)}-${last}`];
}

function toRow(entry: LogEntry, code: Code | undefined, merge: boolean): OutputRow {
  // A text starting with # is a spreadsheet error, and one without a letter or digit (like -)
  // is a placeholder. Neither is a charge code.
  const raw = code?.chargeCode ?? '';
  const chargeCode = raw.startsWith('#') || !/[\p{L}\p{N}]/u.test(raw) ? '' : raw;
  const btId = code?.btId ?? '';
  const description = code?.description || entry.details;
  const id = [entry.date, chargeCode, btId, description].join('|');
  return {
    id: merge ? id : `${id}|${entry.row}`,
    date: entry.date,
    type: code?.type || (btId ? 'B' : 'O'),
    btId,
    chargeCode,
    description,
    remark: code?.remark ?? '',
    hours: entry.hours,
    kind: code?.kind ?? 'Work',
    task: entry.details,
  };
}

export function convert(
  entries: LogEntry[],
  codes: Map<string, Code>,
  s: Settings,
): ConvertResult {
  const latest = entries.reduce((max, e) => (e.date > max ? e.date : max), '');
  const [first, last] = monthOf(latest);
  const from = s.from ?? first;
  const to = s.to ?? last;
  const inRange = entries.filter((e) => e.date >= from && e.date <= to);
  const weekends = [...new Set(inRange.map((e) => e.date).filter(isWeekend))].sort();

  const rows = new Map<string, OutputRow>();
  const missing = new Map<string, string>();
  const errors = new Set<string>();
  const logged = new Map<string, number>();
  const spread = new Map<string, number>();
  const add = (map: Map<string, number>, date: string, hours: number) =>
    map.set(date, (map.get(date) ?? 0) + hours);

  for (const entry of inRange) {
    if (s.excludedWeekends.includes(entry.date)) continue;
    add(logged, entry.date, entry.hours);
    const key = taskKey(entry.details);
    const row = toRow(entry, codes.get(key), s.merge);
    if (s.spread && row.kind === 'Spread') {
      add(spread, entry.date, entry.hours);
      continue;
    }
    if (!row.chargeCode && !missing.has(key)) missing.set(key, entry.details);
    // Checked before merging, which keeps only the first entry's type and remark.
    for (const [field, label] of TEXT_FIELDS) {
      if (ERROR_TEXTS.includes(row[field])) {
        errors.add(`${row.task || '(no details)'}: ${label} is ${row[field]}`);
      }
    }
    const merged = rows.get(row.id);
    if (merged) merged.hours += row.hours;
    else rows.set(row.id, row);
  }

  const warnings: Warning[] = [];
  for (const [date, loggedHours] of logged) {
    const day = [...rows.values()].filter((r) => r.date === date);
    let added = 0;
    if (s.topUp.enabled && loggedHours >= s.topUp.minLogged) {
      const difference = round2(s.topUp.target - day.reduce((sum, r) => sum + r.hours, 0));
      // Spread rows are only left here when spread is off, so they are ordinary work.
      const work = day.filter((r) => r.kind === 'Work' || r.kind === 'Spread');
      if (difference > 0 && work.length > 0) {
        const longest = work.reduce((best, r) => (r.hours > best.hours ? r : best));
        longest.hours = round2(longest.hours + difference);
        added = difference;
      }
    }
    const left = round2((spread.get(date) ?? 0) - added);
    if (left > 0) warnings.push({ date, message: `${left} h of Spread not given to other work` });
  }

  return {
    rows: [...rows.values()],
    warnings,
    weekends,
    missing: [...missing.values()],
    errors: [...errors],
    from,
    to,
  };
}
