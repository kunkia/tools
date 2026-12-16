/* Inline bootstrap injected into <head> before first paint (keeps template in sync with theme.ts). */
(function () {
  var root = document.documentElement;
  var pref = 'system';
  var lang = null;
  try {
    var storedTheme = localStorage.getItem('tools.theme');
    if (storedTheme == null) {
      var legacyTheme = localStorage.getItem('obscura.theme');
      if (legacyTheme) { storedTheme = legacyTheme; localStorage.setItem('tools.theme', legacyTheme); }
    }
    pref = storedTheme || 'system';

    var storedLang = localStorage.getItem('tools.lang');
    if (storedLang == null) {
      var legacyLang = localStorage.getItem('obscura.lang');
      if (legacyLang) { storedLang = legacyLang; localStorage.setItem('tools.lang', legacyLang); }
    }
    lang = storedLang;
  } catch (e) {}
  if (pref !== 'dark' && pref !== 'light' && pref !== 'system') pref = 'system';
  if (lang !== 'zh' && lang !== 'en') {
    var nav = (navigator.language || 'en').toLowerCase();
    lang = nav.indexOf('zh') === 0 ? 'zh' : 'en';
  }
  var prefersLight = false;
  try { prefersLight = window.matchMedia('(prefers-color-scheme: light)').matches; } catch (e) {}
  var resolved = pref === 'system' ? (prefersLight ? 'light' : 'dark') : pref;
  root.setAttribute('data-theme-pref', pref);
  root.setAttribute('data-theme', resolved);
  root.setAttribute('data-lang', lang);
  root.setAttribute('lang', lang === 'zh' ? 'zh-CN' : 'en');
})();