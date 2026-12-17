import { t } from '../../shared/i18n';
import { LANG_CHANGE_EVENT } from '../../shared/theme';
import { createNodejsVmAdapter } from './engine/nodejs-vm';
import type { EngineOptionValue, ObfuscatorAdapter, ObfuscatorImpl, ObfuscatorResult } from './engine/types';

const RUN_TIMEOUT_MS = 5000;

type StatusClass = 'idle' | 'working' | 'ok' | 'error';

interface StatusState {
  cls: StatusClass | '';
  build: () => string;
}

function mountObfuscatorPage(): void {
  const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

  const sourceEl = $<HTMLTextAreaElement>('obfSource');
  const editorPanel = $('obfEditorPanel');
  const outputPanel = $('obfOutputPanel');
  const outputEl = $<HTMLPreElement>('obfOutput');
  const warningsBox = $('obfWarnings');
  const warningsText = $('obfWarningsText');
  const obfBtn = $<HTMLButtonElement>('obfBtn');
  const statusDot = $('obfStatusDot');
  const statusText = $('obfStatusText');
  const downloadBar = $('obfDownloadBar');
  const downloadInfo = $('obfDownloadInfo');
  const presetsEl = $('obfPresets');
  const optionsEl = $('obfOptions');
  const statBytes = $('statBytes');
  const statConstants = $('statConstants');
  const statWarnings = $('statWarnings');
  const statStrength = $('statStrength');
  const runBox = $('obfRunOutput');
  const runStatusEl = $('obfRunStatus');
  const runResultEl = $<HTMLPreElement>('obfRunResult');

  const impl = (globalThis as unknown as { NjsObf?: ObfuscatorImpl }).NjsObf;
  if (!impl || typeof impl.ObfuscateSource !== 'function') {
    sourceEl.value = '';
    warningsBox.classList.add('visible');
    warningsText.textContent = t('obf.noEngine');
    obfBtn.disabled = true;
    return;
  }

  const adapter: ObfuscatorAdapter = createNodejsVmAdapter(impl);

  // ---- state -------------------------------------------------------------
  const state: Record<string, EngineOptionValue> = {};
  for (const def of adapter.options) state[def.key] = def.default;

  let activePreset: string | null = null;
  let currentPanel: 'editor' | 'output' = 'editor';
  let lastResult: ObfuscatorResult | null = null;
  let lastStatus: StatusState = { cls: 'idle', build: () => t('obf.status.ready') };
  let runFrame: HTMLIFrameElement | null = null;
  let runTimer: number | null = null;
  let runLogs: string[] = [];
  let runStatus: StatusState = { cls: '', build: () => '' };

  function setStatus(cls: StatusClass, build: () => string): void {
    lastStatus = { cls, build };
    statusDot.className = 'status-dot ' + cls;
    statusText.textContent = lastStatus.build();
  }

  function setRunStatus(cls: StatusClass | '', build: () => string): void {
    runStatus = { cls, build };
    runStatusEl.className = cls ? 'run-status ' + cls : '';
    runStatusEl.textContent = runStatus.build();
  }

  // ---- presets & options -------------------------------------------------
  function computeActivePreset(): string | null {
    for (const preset of adapter.presets) {
      const matches = adapter.options.every((opt) => preset.options[opt.key] === state[opt.key]);
      if (matches) return preset.id;
    }
    return null;
  }

  function renderPresets(): void {
    presetsEl.innerHTML = '';
    for (const preset of adapter.presets) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'preset-btn' + (preset.id === activePreset ? ' active-preset' : '');
      btn.dataset.preset = preset.id;
      btn.textContent = t(preset.labelKey);
      btn.addEventListener('click', () => {
        for (const opt of adapter.options) state[opt.key] = preset.options[opt.key];
        activePreset = preset.id;
        renderPresets();
        renderOptions();
      });
      presetsEl.appendChild(btn);
    }
  }

  function renderOptions(): void {
    optionsEl.innerHTML = '';
    for (const def of adapter.options) {
      const tile = document.createElement('div');
      tile.className = 'option-tile';

      const body = document.createElement('div');
      body.className = 'tile-body';
      const label = document.createElement('div');
      label.className = 'tile-label';
      label.textContent = t(def.labelKey);
      const desc = document.createElement('div');
      desc.className = 'tile-desc';
      desc.textContent = t(def.descKey);
      body.append(label, desc);

      if (def.type === 'select' && def.choices) {
        const select = document.createElement('select');
        select.className = 'option-select';
        select.setAttribute('aria-label', t(def.labelKey));
        for (const choice of def.choices) {
          const option = document.createElement('option');
          option.value = choice.value;
          option.textContent = t(choice.labelKey);
          select.appendChild(option);
        }
        select.value = String(state[def.key]);
        select.addEventListener('change', () => {
          state[def.key] = select.value;
          activePreset = computeActivePreset();
          renderPresets();
        });
        tile.append(body, select);
      } else {
        const on = Boolean(state[def.key]);
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'toggle' + (on ? ' on' : '');
        toggle.setAttribute('role', 'switch');
        toggle.setAttribute('aria-checked', on ? 'true' : 'false');
        toggle.setAttribute('aria-label', t(def.labelKey));
        toggle.addEventListener('click', () => {
          state[def.key] = !state[def.key];
          activePreset = computeActivePreset();
          renderPresets();
          renderOptions();
        });
        tile.append(body, toggle);
      }

      optionsEl.appendChild(tile);
    }
  }

  // ---- panels ------------------------------------------------------------
  function switchPanel(panel: 'editor' | 'output'): void {
    currentPanel = panel;
    editorPanel.classList.toggle('hidden', panel !== 'editor');
    outputPanel.classList.toggle('hidden', panel !== 'output');
    document.querySelectorAll<HTMLElement>('[data-obf-panel]').forEach((tab) => {
      tab.classList.toggle('active', tab.dataset.obfPanel === panel);
    });
  }

  document.querySelectorAll<HTMLElement>('[data-obf-panel]').forEach((tab) => {
    tab.addEventListener('click', () => switchPanel(tab.dataset.obfPanel === 'output' ? 'output' : 'editor'));
  });

  // ---- result rendering --------------------------------------------------
  function renderWarnings(warnings: string[]): void {
    if (warnings.length === 0) {
      warningsBox.classList.remove('visible');
      warningsText.textContent = '';
      return;
    }
    warningsBox.classList.add('visible');
    warningsText.innerHTML = '';
    for (const w of warnings) {
      const line = document.createElement('div');
      line.textContent = '- ' + w;
      warningsText.appendChild(line);
    }
  }

  function renderStats(): void {
    if (!lastResult) {
      statBytes.textContent = '-';
      statConstants.textContent = '-';
      statWarnings.textContent = '0';
      statStrength.textContent = '-';
      downloadInfo.textContent = '';
      return;
    }
    const stats = lastResult.stats;
    statBytes.textContent = String(stats.bytecodeSize);
    statConstants.textContent = String(stats.constantCount);
    statWarnings.textContent = String(stats.warnings.length);
    statStrength.textContent = t('obf.strength.' + (stats.strength || 'standard'));
    downloadInfo.textContent = t('obf.download.info', {
      size: (stats.outputSize / 1024).toFixed(1),
      bytes: stats.bytecodeSize,
    });
  }

  // ---- sandboxed runner --------------------------------------------------
  function cleanupRunFrame(): void {
    if (runTimer !== null) {
      window.clearTimeout(runTimer);
      runTimer = null;
    }
    if (runFrame) {
      runFrame.remove();
      runFrame = null;
    }
  }

  function runOutput(): void {
    if (!lastResult || !lastResult.code) return;
    cleanupRunFrame();
    runLogs = [];
    runBox.classList.remove('hidden');
    runResultEl.textContent = '';
    setRunStatus('working', () => t('obf.run.running'));

    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.setAttribute('title', 'sandboxed runner');
    iframe.style.display = 'none';
    runFrame = iframe;

    // Escape '<' so the payload cannot terminate the injected <script> element.
    const codeJson = JSON.stringify(lastResult.code)
      .replace(/</g, '\\u003c')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');

    iframe.srcdoc = `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><script>
(function () {
  var send = function (type, payload) { parent.postMessage({ __toolsRun: true, type: type, payload: payload }, '*'); };
  var fmt = function (v) {
    if (typeof v === 'string') return v;
    if (typeof v === 'object' && v !== null) { try { return JSON.stringify(v); } catch (e) { return String(v); } }
    return String(v);
  };
  var join = function (args) { return Array.prototype.map.call(args, fmt).join(' '); };
  window.console = {
    log: function () { send('log', join(arguments)); },
    info: function () { send('log', join(arguments)); },
    warn: function () { send('log', '[warn] ' + join(arguments)); },
    error: function () { send('log', '[error] ' + join(arguments)); }
  };
  var origST = window.setTimeout.bind(window);
  window.setTimeout = function (fn, ms) { return origST(fn, Math.min(ms || 0, ${RUN_TIMEOUT_MS})); };
  window.onerror = function (msg) { send('error', String(msg)); };
  window.addEventListener('unhandledrejection', function (e) {
    var r = e && e.reason;
    send('error', (r && r.message) || String(r));
  });
  try {
    var code = ${codeJson};
    var result = (0, eval)(code);
    Promise.resolve(result).then(function () {
      origST(function () { send('done', ''); }, 250);
    }, function (e) { send('error', (e && e.message) || String(e)); });
  } catch (e) { send('error', (e && e.message) || String(e)); }
})();
<\/script></body></html>`;

    document.body.appendChild(iframe);

    runTimer = window.setTimeout(() => {
      if (!runFrame) return;
      setRunStatus('error', () => t('obf.run.timeout'));
      runResultEl.textContent = (runLogs.length ? runLogs.join('\n') + '\n' : '') + t('obf.run.timeoutMsg');
      cleanupRunFrame();
    }, RUN_TIMEOUT_MS + 500);
  }

  window.addEventListener('message', (ev: MessageEvent) => {
    if (!runFrame || ev.source !== runFrame.contentWindow) return;
    const data = ev.data as { __toolsRun?: boolean; type?: string; payload?: string } | null;
    if (!data || data.__toolsRun !== true) return;
    if (data.type === 'log') {
      runLogs.push(String(data.payload));
      runResultEl.textContent = runLogs.join('\n');
    } else if (data.type === 'error') {
      runLogs.push(String(data.payload));
      runResultEl.textContent = runLogs.join('\n');
      setRunStatus('error', () => t('obf.run.error'));
      cleanupRunFrame();
    } else if (data.type === 'done') {
      runResultEl.textContent = runLogs.join('\n') || t('obf.run.empty');
      setRunStatus('ok', () => t('obf.run.done'));
      cleanupRunFrame();
    }
  });

  // ---- actions -----------------------------------------------------------
  function doObfuscate(): void {
    const source = sourceEl.value;
    if (!source.trim()) {
      setStatus('error', () => t('obf.status.noSource'));
      return;
    }
    obfBtn.disabled = true;
    setStatus('working', () => t('obf.status.working'));
    try {
      const data = adapter.obfuscate(source, { ...state });
      lastResult = data;
      outputEl.textContent = data.code;
      renderWarnings(data.stats.warnings || []);
      renderStats();
      downloadBar.classList.remove('hidden');
      setStatus('ok', () => t('obf.status.done'));
      switchPanel('output');
    } catch (e) {
      lastResult = null;
      renderWarnings([]);
      renderStats();
      outputEl.textContent = 'Error: ' + (e instanceof Error ? e.message : String(e));
      downloadBar.classList.add('hidden');
      setStatus('error', () => t('obf.status.failed'));
      switchPanel('output');
    }
    obfBtn.disabled = false;
  }

  obfBtn.addEventListener('click', doObfuscate);

  $('obfDownloadBtn').addEventListener('click', () => {
    if (!lastResult || !lastResult.code) return;
    const blob = new Blob([lastResult.code], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'obfuscated.js';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  });

  $('obfRunBtn').addEventListener('click', runOutput);

  $('obfClear').addEventListener('click', () => {
    sourceEl.value = '';
    outputEl.textContent = '';
    lastResult = null;
    cleanupRunFrame();
    runLogs = [];
    runBox.classList.add('hidden');
    runResultEl.textContent = '';
    runStatus = { cls: '', build: () => '' };
    runStatusEl.textContent = '';
    renderWarnings([]);
    renderStats();
    downloadBar.classList.add('hidden');
    setStatus('idle', () => t('obf.status.ready'));
    switchPanel('editor');
  });

  // ---- boot --------------------------------------------------------------
  activePreset = computeActivePreset();
  renderPresets();
  renderOptions();
  outputEl.setAttribute('data-empty', t('obf.output.empty'));
  setStatus('idle', () => t('obf.status.ready'));
  renderStats();
  switchPanel('editor');

  window.addEventListener(LANG_CHANGE_EVENT, () => {
    renderPresets();
    renderOptions();
    renderStats();
    outputEl.setAttribute('data-empty', t('obf.output.empty'));
    statusDot.className = 'status-dot ' + lastStatus.cls;
    statusText.textContent = lastStatus.build();
    runStatusEl.className = runStatus.cls ? 'run-status ' + runStatus.cls : '';
    runStatusEl.textContent = runStatus.build();
  });
}

export { mountObfuscatorPage };