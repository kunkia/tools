/**
 * Engine-agnostic contract for the JS obfuscator tool.
 * The page only talks to this interface; swapping the underlying engine means
 * writing a new adapter that implements `createXxxAdapter(impl)` and returning
 * `ObfuscatorAdapter`.
 */

export type EngineOptionValue = boolean | string;

export interface ObfuscatorStats {
  sourceSize: number;
  bytecodeSize: number;
  constantCount: number;
  outputSize: number;
  excludedFunctions: string[];
  warnings: string[];
  /** Effective protection strength reported by the adapter: max / standard / light / off. */
  strength?: string;
}

export interface ObfuscatorResult {
  code: string;
  stats: ObfuscatorStats;
}

/** Raw engine function as exposed by an implementation (browser bundle or module import). */
export interface ObfuscatorImpl {
  ObfuscateSource(source: string, options?: Record<string, EngineOptionValue>): ObfuscatorResult;
}

export interface EngineOptionChoice {
  value: string;
  /** i18n key for the choice label. */
  labelKey: string;
}

export interface EngineOptionDef {
  key: string;
  /** 'boolean' renders a toggle, 'select' renders a dropdown over `choices`. */
  type: 'boolean' | 'select';
  /** i18n key for the option label. */
  labelKey: string;
  /** i18n key for the option description. */
  descKey: string;
  default: EngineOptionValue;
  /** Required when type is 'select'. */
  choices?: EngineOptionChoice[];
}

export interface EnginePresetDef {
  id: string;
  /** i18n key for the preset label. */
  labelKey: string;
  /** Must list every option key so presets can be matched against the current state. */
  options: Record<string, EngineOptionValue>;
}

export interface ObfuscatorAdapter {
  id: string;
  options: EngineOptionDef[];
  presets: EnginePresetDef[];
  obfuscate(source: string, options: Record<string, EngineOptionValue>): ObfuscatorResult;
}