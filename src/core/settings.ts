export interface Settings {
  /** YYYY-MM-DD. null = month of the latest log entry. */
  from: string | null;
  to: string | null;
  merge: boolean;
  spread: boolean;
  topUp: { enabled: boolean; minLogged: number; target: number };
  /** YYYY-MM-DD */
  excludedWeekends: string[];
}

export const DEFAULT_SETTINGS: Settings = {
  from: null,
  to: null,
  merge: true,
  spread: true,
  topUp: { enabled: true, minLogged: 6, target: 8 },
  excludedWeekends: [],
};

type Check<T> = (value: unknown) => value is T;

const isBoolean = (v: unknown): v is boolean => typeof v === 'boolean';
const isNumber = (v: unknown): v is number => Number.isFinite(v);
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isDateOrNull = (v: unknown): v is string | null => v === null || isDate(v);
const isDates = (v: unknown): v is string[] => Array.isArray(v) && v.every(isDate);
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function field<T>(value: unknown, fallback: T, check: Check<T>, name: string): T {
  if (value === undefined) return fallback;
  if (!check(value)) throw new Error(`Invalid settings: ${name}`);
  return value;
}

/** Reads exported settings. Absent fields take the default, wrong types throw. */
export function parseSettings(json: string): Settings {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error('Invalid settings: not JSON');
  }
  if (!isObject(data)) throw new Error('Invalid settings: not an object');

  const d = DEFAULT_SETTINGS;
  const topUp = field(data.topUp, {}, isObject, 'topUp');
  return {
    from: field(data.from, d.from, isDateOrNull, 'from'),
    to: field(data.to, d.to, isDateOrNull, 'to'),
    merge: field(data.merge, d.merge, isBoolean, 'merge'),
    spread: field(data.spread, d.spread, isBoolean, 'spread'),
    topUp: {
      enabled: field(topUp.enabled, d.topUp.enabled, isBoolean, 'topUp.enabled'),
      minLogged: field(topUp.minLogged, d.topUp.minLogged, isNumber, 'topUp.minLogged'),
      target: field(topUp.target, d.topUp.target, isNumber, 'topUp.target'),
    },
    excludedWeekends: field(
      data.excludedWeekends,
      [...d.excludedWeekends],
      isDates,
      'excludedWeekends',
    ),
  };
}
