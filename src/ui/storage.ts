import { parseSettings, type Settings } from '../core/settings';

const SETTINGS = 'timesheet.settings';
const TEMPLATE = 'timesheet.template';

export function loadSettings(): Settings {
  try {
    return parseSettings(localStorage.getItem(SETTINGS) ?? '{}');
  } catch {
    // parseSettings returns fresh objects, so the default itself is never handed out.
    return parseSettings('{}');
  }
}

export function saveSettings(s: Settings): void {
  localStorage.setItem(SETTINGS, JSON.stringify(s));
}

export function loadTemplate(): Uint8Array | null {
  const stored = localStorage.getItem(TEMPLATE);
  if (!stored) return null;
  try {
    return Uint8Array.from(atob(stored), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

export function saveTemplate(b: Uint8Array): void {
  let binary = '';
  for (const byte of b) binary += String.fromCharCode(byte);
  localStorage.setItem(TEMPLATE, btoa(binary));
}
