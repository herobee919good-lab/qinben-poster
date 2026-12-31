#!/usr/bin/env node
// 图片导入流水线定向回归：通过真实上传流程对比新旧实现的裁切/去底结果、
// 大图按目标尺寸解码、EXIF 方向、各入口计时与拓印 PNG/IndexedDB 写入。
// 运行：node tests/run-import-pipeline.mjs

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CDPConnection } from './cdp.mjs';
import { createFixtures } from './fixtures.mjs';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(TEST_DIR, '..');
const POSTER = path.join(PROJECT_ROOT, '亲本画报.html');
const BEFORE_POSTER = path.join(PROJECT_ROOT, 'backups', '亲本画报-图片导入性能优化前.html');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const fixtures = createFixtures();
const results = [];

function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

function findChrome() {
  const candidates = [process.env.CHROME_PATH];
  if (process.platform === 'win32') {
    for (const root of [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean)) {
      candidates.push(path.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'));
      candidates.push(path.join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    }
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
    candidates.push('/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
  } else {
    candidates.push('/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser');
  }
  const found = candidates.find((candidate) => candidate && existsSync(candidate));
  if (!found) throw new Error('找不到 Chrome / Edge，可通过 CHROME_PATH 指定。');
  return found;
}

async function waitFor(description, probe, { timeoutMs = 30000, intervalMs = 100 } = {}) {
  const started = Date.now();
  let lastError = null;
  while (Date.now() - started < timeoutMs) {
    try {
      const value = await probe();
      if (value) return value;
      lastError = null;
    } catch (error) {
      lastError = error;
    }
    await sleep(intervalMs);
  }
  throw new Error(`等待超时：${description}${lastError ? `（${lastError.message}）` : ''}`);
}

function base64FileExpression(fixture) {
  return `new File([Uint8Array.from(atob(${JSON.stringify(fixture.base64)}), (char) => char.charCodeAt(0))], ${JSON.stringify(fixture.name)}, { type: ${JSON.stringify(fixture.type)} })`;
}

// In-page fixture generator for painted JPG/PNG files; the returned expression
// resolves to a File and optionally injects EXIF orientation into a JPEG.
function paintedFileExpression(spec) {
  return `(async () => {
    const spec = ${JSON.stringify(spec)};
    const canvas = document.createElement('canvas');
    canvas.width = spec.width;
    canvas.height = spec.height;
    const ctx = canvas.getContext('2d');
    if (spec.mode === 'transparent') {
      // Fully transparent bitmap.
    } else if (spec.mode === 'near-opaque') {
      ctx.fillStyle = 'rgba(250, 250, 248, 254)';
      ctx.fillRect(0, 0, spec.width, spec.height);
    } else {
      ctx.fillStyle = '#f8f7f3';
      ctx.fillRect(0, 0, spec.width, spec.height);
    }
    if (spec.mode !== 'transparent') {
      const gradient = ctx.createLinearGradient(spec.width * 0.2, spec.height * 0.15, spec.width * 0.8, spec.height * 0.85);
      gradient.addColorStop(0, 'rgb(74, 130, 82)');
      gradient.addColorStop(1, 'rgb(30, 78, 46)');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.ellipse(spec.width * 0.51, spec.height * 0.5, spec.width * 0.27, spec.height * 0.34, 0.25, 0, Math.PI * 2);
      ctx.fill();
    }
    let blob = await new Promise((resolve, reject) => {
      canvas.toBlob((value) => value ? resolve(value) : reject(new Error('fixture toBlob failed')), spec.type, 0.92);
    });
    if (spec.exifOrientation) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const tiff = [
        0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00,
        0x01, 0x00,
        0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00, spec.exifOrientation, 0x00, 0x00, 0x00,
        0x00, 0x00, 0x00, 0x00
      ];
      const app1 = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00, ...tiff];
      const length = app1.length + 2;
      const segment = [0xFF, 0xE1, (length >> 8) & 0xFF, length & 0xFF, ...app1];
      const merged = new Uint8Array(bytes.length + segment.length);
      merged.set(bytes.subarray(0, 2), 0);
      merged.set(segment, 2);
      merged.set(bytes.subarray(2), 2 + segment.length);
      blob = new Blob([merged], { type: 'image/jpeg' });
    }
    return new File([blob], spec.name, { type: spec.type });
  })()`;
}

async function main() {
  if (!existsSync(POSTER)) throw new Error(`找不到 ${POSTER}`);
  if (!existsSync(BEFORE_POSTER)) throw new Error(`找不到旧版备份 ${BEFORE_POSTER}`);
  const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), 'qinben-import-pipeline-'));
  const profile = path.join(sandbox, 'profile');
  await fs.mkdir(profile, { recursive: true });
  const port = 12000 + Math.floor(Math.random() * 20000);
  const chrome = spawn(findChrome(), [
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-extensions',
    '--disable-sync',
    '--mute-audio',
    '--hide-scrollbars',
    '--window-size=1280,900',
    '--allow-file-access-from-files',
    `--user-data-dir=${profile}`,
    `--remote-debugging-port=${port}`,
    'about:blank'
  ], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  let stderr = '';
  chrome.stderr.setEncoding('utf8');
  chrome.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-4000); });

  let client;
  try {
    let version;
    await waitFor('Chrome 调试端口', async () => {
      if (chrome.exitCode !== null) throw new Error(`Chrome 提前退出：${stderr}`);
      const response = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (!response.ok) return null;
      version = await response.json();
      return version;
    }, { timeoutMs: 25000, intervalMs: 150 });
    client = await CDPConnection.connect(version.webSocketDebuggerUrl);
    const { targetId } = await client.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await client.send('Target.attachToTarget', { targetId, flatten: true });
    const send = (method, params = {}) => client.send(method, params, sessionId);
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Log.enable');
    await send('Network.enable');
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        window.__testErrors = [];
        window.addEventListener('error', (event) => window.__testErrors.push('error: ' + (event.message || String(event.error))));
        window.addEventListener('unhandledrejection', (event) => window.__testErrors.push('unhandledrejection: ' + String(event.reason)));
      })();`
    });
    const consoleErrors = [];
    const pageErrors = [];
    const logErrors = [];
    const externalRequests = [];
    client.on('Runtime.exceptionThrown', (message) => {
      if (message.sessionId !== sessionId) return;
      const details = message.params.exceptionDetails;
      pageErrors.push(details.exception?.description || details.text);
    });
    client.on('Runtime.consoleAPICalled', (message) => {
      if (message.sessionId !== sessionId || message.params.type !== 'error') return;
      consoleErrors.push(message.params.args.map((arg) => arg.value ?? arg.description ?? arg.type).join(' '));
    });
    client.on('Log.entryAdded', (message) => {
      if (message.sessionId !== sessionId) return;
      const entry = message.params.entry;
      if (entry && entry.level === 'error') logErrors.push(`${entry.source}: ${entry.text}`);
    });
    client.on('Network.requestWillBeSent', (message) => {
      if (message.sessionId !== sessionId) return;
      const url = message.params.request.url;
      if (!url.startsWith('file:') && !url.startsWith('about:') && !url.startsWith('blob:') && !url.startsWith('data:')) {
        externalRequests.push(url);
      }
    });

    async function evaluate(expression) {
      const response = await send('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
        userGesture: true
      });
      if (response.exceptionDetails) {
        const details = response.exceptionDetails;
        throw new Error(details.exception?.description || details.text);
      }
      return response.result ? response.result.value : undefined;
    }
    async function settle() {
      await evaluate('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
    }
    async function navigate(file) {
      await send('Page.navigate', { url: pathToFileURL(file).href });
      await waitFor(`页面加载 ${path.basename(file)}`, () => evaluate(`document.readyState === 'complete' && Boolean(document.getElementById('posterCanvas'))`), { timeoutMs: 30000 });
      await settle();
    }
    async function waitForCard(key) {
      await waitFor(`亲本照片 ${key} 就绪`, () => evaluate(`(() => {
        const root = document.querySelector('.upload-card[data-layer="${key}"]');
        if (!root) return false;
        const edit = root.querySelector('[data-card-action="edit"]');
        return root.classList.contains('has-image') && !root.classList.contains('is-busy') && edit && !edit.disabled;
      })()`), { timeoutMs: 40000 });
    }
    async function uploadMaterial(key, fileExpression) {
      await evaluate(`(async () => {
        const file = await ${fileExpression};
        const input = document.getElementById('fileInput');
        input.dataset.layer = ${JSON.stringify(key)};
        const transfer = new DataTransfer();
        transfer.items.add(file);
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      await waitForCard(key);
      await settle();
    }
    async function thumbOf(key) {
      return evaluate(`(() => {
        const root = document.querySelector('.upload-card[data-layer="${key}"]');
        const canvas = root && root.querySelector('.thumb-canvas');
        if (!canvas) return null;
        const data = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height).data;
        let hash = 2166136261;
        let count = 0;
        let x0 = canvas.width; let y0 = canvas.height; let x1 = -1; let y1 = -1;
        for (let y = 0; y < canvas.height; y += 1) {
          for (let x = 0; x < canvas.width; x += 1) {
            const index = (y * canvas.width + x) * 4;
            const alpha = data[index + 3];
            hash ^= data[index]; hash = Math.imul(hash, 16777619);
            hash ^= data[index + 1]; hash = Math.imul(hash, 16777619);
            hash ^= data[index + 2]; hash = Math.imul(hash, 16777619);
            hash ^= alpha; hash = Math.imul(hash, 16777619);
            if (alpha > 8) {
              count += 1;
              if (x < x0) x0 = x; if (x > x1) x1 = x;
              if (y < y0) y0 = y; if (y > y1) y1 = y;
            }
          }
        }
        return {
          width: canvas.width,
          height: canvas.height,
          hash: hash >>> 0,
          count,
          bbox: count ? { x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 } : null
        };
      })()`);
    }
    async function uploadAndHash(fileExpression, base = POSTER) {
      await navigate(base);
      await uploadMaterial('mother', fileExpression);
      return thumbOf('mother');
    }
    async function uploadGallery(fileExpressions) {
      await evaluate(`(() => {
        const input = document.getElementById('galleryFileInput');
        const transfer = new DataTransfer();
        [${fileExpressions.join(', ')}].forEach((file) => transfer.items.add(file));
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      await waitFor(`多叶 ${fileExpressions.length} 张就绪`, () => evaluate(`document.getElementById('galleryCount').textContent === ${JSON.stringify(`${fileExpressions.length} 张`)} && !document.getElementById('galleryDrop').disabled`), { timeoutMs: 40000 });
      await settle();
    }
    async function uploadImprint(fileExpressions, expectedCount) {
      await evaluate(`(() => {
        const input = document.getElementById('imprintQuickFileInput');
        const transfer = new DataTransfer();
        [${fileExpressions.join(', ')}].forEach((file) => transfer.items.add(file));
        input.files = transfer.files;
        const toast = document.getElementById('toast');
        toast.textContent = '';
        toast.classList.remove('is-visible');
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      await waitFor(`拓印导入 ${expectedCount} 张`, () => evaluate(`(() => {
        const toast = document.getElementById('toast');
        const text = toast.textContent || '';
        if (!toast.classList.contains('is-visible')) return '';
        return /已导入 ${expectedCount} 张|未能保存到本机/.test(text) ? text : '';
      })()`), { timeoutMs: 40000 });
      await settle();
    }

    // 1. Small fixtures: prepared photo pixels must match the old implementation.
    const smallCases = [
      { name: '透明叶片 PNG', expr: base64FileExpression(fixtures.mother) },
      {
        name: '白底不透明 JPEG',
        expr: paintedFileExpression({ name: 'opaque.jpg', type: 'image/jpeg', width: 800, height: 600, mode: 'opaque' })
      },
      {
        name: 'alpha=254 近不透明 PNG',
        expr: paintedFileExpression({ name: 'near-opaque.png', type: 'image/png', width: 480, height: 360, mode: 'near-opaque' })
      }
    ];
    for (const entry of smallCases) {
      const before = await uploadAndHash(entry.expr, BEFORE_POSTER);
      const after = await uploadAndHash(entry.expr, POSTER);
      check(`导入结果与旧实现一致：${entry.name}`,
        before && after && before.hash === after.hash && before.count === after.count
          && before.bbox && after.bbox && JSON.stringify(before.bbox) === JSON.stringify(after.bbox),
        `old=${JSON.stringify(before)} new=${JSON.stringify(after)}`);
    }

    // 1b. Worker and main-thread fallback must produce identical prepared pixels
    // and both paths must be recorded in the existing timing structure.
    const fallbackFileExpr = base64FileExpression(fixtures.mother);
    await navigate(POSTER);
    await uploadMaterial('mother', fallbackFileExpr);
    const workerTiming = await evaluate(`window.QinbenImportTimings[window.QinbenImportTimings.length - 1]`);
    const workerHash = await thumbOf('mother');
    await navigate(POSTER);
    await evaluate(`window.__QinbenDisableImportWorker = true; true`);
    await uploadMaterial('mother', fallbackFileExpr);
    const fallbackTiming = await evaluate(`window.QinbenImportTimings[window.QinbenImportTimings.length - 1]`);
    const fallbackHash = await thumbOf('mother');
    check('图片导入 Worker 与主线程回退输出逐项一致，并记录各自 runner',
      workerHash && fallbackHash && JSON.stringify(workerHash) === JSON.stringify(fallbackHash)
        && workerTiming && workerTiming.runner === 'worker'
        && fallbackTiming && fallbackTiming.runner === 'main'
        && workerTiming.stages && workerTiming.stages.decode > 0 && workerTiming.stages.analyze > 0
        && fallbackTiming.stages && fallbackTiming.stages.decode > 0 && fallbackTiming.stages.analyze > 0,
      JSON.stringify({ workerHash, fallbackHash, workerTiming, fallbackTiming }));

    // 1c. Worker construction failure falls back to the main-thread pipeline.
    await navigate(POSTER);
    await evaluate(`window.Worker = function () { throw new Error('模拟 Worker 不可用'); }; true`);
    await uploadMaterial('mother', fallbackFileExpr);
    const constructorFailureTiming = await evaluate(`window.QinbenImportTimings[window.QinbenImportTimings.length - 1]`);
    const constructorFailureHash = await thumbOf('mother');
    check('Worker 构造失败时自动回退主线程且导入结果仍一致',
      constructorFailureTiming && constructorFailureTiming.runner === 'main'
        && constructorFailureTiming.outcome === 'ok'
        && workerHash && constructorFailureHash
        && JSON.stringify(workerHash) === JSON.stringify(constructorFailureHash),
      JSON.stringify({ constructorFailureTiming, constructorFailureHash }));

    // 2. Fully transparent PNG: rejected on both versions with the same message.
    const emptyExpr = paintedFileExpression({ name: 'empty.png', type: 'image/png', width: 200, height: 200, mode: 'transparent' });
    async function emptyResult(base) {
      await navigate(base);
      await evaluate(`(async () => {
        const file = await ${emptyExpr};
        const input = document.getElementById('fileInput');
        input.dataset.layer = 'mother';
        const transfer = new DataTransfer();
        transfer.items.add(file);
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      await waitFor('全透明提示', () => evaluate(`(() => {
        const toast = document.getElementById('toast');
        return toast.classList.contains('is-visible') && /上传失败/.test(toast.textContent || '') ? toast.textContent : '';
      })()`), { timeoutMs: 40000 });
      return evaluate(`({ toast: document.getElementById('toast').textContent, hasImage: document.querySelector('.upload-card[data-layer="mother"]').classList.contains('has-image') })`);
    }
    const emptyOld = await emptyResult(BEFORE_POSTER);
    const emptyNew = await emptyResult(POSTER);
    check('全透明 PNG 仍判定为无可见内容', JSON.stringify(emptyOld) === JSON.stringify(emptyNew) && emptyNew.hasImage === false, `old=${JSON.stringify(emptyOld)} new=${JSON.stringify(emptyNew)}`);

    // 3. Large JPEG: decoded straight to the 2400px target, thumbnail layout matches old.
    const largeSpec = { name: 'large.jpg', type: 'image/jpeg', width: 4000, height: 3000, mode: 'opaque' };
    const largeOld = await uploadAndHash(paintedFileExpression(largeSpec), BEFORE_POSTER);
    const largeNew = await uploadAndHash(paintedFileExpression(largeSpec), POSTER);
    const largeTiming = await evaluate(`window.QinbenImportTimings[window.QinbenImportTimings.length - 1]`);
    check('大图亲本导入走按目标尺寸解码（不再整幅原图解码）',
      largeTiming && largeTiming.kind === 'parent' && largeTiming.outcome === 'ok'
        && largeTiming.decode && largeTiming.decode.path === 'scaled-bitmap'
        && largeTiming.decode.sourceWidth === 4000 && largeTiming.decode.sourceHeight === 3000
        && largeTiming.decode.decodeWidth === 2400 && largeTiming.decode.decodeHeight === 1800
        && largeTiming.decode.width === 2400 && largeTiming.decode.height === 1800,
      JSON.stringify(largeTiming && largeTiming.decode));
    check('大图缩略图构图与旧实现一致（±1px 边界）',
      largeOld && largeNew && largeOld.bbox && largeNew.bbox
        && Math.abs(largeOld.bbox.x0 - largeNew.bbox.x0) <= 1
        && Math.abs(largeOld.bbox.y0 - largeNew.bbox.y0) <= 1
        && Math.abs(largeOld.bbox.w - largeNew.bbox.w) <= 1
        && Math.abs(largeOld.bbox.h - largeNew.bbox.h) <= 1,
      `old=${JSON.stringify(largeOld)} new=${JSON.stringify(largeNew)}`);

    // 4. EXIF orientation=6 large portrait photo: swapped header dimensions are honoured.
    const rotatedSpec = { name: 'rotated.jpg', type: 'image/jpeg', width: 4000, height: 3000, mode: 'opaque', exifOrientation: 6 };
    const rotatedOld = await uploadAndHash(paintedFileExpression(rotatedSpec), BEFORE_POSTER);
    const rotatedNew = await uploadAndHash(paintedFileExpression(rotatedSpec), POSTER);
    const rotatedTiming = await evaluate(`window.QinbenImportTimings[window.QinbenImportTimings.length - 1]`);
    check('EXIF orientation=6 的大图按竖向显示尺寸定目标',
      rotatedTiming && rotatedTiming.decode
        && rotatedTiming.decode.sourceWidth === 3000 && rotatedTiming.decode.sourceHeight === 4000
        && rotatedTiming.decode.decodeWidth === 1800 && rotatedTiming.decode.decodeHeight === 2400
        && rotatedTiming.decode.width === 1800 && rotatedTiming.decode.height === 2400,
      JSON.stringify(rotatedTiming && rotatedTiming.decode));
    check('EXIF 旋转图缩略图为竖向且与旧实现构图一致（±1px）',
      rotatedOld && rotatedNew && rotatedOld.bbox && rotatedNew.bbox
        && rotatedNew.bbox.h > rotatedNew.bbox.w
        && Math.abs(rotatedOld.bbox.x0 - rotatedNew.bbox.x0) <= 1
        && Math.abs(rotatedOld.bbox.y0 - rotatedNew.bbox.y0) <= 1
        && Math.abs(rotatedOld.bbox.w - rotatedNew.bbox.w) <= 1
        && Math.abs(rotatedOld.bbox.h - rotatedNew.bbox.h) <= 1,
      `old=${JSON.stringify(rotatedOld)} new=${JSON.stringify(rotatedNew)}`);

    // 5. UI integration on the new page: timings, gallery, imprint persistence.
    await navigate(POSTER);
    const timingStart = await evaluate(`Array.isArray(window.QinbenImportTimings) ? window.QinbenImportTimings.length : -1`);
    check('页面暴露只读导入计时数组', timingStart === 0, String(timingStart));

    await uploadMaterial('mother', base64FileExpression(fixtures.mother));
    const parentTiming = await evaluate(`window.QinbenImportTimings[window.QinbenImportTimings.length - 1]`);
    check('亲本导入记录完整阶段与结果',
      parentTiming && parentTiming.kind === 'parent' && parentTiming.outcome === 'ok'
        && parentTiming.runner === 'worker'
        && parentTiming.stages.decode > 0 && parentTiming.stages.analyze > 0
        && parentTiming.decode && parentTiming.decode.width === 420 && parentTiming.decode.height === 320
        && parentTiming.total > 0,
      JSON.stringify(parentTiming));

    await uploadGallery([base64FileExpression(fixtures.gallery[0]), base64FileExpression(fixtures.gallery[1])]);
    const galleryTimings = await evaluate(`window.QinbenImportTimings.filter((entry) => entry.kind === 'gallery')`);
    check('多叶批量导入每张各自记录计时且全部成功',
      galleryTimings.length === 2 && galleryTimings.every((entry) => entry.outcome === 'ok' && entry.stages.decode > 0 && entry.stages.analyze > 0),
      JSON.stringify(galleryTimings));
    check('多叶导入后画布计数为 2', await evaluate(`document.getElementById('galleryCount').textContent === '2 张'`));

    await uploadImprint([base64FileExpression(fixtures.gallery[0]), base64FileExpression(fixtures.gallery[1])], 2);
    const imprintTimings = await evaluate(`window.QinbenImportTimings.filter((entry) => entry.kind === 'imprint')`);
    check('拓印批量导入各张记录 encode/save 阶段',
      imprintTimings.length === 2 && imprintTimings.every((entry) => entry.outcome === 'ok' && entry.stages.encode > 0 && entry.stages.save > 0),
      JSON.stringify(imprintTimings));
    const storedImprints = await evaluate(`new Promise((resolve, reject) => {
      const request = indexedDB.open('anthurium-poster-imprints', 5);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('photos', 'readonly');
        const getAll = tx.objectStore('photos').getAll();
        getAll.onsuccess = () => {
          const records = getAll.result.map((record) => ({
            blobType: record.blob && record.blob.type,
            thumbType: record.thumbBlob && record.thumbBlob.type,
            width: record.width,
            height: record.height,
            blobSize: record.blob && record.blob.size
          }));
          db.close();
          resolve(records);
        };
        getAll.onerror = () => reject(getAll.error);
      };
    })`);
    check('拓印入库记录仍为 PNG 主图与 PNG 缩略图',
      storedImprints.length === 2 && storedImprints.every((record) => record.blobType === 'image/png' && record.thumbType === 'image/png' && record.width > 0 && record.blobSize > 0),
      JSON.stringify(storedImprints));

    // 6. Simulated IndexedDB failure: photo remains in memory, flagged unsaved and reported.
    await evaluate(`window.__originalIndexedDBPut = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function () { throw new Error('模拟写入失败'); }; true`);
    await uploadImprint([base64FileExpression(fixtures.gallery[2])], 1);
    const failureTiming = await evaluate(`window.QinbenImportTimings[window.QinbenImportTimings.length - 1]`);
    const failureState = await evaluate(`({ toast: document.getElementById('toast').textContent, count: document.querySelectorAll('#imprintGrid .imprint-card').length })`);
    check('拓印保存失败时记录 error、提示未保存且照片保留',
      failureTiming && failureTiming.kind === 'imprint' && failureTiming.outcome === 'error'
        && /未能保存到本机/.test(failureState.toast || '') && failureState.count >= 1,
      JSON.stringify({ failureTiming, failureState }));
    await evaluate(`IDBObjectStore.prototype.put = window.__originalIndexedDBPut; true`);

    const testErrors = await evaluate(`window.__testErrors || []`);
    check('无未捕获页面错误', testErrors.length === 0 && pageErrors.length === 0, JSON.stringify({ testErrors, pageErrors }));
    check('无未预期控制台错误', consoleErrors.length === 0 && logErrors.length === 0, JSON.stringify({ consoleErrors, logErrors }));
    check('无外部网络请求', externalRequests.length === 0, JSON.stringify(externalRequests));
  } finally {
    try { if (client) client.close(); } catch (error) { /* ignore */ }
    try { chrome.kill(); } catch (error) { /* ignore */ }
    await sleep(300);
    try { await fs.rm(sandbox, { recursive: true, force: true }); } catch (error) { /* ignore */ }
  }

  const passed = results.filter((entry) => entry.ok).length;
  const failed = results.length - passed;
  console.log(`\n汇总：${passed}/${results.length} 项通过，${failed} 项失败。`);
  if (failed) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
