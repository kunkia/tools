// Type declarations for the nodejs_obfuscator browser / Workers entry.

export interface NodejsObfuscatorStats {
  sourceSize: number;
  bytecodeSize: number;
  constantCount: number;
  outputSize: number;
  excludedFunctions: string[];
  warnings: string[];
}

export interface NodejsObfuscatorResult {
  code: string;
  stats: NodejsObfuscatorStats;
}

export function ObfuscateSource(
  source: string,
  options?: Record<string, boolean | string>,
): NodejsObfuscatorResult;