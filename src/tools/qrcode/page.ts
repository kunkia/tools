import { t } from '../../shared/i18n';
import { LANG_CHANGE_EVENT } from '../../shared/theme';
import {
  EC_CAPACITY_BYTES,
  QrError,
  buildQrSvg,
  decodeRgba,
  drawQrToCanvas,
  encodeQr,
  type EcLevel,
  type QrMatrix,
  type RenderedQr,
} from './qr';

type StatusClass = 'idle' | 'working' | 'ok' | 'error';

interface StatusState {
  cls: StatusClass;
  build: () => string;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function mountQrcodePage(): void {
  const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

  // ---------------------------------------------------------------- tabs
  const encodeTab = $<HTMLButtonElement>('qrTabEncode');
  const decodeTab = $<HTMLButtonElement>('qrTabDecode');
  const encodePane = $('qrEncodePane');
  const decodePane = $('qrDecodePane');

  // ---------------------------------------------------------------- encode
  const textInput = $<HTMLTextAreaElement>('qrText');
  const textCount = $('qrTextCount');
  const levelSelect = $<HTMLSelectElement>('qrLevel');
  const sizeSelect = $<HTMLSelectElement>('qrSize');
  const fgInput = $<HTMLInputElement>('qrFg');
  const bgInput = $<HTMLInputElement>('qrBg');
  const canvas = $<HTMLCanvasElement>('qrCanvas');
  const placeholder = $('qrPlaceholder');
  const previewInfo = $('qrPreviewInfo');
  const encDot = $('qrEncStatusDot');
  const encText = $('qrEncStatusText');

  let encStatus: StatusState = { cls: 'idle', build: () => t('qr.status.ready') };
  let matrix: QrMatrix | null = null;
  let rendered: RenderedQr | null = null;

  function renderEncStatus(): void {
    encDot.className = 'status-dot ' + encStatus.cls;
    encText.textContent = encStatus.build();
  }

  function setEncStatus(cls: StatusClass, build: () => string): void {
    encStatus = { cls, build };
    renderEncStatus();
  }

  function renderPreviewInfo(): void {
    if (!matrix || !rendered) {
      previewInfo.textContent = '';
      return;
    }
    previewInfo.textContent = t('qr.sizeInfo', { v: matrix.version, w: rendered.pixelSize, h: rendered.pixelSize });
  }

  function showPlaceholder(): void {
    canvas.classList.add('hidden');
    placeholder.classList.remove('hidden');
    previewInfo.textContent = '';
  }

  function generate(): void {
    const text = textInput.value;
    textCount.textContent = String(text.length);
    if (!text.length) {
      matrix = null;
      rendered = null;
      showPlaceholder();
      setEncStatus('idle', () => t('qr.status.ready'));
      return;
    }
    try {
      const m = encodeQr(text, levelSelect.value as EcLevel);
      const r = drawQrToCanvas(canvas, m, {
        targetSize: Number(sizeSelect.value),
        margin: 4,
        fg: fgInput.value,
        bg: bgInput.value,
      });
      matrix = m;
      rendered = r;
      placeholder.classList.add('hidden');
      canvas.classList.remove('hidden');
      renderPreviewInfo();
      setEncStatus('ok', () => t('qr.doneEncode'));
    } catch (err) {
      matrix = null;
      rendered = null;
      showPlaceholder();
      if (err instanceof QrError && err.code === 'tooLong') {
        const bytes = err.bytes ?? 0;
        const level = err.level ?? (levelSelect.value as EcLevel);
        const max = err.max ?? EC_CAPACITY_BYTES[level];
        setEncStatus('error', () => t('qr.errTooLong', { bytes, max, level }));
      } else if (err instanceof QrError && err.code === 'empty') {
        setEncStatus('error', () => t('qr.errEmpty'));
      } else {
        const msg = errorMessage(err);
        setEncStatus('error', () => t('qr.errGenerate', { msg }));
      }
    }
  }

  function encodeOptions(): { targetSize: number; margin: number; fg: string; bg: string } {
    return {
      targetSize: Number(sizeSelect.value),
      margin: 4,
      fg: fgInput.value,
      bg: bgInput.value,
    };
  }

  textInput.addEventListener('input', generate);
  levelSelect.addEventListener('change', generate);
  sizeSelect.addEventListener('change', generate);
  fgInput.addEventListener('input', generate);
  bgInput.addEventListener('input', generate);

  $('qrDownloadPng').addEventListener('click', () => {
    if (!matrix) return;
    canvas.toBlob((blob) => {
      if (blob) downloadBlob(blob, 'qrcode.png');
    }, 'image/png');
  });

  $('qrDownloadSvg').addEventListener('click', () => {
    if (!matrix) return;
    const svg = buildQrSvg(matrix, encodeOptions());
    downloadBlob(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), 'qrcode.svg');
  });

  $('qrCopyImage').addEventListener('click', () => {
    if (!matrix) return;
    const fail = () => setEncStatus('error', () => t('qr.copyFail'));
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard || !navigator.clipboard.write) {
      fail();
      return;
    }
    canvas.toBlob((blob) => {
      if (!blob) {
        fail();
        return;
      }
      navigator.clipboard
        .write([new ClipboardItem({ 'image/png': blob })])
        .then(
          () => setEncStatus('ok', () => t('qr.copied')),
          fail,
        );
    }, 'image/png');
  });

  $('qrClearText').addEventListener('click', () => {
    textInput.value = '';
    generate();
    textInput.focus();
  });

  // ---------------------------------------------------------------- decode
  const result = $<HTMLTextAreaElement>('qrResult');
  const resultCount = $('qrResultCount');
  const decDot = $('qrDecStatusDot');
  const decText = $('qrDecStatusText');
  const drop = $('qrDrop');
  const sourceBody = $('qrSourceBody');
  const sourcePreview = $('qrSourcePreview');
  const previewImage = $<HTMLImageElement>('qrPreviewImage');
  const sourceCaption = $('qrSourceCaption');
  const cameraBox = $('qrCameraBox');
  const video = $<HTMLVideoElement>('qrVideo');
  const cameraBtn = $<HTMLButtonElement>('qrCameraBtn');
  const fileInput = $<HTMLInputElement>('qrFile');

  let decStatus: StatusState = { cls: 'idle', build: () => t('qr.status.ready') };
  let previewUrl: string | null = null;
  let previewDims: { w: number; h: number } | null = null;

  function renderDecStatus(): void {
    decDot.className = 'status-dot ' + decStatus.cls;
    decText.textContent = decStatus.build();
  }

  function setDecStatus(cls: StatusClass, build: () => string): void {
    decStatus = { cls, build };
    renderDecStatus();
  }

  function clearResult(): void {
    result.value = '';
    resultCount.textContent = '0';
  }

  function showResult(text: string): void {
    result.value = text;
    resultCount.textContent = String(text.length);
    setDecStatus('ok', () => t('qr.doneDecode', { n: text.length }));
  }

  function updateSourceUi(): void {
    const hasPreview = previewUrl !== null;
    sourcePreview.classList.toggle('hidden', !hasPreview || cameraActive);
    drop.classList.toggle('hidden', hasPreview || cameraActive);
    cameraBox.classList.toggle('hidden', !cameraActive);
  }

  function renderSourceCaption(): void {
    if (!previewDims) {
      sourceCaption.textContent = '';
      return;
    }
    sourceCaption.textContent = t('qr.imageLoaded', { w: previewDims.w, h: previewDims.h });
  }

  function showPreview(url: string, w: number, h: number): void {
    if (previewUrl && previewUrl !== url) URL.revokeObjectURL(previewUrl);
    previewUrl = url;
    previewDims = { w, h };
    previewImage.src = url;
    renderSourceCaption();
    updateSourceUi();
  }

  function clearPreview(): void {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      previewUrl = null;
    }
    previewDims = null;
    previewImage.removeAttribute('src');
    renderSourceCaption();
    updateSourceUi();
  }

  const scratch = document.createElement('canvas');

  function decodeImageElement(img: HTMLImageElement): string | null {
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (!w || !h) return null;
    const maxSide = Math.max(w, h);
    const targets: number[] = [];
    if (maxSide > 1600) targets.push(1600, 1024, 640);
    else if (maxSide > 640) targets.push(maxSide, Math.min(maxSide, 800), 520);
    else targets.push(maxSide, Math.min(maxSide * 3, 1600), Math.min(maxSide * 2, 1200));

    const ctx = scratch.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    const seen = new Set<number>();
    for (const target of targets) {
      const side = Math.max(16, Math.round(target));
      if (seen.has(side)) continue;
      seen.add(side);
      const ratio = side / maxSide;
      const cw = Math.max(1, Math.round(w * ratio));
      const ch = Math.max(1, Math.round(h * ratio));
      scratch.width = cw;
      scratch.height = ch;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      // Composite transparency onto white so QR codes exported with a transparent background stay readable.
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, cw, ch);
      ctx.drawImage(img, 0, 0, cw, ch);
      const frame = ctx.getImageData(0, 0, cw, ch);
      const text = decodeRgba(frame.data, cw, ch);
      if (text !== null) return text;
    }
    return null;
  }

  function decodeFile(file: File): void {
    if (cameraActive || cameraPending) stopCamera(true);
    if (file.type && !file.type.startsWith('image/')) {
      setDecStatus('error', () => t('qr.errImageType'));
      return;
    }
    clearResult();
    clearPreview();
    setDecStatus('working', () => t('qr.status.decoding'));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      showPreview(url, img.naturalWidth, img.naturalHeight);
      try {
        const text = decodeImageElement(img);
        if (text === null) setDecStatus('error', () => t('qr.errNoQr'));
        else showResult(text);
      } catch (err) {
        const msg = errorMessage(err);
        setDecStatus('error', () => t('qr.errDecode', { msg }));
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      clearPreview();
      setDecStatus('error', () => t('qr.errImage'));
    };
    img.src = url;
  }

  // Image sources: click / keyboard, drag & drop (whole page while on the decode tab), file picker, clipboard paste.
  // Both the pick button and the drop zone are <label for="qrFile"> so the browser opens its own file dialog;
  // Enter/Space keep keyboard access without relying on programmatic input.click().
  drop.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInput.click();
    }
  });

  function decodeDataUrl(dataUrl: string): void {
    fetch(dataUrl)
      .then((res) => res.blob())
      .then((blob) => {
        decodeFile(new File([blob], 'dropped.png', { type: blob.type || 'image/png' }));
      })
      .catch(() => setDecStatus('error', () => t('qr.errDropNotImage')));
  }

  function setDragOver(active: boolean): void {
    drop.classList.toggle('dragover', active);
    sourceBody.classList.toggle('dragover', active);
  }

  function handleDrop(e: DragEvent): void {
    e.preventDefault();
    setDragOver(false);
    const data = e.dataTransfer;
    const file = extractImageFile(data);
    if (file) {
      decodeFile(file);
      return;
    }
    // Images dragged out of a web page often arrive as HTML with a data: URL rather than as a file.
    const html = data?.getData('text/html') ?? '';
    const match = /<img[^>]+src=["'](data:image\/[^"']+)["']/i.exec(html);
    if (match) {
      decodeDataUrl(match[1]);
      return;
    }
    setDecStatus('error', () => t('qr.errDropNotImage'));
  }

  const isDecodeVisible = (): boolean => !decodePane.classList.contains('hidden');

  document.addEventListener('dragenter', (e) => {
    if (!isDecodeVisible()) return;
    e.preventDefault();
    setDragOver(true);
  });
  document.addEventListener('dragover', (e) => {
    if (!isDecodeVisible()) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    setDragOver(true);
  });
  document.addEventListener('dragleave', (e) => {
    if (!e.relatedTarget) setDragOver(false);
  });
  document.addEventListener('drop', (e) => {
    if (!isDecodeVisible()) return;
    handleDrop(e);
  });

  function extractImageFile(data: DataTransfer | null): File | null {
    if (!data) return null;
    if (data.items) {
      for (const item of Array.from(data.items)) {
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) return file;
        }
      }
    }
    if (data.files) {
      for (const file of Array.from(data.files)) {
        if (file.type.startsWith('image/')) return file;
      }
    }
    return null;
  }

  async function pasteFromClipboard(): Promise<void> {
    const clip = navigator.clipboard;
    if (!clip || typeof clip.read !== 'function') {
      setDecStatus('error', () => t('qr.errClipboardUnsupported'));
      return;
    }
    setDecStatus('working', () => t('qr.status.decoding'));
    try {
      const items = await clip.read();
      for (const item of items) {
        const type = item.types.find((tp) => tp.startsWith('image/'));
        if (!type) continue;
        const blob = await item.getType(type);
        decodeFile(new File([blob], 'clipboard.png', { type: blob.type || type }));
        return;
      }
      setDecStatus('error', () => t('qr.errClipboardNoImage'));
    } catch (err) {
      const name = (err as { name?: string } | null)?.name ?? '';
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        setDecStatus('error', () => t('qr.errClipboardDenied'));
      } else {
        const msg = errorMessage(err);
        setDecStatus('error', () => t('qr.errClipboard', { msg }));
      }
    }
  }

  // The pick button is a <label for="qrFile"> so the browser opens its own file dialog; Enter/Space keep keyboard access.
  $('qrPick').addEventListener('keydown', (e) => {
    const ke = e as KeyboardEvent;
    if (ke.key === 'Enter' || ke.key === ' ') {
      ke.preventDefault();
      fileInput.click();
    }
  });
  $('qrPaste').addEventListener('click', () => {
    void pasteFromClipboard();
  });
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file) decodeFile(file);
    fileInput.value = '';
  });

  document.addEventListener('paste', (e) => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
      if (!(target as HTMLInputElement | HTMLTextAreaElement).readOnly) return;
    }
    const file = extractImageFile(e.clipboardData);
    if (!file) return;
    e.preventDefault();
    if (decodePane.classList.contains('hidden')) selectTab('decode');
    decodeFile(file);
  });

  $('qrClearDecode').addEventListener('click', () => {
    clearResult();
    clearPreview();
    fileInput.value = '';
    setDecStatus('idle', () => t('qr.status.ready'));
  });

  $('qrCopyResult').addEventListener('click', () => {
    const text = result.value;
    if (!text) return;
    const onCopied = () => setDecStatus('ok', () => t('qr.copied'));
    const onFail = () => setDecStatus('error', () => t('qr.copyFail'));
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(onCopied, onFail);
    } else {
      try {
        result.select();
        document.execCommand('copy');
        onCopied();
      } catch {
        onFail();
      }
    }
  });

  $('qrDownloadTxt').addEventListener('click', () => {
    const text = result.value;
    if (!text) return;
    downloadBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), 'qrcode-text.txt');
  });

  // ---------------------------------------------------------------- camera
  let cameraStream: MediaStream | null = null;
  let cameraActive = false;
  let cameraPending = false;
  let cameraToken = 0;
  let rafId = 0;
  let lastScanAt = 0;
  const scanCanvas = document.createElement('canvas');

  function updateCameraUi(): void {
    cameraBtn.textContent = t(cameraActive || cameraPending ? 'qr.cameraStop' : 'qr.cameraStart');
    updateSourceUi();
  }

  function stopCamera(silent = false): void {
    cameraToken++;
    cameraPending = false;
    cameraActive = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (cameraStream) {
      cameraStream.getTracks().forEach((track) => track.stop());
      cameraStream = null;
    }
    try {
      video.pause();
    } catch {
      /* ignore */
    }
    video.srcObject = null;
    updateCameraUi();
    if (!silent) setDecStatus('idle', () => t('qr.status.cameraStopped'));
  }

  async function startCamera(): Promise<void> {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setDecStatus('error', () => t('qr.errCameraUnsupported'));
      return;
    }
    const token = ++cameraToken;
    cameraPending = true;
    updateCameraUi();
    setDecStatus('working', () => t('qr.status.cameraStarting'));

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
    } catch (err) {
      if (token !== cameraToken) return;
      cameraPending = false;
      updateCameraUi();
      const name = (err as { name?: string } | null)?.name ?? '';
      const detail = err instanceof Error ? err.message : String(err);
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        setDecStatus('error', () => t('qr.errCameraDenied'));
      } else if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError') {
        setDecStatus('error', () => t('qr.errCameraNotFound'));
      } else if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
        setDecStatus('error', () => t('qr.errCameraBusy'));
      } else {
        setDecStatus('error', () => t('qr.errCameraUnknown', { msg: detail || name || 'unknown' }));
      }
      return;
    }

    if (token !== cameraToken) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    cameraPending = false;
    cameraStream = stream;
    cameraActive = true;
    video.srcObject = stream;
    updateCameraUi();
    setDecStatus('working', () => t('qr.status.cameraScanning'));
    try {
      await video.play();
    } catch {
      /* ignore */
    }
    if (token !== cameraToken) return;
    lastScanAt = 0;
    rafId = requestAnimationFrame(scanLoop);
  }

  function scanLoop(now: number): void {
    if (!cameraActive) return;
    rafId = requestAnimationFrame(scanLoop);
    if (now - lastScanAt < 120) return;
    lastScanAt = now;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) return;
    const scale = Math.min(1, 720 / Math.max(vw, vh));
    const cw = Math.max(1, Math.round(vw * scale));
    const ch = Math.max(1, Math.round(vh * scale));
    if (scanCanvas.width !== cw || scanCanvas.height !== ch) {
      scanCanvas.width = cw;
      scanCanvas.height = ch;
    }
    const ctx = scanCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    let text: string | null = null;
    try {
      ctx.drawImage(video, 0, 0, cw, ch);
      const frame = ctx.getImageData(0, 0, cw, ch);
      text = decodeRgba(frame.data, cw, ch);
    } catch {
      return; // frame not ready yet
    }
    if (text !== null) {
      stopCamera(true);
      showResult(text);
    }
  }

  cameraBtn.addEventListener('click', () => {
    if (cameraActive || cameraPending) stopCamera();
    else void startCamera();
  });

  window.addEventListener('pagehide', () => stopCamera(true));

  // ---------------------------------------------------------------- tabs
  function selectTab(tab: 'encode' | 'decode'): void {
    const encode = tab === 'encode';
    encodeTab.classList.toggle('active', encode);
    decodeTab.classList.toggle('active', !encode);
    encodeTab.setAttribute('aria-selected', String(encode));
    decodeTab.setAttribute('aria-selected', String(!encode));
    encodePane.classList.toggle('hidden', !encode);
    decodePane.classList.toggle('hidden', encode);
    if (encode && (cameraActive || cameraPending)) stopCamera(true);
    // Put keyboard focus on the drop zone so Ctrl+V lands on the page without an extra click.
    if (!encode) drop.focus({ preventScroll: true });
  }

  encodeTab.addEventListener('click', () => selectTab('encode'));
  decodeTab.addEventListener('click', () => selectTab('decode'));

  // ---------------------------------------------------------------- language
  window.addEventListener(LANG_CHANGE_EVENT, () => {
    renderEncStatus();
    renderDecStatus();
    renderPreviewInfo();
    renderSourceCaption();
    updateCameraUi();
  });

  generate();
  renderDecStatus();
  updateCameraUi();
}