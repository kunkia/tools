/**
 * Engine-agnostic contract for the JS obfuscator tool.
 * The page only talks to this interface; swapping Obscura for another engine
 * (e.g. KrakVm) means writing a new adapter that implements ObfuscatorAdapter.
 */

export interface ObfuscatorStats {
  sourceSize: number;
  bytecodeSize: number;
  constantCount: number;
  outputSize: number;
  excludedFunctions: string[];
  warnings: string[];
}

export interface ObfuscatorResult {
  code: string;
  stats: ObfuscatorStats;
}

/** Raw engine function as exposed by an implementation (browser bundle or module import). */
export interface ObfuscatorImpl {
  ObfuscateSource(source: string, options?: Record<string, unknown>): ObfuscatorResult;
}

export interface EngineOptionDef {
  key: string;
  /** i18n key for the option label. */
  labelKey: string;
  /** i18n key for the option description. */
  descKey: string;
  default: boolean;
}

export interface EnginePresetDef {
  id: string;
  /** i18n key for the preset label. */
  labelKey: string;
  options: Record<string, boolean>;
}

export interface ObfuscatorAdapter {
  id: string;
  /** i18n key for the engine name. */
  nameKey: string;
  /** i18n key for the license note. */
  licenseKey: string;
  homepage: string;
  options: EngineOptionDef[];
  presets: EnginePresetDef[];
  obfuscate(source: string, options: Record<string, boolean>): ObfuscatorResult;
}