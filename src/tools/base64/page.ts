import { Base64Error, decodeBase64ToText, encodeUtf8ToBase64 } from '../../shared/base64';
import { t } from '../../shared/i18n';
import { LANG_CHANGE_EVENT } from '../../shared/theme';

type StatusClass = 'idle' | 'ok' | 'error';

function errorMessage(err: unknown): string {
  if (err instanceof Base64Error) {
    if (err.code === 'char') return t('b64.errChar', { ch: err.detail ?? '' });
    const key = 'b64.err' + err.code.charAt(0).toUpperCase() + err.code.slice(1);
    return t(key);
  }
  return err instanceof Error ? err.message : String(err);
}

export function mountBase64Page(): void {
  const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

  const input = $<HTMLTextAreaElement>('b64Input');
  const output = $<HTMLTextAreaElement>('b64Output');
  const urlSafe = $<HTMLInputElement>('b64UrlSafe');
  const padding = $<HTMLInputElement>('b64Padding');
  const wrap = $<HTMLInputElement>('b64Wrap');
  const statusDot = $('b64StatusDot');
  const statusText = $('b64StatusText');
  const inCount = $('b64InCount');
  const outCount = $('b64OutCount');

  let lastStatus: { cls: StatusClass; build: () => string } = { cls: 'idle', build: () => t('b64.ready') };
  let lastAction: 'encode' | 'decode' = 'encode';

  function renderStatus(): void {
    statusDot.className = 'status-dot ' + lastStatus.cls;
    statusText.textContent = lastStatus.build();
  }

  function setStatus(cls: StatusClass, build: () => string): void {
    lastStatus = { cls, build };
    renderStatus();
  }

  function updateCounts(): void {
    inCount.textContent = String(input.value.length);
    outCount.textContent = String(output.value.length);
  }

  function doEncode(): void {
    const src = input.value;
    if (!src.length) {
      setStatus('error', () => t('b64.encodeFail', { msg: t('b64.errEmpty') }));
      return;
    }
    try {
      lastAction = 'encode';
      const res = encodeUtf8ToBase64(src, {
        urlSafe: urlSafe.checked,
        padding: padding.checked,
        wrap: wrap.checked ? 76 : 0,
      });
      output.value = res;
      updateCounts();
      setStatus('ok', () => t('b64.doneEncode', { in: src.length, out: res.length }));
    } catch (err) {
      setStatus('error', () => t('b64.encodeFail', { msg: errorMessage(err) }));
    }
  }

  function doDecode(): void {
    const src = input.value;
    try {
      lastAction = 'decode';
      const res = decodeBase64ToText(src);
      output.value = res;
      updateCounts();
      setStatus('ok', () => t('b64.doneDecode', { in: src.length, out: res.length }));
    } catch (err) {
      setStatus('error', () => t('b64.decodeFail', { msg: errorMessage(err) }));
    }
  }

  $('b64Encode').addEventListener('click', doEncode);
  $('b64Decode').addEventListener('click', doDecode);

  $('b64Swap').addEventListener('click', () => {
    const out = output.value;
    if (!out) return;
    input.value = out;
    output.value = '';
    lastAction = lastAction === 'encode' ? 'decode' : 'encode';
    updateCounts();
    setStatus('idle', () => t('b64.ready'));
  });

  $('b64Copy').addEventListener('click', () => {
    const text = output.value;
    if (!text) return;
    const onCopied = () => setStatus('ok', () => t('b64.copied'));
    const onFail = () => setStatus('error', () => t('b64.copyFail'));
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(onCopied, onFail);
    } else {
      try {
        output.select();
        document.execCommand('copy');
        onCopied();
      } catch {
        onFail();
      }
    }
  });

  $('b64Download').addEventListener('click', () => {
    const text = output.value;
    if (!text) return;
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = lastAction === 'encode' ? 'base64.txt' : 'decoded.txt';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  });

  $('b64Clear').addEventListener('click', () => {
    input.value = '';
    output.value = '';
    updateCounts();
    setStatus('idle', () => t('b64.ready'));
    input.focus();
  });

  input.addEventListener('input', updateCounts);
  window.addEventListener(LANG_CHANGE_EVENT, renderStatus);

  updateCounts();
  renderStatus();
}