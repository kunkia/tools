// Browser-level smoke test: drives headless Edge over CDP against wrangler pages dev.
const CDP = 'http://127.0.0.1:9333';
const APP = 'http://127.0.0.1:8788';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function newTarget() {
  const res = await fetch(`${CDP}/json/new?about:blank`, { method: 'PUT' });
  if (!res.ok) throw new Error('cannot create target: ' + res.status + ' ' + (await res.text()));
  return res.json();
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    const events = [];
    ws.addEventListener('open', () => resolve({
      send(method, params = {}) {
        const id = nextId++;
        return new Promise((res, rej) => {
          pending.set(id, { res, rej });
          ws.send(JSON.stringify({ id, method, params }));
        });
      },
      events,
      close: () => ws.close(),
    }));
    ws.addEventListener('error', (e) => reject(new Error('ws error ' + (e.message || ''))));
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message)); else res(msg.result);
      } else if (msg.method) {
        events.push(msg);
      }
    });
  });
}

let pass = 0;
function assert(cond, msg) {
  if (!cond) throw new Error('ASSERT FAILED: ' + msg);
  pass++;
  console.log('  ok  ' + msg);
}

const target = await newTarget();
const cdp = await connect(target.webSocketDebuggerUrl);
await cdp.send('Page.enable');
await cdp.send('Runtime.enable');

const consoleErrors = [];
const origOnMessage = null;
void origOnMessage;

async function evaluate(expression, awaitPromise = false) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) {
    throw new Error('JS exception: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  }
  return r.result.value;
}

async function goto(path) {
  await cdp.send('Page.navigate', { url: APP + path });
  await sleep(1200);
  // wait for our page module to finish bootstrapping
  for (let i = 0; i < 30; i++) {
    const ready = await evaluate(`document.readyState === 'complete' && !!document.querySelector('.brand-name')`);
    if (ready) break;
    await sleep(200);
  }
  await sleep(200);
}

// ---- Home -----------------------------------------------------------------
await goto('/');
assert((await evaluate(`document.querySelectorAll('#toolGrid .tool-card').length`)) === 4, 'home: 4 tool cards rendered from registry');
assert((await evaluate(`document.querySelectorAll('.site-nav .nav-link').length`)) === 3, 'home: nav links only list built-in tools');
// normalize to zh for deterministic checks
await evaluate(`document.querySelector('[data-lang-set="zh"]').click()`);
await sleep(150);
assert((await evaluate(`document.title`)) === '开发工具箱', 'lang: zh title applied');

// theme switching (global)
await evaluate(`document.querySelector('[data-theme-set="light"]').click()`);
await sleep(100);
assert((await evaluate(`document.documentElement.getAttribute('data-theme')`)) === 'light', 'theme: light applied');
assert((await evaluate(`localStorage.getItem('tools.theme')`)) === 'light', 'theme: persisted to tools.theme');
await evaluate(`document.querySelector('[data-theme-set="dark"]').click()`);
await sleep(100);
assert((await evaluate(`document.documentElement.getAttribute('data-theme')`)) === 'dark', 'theme: dark applied');

// language switching (global)
await evaluate(`document.querySelector('[data-lang-set="en"]').click()`);
await sleep(150);
assert((await evaluate(`document.documentElement.getAttribute('data-lang')`)) === 'en', 'lang: en applied');
assert((await evaluate(`document.title`)) === 'Dev Tools', 'lang: title updated');
assert((await evaluate(`Array.from(document.querySelectorAll('#toolGrid h3')).map(n => n.textContent).join('|')`)) === 'Base64 Encoder / Decoder|JS Code Obfuscator|QR Code|LAN File Transfer', 'lang: home cards re-rendered in English');
assert((await evaluate(`(() => { const a = document.querySelectorAll('#toolGrid .tool-card')[3]; return a.href + '|' + a.target + '|' + a.rel; })()`)) === 'https://lanshare.luckyheath.com/|_blank|noopener noreferrer', 'home: external tool opens in new tab');

// ---- global persistence across pages --------------------------------------
await goto('/obfuscator/');
assert((await evaluate(`document.documentElement.getAttribute('data-theme')`)) === 'dark', 'persistence: dark theme carried to obfuscator page');
assert((await evaluate(`document.documentElement.getAttribute('data-lang')`)) === 'en', 'persistence: en language carried to obfuscator page');
assert((await evaluate(`document.querySelectorAll('#obfOptions .option-tile').length`)) === 8, 'obfuscator: 8 option tiles from adapter');
assert((await evaluate(`document.querySelectorAll('#obfOptions .option-select').length`)) === 1, 'obfuscator: 1 select option (strength) rendered');
assert((await evaluate(`document.querySelectorAll('#obfPresets .preset-btn').length`)) === 4, 'obfuscator: 4 presets from adapter');
assert((await evaluate(`document.querySelector('#obfPresets .active-preset')?.dataset.preset`)) === 'standard', 'obfuscator: default state highlights "standard"');
assert((await evaluate(`typeof NjsObf === 'object' && typeof NjsObf.ObfuscateSource === 'function'`)) === true, 'obfuscator: nodejs_obfuscator engine bundle loaded');

// switch language to zh in-place: dynamic UI must re-render
await evaluate(`document.querySelector('[data-lang-set="zh"]').click()`);
await sleep(150);
assert((await evaluate(`Array.from(document.querySelectorAll('#obfOptions .tile-label')).map(n => n.textContent).join('|')`)) === '启用防护|防护强度|字符串 XOR 编码|字符串哈希比较|标识符重命名|死代码注入|运行时源码混淆|多态 opcode 变体', 'obfuscator: option labels re-rendered in Chinese');
assert((await evaluate(`Array.from(document.querySelectorAll('#obfPresets .preset-btn')).map(n => n.textContent).join('|')`)) === '最强|标准|轻量|仅字节码', 'obfuscator: preset labels re-rendered in Chinese');
assert((await evaluate(`Array.from(document.querySelectorAll('#obfOptions .option-select option')).map(n => n.textContent).join('|')`)) === '轻量|标准|最强', 'obfuscator: select choices re-rendered in Chinese');
assert((await evaluate(`document.querySelectorAll('.tool-footer > p').length`)) === 0, 'obfuscator: engine / vendor credit lines removed from footer');

// obfuscate
const sample = "function add(a, b) {\\n  return a + b;\\n}\\nconsole.log(add(2, 3));\\nconsole.log('你好');\\n";
await evaluate(`(() => { const el = document.getElementById('obfSource'); el.value = "${sample.replace(/"/g, '\\"')}"; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
await evaluate(`document.getElementById('obfBtn').click()`);
await sleep(400);
const outLen = await evaluate(`document.getElementById('obfOutput').textContent.length`);
assert(outLen > 1000, 'obfuscator: output produced (' + outLen + ' chars)');
assert((await evaluate(`document.getElementById('obfOutputPanel').classList.contains('hidden')`)) === false, 'obfuscator: output panel shown');
assert((await evaluate(`document.getElementById('obfStatusText').textContent`)) === '完成', 'obfuscator: status done (zh)');
assert((await evaluate(`document.getElementById('statBytes').textContent`)) !== '-', 'obfuscator: stats filled');
assert((await evaluate(`document.getElementById('statStrength').textContent`)) === '标准', 'obfuscator: strength stat shows standard (zh)');
assert((await evaluate(`document.getElementById('obfDownloadBar').classList.contains('hidden')`)) === false, 'obfuscator: download bar visible');
assert((await evaluate(`document.getElementById('obfOutput').textContent.includes('function add')`)) === false, 'obfuscator: source identifiers are gone from output');

// sandboxed run
await evaluate(`document.getElementById('obfRunBtn').click()`);
for (let i = 0; i < 40; i++) {
  if ((await evaluate(`document.getElementById('obfRunStatus').textContent`)) === '完成') break;
  await sleep(100);
}
const runText = await evaluate(`document.getElementById('obfRunResult').textContent`);
assert(runText.includes('5') && runText.includes('你好'), 'obfuscator: sandbox run output = ' + JSON.stringify(runText));
const runStatus1 = await evaluate(`document.getElementById('obfRunStatus').textContent`);
assert(runStatus1 === '完成', 'obfuscator: run status done (' + JSON.stringify(runStatus1) + ')');
assert((await evaluate(`document.querySelectorAll('iframe[sandbox]').length`)) === 0, 'obfuscator: sandbox iframe cleaned up after done');

// bytecode-only preset (protection master switch off) must run correctly too
await evaluate(`document.querySelector('#obfPresets [data-preset="bytecode"]').click()`);
await sleep(100);
assert((await evaluate(`document.querySelector('#obfPresets .active-preset')?.dataset.preset`)) === 'bytecode', 'obfuscator: bytecode-only preset selected');
await evaluate(`document.getElementById('obfBtn').click()`);
await sleep(400);
assert((await evaluate(`document.getElementById('statStrength').textContent`)) === '关闭', 'obfuscator: strength stat shows off for bytecode-only');
await evaluate(`document.getElementById('obfRunBtn').click()`);
for (let i = 0; i < 40; i++) {
  if ((await evaluate(`document.getElementById('obfRunStatus').textContent`)) === '完成') break;
  await sleep(100);
}
const runText2 = await evaluate(`document.getElementById('obfRunResult').textContent`);
assert(runText2.includes('5') && runText2.includes('你好'), 'obfuscator: bytecode-only preset run output = ' + JSON.stringify(runText2));

// switching the strength dropdown away from a preset clears the active preset highlight
await evaluate(`(() => { const s = document.querySelector('#obfOptions .option-select'); s.value = 'max'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
await sleep(100);
assert((await evaluate(`document.querySelector('#obfPresets .active-preset')`)) === null, 'obfuscator: changing strength clears active preset');

// warning for unsupported generator syntax
await evaluate(`(() => { document.getElementById('obfClear').click(); const el = document.getElementById('obfSource'); el.value = 'function* gen() { yield 1; } console.log(gen().next().value);'; })()`);
await evaluate(`document.getElementById('obfBtn').click()`);
await sleep(300);
assert((await evaluate(`document.getElementById('obfStatusText').textContent`)) === '失败', 'obfuscator: generator syntax reports failure');
assert((await evaluate(`document.getElementById('obfOutput').textContent.includes('generator')`)) === true, 'obfuscator: error message shown in output');

// ---- Base64 page -----------------------------------------------------------
await goto('/base64/');
assert((await evaluate(`document.documentElement.getAttribute('data-theme')`)) === 'dark', 'base64: theme persisted');
await evaluate(`(() => { const el = document.getElementById('b64Input'); el.value = '你好，世界！hello'; document.getElementById('b64Encode').click(); })()`);
const enc = await evaluate(`document.getElementById('b64Output').value`);
assert(enc === '5L2g5aW977yM5LiW55WM77yBaGVsbG8=', 'base64: encode Chinese text = ' + enc);
assert((await evaluate(`document.getElementById('b64StatusDot').className`)).includes('ok'), 'base64: ok status');
await evaluate(`document.getElementById('b64Swap').click()`);
await evaluate(`document.getElementById('b64Decode').click()`);
assert((await evaluate(`document.getElementById('b64Output').value`)) === '你好，世界！hello', 'base64: swap + decode roundtrip');
// options: url-safe, no padding, wrap
await evaluate(`(() => { document.getElementById('b64UrlSafe').checked = true; document.getElementById('b64Padding').checked = false; document.getElementById('b64Wrap').checked = true; const el = document.getElementById('b64Input'); el.value = '??>'.repeat(40); document.getElementById('b64Encode').click(); })()`);
const enc2 = await evaluate(`document.getElementById('b64Output').value`);
assert(enc2.includes('\n') && !/[+/=]/.test(enc2), 'base64: url-safe + no padding + wrapped output');
// invalid input error
await evaluate(`(() => { document.getElementById('b64Input').value = 'aGVsbG8*'; document.getElementById('b64Decode').click(); })()`);
assert((await evaluate(`document.getElementById('b64StatusDot').className`)).includes('error'), 'base64: invalid char shows error status');
assert((await evaluate(`document.getElementById('b64StatusText').textContent`)).includes('*'), 'base64: error message names the bad character');

// ---- QR Code page ----------------------------------------------------------
await goto('/qrcode/');
assert((await evaluate(`document.documentElement.getAttribute('data-lang')`)) === 'zh', 'qrcode: zh language persisted');
assert((await evaluate(`document.querySelectorAll('.site-nav .nav-link').length`)) === 3, 'qrcode: nav lists 3 built-in tools');
assert((await evaluate(`document.querySelector('#qrTabEncode').classList.contains('active')`)) === true, 'qrcode: encode tab active by default');
assert((await evaluate(`document.getElementById('qrDecodePane').classList.contains('hidden')`)) === true, 'qrcode: decode pane hidden by default');
assert((await evaluate(`document.getElementById('qrCameraBox').classList.contains('hidden')`)) === true, 'qrcode: camera box hidden by default (not auto-started)');

// text -> QR code
const qrText = '你好，二维码！https://example.com/a?b=1';
await evaluate(`(() => { const el = document.getElementById('qrText'); el.value = ${JSON.stringify(qrText)}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
await sleep(150);
assert((await evaluate(`document.getElementById('qrCanvas').classList.contains('hidden')`)) === false, 'qrcode: canvas shown after typing');
assert((await evaluate(`document.getElementById('qrCanvas').width`)) > 100, 'qrcode: canvas has pixels');
assert((await evaluate(`document.getElementById('qrEncStatusText').textContent`)) === '已生成二维码', 'qrcode: encode status ok (zh)');
assert((await evaluate(`document.getElementById('qrPreviewInfo').textContent`)).includes('版本'), 'qrcode: preview shows version/size info');

// QR code -> text via drag-drop of the generated PNG (exercises canvas -> file -> image decode in-browser)
await evaluate(`document.getElementById('qrTabDecode').click()`);
assert((await evaluate(`document.getElementById('qrDecodePane').classList.contains('hidden')`)) === false, 'qrcode: decode pane shown after tab switch');
await evaluate(`(async () => {
  const canvas = document.getElementById('qrCanvas');
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  const file = new File([blob], 'qr.png', { type: 'image/png' });
  const dt = new DataTransfer();
  dt.items.add(file);
  const drop = document.getElementById('qrDrop');
  drop.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true, cancelable: true }));
  drop.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
})()`, true);
await sleep(600);
assert((await evaluate(`document.getElementById('qrResult').value`)) === qrText, 'qrcode: drop PNG decodes back to original text');
assert((await evaluate(`document.getElementById('qrDecStatusText').textContent`)).includes('识别成功'), 'qrcode: decode status ok (zh)');
assert((await evaluate(`document.getElementById('qrSourcePreview').classList.contains('hidden')`)) === false, 'qrcode: loaded image is previewed');
assert((await evaluate(`document.getElementById('qrPreviewImage').naturalWidth`)) > 0, 'qrcode: preview image has pixels');
assert((await evaluate(`document.getElementById('qrSourceCaption').textContent`)).includes('已载入图片'), 'qrcode: preview caption shows image info');
assert((await evaluate(`document.getElementById('qrDrop').classList.contains('hidden')`)) === true, 'qrcode: drop zone hidden once image is loaded');

// decode tab: no QR in a blank image reports a clear error
await evaluate(`(async () => {
  const c = document.createElement('canvas'); c.width = 120; c.height = 120;
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 120, 120);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const file = new File([blob], 'blank.png', { type: 'image/png' });
  const dt = new DataTransfer(); dt.items.add(file);
  document.getElementById('qrDrop').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
})()`, true);
await sleep(400);
assert((await evaluate(`document.getElementById('qrDecStatusText').textContent`)) === '未在图片中识别到二维码', 'qrcode: blank image reports no QR found');

// placeholder-style image input path (file picker change event)
await evaluate(`(async () => {
  const c = document.createElement('canvas'); c.width = 180; c.height = 180;
  const qrCanvas = document.getElementById('qrCanvas');
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 180, 180); ctx.drawImage(qrCanvas, 0, 0, 180, 180);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const file = new File([blob], 'small.png', { type: 'image/png' });
  const dt = new DataTransfer(); dt.items.add(file);
  const input = document.getElementById('qrFile');
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
})()`, true);
await sleep(600);
assert((await evaluate(`document.getElementById('qrResult').value`)) === qrText, 'qrcode: downscaled image still decodes via file picker');

// pick button is a native <label for> and the file input stays clickable (not display:none)
assert((await evaluate(`document.getElementById('qrPick').getAttribute('for') + '|' + document.getElementById('qrPick').tagName`)) === 'qrFile|LABEL', 'qrcode: pick button is a native label bound to the file input');
assert((await evaluate(`getComputedStyle(document.getElementById('qrFile')).display !== 'none'`)) === true, 'qrcode: file input is not display:none');

// drop anywhere on the decode tab (here: on the result textarea, outside the dashed box)
await evaluate(`document.getElementById('qrClearDecode').click()`);
await sleep(100);
assert((await evaluate(`document.getElementById('qrSourcePreview').classList.contains('hidden')`)) === true, 'qrcode: clear hides image preview');
assert((await evaluate(`document.getElementById('qrDrop').classList.contains('hidden')`)) === false, 'qrcode: clear restores drop zone');
await evaluate(`(async () => {
  const canvas = document.getElementById('qrCanvas');
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  const dt = new DataTransfer();
  dt.items.add(new File([blob], 'drop-anywhere.png', { type: 'image/png' }));
  const ev = new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true });
  document.getElementById('qrResult').dispatchEvent(ev);
  window.__dropPrevented = ev.defaultPrevented;
})()`, true);
await sleep(700);
assert((await evaluate(`window.__dropPrevented`)) === true, 'qrcode: drop on decode tab is intercepted');
assert((await evaluate(`document.getElementById('qrResult').value`)) === qrText, 'qrcode: dropping outside the dashed box still decodes');

// dropping something that is not an image gives a clear message
await evaluate(`(() => {
  const dt = new DataTransfer();
  dt.items.add(new File(['hello'], 'note.txt', { type: 'text/plain' }));
  document.getElementById('qrDrop').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
})()`);
await sleep(300);
assert((await evaluate(`document.getElementById('qrDecStatusText').textContent`)).includes('不是图片文件'), 'qrcode: dropping a non-image shows a clear error');

// paste button: reads the clipboard image through navigator.clipboard.read()
await evaluate(`document.getElementById('qrClearDecode').click()`);
await evaluate(`(async () => {
  const canvas = document.getElementById('qrCanvas');
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  window.__origRead = navigator.clipboard.read;
  Object.defineProperty(navigator.clipboard, 'read', {
    configurable: true,
    value: async () => [{ types: ['image/png'], getType: async () => blob }],
  });
  document.getElementById('qrPaste').click();
})()`, true);
await sleep(700);
assert((await evaluate(`document.getElementById('qrResult').value`)) === qrText, 'qrcode: paste button decodes clipboard image');
assert((await evaluate(`document.getElementById('qrDecStatusText').textContent`)).includes('识别成功'), 'qrcode: paste button reports success');
assert((await evaluate(`document.getElementById('qrSourcePreview').classList.contains('hidden')`)) === false, 'qrcode: pasted image is previewed');
assert((await evaluate(`document.getElementById('qrDrop').classList.contains('hidden')`)) === true, 'qrcode: drop zone hidden after paste');

// clipboard without an image gives a clear message
await evaluate(`(async () => {
  Object.defineProperty(navigator.clipboard, 'read', {
    configurable: true,
    value: async () => [{ types: ['text/plain'], getType: async () => new Blob(['x'], { type: 'text/plain' }) }],
  });
  document.getElementById('qrPaste').click();
})()`, true);
await sleep(300);
assert((await evaluate(`document.getElementById('qrDecStatusText').textContent`)) === '剪贴板里没有图片', 'qrcode: paste button reports missing clipboard image');

// Ctrl+V paste event path (body focused), with tab auto-switch from the encode tab
await evaluate(`document.getElementById('qrTabEncode').click()`);
await evaluate(`(async () => {
  const canvas = document.getElementById('qrCanvas');
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  const file = new File([blob], 'clip.png', { type: 'image/png' });
  const dt = new DataTransfer();
  dt.items.add(file);
  const ev = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'clipboardData', { value: dt });
  document.body.dispatchEvent(ev);
  window.__pastePrevented = ev.defaultPrevented;
})()`, true);
await sleep(700);
assert((await evaluate(`document.getElementById('qrDecodePane').classList.contains('hidden')`)) === false, 'qrcode: pasting an image from encode tab switches to decode tab');
assert((await evaluate(`window.__pastePrevented`)) === true, 'qrcode: Ctrl+V paste event is handled (default prevented)');
assert((await evaluate(`document.getElementById('qrResult').value`)) === qrText, 'qrcode: Ctrl+V paste event decodes clipboard image');
assert((await evaluate(`document.getElementById('qrSourcePreview').classList.contains('hidden')`)) === false, 'qrcode: Ctrl+V pasted image is previewed');
await evaluate(`Object.defineProperty(navigator.clipboard, 'read', { configurable: true, value: window.__origRead })`);
await evaluate(`document.getElementById('qrClearDecode').click()`);
await sleep(100);

// camera lifecycle: click to start with fake media device, click again to stop
await evaluate(`document.getElementById('qrCameraBtn').click()`);
for (let i = 0; i < 40; i++) {
  if ((await evaluate(`document.getElementById('qrCameraBox').classList.contains('hidden')`)) === false) break;
  await sleep(100);
}
assert((await evaluate(`document.getElementById('qrCameraBox').classList.contains('hidden')`)) === false, 'qrcode: camera preview shown after clicking start');
assert((await evaluate(`document.getElementById('qrCameraBtn').textContent`)) === '关闭摄像头', 'qrcode: button switches to stop label');
for (let i = 0; i < 30; i++) {
  if ((await evaluate(`document.getElementById('qrDecStatusText').textContent`)) === '正在扫码…') break;
  await sleep(100);
}
assert((await evaluate(`document.getElementById('qrDecStatusText').textContent`)) === '正在扫码…', 'qrcode: status shows scanning');
assert((await evaluate(`document.getElementById('qrDrop').classList.contains('hidden')`)) === true, 'qrcode: drop zone hidden while camera active');
await evaluate(`document.getElementById('qrCameraBtn').click()`);
await sleep(200);
assert((await evaluate(`document.getElementById('qrCameraBox').classList.contains('hidden')`)) === true, 'qrcode: camera preview hidden after clicking stop');
assert((await evaluate(`document.getElementById('qrCameraBtn').textContent`)) === '开启摄像头扫码', 'qrcode: button label reverts after stop');
assert((await evaluate(`document.getElementById('qrDrop').classList.contains('hidden')`)) === false, 'qrcode: drop zone restored after stop');

// capacity error + clear
await evaluate(`document.getElementById('qrTabEncode').click()`);
await evaluate(`(() => { const el = document.getElementById('qrText'); el.value = 'x'.repeat(3000); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
await sleep(150);
assert((await evaluate(`document.getElementById('qrEncStatusDot').className`)).includes('error'), 'qrcode: oversized text shows error status');
assert((await evaluate(`document.getElementById('qrEncStatusText').textContent`)).includes('内容过长'), 'qrcode: overflow message explains the limit');
assert((await evaluate(`document.getElementById('qrCanvas').classList.contains('hidden')`)) === true, 'qrcode: preview hidden on overflow');
await evaluate(`document.getElementById('qrClearText').click()`);
assert((await evaluate(`document.getElementById('qrText').value`)) === '' && (await evaluate(`document.getElementById('qrEncStatusText').textContent`)) === '就绪', 'qrcode: clear resets text and status');
// in-place language switch re-renders dynamic labels
await evaluate(`(() => { const el = document.getElementById('qrText'); el.value = 'hello'; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
await evaluate(`document.querySelector('[data-lang-set="en"]').click()`);
await sleep(150);
assert((await evaluate(`document.getElementById('qrEncStatusText').textContent`)) === 'QR code generated', 'qrcode: dynamic status re-rendered in English');
assert((await evaluate(`document.getElementById('qrTabEncode').textContent + '|' + document.getElementById('qrTabDecode').textContent`)) === 'Text → QR Code|QR Code → Text', 'qrcode: tab labels in English');
await evaluate(`document.querySelector('[data-lang-set="zh"]').click()`);
await sleep(150);

// no network requests are made by the QR page beyond its own static assets
assert(!(await evaluate(`performance.getEntriesByType('resource').some((r) => !r.name.startsWith(location.origin))`)), 'qrcode: no third-party / cross-origin resources loaded');

// console errors collected during the whole session
const errors = cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown');
for (const e of errors) console.log('  PAGE EXCEPTION: ' + JSON.stringify(e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text));
assert(errors.length === 0, 'no uncaught page exceptions during whole run');

console.log(`\nBrowser smoke test: ${pass} checks passed.`);
cdp.close();
process.exit(0);