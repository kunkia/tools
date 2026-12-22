import { TOOLS } from '../tools/registry';
import { t } from './i18n';

const ICONS = {
  light:
    '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="4" stroke="currentColor" stroke-width="1.8"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  dark:
    '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  system:
    '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="2.5" y="4" width="19" height="13" rx="2" stroke="currentColor" stroke-width="1.8"/><path d="M8 21h8M12 17v4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
};

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function renderHeader(activeId?: string): void {
  const mount = document.getElementById('site-header');
  if (!mount) return;

  const navLinks = TOOLS.filter((tool) => tool.path).map((tool) => {
    const active = tool.id === activeId ? ' active' : '';
    return `<a class="nav-link${active}" href="${escapeHtml(tool.path as string)}" data-i18n="${escapeHtml(tool.nameKey)}">${escapeHtml(t(tool.nameKey))}</a>`;
  }).join('');

  mount.className = 'site-header';
  mount.innerHTML =
    `<div class="container header-inner">` +
      `<a class="brand" href="/">` +
        `<span class="brand-logo" aria-hidden="true">` +
          `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><rect x="3" y="3" width="8" height="8" rx="2" fill="currentColor"/><rect x="13" y="13" width="8" height="8" rx="2" fill="currentColor" opacity="0.55"/><rect x="13" y="3" width="8" height="8" rx="2" stroke="currentColor" stroke-width="1.8"/><rect x="3" y="13" width="8" height="8" rx="2" stroke="currentColor" stroke-width="1.8"/></svg>` +
        `</span>` +
        `<span class="brand-name" data-i18n="site.name"></span>` +
      `</a>` +
      `<nav class="site-nav" aria-label="Tools">${navLinks}</nav>` +
      `<div class="header-actions">` +
        `<div class="seg" role="group" data-i18n-aria="theme.group">` +
          `<button type="button" class="seg-btn" data-theme-set="light" data-i18n-title="theme.light" data-i18n-aria="theme.light">${ICONS.light}</button>` +
          `<button type="button" class="seg-btn" data-theme-set="dark" data-i18n-title="theme.dark" data-i18n-aria="theme.dark">${ICONS.dark}</button>` +
          `<button type="button" class="seg-btn" data-theme-set="system" data-i18n-title="theme.system" data-i18n-aria="theme.system">${ICONS.system}</button>` +
        `</div>` +
        `<div class="seg seg-lang" role="group" data-i18n-aria="lang.group">` +
          `<button type="button" class="seg-btn" data-lang-set="zh">中文</button>` +
          `<button type="button" class="seg-btn" data-lang-set="en">EN</button>` +
        `</div>` +
      `</div>` +
    `</div>`;
}