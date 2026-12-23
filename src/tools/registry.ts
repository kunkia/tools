export interface ToolDef {
  id: string;
  /** Route path, always with trailing slash. Required for built-in tools. */
  path?: string;
  /** External URL opened in a new tab. Used instead of `path` for external tools. */
  url?: string;
  /** i18n key for the display name. */
  nameKey: string;
  /** i18n key for the short description. */
  descKey: string;
  /** Inline SVG markup (24x24 viewBox). */
  icon: string;
}

/**
 * Tool registry. To add a built-in tool: create its page under src/tools/<id>/,
 * add an HTML template + entry under src/entries, and append an entry here.
 * External tools only set `url` and open in a new tab.
 */
export const TOOLS: ToolDef[] = [
  {
    id: 'base64',
    path: '/base64/',
    nameKey: 'tool.base64.name',
    descKey: 'tool.base64.desc',
    icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M4 12h10M4 17h7"/><path d="M17 16l3 3-3 3M20 19h-5" transform="translate(0 -2)"/></svg>',
  },
  {
    id: 'obfuscator',
    path: '/obfuscator/',
    nameKey: 'tool.obfuscator.name',
    descKey: 'tool.obfuscator.desc',
    icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l8 4v6c0 4.5-3.3 8.6-8 10-4.7-1.4-8-5.5-8-10V6l8-4z"/><path d="M9 11l3 3 3-4"/></svg>',
  },
  {
    id: 'qrcode',
    path: '/qrcode/',
    nameKey: 'tool.qrcode.name',
    descKey: 'tool.qrcode.desc',
    icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.2"/><rect x="14" y="3" width="7" height="7" rx="1.2"/><rect x="3" y="14" width="7" height="7" rx="1.2"/><path d="M14 14h3v3h-3zM20 14v.01M14 20v.01M20 20v.01M17 17v.01"/></svg>',
  },
  {
    id: 'lanshare',
    url: 'https://lanshare.luckyheath.com/',
    nameKey: 'tool.lanshare.name',
    descKey: 'tool.lanshare.desc',
    icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="4" width="9" height="7" rx="1.5"/><rect x="12.5" y="13" width="9" height="7" rx="1.5"/><path d="M12.5 7.5h3M14 6l1.5 1.5L14 9"/><path d="M11.5 16.5h-3M10 15l-1.5 1.5L10 18"/></svg>',
  },
];