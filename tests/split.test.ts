import { describe, expect, it } from 'vitest';
import { applySplits } from '../src/core/split';
import type { OutputRow } from '../src/core/convert';

const row = (id: string, hours: number): OutputRow => ({
  id,
  date: '2026-03-02',
  type: 'O',
  btId: '',
  chargeCode: 'C-1',
  description: 'Made-up work',
  remark: '',
  hours,
  kind: 'Work',
  task: 'Made-up task',
});

describe('applySplits', () => {
  it('splits a 7 h row into 4 and 3', () => {
    const out = applySplits([row('a', 7)], new Set(['a']));
    expect(out.map((r) => r.hours)).toEqual([4, 3]);
  });

  it('splits a 9 h row into 4, 4 and 1', () => {
    const out = applySplits([row('a', 9)], new Set(['a']));
    expect(out.map((r) => r.hours)).toEqual([4, 4, 1]);
  });

  it('keeps a 4 h row whole', () => {
    const out = applySplits([row('a', 4)], new Set(['a']));
    expect(out.map((r) => r.hours)).toEqual([4]);
  });

  it('leaves a row alone when its id is not in the set', () => {
    const out = applySplits([row('a', 7)], new Set(['other']));
    expect(out.map((r) => r.hours)).toEqual([7]);
  });

  it('gives every part the original id and equal fields except hours', () => {
    const input = row('a', 9);
    const out = applySplits([input], new Set(['a']));
    for (const part of out) {
      expect(part.id).toBe('a');
      expect({ ...part, hours: 0 }).toEqual({ ...input, hours: 0 });
    }
  });

  it('keeps parts in order among other rows', () => {
    const out = applySplits(
      [row('x', 2), row('a', 6), row('y', 1)],
      new Set(['a']),
    );
    expect(out.map((r) => [r.id, r.hours])).toEqual([
      ['x', 2],
      ['a', 4],
      ['a', 2],
      ['y', 1],
    ]);
  });

  it('does not mutate the input rows', () => {
    const input = [row('a', 9)];
    const before = JSON.stringify(input);
    applySplits(input, new Set(['a']));
    expect(JSON.stringify(input)).toBe(before);
  });
});
