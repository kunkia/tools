import type { ObfuscatorAdapter, ObfuscatorImpl } from './types';

/**
 * Adapter for the Obscura VM obfuscator (engine/src, bundled as global `Obscura`
 * in the browser or imported directly by the Pages Function).
 */
export function createObscuraAdapter(impl: ObfuscatorImpl): ObfuscatorAdapter {
  return {
    id: 'obscura',
    nameKey: 'obf.engine.obscura',
    licenseKey: 'obf.license',
    homepage: 'https://github.com/kusoidev/js-vm-obfuscator',

    options: [
      { key: 'mangleIdentifiers', labelKey: 'obf.opt.mangle.label', descKey: 'obf.opt.mangle.desc', default: true },
      { key: 'xorEncryptBytecode', labelKey: 'obf.opt.xor.label', descKey: 'obf.opt.xor.desc', default: true },
      { key: 'minifyOutput', labelKey: 'obf.opt.minify.label', descKey: 'obf.opt.minify.desc', default: true },
      { key: 'injectJunkExpressions', labelKey: 'obf.opt.junk.label', descKey: 'obf.opt.junk.desc', default: false },
      { key: 'debugMode', labelKey: 'obf.opt.debug.label', descKey: 'obf.opt.debug.desc', default: false },
    ],

    presets: [
      {
        id: 'max',
        labelKey: 'obf.preset.max',
        options: {
          mangleIdentifiers: true,
          injectJunkExpressions: true,
          xorEncryptBytecode: true,
          minifyOutput: true,
          debugMode: false,
        },
      },
      {
        id: 'balanced',
        labelKey: 'obf.preset.balanced',
        options: {
          mangleIdentifiers: true,
          injectJunkExpressions: false,
          xorEncryptBytecode: true,
          minifyOutput: true,
          debugMode: false,
        },
      },
      {
        id: 'light',
        labelKey: 'obf.preset.light',
        options: {
          mangleIdentifiers: true,
          injectJunkExpressions: false,
          xorEncryptBytecode: false,
          minifyOutput: false,
          debugMode: false,
        },
      },
    ],

    obfuscate(source, options) {
      const res = impl.ObfuscateSource(source, options);
      return { code: res.code, stats: res.stats };
    },
  };
}