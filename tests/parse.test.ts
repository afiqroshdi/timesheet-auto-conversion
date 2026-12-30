import { describe, expect, it } from 'vitest';
import { parseWorkbook, roundHours, taskKey } from '../src/core/parse';
import type { Cell } from '../src/core/xlsx';
import { makeXlsx } from './fixtures';

const HEAD: Cell[][] = [[], [], [], ['header']];
const NINE = 9 / 24;
const TEN = 10 / 24;

/** One made-up Log row: A Date, D Details, E From, F To. B, C and G are formula stand-ins. */
const log = (date: Cell, details: Cell, from: Cell, to: Cell): Cell[] => [
  date, 'day', null, details, from, to, 99,
];

const parse = (logRows: Cell[][], codeRows: Cell[][] = []) =>
  parseWorkbook(makeXlsx({ Log: [...HEAD, ...logRows], Codes: [...HEAD, ...codeRows] }));

describe('roundHours', () => {
  it('rounds up to half an hour', () => {
    expect(roundHours(9 / 24, 9.5 / 24)).toBe(0.5);
    expect(roundHours(9 / 24, (9 * 60 + 31) / 1440)).toBe(1);
    expect(roundHours(0.375, 0.7083333333333334)).toBe(8); // no float drift to 8.5
  });
});

describe('parseWorkbook log', () => {
  it('reads an entry with its row, ISO date, details and rounded hours', () => {
    const { entries, warnings } = parse([log(46357, ' Task A ', NINE, TEN)]);
    expect(entries).toEqual([{ row: 5, date: '2026-12-01', details: 'Task A', hours: 1 }]);
    expect(warnings).toEqual([]);
  });

  it('repeats the date above a blank date', () => {
    const { entries } = parse([log(46357, 'Task A', NINE, TEN), log(null, 'Task B', NINE, TEN)]);
    expect(entries.map((e) => e.date)).toEqual(['2026-12-01', '2026-12-01']);
  });

  it('skips an entry without times and warns', () => {
    const { entries, warnings } = parse([
      log(46357, 'Task A', null, null),
      log(null, 'Task B', NINE, null),
      log(null, 'Task C', '9:00', TEN),
    ]);
    expect(entries).toEqual([]);
    expect(warnings).toEqual([
      { row: 5, date: '2026-12-01', message: 'No time' },
      { row: 6, date: '2026-12-01', message: 'No time' },
      { row: 7, date: '2026-12-01', message: 'No time' },
    ]);
  });

  it('skips To at or before From and warns', () => {
    const { entries, warnings } = parse([
      log(46357, 'Task A', TEN, NINE),
      log(null, 'Task B', NINE, NINE),
    ]);
    expect(entries).toEqual([]);
    expect(warnings).toEqual([
      { row: 5, date: '2026-12-01', message: 'Check time' },
      { row: 6, date: '2026-12-01', message: 'Check time' },
    ]);
  });

  it('warns on a text date and does not carry the earlier date past it', () => {
    const { entries, warnings } = parse([
      log(46357, 'Task A', NINE, TEN),
      log('1.12.', 'Task B', NINE, TEN),
      log(null, 'Task C', NINE, TEN),
    ]);
    expect(entries.map((e) => e.row)).toEqual([5]);
    expect(warnings).toEqual([
      { row: 6, message: 'Date?' },
      { row: 7, message: 'Date?' },
    ]);
  });

  it('skips times outside one day and warns', () => {
    const { entries, warnings } = parse([
      log(46357, 'Task A', NINE, 17.3),
      log(null, 'Task B', -0.1, TEN),
      log(null, 'Task C', 23 / 24, 1),
    ]);
    expect(entries.map((e) => [e.row, e.hours])).toEqual([[7, 1]]);
    expect(warnings).toEqual([
      { row: 5, date: '2026-12-01', message: 'Check time' },
      { row: 6, date: '2026-12-01', message: 'Check time' },
    ]);
  });

  it('warns on a date before 2000 and does not carry the earlier date past it', () => {
    const { entries, warnings } = parse([
      log(46357, 'Task A', NINE, TEN),
      log(1.12, 'Task B', NINE, TEN),
      log(null, 'Task C', NINE, TEN),
      log(36525, 'Task D', NINE, TEN), // 1999-12-31
      log(36526, 'Task E', NINE, TEN), // 2000-01-01
    ]);
    expect(entries.map((e) => [e.row, e.date])).toEqual([[5, '2026-12-01'], [9, '2000-01-01']]);
    expect(warnings).toEqual([
      { row: 6, message: 'Date?' },
      { row: 7, message: 'Date?' },
      { row: 8, message: 'Date?' },
    ]);
  });

  it('warns about overlapping times on one date and keeps both entries', () => {
    const at = (hour: number) => hour / 24;
    const { entries, warnings } = parse([
      log(46357, 'Task A', at(9), at(11)),
      log(null, 'Task B', at(10), at(12)),
      log(null, 'Task C', at(12), at(13)), // touches B, no overlap
      log(46358, 'Task D', at(9), at(11)), // same times, another date
    ]);
    expect(entries.map((e) => e.row)).toEqual([5, 6, 7, 8]);
    expect(warnings).toEqual([{ row: 6, date: '2026-12-01', message: 'Overlap with row 5' }]);
  });

  it('ignores fully empty rows and keeps the date across them', () => {
    const { entries, warnings } = parse([
      log(46357, 'Task A', NINE, TEN),
      log(null, null, null, null), // only formula columns filled
      log('', '', '', ''),
      log(null, 'Task B', TEN, 11 / 24),
    ]);
    expect(entries.map((e) => [e.row, e.date])).toEqual([
      [5, '2026-12-01'],
      [8, '2026-12-01'],
    ]);
    expect(warnings).toEqual([]);
  });
});

describe('parseWorkbook codes', () => {
  it('matches tasks ignoring case', () => {
    const { codes } = parse([], [['Task A', 'X-1']]);
    expect(codes.get(taskKey('TASK a'))!.chargeCode).toBe('X-1');
  });

  it('reads columns A to G and ignores H', () => {
    const { codes } = parse([], [['Task A', 'X-1', 'T1', 42, 'Desc', 'Note', 'Spread', 'Done']]);
    expect(codes.get('task a')).toEqual({
      task: 'Task A',
      chargeCode: 'X-1',
      type: 'T1',
      btId: '42',
      description: 'Desc',
      remark: 'Note',
      kind: 'Spread',
    });
  });

  it('treats an empty or unknown kind as Work', () => {
    const { codes } = parse([], [
      ['a'],
      ['b', 'X', '', '', '', '', 'Other'],
      ['c', 'X', '', '', '', '', 'Leave'],
      ['d', 'X', '', '', '', '', 'Holiday'],
    ]);
    expect([...codes.values()].map((c) => c.kind)).toEqual(['Work', 'Work', 'Leave', 'Holiday']);
  });

  it('warns about an unknown kind, not about an empty one', () => {
    const { warnings } = parse([], [
      ['a'],
      ['Task B', 'X', '', '', '', '', 'Other'],
      ['c', 'X', '', '', '', '', 'leave'],
    ]);
    expect(warnings).toEqual([{ message: 'Task Task B: unknown Kind "Other", treated as Work' }]);
  });

  it('skips rows without a task and keeps the first of a repeated task', () => {
    const { codes } = parse([], [['Task A', 'X-1'], [null, 'X-2'], ['task a', 'X-3']]);
    expect(codes.size).toBe(1);
    expect(codes.get('task a')!.chargeCode).toBe('X-1');
  });
});
