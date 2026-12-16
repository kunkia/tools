/**
 * Base64 codec shared by the browser page and the Pages Function.
 * No Node / Buffer dependency: works identically in browsers, Workers and Node 18+.
 */

export type Base64ErrorCode = 'empty' | 'char' | 'length' | 'utf8';

export class Base64Error extends Error {
  readonly code: Base64ErrorCode;
  readonly detail: string | undefined;

  constructor(code: Base64ErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'Base64Error';
    this.code = code;
    this.detail = detail;
  }
}

export interface Base64EncodeOptions {
  /** Use '-' and '_' instead of '+' and '/'. */
  urlSafe?: boolean;
  /** Append '=' padding (default true). */
  padding?: boolean;
  /** Wrap output lines at this many characters (0 / undefined = no wrapping). */
  wrap?: number;
}

const STD_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** Reverse lookup: char code -> 6-bit value, or -1 when invalid. Built once. */
const LOOKUP: Int8Array = (() => {
  const table = new Int8Array(128).fill(-1);
  for (let i = 0; i < 64; i++) {
    table[STD_ALPHABET.charCodeAt(i)] = i;
    table[URL_ALPHABET.charCodeAt(i)] = i;
  }
  return table;
})();

export function encodeUtf8ToBase64(input: string, opts: Base64EncodeOptions = {}): string {
  const bytes = new TextEncoder().encode(input);
  const alphabet = opts.urlSafe ? URL_ALPHABET : STD_ALPHABET;
  const padding = opts.padding !== false;
  const parts: string[] = [];

  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : undefined;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : undefined;

    parts.push(alphabet[b0 >> 2]);
    parts.push(alphabet[((b0 & 0x03) << 4) | ((b1 ?? 0) >> 4)]);
    if (b1 === undefined) {
      if (padding) parts.push('==');
    } else {
      parts.push(alphabet[((b1 & 0x0f) << 2) | ((b2 ?? 0) >> 6)]);
      if (b2 === undefined) {
        if (padding) parts.push('=');
      } else {
        parts.push(alphabet[b2 & 0x3f]);
      }
    }
  }

  let out = parts.join('');
  const wrap = opts.wrap && opts.wrap > 0 ? Math.floor(opts.wrap) : 0;
  if (wrap > 0 && out.length > wrap) {
    const lines: string[] = [];
    for (let i = 0; i < out.length; i += wrap) lines.push(out.slice(i, i + wrap));
    out = lines.join('\n');
  }
  return out;
}

export function decodeBase64ToText(input: string): string {
  // Whitespace (spaces, tabs, CR/LF, full-width spaces not included) is ignored.
  const cleaned = input.replace(/[\t\n\r ]+/g, '');
  if (!cleaned) throw new Base64Error('empty');

  for (let i = 0; i < cleaned.length; i++) {
    const code = cleaned.charCodeAt(i);
    if (code > 127 || (LOOKUP[code] === -1 && cleaned[i] !== '=')) {
      throw new Base64Error('char', cleaned[i]);
    }
  }

  // Padding is optional on input, but '=' may only appear at the very end (at most twice).
  const firstPad = cleaned.indexOf('=');
  let body = cleaned;
  if (firstPad !== -1) {
    const pad = cleaned.slice(firstPad);
    if (!/^={1,2}$/.test(pad) || cleaned.length % 4 !== 0) throw new Base64Error('length');
    body = cleaned.slice(0, firstPad);
  }

  const rem = body.length % 4;
  if (rem === 1) throw new Base64Error('length');

  const outLen = Math.floor((body.length * 3) / 4);
  const out = new Uint8Array(outLen);
  let o = 0;
  let i = 0;
  const full = body.length - rem;
  for (; i < full; i += 4) {
    const v = (LOOKUP[body.charCodeAt(i)] << 18) | (LOOKUP[body.charCodeAt(i + 1)] << 12) | (LOOKUP[body.charCodeAt(i + 2)] << 6) | LOOKUP[body.charCodeAt(i + 3)];
    out[o++] = (v >> 16) & 0xff;
    out[o++] = (v >> 8) & 0xff;
    out[o++] = v & 0xff;
  }
  if (rem === 2) {
    const v = (LOOKUP[body.charCodeAt(i)] << 18) | (LOOKUP[body.charCodeAt(i + 1)] << 12);
    out[o++] = (v >> 16) & 0xff;
  } else if (rem === 3) {
    const v = (LOOKUP[body.charCodeAt(i)] << 18) | (LOOKUP[body.charCodeAt(i + 1)] << 12) | (LOOKUP[body.charCodeAt(i + 2)] << 6);
    out[o++] = (v >> 16) & 0xff;
    out[o++] = (v >> 8) & 0xff;
  }

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(out.subarray(0, o));
  } catch {
    throw new Base64Error('utf8');
  }
}