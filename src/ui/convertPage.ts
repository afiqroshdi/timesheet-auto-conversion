import { convert, type ConvertResult, type OutputRow } from '../core/convert';
import { parseWorkbook } from '../core/parse';
import { applySplits, SPLIT_MAX } from '../core/split';
import type { Warning } from '../core/types';
import { checkTemplate, writeUpload } from '../core/writeUpload';
import { download, el, filePicker } from './dom';
import { loadSettings, loadTemplate, saveSettings, saveTemplate } from './storage';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

// Kept outside the page so that a visit to Settings does not lose the loaded log.
let log: ReturnType<typeof parseWorkbook> | null = null;
let range: { from: string | null; to: string | null } = { from: null, to: null };
const splitIds = new Set<string>();

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const round2 = (hours: number): number => Math.round(hours * 100) / 100;

const warningText = ({ row, date, message }: Warning): string => {
  const where = [row ? `Row ${row}` : '', date ?? ''].filter(Boolean).join(', ');
  return where ? `${where}: ${message}` : message;
};

export function renderConvertPage(root: HTMLElement): void {
  const error = el('p', { className: 'error', role: 'alert' });
  const templateState = el('span', { className: 'template-state' });
  const from = el('input', { type: 'date', name: 'from' });
  const to = el('input', { type: 'date', name: 'to' });
  const notices = el('div', { className: 'notices' });
  const table = el('div', { className: 'glass-solid' });
  const footer = el('footer', { className: 'glass' });
  // The dates in use, as last worked out by update().
  const shown = { from: '', to: '' };

  async function readFile(
    file: File,
    use: (bytes: Uint8Array) => void,
    newLog = false,
  ): Promise<void> {
    error.textContent = '';
    try {
      use(new Uint8Array(await file.arrayBuffer()));
    } catch (e) {
      error.textContent = `${file.name}: ${message(e)}`;
    }
    update(newLog);
  }

  function loadLog(file: File): Promise<void> {
    // Cleared before the file is read: the old table must not stay if the new file fails.
    log = null;
    range = { from: null, to: null };
    splitIds.clear();
    return readFile(file, (bytes) => {
      log = parseWorkbook(bytes);
    }, true);
  }

  const loadTemplateFile = (file: File) =>
    readFile(file, (bytes) => {
      checkTemplate(bytes);
      saveTemplate(bytes);
    });

  const dropzone = el(
    'div',
    { className: 'dropzone' },
    el('label', {}, 'Work log (drop it here or pick it) ', filePicker('log', '.xlsx', loadLog)),
  );
  dropzone.addEventListener('dragover', (event) => event.preventDefault());
  dropzone.addEventListener('drop', (event) => {
    event.preventDefault();
    const file = event.dataTransfer?.files[0];
    if (file) void loadLog(file);
  });

  for (const [input, key] of [[from, 'from'], [to, 'to']] as const) {
    input.addEventListener('change', () => {
      range[key] = input.value || null;
      update();
    });
    // Only the value is written: drawing the page again here would swallow the click that took the focus.
    input.addEventListener('blur', () => {
      input.value = shown[key];
    });
  }

  function setWeekend(date: string, include: boolean): void {
    const settings = loadSettings();
    const others = settings.excludedWeekends.filter((d) => d !== date);
    saveSettings({ ...settings, excludedWeekends: include ? others : [...others, date] });
    update();
  }

  function toggleSplit(id: string): void {
    if (!splitIds.delete(id)) splitIds.add(id);
    update();
  }

  function weekendList(dates: string[]): HTMLElement {
    const excluded = loadSettings().excludedWeekends;
    const boxes = dates.map((date) => {
      const box = el('input', {
        type: 'checkbox',
        name: `weekend-${date}`,
        checked: !excluded.includes(date),
      });
      box.addEventListener('change', () => setWeekend(date, box.checked));
      return el('label', { className: 'pill' }, box, ` Include ${date}`);
    });
    return el('fieldset', { className: 'glass' }, el('legend', {}, 'Weekend days'), ...boxes);
  }

  function splitButton(row: OutputRow, first: boolean): HTMLButtonElement | null {
    const split = splitIds.has(row.id);
    if (split ? !first : row.hours <= SPLIT_MAX) return null;
    const button = el('button', {
      type: 'button',
      className: 'pill',
      textContent: split ? 'Undo split' : 'Split',
    });
    button.addEventListener('click', () => toggleSplit(row.id));
    return button;
  }

  function rowTable(rows: OutputRow[]): HTMLTableElement {
    const head = ['Date', 'Task', 'Charge code', 'Hours', 'Split'];
    const body = rows.map((row, i) => {
      const button = splitButton(row, rows[i - 1]?.id !== row.id);
      return el(
        'tr',
        {},
        el('td', { textContent: row.date }),
        el('td', { textContent: row.task || '(no details)' }),
        el('td', { textContent: row.chargeCode }),
        el('td', { className: 'hours', textContent: String(row.hours) }),
        el('td', {}, ...(button ? [button] : [])),
      );
    });
    return el(
      'table',
      {},
      el('thead', {}, el('tr', {}, ...head.map((text) => el('th', { scope: 'col', className: text === 'Hours' ? 'hours' : '', textContent: text })))),
      el('tbody', {}, ...body),
    );
  }

  function downloadRows(template: Uint8Array, rows: OutputRow[], start: string): void {
    error.textContent = '';
    try {
      const [year, month] = start.split('-').map(Number);
      const name = `ZDA Upload ${MONTHS[month - 1]} ${year}.xlsx`;
      download(name, writeUpload(template, rows) as Uint8Array<ArrayBuffer>, XLSX);
    } catch (e) {
      error.textContent = message(e);
    }
  }

  function update(newLog = false): void {
    const settings = loadSettings();
    const chosen = { from: range.from ?? settings.from, to: range.to ?? settings.to };
    const result: ConvertResult | null = log
      ? convert(log.entries, log.codes, { ...settings, ...chosen })
      : null;
    const rows = applySplits(result?.rows ?? [], splitIds);
    const template = loadTemplate();

    shown.from = result?.from ?? chosen.from ?? '';
    shown.to = result?.to ?? chosen.to ?? '';
    // A date field that is being typed in is left alone, unless a new log has changed the dates.
    for (const [input, value] of [[from, shown.from], [to, shown.to]] as const) {
      if (newLog || input !== document.activeElement) input.value = value;
    }
    templateState.textContent = template ? 'Template: loaded' : 'Template: not loaded';

    const warnings = [...(log?.warnings ?? []), ...(result?.warnings ?? [])].map(warningText);
    if (result && result.from > result.to) {
      warnings.unshift(
        `From ${result.from} is after To ${result.to}: no rows. Check the dates here or in Settings.`,
      );
    }
    notices.replaceChildren();
    if (warnings.length) {
      notices.append(
        el('ul', { className: 'warnings glass' }, ...warnings.map((text) => el('li', { textContent: text }))),
      );
    }
    if (result?.weekends.length) notices.append(weekendList(result.weekends));

    table.replaceChildren(rowTable(rows));

    const reasons: string[] = [];
    if (!template) reasons.push('no template');
    if (!rows.length) reasons.push('no rows');
    if (rows.some((r) => !r.chargeCode)) {
      const names = result!.missing.map((name) => name || '(no details)');
      reasons.push(`no charge code for ${names.join(', ')}`);
    }
    if (result?.errors.length) reasons.push(`spreadsheet error in ${result.errors.join(', ')}`);
    const button = el('button', {
      type: 'button',
      name: 'download',
      className: 'pill',
      textContent: 'Download',
      disabled: reasons.length > 0,
    });
    button.addEventListener('click', () => downloadRows(template!, rows, result!.from));

    const days = new Set(rows.map((r) => r.date)).size;
    const hours = round2(rows.reduce((sum, r) => sum + r.hours, 0));
    footer.replaceChildren(
      el('span', { className: 'totals', textContent: `${days} days, ${hours} h` }),
      el('span', { className: 'reason', textContent: reasons.length ? `Download off: ${reasons.join('; ')}` : '' }),
      button,
    );
  }

  dropzone.addEventListener('dragover', () => dropzone.classList.add('over'));
  for (const type of ['dragleave', 'drop']) {
    dropzone.addEventListener(type, () => dropzone.classList.remove('over'));
  }

  root.replaceChildren(
    el('h1', { textContent: 'Convert work log' }),
    el(
      'section',
      { className: 'glass' },
      dropzone,
      el('label', {}, 'Upload template ', filePicker('template', '.xlsx', loadTemplateFile)),
      templateState,
      el('label', {}, 'From ', from),
      el('label', {}, 'To ', to),
      error,
    ),
    notices,
    table,
    footer,
  );
  update();
}
