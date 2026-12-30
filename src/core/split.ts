import type { OutputRow } from './convert';

export const SPLIT_MAX = 4;

/**
 * Splits each row whose id is in `splitIds` into parts of at most SPLIT_MAX hours.
 * Parts keep the original id so the UI can undo the split. Input is not mutated.
 */
export function applySplits(rows: OutputRow[], splitIds: ReadonlySet<string>): OutputRow[] {
  return rows.flatMap((row) => {
    if (!splitIds.has(row.id)) return [row];
    const parts: OutputRow[] = [];
    let left = row.hours;
    while (left > 0) {
      const hours = Math.min(SPLIT_MAX, left);
      parts.push({ ...row, hours });
      left = Math.round((left - hours) * 100) / 100;
    }
    return parts;
  });
}
