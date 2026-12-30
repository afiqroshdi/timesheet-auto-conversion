import { renderConvertPage } from './ui/convertPage';
import { el } from './ui/dom';
import { renderSettingsPage } from './ui/settingsPage';

const PAGES = [
  { hash: '#convert', label: 'Convert', render: renderConvertPage },
  { hash: '#settings', label: 'Settings', render: renderSettingsPage },
];

const tabs = PAGES.map(({ hash, label }) => el('a', { href: hash, className: 'pill', textContent: label }));
const page = el('main');
document.getElementById('app')!.replaceChildren(el('nav', { className: 'tabbar glass' }, ...tabs), page);

function show(): void {
  const current = Math.max(0, PAGES.findIndex((p) => p.hash === location.hash));
  tabs.forEach((tab, i) => {
    if (i === current) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  });
  PAGES[current].render(page);
}

window.addEventListener('hashchange', show);
// A file dropped next to the drop zone must not replace the app.
window.addEventListener('dragover', (event) => event.preventDefault());
window.addEventListener('drop', (event) => event.preventDefault());
show();
