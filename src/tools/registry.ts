export interface ToolDef {
  id: string;
  /** Route path, always with trailing slash. */
  path: string;
  /** i18n key for the display name. */
  nameKey: string;
  /** i18n key for the short description. */
  descKey: string;
  /** Inline SVG markup (24x24 viewBox). */
  icon: string;
}

/**
 * Tool registry. To add a tool: create its page under src/tools/<id>/,
 * add an HTML template + entry under src/entries, and append an entry here.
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
];