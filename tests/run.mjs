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

console.log(`\nAll ${passed} checks passed.`);