import { t } from '../shared/i18n';
import { LANG_CHANGE_EVENT } from '../shared/theme';
import { TOOLS } from './registry';

export function mountHomePage(): void {
  const gridEl = document.getElementById('toolGrid');
  if (!gridEl) return;
  const grid: HTMLElement = gridEl;

  function render(): void {
    grid.innerHTML = '';
    for (const tool of TOOLS) {
      const external = Boolean(tool.url);
      const card = document.createElement('a');
      card.className = 'tool-card';
      card.href = external ? (tool.url as string) : (tool.path as string);
      if (external) {
        card.target = '_blank';
        card.rel = 'noopener noreferrer';
      }

      const icon = document.createElement('div');
      icon.className = 'tool-icon';
      icon.innerHTML = tool.icon;

      const title = document.createElement('h3');
      title.textContent = t(tool.nameKey);

      const desc = document.createElement('p');
      desc.textContent = t(tool.descKey);

      const open = document.createElement('span');
      open.className = 'tool-open';
      open.textContent = t('home.open') + (external ? ' ↗' : ' →');

      card.append(icon, title, desc, open);
      grid.appendChild(card);
    }
  }

  render();
  window.addEventListener(LANG_CHANGE_EVENT, render);
}