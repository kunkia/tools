import qrcode from 'qrcode-generator';
import jsQR from 'jsqr';

export type EcLevel = 'L' | 'M' | 'Q' | 'H';

export interface QrMatrix {
  /** QR version, 1–40. */
  version: number;
  /** Module count per side (21 + 4 * (version - 1)). */
  size: number;
  /** size * size, row-major, 1 = dark module. */
  modules: Uint8Array;
  /** UTF-8 byte length of the encoded text. */
  bytes: number;
}

export type QrErrorCode = 'empty' | 'tooLong';

export class QrError extends Error {
  code: QrErrorCode;
  bytes?: number;
  max?: number;
  level?: EcLevel;

  constructor(code: QrErrorCode, message: string, extra: { bytes?: number; max?: number; level?: EcLevel } = {}) {
    super(message);
    this.name = 'QrError';
    this.code = code;
    this.bytes = extra.bytes;
    this.max = extra.max;
    this.level = extra.level;
  }
}

/** Max UTF-8 bytes a version-40 QR code can hold per error-correction level (byte mode). */
export const EC_CAPACITY_BYTES: Record<EcLevel, number> = { L: 2953, M: 2331, Q: 1663, H: 1273 };

const utf8Encoder = new TextEncoder();

// qrcode-generator's built-in `stringToBytes` truncates every UTF-16 code unit to one byte,
// which corrupts Chinese and other non-Latin-1 text. Swap in a real UTF-8 encoder.
qrcode.stringToBytes = (s: string): number[] => Array.from(utf8Encoder.encode(s));

export function encodeQr(text: string, level: EcLevel = 'M'): QrMatrix {
  if (!text.length) throw new QrError('empty', 'nothing to encode');
  const bytes = utf8Encoder.encode(text).length;
  const qr = qrcode(0, level);
  qr.addData(text, 'Byte');
  try {
    qr.make();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/overflow/i.test(msg)) {
      throw new QrError('tooLong', msg, { bytes, max: EC_CAPACITY_BYTES[level], level });
    }
    throw err;
  }
  const size = qr.getModuleCount();
  const modules = new Uint8Array(size * size);
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (qr.isDark(r, c)) modules[r * size + c] = 1;
    }
  }
  return { version: (size - 17) / 4, size, modules, bytes };
}

export interface RenderOptions {
  /** Preferred image width in pixels; the actual size snaps to a whole number of pixels per module. */
  targetSize?: number;
  /** Quiet zone width in modules. */
  margin?: number;
  fg?: string;
  bg?: string;
}

export interface RenderedQr {
  pixelSize: number;
  /** Pixels per module. */
  scale: number;
  margin: number;
}

function safeColor(value: string | undefined, fallback: string): string {
  return value && /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;
}

function resolveLayout(matrix: QrMatrix, opts: RenderOptions): { margin: number; total: number; scale: number; pixelSize: number; fg: string; bg: string } {
  const margin = Math.max(0, Math.min(16, Math.floor(opts.margin ?? 4)));
  const total = matrix.size + margin * 2;
  const target = Math.max(1, Math.floor(opts.targetSize ?? 384));
  const scale = Math.max(1, Math.floor(target / total));
  return {
    margin,
    total,
    scale,
    pixelSize: total * scale,
    fg: safeColor(opts.fg, '#000000'),
    bg: safeColor(opts.bg, '#ffffff'),
  };
}

/** Iterate dark-module runs per row: [row, startCol, length]. */
function forEachRun(matrix: QrMatrix, fn: (row: number, start: number, length: number) => void): void {
  const { size, modules } = matrix;
  for (let r = 0; r < size; r++) {
    let c = 0;
    while (c < size) {
      if (!modules[r * size + c]) {
        c++;
        continue;
      }
      const start = c;
      while (c < size && modules[r * size + c]) c++;
      fn(r, start, c - start);
    }
  }
}

export function drawQrToCanvas(canvas: HTMLCanvasElement, matrix: QrMatrix, opts: RenderOptions = {}): RenderedQr {
  const { margin, scale, pixelSize, fg, bg } = resolveLayout(matrix, opts);
  canvas.width = pixelSize;
  canvas.height = pixelSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context is unavailable');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, pixelSize, pixelSize);
  ctx.fillStyle = fg;
  forEachRun(matrix, (row, start, length) => {
    ctx.fillRect((margin + start) * scale, (margin + row) * scale, length * scale, scale);
  });
  return { pixelSize, scale, margin };
}

export function buildQrSvg(matrix: QrMatrix, opts: RenderOptions = {}): string {
  const { margin, total, scale, pixelSize, fg, bg } = resolveLayout(matrix, opts);
  const segments: string[] = [];
  forEachRun(matrix, (row, start, length) => {
    segments.push(`M${margin + start} ${margin + row}h${length}v1h-${length}z`);
  });
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${pixelSize}" height="${pixelSize}" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges">` +
    `<rect width="${total}" height="${total}" fill="${bg}"/>` +
    `<path d="${segments.join('')}" fill="${fg}"/>` +
    `</svg>\n`
  );
}

/** Decode a QR code from raw RGBA pixels. Returns the payload text, or null when nothing was found. */
export function decodeRgba(data: Uint8ClampedArray, width: number, height: number): string | null {
  if (width <= 0 || height <= 0 || data.length < width * height * 4) return null;
  try {
    const result = jsQR(data, width, height, { inversionAttempts: 'attemptBoth' });
    return result ? result.data : null;
  } catch {
    return null;
  }
}

export interface RasterQr {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** Rasterize a matrix into RGBA pixels (used by tests and as a canvas-free reference renderer). */
export function rasterizeMatrix(
  matrix: QrMatrix,
  opts: { scale?: number; margin?: number; fg?: [number, number, number]; bg?: [number, number, number] } = {},
): RasterQr {
  const scale = Math.max(1, Math.floor(opts.scale ?? 4));
  const margin = Math.max(0, Math.floor(opts.margin ?? 4));
  const fg = opts.fg ?? [0, 0, 0];
  const bg = opts.bg ?? [255, 255, 255];
  const total = matrix.size + margin * 2;
  const width = total * scale;
  const height = width;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const row = Math.floor(y / scale) - margin;
    for (let x = 0; x < width; x++) {
      const col = Math.floor(x / scale) - margin;
      const dark = row >= 0 && row < matrix.size && col >= 0 && col < matrix.size && matrix.modules[row * matrix.size + col] === 1;
      const color = dark ? fg : bg;
      const i = (y * width + x) * 4;
      data[i] = color[0];
      data[i + 1] = color[1];
      data[i + 2] = color[2];
      data[i + 3] = 255;
    }
  }
  return { data, width, height };
}