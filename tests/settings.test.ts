import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, parseSettings } from '../src/core/settings';

describe('settings', () => {
  it('has the documented defaults', () => {
    expect(DEFAULT_SETTINGS).toEqual({
      from: null,
      to: null,
      merge: true,
      spread: true,
      topUp: { enabled: true, minLogged: 6, target: 8 },
      excludedWeekends: [],
    });
  });

  it('round-trips through JSON', () => {
    expect(parseSettings(JSON.stringify(DEFAULT_SETTINGS))).toEqual(DEFAULT_SETTINGS);
    const changed = {
      from: '2026-12-01',
      to: '2026-12-31',
      merge: false,
      spread: false,
      topUp: { enabled: false, minLogged: 4, target: 7.5 },
      excludedWeekends: ['2026-12-05'],
    };
    expect(parseSettings(JSON.stringify(changed))).toEqual(changed);
  });

  it('fills absent fields from the default', () => {
    expect(parseSettings('{}')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('{"topUp":{"target":7}}').topUp).toEqual({
      enabled: true,
      minLogged: 6,
      target: 7,
    });
  });

  it('does not share objects with the default', () => {
    const parsed = parseSettings('{}');
    expect(parsed.topUp).not.toBe(DEFAULT_SETTINGS.topUp);
    expect(parsed.excludedWeekends).not.toBe(DEFAULT_SETTINGS.excludedWeekends);
  });

  it.each([
    'x',
    'null',
    '[]',
    '5',
    '{"merge":"yes"}',
    '{"spread":1}',
    '{"from":20261201}',
    '{"to":"31.12.2026"}',
    '{"topUp":true}',
    '{"topUp":null}',
    '{"topUp":{"enabled":"on"}}',
    '{"topUp":{"minLogged":"6"}}',
    '{"topUp":{"target":1e999}}',
    '{"excludedWeekends":"2026-12-05"}',
    '{"excludedWeekends":[5]}',
  ])('rejects %s', (json) => {
    expect(() => parseSettings(json)).toThrow(Error);
  });
});
