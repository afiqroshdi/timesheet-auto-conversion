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
// A drop on a file input is left to the browser, which fills the input.
function keepApp(event: Event): void {
  if (!(event.target instanceof HTMLInputElement && event.target.type === 'file')) event.preventDefault();
}
window.addEventListener('dragover', keepApp);
window.addEventListener('drop', keepApp);

// Only Chromium draws an SVG filter in backdrop-filter; others would lose the blur.
const brands = (navigator as Navigator & { userAgentData?: { brands: { brand: string }[] } })
  .userAgentData?.brands;
if (brands?.some((b) => b.brand === 'Chromium') && window.CSS?.supports('backdrop-filter', 'url(#x)')) {
  document.documentElement.classList.add('refract');
}
show();
