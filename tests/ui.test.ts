import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/core/settings';
import { loadSettings, loadTemplate, saveSettings, saveTemplate } from '../src/ui/storage';
import { makeTemplate, makeXlsx } from './fixtures';
import { readSheet, type Cell } from '../src/core/xlsx';

// Excel serials: Monday 2 March and Saturday 7 March 2026.
const MONDAY = 46083;
const SATURDAY = 46088;

/** A made-up log. Each entry is [date serial, task, hours from 08:00]. */
function makeLog(
  entries: [number, string, number][],
  codes: Cell[][] = [
    ['Alpha', 'CODE-A'],
    ['Beta', 'CODE-B'],
  ],
): Uint8Array {
  const head: Cell[][] = [[], [], [], []];
  const log = entries.map(([date, task, hours]): Cell[] => [
    date, null, null, task, 8 / 24, (8 + hours) / 24,
  ]);
  return makeXlsx({ Log: [...head, ...log], Codes: [...head, ...codes] });
}

const NO_TOP_UP = {
  ...DEFAULT_SETTINGS,
  topUp: { ...DEFAULT_SETTINGS.topUp, enabled: false },
};

let root: HTMLElement;

const $ = <T extends Element = HTMLElement>(selector: string) => root.querySelector<T & Element>(selector)!;
const input = (name: string) => $<HTMLInputElement>(`input[name="${name}"]`);
const download = () => $<HTMLButtonElement>('button[name="download"]');
const reason = () => $('.reason').textContent;
const status = () => $('.error').textContent;
const hours = () => [...root.querySelectorAll('td.hours')].map((td) => td.textContent);
const button = (label: string) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent === label);

function choose(name: string, bytes: Uint8Array | string): void {
  const file = new File([bytes as BlobPart], 'made-up');
  Object.defineProperty(input(name), 'files', { value: [file], configurable: true });
  input(name).dispatchEvent(new Event('change'));
}

function change(name: string, value: string): void {
  input(name).value = value;
  input(name).dispatchEvent(new Event('change'));
}

async function convertPage() {
  // A fresh module, so that no log is left over from an earlier test.
  const { renderConvertPage } = await import('../src/ui/convertPage');
  renderConvertPage(root);
  return renderConvertPage;
}

async function loadLog(entries: [number, string, number][]): Promise<void> {
  choose('log', makeLog(entries));
  await vi.waitFor(() => expect(hours().length).toBeGreaterThan(0));
}

async function settingsPage() {
  const { renderSettingsPage } = await import('../src/ui/settingsPage');
  renderSettingsPage(root);
}

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  document.body.replaceChildren();
  root = document.body.appendChild(document.createElement('div'));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('storage', () => {
  it('keeps settings across save and load', () => {
    const settings = {
      ...NO_TOP_UP,
      from: '2026-03-01',
      merge: false,
      excludedWeekends: ['2026-03-07'],
    };
    saveSettings(settings);
    expect(loadSettings()).toEqual(settings);
  });

  it.each(['nonsense', '{"merge":"yes"}'])('falls back to the default for %s', (stored) => {
    localStorage.setItem('timesheet.settings', stored);
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('returns copies of the default', () => {
    const loaded = loadSettings();
    expect(loaded.topUp).not.toBe(DEFAULT_SETTINGS.topUp);
    expect(loaded.excludedWeekends).not.toBe(DEFAULT_SETTINGS.excludedWeekends);
  });

  it('keeps the template bytes', () => {
    expect(loadTemplate()).toBeNull();
    saveTemplate(makeTemplate());
    expect(loadTemplate()).toEqual(makeTemplate());
  });
});

describe('convert page', () => {
  it('splits a row over 4 h and undoes it', async () => {
    saveSettings(NO_TOP_UP);
    await convertPage();
    await loadLog([[MONDAY, 'Alpha', 7]]);
    expect(hours()).toEqual(['7']);

    button('Split')!.click();
    expect(hours()).toEqual(['4', '3']);
    expect(root.querySelectorAll('tbody button')).toHaveLength(1);

    button('Undo split')!.click();
    expect(hours()).toEqual(['7']);
  });

  it('resets splits when a new log is loaded', async () => {
    saveSettings(NO_TOP_UP);
    await convertPage();
    await loadLog([[MONDAY, 'Alpha', 7]]);
    button('Split')!.click();

    choose('log', makeLog([[MONDAY, 'Alpha', 7]]));
    await vi.waitFor(() => expect(hours()).toEqual(['7']));
  });

  it('disables Download without a template or rows, and says why', async () => {
    await convertPage();
    expect(download().disabled).toBe(true);
    expect(reason()).toContain('no template');
    expect(reason()).toContain('no rows');
  });

  it('disables Download for a missing code and names the tasks as text', async () => {
    saveTemplate(makeTemplate());
    await convertPage();
    await loadLog([[MONDAY, '<b>Unknown</b>', 2], [MONDAY, '', 1]]);

    expect(download().disabled).toBe(true);
    expect(reason()).toContain('<b>Unknown</b>, (no details)');
    expect(root.querySelector('b')).toBeNull();
  });

  it('disables Download for spreadsheet error text and names the task and why', async () => {
    saveTemplate(makeTemplate());
    saveSettings(NO_TOP_UP);
    await convertPage();
    choose('log', makeLog([[MONDAY, 'Alpha', 2]], [['Alpha', 'CODE-A', '', '', '', '#N/A']]));

    await vi.waitFor(() => expect(hours()).toHaveLength(1));
    expect(download().disabled).toBe(true);
    expect(reason()).toContain('Alpha: remark is #N/A');
  });

  it('writes the new dates into a focused date field when a log is loaded', async () => {
    await convertPage();
    await loadLog([[MONDAY, 'Alpha', 2]]);

    for (const [name, value] of [['from', '2026-04-01'], ['to', '2026-04-30']]) {
      choose('log', makeLog([[MONDAY, 'Alpha', 2]]));
      await vi.waitFor(() => expect(input(name).value).toContain('2026-03'));
      input(name).focus();
      choose('log', makeLog([[MONDAY + 31, 'Alpha', 2]]));
      await vi.waitFor(() => expect(input(name).value).toBe(value));
      expect(document.activeElement).toBe(input(name));
    }
  });

  it('shows the dates in use again when a cleared date field is left', async () => {
    await convertPage();
    await loadLog([[MONDAY, 'Alpha', 2]]);

    input('from').focus();
    change('from', '');
    expect(input('from').value).toBe('');
    input('from').blur();
    expect(input('from').value).toBe('2026-03-01');
  });

  it('downloads a file named after the month of the range', async () => {
    saveTemplate(makeTemplate());
    saveSettings(NO_TOP_UP);
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }));
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download);
    });
    await convertPage();
    await loadLog([[MONDAY, 'Alpha', 2], [MONDAY + 1, 'Beta', 1.5]]);

    expect($('.totals').textContent).toBe('2 days, 3.5 h');
    expect(download().disabled).toBe(false);
    download().click();
    expect(names).toEqual(['ZDA Upload March 2026.xlsx']);
  });

  it('downloads the split rows after Split', async () => {
    saveTemplate(makeTemplate());
    saveSettings(NO_TOP_UP);
    let blob: Blob | undefined;
    vi.stubGlobal('URL', Object.assign(URL, {
      createObjectURL: (b: Blob) => ((blob = b), 'blob:x'),
      revokeObjectURL: () => {},
    }));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await convertPage();
    await loadLog([[MONDAY, 'Alpha', 7]]);
    button('Split')!.click();
    download().click();

    const bytes = await new Promise<ArrayBuffer>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.readAsArrayBuffer(blob!);
    });
    const sheet = readSheet(new Uint8Array(bytes), 'ZDA');
    expect([...sheet.keys()]).toEqual([1, 2, 3]);
    expect([2, 3].map((r) => sheet.get(r)!.get('L'))).toEqual([4, 3]);
  });

  it('drops the old log when the new file cannot be read', async () => {
    saveTemplate(makeTemplate());
    await convertPage();
    await loadLog([[MONDAY, 'Alpha', 2]]);

    const file = new File([], 'made-up');
    file.arrayBuffer = () => Promise.reject(new Error('cannot read'));
    Object.defineProperty(input('log'), 'files', { value: [file], configurable: true });
    input('log').dispatchEvent(new Event('change'));

    await vi.waitFor(() => expect(status()).toContain('cannot read'));
    expect(hours()).toEqual([]);
    expect(download().disabled).toBe(true);
  });

  it('includes and excludes a weekend day', async () => {
    saveSettings(NO_TOP_UP);
    await convertPage();
    await loadLog([[MONDAY, 'Alpha', 2], [SATURDAY, 'Beta', 1]]);

    input('weekend-2026-03-07').click();
    expect(hours()).toEqual(['2']);
    expect(loadSettings().excludedWeekends).toEqual(['2026-03-07']);
    expect(input('weekend-2026-03-07').checked).toBe(false);

    input('weekend-2026-03-07').click();
    expect(hours()).toEqual(['2', '1']);
    expect(DEFAULT_SETTINGS.excludedWeekends).toEqual([]);
  });

  it('says so when From is after To', async () => {
    saveTemplate(makeTemplate());
    saveSettings({ ...NO_TOP_UP, to: '2026-02-28' });
    await convertPage();
    choose('log', makeLog([[MONDAY, 'Alpha', 2]]));

    await vi.waitFor(() => expect($('.warnings').textContent).toContain('From 2026-03-01 is after To 2026-02-28'));
    expect(download().disabled).toBe(true);

    change('to', '2026-03-31');
    expect(hours()).toEqual(['2']);
    expect(loadSettings().to).toBe('2026-02-28');
  });

  it('keeps the log when the page is drawn again', async () => {
    const render = await convertPage();
    await loadLog([[MONDAY, 'Alpha', 2]]);
    render(root);
    expect(hours()).toHaveLength(1);
  });

  it('accepts a dropped log and shows a message for a wrong file', async () => {
    await convertPage();
    const drop = new Event('drop', { cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', {
      value: { files: [new File([makeLog([[MONDAY, 'Alpha', 2]]) as BlobPart], 'made-up')] },
    });
    $('.dropzone').dispatchEvent(drop);
    await vi.waitFor(() => expect(hours()).toHaveLength(1));

    choose('log', 'plain text');
    await vi.waitFor(() => expect(status()).toContain('not an Excel'));
    expect(hours()).toEqual([]);
  });

  it('saves a template only if it passes the check', async () => {
    await convertPage();
    choose('template', 'plain text');
    await vi.waitFor(() => expect(status()).toContain('not a ZDA upload file'));
    expect(loadTemplate()).toBeNull();

    choose('template', makeTemplate());
    await vi.waitFor(() => expect(loadTemplate()).not.toBeNull());
    expect($('.template-state').textContent).toBe('Template: loaded');
    expect(status()).toBe('');
  });
});

describe('settings page', () => {
  it('saves the rules and default dates', async () => {
    await settingsPage();
    input('merge').click();
    input('spread').click();
    input('topUp').click();
    change('minLogged', '5');
    change('target', '7.5');
    change('from', '2026-03-01');

    expect(loadSettings()).toEqual({
      ...DEFAULT_SETTINGS,
      from: '2026-03-01',
      merge: false,
      spread: false,
      topUp: { enabled: false, minLogged: 5, target: 7.5 },
    });
    change('from', '');
    expect(loadSettings().from).toBeNull();
    expect(DEFAULT_SETTINGS.topUp).toEqual({ enabled: true, minLogged: 6, target: 8 });
  });

  it('refuses a default date it could not read back, and keeps the settings', async () => {
    const saved = { ...DEFAULT_SETTINGS, merge: false, excludedWeekends: ['2026-03-07'] };
    saveSettings(saved);
    await settingsPage();
    expect(input('from').max).toBe('9999-12-31');
    expect(input('to').max).toBe('9999-12-31');

    change('from', '20266-03-01');
    expect(status()).toBe('Invalid settings: from');
    expect(loadSettings()).toEqual(saved);
  });

  it.each(['-1', '25', ''])('rejects the number "%s"', async (value) => {
    await settingsPage();
    change('target', value);
    expect(loadSettings().topUp.target).toBe(8);
    expect(input('target').value).toBe('8');
    expect(status()).toContain('0 to 24');
  });

  it('imports a good file and keeps the settings on a bad one', async () => {
    await settingsPage();
    choose('import', '{"merge":false}');
    await vi.waitFor(() => expect(input('merge').checked).toBe(false));

    choose('import', '{"merge":1}');
    await vi.waitFor(() => expect(status()).toBe('Invalid settings: merge'));
    choose('import', '{"topUp":{"target":30}}');
    await vi.waitFor(() => expect(status()).toContain('0 to 24'));
    expect(loadSettings()).toEqual({ ...DEFAULT_SETTINGS, merge: false });
  });

  it('exports the settings as JSON', async () => {
    let blob: Blob | undefined;
    vi.stubGlobal('URL', Object.assign(URL, {
      createObjectURL: (b: Blob) => ((blob = b), 'blob:x'),
      revokeObjectURL: () => {},
    }));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await settingsPage();
    button('Export JSON')!.click();

    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.readAsText(blob!);
    });
    expect(JSON.parse(text)).toEqual(DEFAULT_SETTINGS);
  });
});

describe('shell', () => {
  it('switches pages by URL hash', async () => {
    root.id = 'app';
    location.hash = '';
    await import('../src/main');
    expect(root.querySelector('input[name="log"]')).not.toBeNull();

    location.hash = '#settings';
    await vi.waitFor(() => expect(root.querySelector('input[name="import"]')).not.toBeNull());
    expect(root.querySelector('[aria-current="page"]')!.textContent).toBe('Settings');

    // A file dropped on a file input reaches it; anywhere else it is stopped.
    for (const type of ['dragover', 'drop']) {
      const onInput = new Event(type, { bubbles: true, cancelable: true });
      root.querySelector('input[name="import"]')!.dispatchEvent(onInput);
      expect(onInput.defaultPrevented).toBe(false);
      const beside = new Event(type, { bubbles: true, cancelable: true });
      root.querySelector('nav')!.dispatchEvent(beside);
      expect(beside.defaultPrevented).toBe(true);
    }
  });
});
