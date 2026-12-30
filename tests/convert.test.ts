import { describe, expect, it } from 'vitest';
import { convert } from '../src/core/convert';
import { DEFAULT_SETTINGS, type Settings } from '../src/core/settings';
import type { Code, Kind, LogEntry } from '../src/core/types';

// 2026-12-01 is a Tuesday, 2026-12-05 a Saturday, 2026-12-06 a Sunday.
const DAY = '2026-12-01';

const code = (task: string, extra: Partial<Code> = {}): Code => ({
  task,
  chargeCode: `CC-${task}`,
  type: '',
  btId: '',
  description: '',
  remark: '',
  kind: 'Work' as Kind,
  ...extra,
});

const CODES = new Map<string, Code>(
  [
    code('A'),
    code('B'),
    code('Spread', { kind: 'Spread' }),
    code('Leave', { kind: 'Leave' }),
    code('Holiday', { kind: 'Holiday' }),
  ].map((c) => [c.task.toLowerCase(), c]),
);

let row = 4;
const entry = (date: string, details: string, hours: number): LogEntry => ({
  row: ++row,
  date,
  details,
  hours,
});

/** Converts entries that all fall on DAY, given as [task, hours]. */
const day = (list: [string, number][], s: Partial<Settings> = {}, codes = CODES) =>
  convert(
    list.map(([task, hours]) => entry(DAY, task, hours)),
    codes,
    { ...DEFAULT_SETTINGS, ...s },
  );

const hoursByTask = (list: [string, number][], s: Partial<Settings> = {}) =>
  day(list, s).rows.map((r) => [r.task, r.hours]);

describe('merge', () => {
  it('merges the same task on a day', () => {
    expect(hoursByTask([['A', 2], ['A', 3]])).toEqual([['A', 5]]);
  });

  it('keeps separate rows with different ids when off', () => {
    const { rows } = day([['A', 2], ['A', 3]], { merge: false });
    expect(rows.map((r) => r.hours)).toEqual([2, 3]);
    expect(rows[0].id).not.toBe(rows[1].id);
  });

  it('builds the id from date, charge code, BT Id, description and, unmerged, log row', () => {
    const codes = new Map([['a', code('A', { btId: '7', description: 'Desc' })]]);
    expect(day([['A', 1]], {}, codes).rows[0].id).toBe('2026-12-01|CC-A|7|Desc');
    const unmerged = convert([{ row: 9, date: DAY, details: 'A', hours: 1 }], codes, {
      ...DEFAULT_SETTINGS,
      merge: false,
    });
    expect(unmerged.rows[0].id).toBe('2026-12-01|CC-A|7|Desc|9');
  });

  it('takes type, remark, kind and task from the first entry, in order of first entry', () => {
    const codes = new Map([
      ['a', code('A', { chargeCode: 'X', description: 'Same', type: 'T1', remark: 'first' })],
      ['b', code('B', { chargeCode: 'X', description: 'Same', type: 'T2', remark: 'second' })],
      ['c', code('C')],
    ]);
    const { rows } = day([['A', 1], ['C', 1], ['B', 1]], {}, codes);
    expect(rows.map((r) => [r.task, r.type, r.remark, r.hours])).toEqual([
      ['A', 'T1', 'first', 2],
      ['C', 'O', '', 1],
    ]);
  });
});

describe('row fields', () => {
  it('uses the code, matched ignoring case', () => {
    const codes = new Map([
      ['a', code('A', { type: 'T1', btId: '42', description: 'Desc', remark: 'Note' })],
    ]);
    expect(day([['a', 1]], {}, codes).rows).toEqual([
      {
        id: '2026-12-01|CC-A|42|Desc',
        date: DAY,
        type: 'T1',
        btId: '42',
        chargeCode: 'CC-A',
        description: 'Desc',
        remark: 'Note',
        hours: 1,
        kind: 'Work',
        task: 'a',
      },
    ]);
  });

  it('falls back to Details for the description and to O or B for the type', () => {
    const codes = new Map([['a', code('A')], ['b', code('B', { btId: '42' })]]);
    const { rows } = day([['A', 1], ['B', 1]], {}, codes);
    expect(rows.map((r) => [r.description, r.type])).toEqual([['A', 'O'], ['B', 'B']]);
  });
});

describe('spread', () => {
  it('reaches other work through the top-up', () => {
    const { rows, warnings } = day([['A', 5], ['Spread', 2]]);
    expect(rows.map((r) => [r.task, r.hours])).toEqual([['A', 8]]);
    expect(warnings).toEqual([]);
  });

  it('warns about hours left over', () => {
    const { rows, warnings } = day([['A', 8], ['Spread', 1]]);
    expect(rows.map((r) => [r.task, r.hours])).toEqual([['A', 8]]);
    expect(warnings).toEqual([{ date: DAY, message: '1 h of Spread not given to other work' }]);
  });

  it('warns only about the part the top-up did not add', () => {
    expect(day([['A', 7], ['Spread', 3]]).warnings).toEqual([
      { date: DAY, message: '2 h of Spread not given to other work' },
    ]);
  });

  it('is ordinary work when off: uploaded and topped up', () => {
    expect(hoursByTask([['A', 2], ['Spread', 4]], { spread: false })).toEqual([
      ['A', 2],
      ['Spread', 6],
    ]);
    expect(day([['A', 8], ['Spread', 1]], { spread: false }).warnings).toEqual([]);
  });
});

describe('top-up', () => {
  it.each<[string, [string, number][], [string, number][]]>([
    ['below minimum', [['A', 5.5]], [['A', 5.5]]],
    ['at minimum', [['A', 6]], [['A', 8]]],
    ['longest work', [['A', 2], ['B', 4]], [['A', 2], ['B', 6]]],
    ['tie goes to the first', [['A', 3], ['B', 3]], [['A', 5], ['B', 3]]],
    ['leave is never topped', [['Leave', 4], ['A', 2]], [['Leave', 4], ['A', 4]]],
    ['leave only', [['Leave', 6]], [['Leave', 6]]],
    ['holiday only', [['Holiday', 6]], [['Holiday', 6]]],
    ['already over target', [['A', 9]], [['A', 9]]],
  ])('%s', (_name, input, expected) => {
    expect(hoursByTask(input)).toEqual(expected);
  });

  it('does nothing when off', () => {
    const topUp = { ...DEFAULT_SETTINGS.topUp, enabled: false };
    expect(hoursByTask([['A', 6]], { topUp })).toEqual([['A', 6]]);
  });

  it('uses the configured numbers', () => {
    const topUp = { enabled: true, minLogged: 4, target: 7.7 };
    expect(hoursByTask([['A', 4.5]], { topUp })).toEqual([['A', 7.7]]);
  });

  it('works per day', () => {
    const { rows } = convert(
      [entry(DAY, 'A', 3), entry('2026-12-02', 'A', 3)],
      CODES,
      DEFAULT_SETTINGS,
    );
    expect(rows.map((r) => r.hours)).toEqual([3, 3]);
  });
});

describe('missing charge code', () => {
  it('keeps an unknown task as Work with an empty code and lists it once', () => {
    const { rows, missing } = day([['Unknown', 1], ['unknown', 1]], { merge: false });
    expect(rows.map((r) => [r.kind, r.chargeCode, r.type, r.description])).toEqual([
      ['Work', '', 'O', 'Unknown'],
      ['Work', '', 'O', 'unknown'],
    ]);
    expect(missing).toEqual(['Unknown']);
  });

  it('lists a known task without a charge code', () => {
    const codes = new Map([['a', code('A', { chargeCode: '' })]]);
    expect(day([['A', 2]], {}, codes).missing).toEqual(['A']);
  });

  it('treats a spreadsheet error text as no charge code', () => {
    const codes = new Map([['a', code('A', { chargeCode: '#N/A' })]]);
    const { rows, missing } = day([['A', 2]], {}, codes);
    expect(rows[0].chargeCode).toBe('');
    expect(missing).toEqual(['A']);
  });

  it.each(['-', '?', '--', ' . '])('treats the placeholder "%s" as no charge code', (chargeCode) => {
    const codes = new Map([['spread', code('Spread', { kind: 'Spread', chargeCode })]]);
    const { rows, missing } = day([['Spread', 2]], { spread: false }, codes);
    expect(rows[0].chargeCode).toBe('');
    expect(missing).toEqual(['Spread']);
  });

  it('ignores Spread tasks while spread is on, not while it is off', () => {
    const codes = new Map([['spread', code('Spread', { kind: 'Spread', chargeCode: '' })]]);
    expect(day([['Spread', 2]], {}, codes).missing).toEqual([]);
    expect(day([['Spread', 2]], { spread: false }, codes).missing).toEqual(['Spread']);
  });
});

describe('spreadsheet error text', () => {
  const withField = (extra: Partial<Code>) => new Map([['a', code('A', extra)]]);

  it.each(['#N/A', '#REF!', '#VALUE!', '#DIV/0!', '#NAME?', '#NUM!', '#NULL!'])('reports %s', (value) => {
    expect(day([['A', 2]], {}, withField({ remark: value })).errors).toEqual([`A: remark is ${value}`]);
  });

  it.each<[keyof Code, string]>([
    ['type', 'type'],
    ['btId', 'BT Id'],
    ['description', 'description'],
    ['remark', 'remark'],
  ])('checks the %s field', (key, label) => {
    expect(day([['A', 2]], {}, withField({ [key]: '#REF!' })).errors).toEqual([`A: ${label} is #REF!`]);
  });

  it('checks a description taken from Details, and reports each task once', () => {
    expect(day([['#N/A', 1], ['#N/A', 1]]).errors).toEqual(['#N/A: description is #N/A']);
  });

  it('allows other text that starts with or holds #', () => {
    const codes = withField({ description: '#12 follow-up', remark: 'see #N/A list' });
    expect(day([['A', 2]], {}, codes).errors).toEqual([]);
  });

  it('ignores rows that are not uploaded', () => {
    const codes = new Map([['spread', code('Spread', { kind: 'Spread', remark: '#N/A' })]]);
    expect(day([['Spread', 2]], {}, codes).errors).toEqual([]);
  });
});

describe('date range and weekends', () => {
  const convertDates = (dates: string[], s: Partial<Settings> = {}) =>
    convert(
      dates.map((date) => entry(date, 'A', 2)),
      CODES,
      { ...DEFAULT_SETTINGS, ...s },
    );

  it('defaults to the whole month of the latest entry', () => {
    const result = convertDates(['2028-02-10', '2028-01-31', '2028-02-01']);
    expect([result.from, result.to]).toEqual(['2028-02-01', '2028-02-29']);
    expect(result.rows.map((r) => r.date)).toEqual(['2028-02-10', '2028-02-01']);
  });

  it('drops entries outside from and to', () => {
    const result = convertDates(['2026-11-30', DAY, '2026-12-02', '2026-12-03'], {
      from: DAY,
      to: '2026-12-02',
    });
    expect([result.from, result.to]).toEqual([DAY, '2026-12-02']);
    expect(result.rows.map((r) => r.date)).toEqual([DAY, '2026-12-02']);
  });

  it('returns an empty result without entries', () => {
    expect(convertDates([])).toEqual({
      rows: [],
      warnings: [],
      weekends: [],
      missing: [],
      errors: [],
      from: '',
      to: '',
    });
  });

  it('lists weekends in range, and gives excluded ones no rows', () => {
    const result = convertDates(['2026-12-06', '2026-12-05', '2026-12-05', DAY, '2026-11-28'], {
      excludedWeekends: ['2026-12-05'],
    });
    expect(result.weekends).toEqual(['2026-12-05', '2026-12-06']);
    expect(result.rows.map((r) => r.date)).toEqual(['2026-12-06', DAY]);
  });

  it('reports nothing else about an excluded day', () => {
    const result = convert(
      [entry('2026-12-05', 'Unknown', 2), entry('2026-12-05', 'Spread', 2)],
      CODES,
      { ...DEFAULT_SETTINGS, excludedWeekends: ['2026-12-05'] },
    );
    expect([result.rows, result.missing, result.warnings]).toEqual([[], [], []]);
  });
});
