import type { ObfuscatorAdapter, ObfuscatorImpl } from './types';

/**
 * Adapter for the nodejs_obfuscator bytecode-VM engine (engine-nodejs, bundled
 * as global `NjsObf` in the browser or imported directly by the Worker API).
 */
export function createNodejsVmAdapter(impl: ObfuscatorImpl): ObfuscatorAdapter {
  return {
    id: 'nodejs-obfuscator',

    options: [
      {
        key: 'obfuscate',
        type: 'boolean',
        labelKey: 'obf.opt.enable.label',
        descKey: 'obf.opt.enable.desc',
        default: true,
      },
      {
        key: 'strength',
        type: 'select',
        labelKey: 'obf.opt.strength.label',
        descKey: 'obf.opt.strength.desc',
        default: 'standard',
        choices: [
          { value: 'light', labelKey: 'obf.strength.light' },
          { value: 'standard', labelKey: 'obf.strength.standard' },
          { value: 'max', labelKey: 'obf.strength.max' },
        ],
      },
      {
        key: 'stringEncryption',
        type: 'boolean',
        labelKey: 'obf.opt.strings.label',
        descKey: 'obf.opt.strings.desc',
        default: true,
      },
      {
        key: 'hashCompare',
        type: 'boolean',
        labelKey: 'obf.opt.hash.label',
        descKey: 'obf.opt.hash.desc',
        default: true,
      },
      {
        key: 'identifierRenaming',
        type: 'boolean',
        labelKey: 'obf.opt.rename.label',
        descKey: 'obf.opt.rename.desc',
        default: true,
      },
      {
        key: 'deadCode',
        type: 'boolean',
        labelKey: 'obf.opt.dead.label',
        descKey: 'obf.opt.dead.desc',
        default: true,
      },
      {
        key: 'runtimeObfuscation',
        type: 'boolean',
        labelKey: 'obf.opt.runtime.label',
        descKey: 'obf.opt.runtime.desc',
        default: true,
      },
      {
        key: 'opcodeVariants',
        type: 'boolean',
        labelKey: 'obf.opt.variants.label',
        descKey: 'obf.opt.variants.desc',
        default: true,
      },
    ],

    presets: [
      {
        id: 'max',
        labelKey: 'obf.preset.max',
        options: {
          obfuscate: true,
          strength: 'max',
          stringEncryption: true,
          hashCompare: true,
          identifierRenaming: true,
          deadCode: true,
          runtimeObfuscation: true,
          opcodeVariants: true,
        },
      },
      {
        id: 'standard',
        labelKey: 'obf.preset.standard',
        options: {
          obfuscate: true,
          strength: 'standard',
          stringEncryption: true,
          hashCompare: true,
          identifierRenaming: true,
          deadCode: true,
          runtimeObfuscation: true,
          opcodeVariants: true,
        },
      },
      {
        id: 'light',
        labelKey: 'obf.preset.light',
        options: {
          obfuscate: true,
          strength: 'light',
          stringEncryption: true,
          hashCompare: false,
          identifierRenaming: true,
          deadCode: false,
          runtimeObfuscation: true,
          opcodeVariants: true,
        },
      },
      {
        id: 'bytecode',
        labelKey: 'obf.preset.bytecode',
        options: {
          obfuscate: false,
          strength: 'standard',
          stringEncryption: true,
          hashCompare: true,
          identifierRenaming: true,
          deadCode: true,
          runtimeObfuscation: true,
          opcodeVariants: true,
        },
      },
    ],

    obfuscate(source, options) {
      const res = impl.ObfuscateSource(source, { ...options });
      const strength = options.obfuscate === false ? 'off' : String(options.strength || 'standard');
      return { code: res.code, stats: { ...res.stats, strength } };
    },
  };
}