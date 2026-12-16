import { getLang, setLang, t, type Lang } from './i18n';

export type ThemePref = 'light' | 'dark' | 'system';

export const THEME_KEY = 'tools.theme';
export const LANG_KEY = 'tools.lang';

export const THEME_CHANGE_EVENT = 'tools:themechange';
export const LANG_CHANGE_EVENT = 'tools:langchange';

function root(): HTMLElement {
  return document.documentElement;
}

export function getThemePref(): ThemePref {
  const v = root().getAttribute('data-theme-pref');
  return v === 'light' || v === 'dark' ? v : 'system';
}

export function resolveTheme(pref: ThemePref): 'light' | 'dark' {
  if (pref === 'system') {
    try {
      return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  }
  return pref;
}

function syncThemeButtons(pref: ThemePref): void {
  document.querySelectorAll<HTMLElement>('[data-theme-set]').forEach((btn) => {
    const on = btn.getAttribute('data-theme-set') === pref;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

export function applyTheme(pref: ThemePref, persist = true): void {
  if (pref !== 'dark' && pref !== 'light' && pref !== 'system') pref = 'system';
  const resolved = resolveTheme(pref);
  const el = root();
  el.setAttribute('data-theme-pref', pref);
  el.setAttribute('data-theme', resolved);
  const meta = document.getElementById('metaThemeColor');
  if (meta) meta.setAttribute('content', resolved === 'light' ? '#f6f7f9' : '#0f0f12');
  syncThemeButtons(pref);
  if (persist) {
    try { localStorage.setItem(THEME_KEY, pref); } catch { /* ignore */ }
  }
  window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: { pref, resolved } }));
}

function syncLangButtons(lang: Lang): void {
  document.querySelectorAll<HTMLElement>('[data-lang-set]').forEach((btn) => {
    const on = btn.getAttribute('data-lang-set') === lang;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

export function applyLang(lang: Lang, persist = true): void {
  const next: Lang = lang === 'zh' ? 'zh' : 'en';
  setLang(next);
  const el = root();
  el.setAttribute('data-lang', next);
  el.setAttribute('lang', next === 'zh' ? 'zh-CN' : 'en');

  const page = document.body?.dataset.page;
  if (page) document.title = t('page.' + page + '.title');

  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((node) => {
    node.textContent = t(node.getAttribute('data-i18n') as string);
  });
  document.querySelectorAll<HTMLElement>('[data-i18n-ph]').forEach((node) => {
    (node as HTMLInputElement | HTMLTextAreaElement).placeholder = t(node.getAttribute('data-i18n-ph') as string);
  });
  document.querySelectorAll<HTMLElement>('[data-i18n-title]').forEach((node) => {
    node.title = t(node.getAttribute('data-i18n-title') as string);
  });
  document.querySelectorAll<HTMLElement>('[data-i18n-aria]').forEach((node) => {
    node.setAttribute('aria-label', t(node.getAttribute('data-i18n-aria') as string));
  });

  syncLangButtons(next);
  if (persist) {
    try { localStorage.setItem(LANG_KEY, next); } catch { /* ignore */ }
  }
  window.dispatchEvent(new CustomEvent(LANG_CHANGE_EVENT, { detail: { lang: next } }));
}

/** Wire header theme / language buttons and system color-scheme changes. */
export function initGlobalUi(): void {
  document.querySelectorAll<HTMLElement>('[data-theme-set]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyTheme(btn.getAttribute('data-theme-set') as ThemePref, true);
    });
  });
  document.querySelectorAll<HTMLElement>('[data-lang-set]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyLang(btn.getAttribute('data-lang-set') === 'zh' ? 'zh' : 'en', true);
    });
  });

  try {
    const mql = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = () => { if (getThemePref() === 'system') applyTheme('system', false); };
    if (mql.addEventListener) mql.addEventListener('change', onChange);
    else if ((mql as unknown as { addListener?: (fn: () => void) => void }).addListener) {
      (mql as unknown as { addListener: (fn: () => void) => void }).addListener(onChange);
    }
  } catch { /* ignore */ }

  const attrLang = root().getAttribute('data-lang');
  const initialLang: Lang = attrLang === 'zh' ? 'zh' : attrLang === 'en' ? 'en' : isZhBrowser() ? 'zh' : 'en';
  const initialPref = getThemePref();
  // Apply once so [data-i18n] nodes rendered by layout.ts get translated and buttons sync.
  applyTheme(initialPref, false);
  applyLang(initialLang, false);
}

function isZhBrowser(): boolean {
  try { return (navigator.language || 'en').toLowerCase().indexOf('zh') === 0; } catch { return false; }
}

export function currentLang(): Lang {
  return getLang();
}