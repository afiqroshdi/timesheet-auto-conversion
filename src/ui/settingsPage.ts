import { parseSettings, type Settings } from '../core/settings';
import { download, el, filePicker } from './dom';
import { loadSettings, saveSettings } from './storage';

const MAX_HOURS = 24;
const RANGE_ERROR = `Enter a number from 0 to ${MAX_HOURS}`;

const inRange = (n: number): boolean => n >= 0 && n <= MAX_HOURS;

export function renderSettingsPage(root: HTMLElement): void {
  const settings = loadSettings();
  const error = el('p', { className: 'error', role: 'alert' });

  function save(change: (s: Settings) => Settings): void {
    error.textContent = '';
    try {
      // Checked first: a stored value that cannot be read back would reset all settings.
      saveSettings(parseSettings(JSON.stringify(change(loadSettings()))));
    } catch (e) {
      error.textContent = e instanceof Error ? e.message : String(e);
    }
  }

  function toggle(
    name: string,
    label: string,
    checked: boolean,
    change: (s: Settings, value: boolean) => Settings,
  ): HTMLLabelElement {
    const input = el('input', { type: 'checkbox', name, checked });
    input.addEventListener('change', () => save((s) => change(s, input.checked)));
    return el('label', {}, input, ` ${label}`);
  }

  function hours(name: 'minLogged' | 'target', label: string): HTMLLabelElement {
    const input = el('input', {
      type: 'number',
      name,
      min: '0',
      max: String(MAX_HOURS),
      step: '0.5',
      value: String(settings.topUp[name]),
    });
    input.addEventListener('change', () => {
      const value = input.value === '' ? NaN : Number(input.value);
      if (!inRange(value)) {
        input.value = String(loadSettings().topUp[name]);
        error.textContent = RANGE_ERROR;
        return;
      }
      save((s) => ({ ...s, topUp: { ...s.topUp, [name]: value } }));
    });
    return el('label', {}, `${label} `, input);
  }

  function date(name: 'from' | 'to', label: string): HTMLLabelElement {
    const input = el('input', {
      type: 'date',
      name,
      max: '9999-12-31',
      value: settings[name] ?? '',
    });
    input.addEventListener('change', () => save((s) => ({ ...s, [name]: input.value || null })));
    return el('label', {}, `${label} `, input);
  }

  async function importFile(file: File): Promise<void> {
    error.textContent = '';
    try {
      const imported = parseSettings(await file.text());
      if (!inRange(imported.topUp.minLogged) || !inRange(imported.topUp.target)) {
        throw new Error(`Invalid settings: top-up hours. ${RANGE_ERROR}`);
      }
      saveSettings(imported);
      renderSettingsPage(root);
    } catch (e) {
      error.textContent = e instanceof Error ? e.message : String(e);
    }
  }

  const exportButton = el('button', { type: 'button', className: 'pill', textContent: 'Export JSON' });
  exportButton.addEventListener('click', () =>
    download('timesheet-settings.json', JSON.stringify(loadSettings(), null, 2), 'application/json'),
  );

  root.replaceChildren(
    el('h1', { textContent: 'Settings' }),
    el(
      'section',
      { className: 'glass' },
      el('h2', { textContent: 'Rules' }),
      toggle('merge', 'Merge rows of the same task and day', settings.merge, (s, merge) => ({ ...s, merge })),
      toggle('spread', 'Spread hours over other work', settings.spread, (s, spread) => ({ ...s, spread })),
      toggle('topUp', 'Top up short days', settings.topUp.enabled, (s, enabled) => ({
        ...s,
        topUp: { ...s.topUp, enabled },
      })),
      hours('minLogged', 'From hours logged'),
      hours('target', 'Up to hours'),
    ),
    el(
      'section',
      { className: 'glass' },
      el('h2', { textContent: 'Default date range' }),
      date('from', 'From'),
      date('to', 'To'),
      el('p', { textContent: 'Empty: the month of the latest log entry.' }),
    ),
    el(
      'section',
      { className: 'glass' },
      el('h2', { textContent: 'Backup' }),
      exportButton,
      el('label', {}, 'Import JSON ', filePicker('import', '.json', importFile)),
      error,
    ),
  );
}
