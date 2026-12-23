import { build } from 'esbuild';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = path.join(root, '.tmp', 'test');
fs.mkdirSync(tmp, { recursive: true });

// The engine's vendored uglify-js bundle is generated; make sure it exists.
{
  const { vendorUglify } = await import(pathToFileURL(path.join(root, 'scripts/vendor-uglify.mjs')).href);
  vendorUglify();
}

async function bundleTo(entry, outfile, platform, format) {
  await build({
    entryPoints: [path.join(root, entry)],
    bundle: true,
    platform,
    format,
    target: ['node18'],
    outfile: path.join(tmp, outfile),
    logLevel: 'warning',
  });
  return import(pathToFileURL(path.join(tmp, outfile)).href + `?t=${Date.now()}`);
}

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
}

// ---------------------------------------------------------------------------
// Base64
// ---------------------------------------------------------------------------
const base64 = await bundleTo('src/shared/base64.ts', 'base64.mjs', 'neutral', 'esm');
const { encodeUtf8ToBase64, decodeBase64ToText, Base64Error } = base64;

console.log('Base64');
check('standard vectors', () => {
  assert.equal(encodeUtf8ToBase64(''), '');
  assert.equal(encodeUtf8ToBase64('f'), 'Zg==');
  assert.equal(encodeUtf8ToBase64('fo'), 'Zm8=');
  assert.equal(encodeUtf8ToBase64('foo'), 'Zm9v');
  assert.equal(encodeUtf8ToBase64('hello'), 'aGVsbG8=');
  assert.equal(decodeBase64ToText('aGVsbG8='), 'hello');
});

check('UTF-8 text round trip (Chinese + emoji + newlines)', () => {
  const samples = [
    '你好，世界！',
    '多行文本\nline 2\r\n\tTAB',
    '🚀 emoji 👨‍👩‍👧‍👦 测试',
    '{"key":"值","arr":[1,2,3]}',
  ];
  for (const s of samples) {
    const enc = encodeUtf8ToBase64(s);
    assert.equal(decodeBase64ToText(enc), s);
    const encUrl = encodeUtf8ToBase64(s, { urlSafe: true, padding: false });
    assert.ok(!/[+/=]/.test(encUrl));
    assert.equal(decodeBase64ToText(encUrl), s);
  }
});

check('URL-safe and padding options', () => {
  assert.equal(encodeUtf8ToBase64('??>'), 'Pz8+');
  assert.equal(encodeUtf8ToBase64('??>', { urlSafe: true }), 'Pz8-');
  assert.equal(encodeUtf8ToBase64('hello', { padding: false }), 'aGVsbG8');
  assert.equal(encodeUtf8ToBase64('f', { padding: false }), 'Zg');
});

check('line wrapping at 76 chars', () => {
  const src = 'abcdefghij'.repeat(40);
  const enc = encodeUtf8ToBase64(src, { wrap: 76 });
  const lines = enc.split('\n');
  assert.ok(lines.length > 1);
  for (const line of lines) assert.ok(line.length <= 76);
  assert.equal(decodeBase64ToText(enc), src);
});

check('decode tolerates whitespace and missing padding', () => {
  assert.equal(decodeBase64ToText(' aGVs\nbG8= \r\n'), 'hello');
  assert.equal(decodeBase64ToText('aGVsbG8'), 'hello');
  assert.equal(decodeBase64ToText('Zg'), 'f');
});

check('decode errors carry structured codes', () => {
  const codeOf = (fn) => {
    try { fn(); } catch (e) { assert.ok(e instanceof Base64Error); return e.code; }
    return null;
  };
  assert.equal(codeOf(() => decodeBase64ToText('')), 'empty');
  assert.equal(codeOf(() => decodeBase64ToText('   \n')), 'empty');
  assert.equal(codeOf(() => decodeBase64ToText('aGVsbG8*')), 'char');
  assert.equal(codeOf(() => decodeBase64ToText('A')), 'length');
  assert.equal(codeOf(() => decodeBase64ToText('aGVsbG8==')), 'length');
  assert.equal(codeOf(() => decodeBase64ToText('/w==')), 'utf8');
});

// ---------------------------------------------------------------------------
// Obfuscator (nodejs_obfuscator adapter)
// ---------------------------------------------------------------------------
console.log('Obfuscator (nodejs_obfuscator)');
const engineMod = await bundleTo('engine-nodejs/browser.js', 'njs-obf-engine.mjs', 'node', 'esm');
const ObfuscateSource = engineMod.ObfuscateSource || engineMod.default.ObfuscateSource;
const adapterMod = await bundleTo('src/tools/obfuscator/engine/nodejs-vm.ts', 'nodejs-vm-adapter.mjs', 'node', 'esm');
const adapter = adapterMod.createNodejsVmAdapter({ ObfuscateSource });

check('adapter exposes options and presets', () => {
  assert.equal(adapter.id, 'nodejs-obfuscator');
  assert.equal(adapter.options.length, 8);
  assert.deepEqual(adapter.presets.map((p) => p.id), ['max', 'standard', 'light', 'bytecode']);
  for (const preset of adapter.presets) {
    for (const opt of adapter.options) {
      assert.ok(Object.prototype.hasOwnProperty.call(preset.options, opt.key), `${preset.id}: missing option ${opt.key}`);
    }
  }
});

const sample = `function add(a, b) {
  return a + b;
}
function greet(name) {
  const parts = ['您好', name];
  return parts.join('，');
}
console.log(add(2, 3));
console.log(greet('世界'));
`;

const modernSample = `class Counter {
  constructor(start) { this.value = start; }
  add(n) { this.value += n; return this; }
  getValue() { return this.value; }
}
async function compute(nums) {
  const [first, ...rest] = nums;
  let total = first;
  for (const n of rest) { total += await Promise.resolve(n); }
  return new Counter(total).add(1).getValue();
}
compute([1, 2, 3, 4]).then((v) => console.log('sum=' + v));
`;

async function runCode(code) {
  const logs = [];
  const origLog = console.log;
  const origErr = console.error;
  console.log = (...args) => logs.push(args.map((a) => (typeof a === 'object' && a !== null ? JSON.stringify(a) : String(a))).join(' '));
  console.error = (...args) => logs.push('[error] ' + args.map(String).join(' '));
  try {
    const p = (0, eval)(code);
    await Promise.resolve(p);
    await new Promise((r) => setTimeout(r, 20));
  } finally {
    console.log = origLog;
    console.error = origErr;
  }
  return logs;
}

for (const preset of adapter.presets) {
  const options = { ...preset.options };
  const res = adapter.obfuscate(sample, options);
  assert.ok(res.code.length > 0, `${preset.id}: empty output`);
  assert.ok(!res.code.includes('function add'), `${preset.id}: source leaked`);
  assert.ok(res.stats.outputSize > 0);
  const logs = await runCode(res.code);
  assert.deepEqual(logs, ['5', '您好，世界'], `${preset.id}: obfuscated output behaves differently`);
  passed++;
  console.log(`  ok  preset "${preset.id}" output runs with identical result (${(res.code.length / 1024).toFixed(1)} KB)`);
}

{
  const standard = adapter.presets.find((p) => p.id === 'standard');
  const res = adapter.obfuscate(modernSample, { ...standard.options });
  assert.ok(!res.code.includes('class Counter'), 'standard: source leaked');
  const logs = await runCode(res.code);
  assert.deepEqual(logs, ['sum=11'], 'modern syntax (class / async / await / destructuring / for-of) behaves differently');
  passed++;
  console.log(`  ok  modern syntax (async/await, class, destructuring, for-of) runs identically (${(res.code.length / 1024).toFixed(1)} KB)`);
}

check('adapter reports the effective strength', () => {
  const byId = Object.fromEntries(adapter.presets.map((p) => [p.id, p.options]));
  assert.equal(adapter.obfuscate('console.log(1);', { ...byId.standard }).stats.strength, 'standard');
  assert.equal(adapter.obfuscate('console.log(1);', { ...byId.max }).stats.strength, 'max');
  assert.equal(adapter.obfuscate('console.log(1);', { ...byId.bytecode }).stats.strength, 'off');
});

check('unsupported syntax (generator) is rejected with a clear error', () => {
  const genSrc = 'function* gen() { yield 1; } console.log(gen().next().value);';
  assert.throws(() => adapter.obfuscate(genSrc, { ...adapter.presets[1].options }), /generator/i);
});

check('randomness: two builds differ', () => {
  const a = adapter.obfuscate('console.log("same");', { ...adapter.presets[0].options });
  const b = adapter.obfuscate('console.log("same");', { ...adapter.presets[0].options });
  assert.notEqual(a.code, b.code);
});

// ---------------------------------------------------------------------------
// QR code (qrcode-generator + jsQR)
// ---------------------------------------------------------------------------
console.log('QR code');
const qrMod = await bundleTo('src/tools/qrcode/qr.ts', 'qr.mjs', 'node', 'esm');
const { encodeQr, rasterizeMatrix, decodeRgba, buildQrSvg, QrError, EC_CAPACITY_BYTES } = qrMod;

check('round trip: ASCII / URL / Chinese / emoji / multiline across all EC levels', () => {
  const samples = [
    'hello',
    'https://example.com/path?q=1&lang=zh-CN',
    '你好，世界！二维码本地生成',
    '多行文本\nline 2\r\n\tTAB 🚀 emoji 👨‍👩‍👧‍👦',
    JSON.stringify({ name: '二维码', items: [1, 2, 3] }),
  ];
  for (const s of samples) {
    for (const level of ['L', 'M', 'Q', 'H']) {
      const m = encodeQr(s, level);
      assert.equal(m.bytes, Buffer.byteLength(s, 'utf8'), `byte length mismatch @ ${level}`);
      const raster = rasterizeMatrix(m, { scale: 3, margin: 4 });
      const decoded = decodeRgba(raster.data, raster.width, raster.height);
      assert.equal(decoded, s, `round trip failed for ${JSON.stringify(s)} @ ${level}`);
    }
  }
});

check('version grows with content and matches module count', () => {
  const small = encodeQr('a', 'M');
  const big = encodeQr('a'.repeat(1000), 'M');
  assert.equal(small.version, 1);
  assert.equal(small.size, 21);
  assert.equal(small.modules.length, 21 * 21);
  assert.ok(big.version > small.version);
  assert.equal(big.size, 17 + 4 * big.version);
  const raster = rasterizeMatrix(big, { scale: 2, margin: 4 });
  assert.equal(decodeRgba(raster.data, raster.width, raster.height), 'a'.repeat(1000));
});

check('near-capacity text encodes (version 40) and overflow is rejected', () => {
  const limit = EC_CAPACITY_BYTES.L;
  const m = encodeQr('x'.repeat(limit), 'L');
  assert.equal(m.version, 40);
  assert.throws(
    () => encodeQr('x'.repeat(limit + 1), 'L'),
    (e) => e instanceof QrError && e.code === 'tooLong' && e.max === limit && e.level === 'L',
  );
  assert.throws(() => encodeQr('', 'M'), (e) => e instanceof QrError && e.code === 'empty');
});

check('inverted colors still decode; blank pixels return null', () => {
  const m = encodeQr('inverted', 'M');
  const inv = rasterizeMatrix(m, { scale: 4, margin: 4, fg: [255, 255, 255], bg: [0, 0, 0] });
  assert.equal(decodeRgba(inv.data, inv.width, inv.height), 'inverted');
  const blank = new Uint8ClampedArray(64 * 64 * 4).fill(255);
  assert.equal(decodeRgba(blank, 64, 64), null);
  assert.equal(decodeRgba(new Uint8ClampedArray(0), 0, 0), null);
});

check('SVG output is well-formed and keeps module geometry', () => {
  const m = encodeQr('svg check', 'M');
  const svg = buildQrSvg(m, { targetSize: 384, margin: 4, fg: '#112233', bg: '#ffffff' });
  const total = m.size + 8;
  const scale = Math.floor(384 / total);
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(svg.includes(`viewBox="0 0 ${total} ${total}"`));
  assert.ok(svg.includes(`width="${total * scale}"`));
  assert.ok(svg.includes('fill="#112233"'));
  assert.ok(svg.endsWith('</svg>\n'));
});

console.log(`\nAll ${passed} checks passed.`);