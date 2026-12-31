#!/usr/bin/env node
// 图片导入端到端性能基准（只测量，不接入固定回归）。
// 运行：node tests/bench-import.mjs --label=baseline
// 可选：--runs=3 --large=1（额外的 48MP 亲本单次测量）
// 读取不到细粒度计时的旧版本会退化为使用页面 busy / toast 状态计算端到端时间。

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CDPConnection } from './cdp.mjs';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(TEST_DIR, '..');
const POSTER = path.join(PROJECT_ROOT, '亲本画报.html');
const ARTIFACTS = path.join(PROJECT_ROOT, 'test-artifacts');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const args = Object.fromEntries(process.argv.slice(2).map((arg) => {
  const match = /^--([^=]+)(?:=(.*))?$/.exec(arg);
  return match ? [match[1], match[2] === undefined ? '1' : match[2]] : [arg, '1'];
}));
const label = args.label || 'run';
const runs = Math.max(1, Number(args.runs || 3));
const includeLarge = args.large === '1';
const cpuThrottle = Math.max(1, Number(args.cpu || 1));
const posterPath = args.poster ? path.resolve(PROJECT_ROOT, args.poster) : POSTER;
const runnerMode = ['worker', 'main'].includes(args.runner) ? args.runner : 'auto';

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

async function waitFor(description, probe, { timeoutMs = 120000, intervalMs = 100 } = {}) {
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

function median(values) {
  const sorted = values.filter((value) => Number.isFinite(value)).slice().sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

async function main() {
  if (!existsSync(posterPath)) throw new Error(`找不到 ${posterPath}`);
  await fs.mkdir(ARTIFACTS, { recursive: true });
  const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), 'qinben-bench-import-'));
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
  let send;
  let evaluate;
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
    send = (method, params = {}) => client.send(method, params, sessionId);
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Log.enable');
    if (cpuThrottle > 1) {
      await send('Emulation.setCPUThrottlingRate', { rate: cpuThrottle });
    }

    const pageErrors = [];
    const consoleErrors = [];
    client.on('Runtime.exceptionThrown', (message) => {
      if (message.sessionId !== sessionId) return;
      const details = message.params.exceptionDetails;
      pageErrors.push(details.exception?.description || details.text);
    });
    client.on('Runtime.consoleAPICalled', (message) => {
      if (message.sessionId !== sessionId || message.params.type !== 'error') return;
      consoleErrors.push(message.params.args.map((arg) => arg.value ?? arg.description ?? arg.type).join(' '));
    });

    evaluate = async (expression) => {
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
    };

    const posterUrl = pathToFileURL(posterPath).href;
    async function resetPage() {
      await send('Page.navigate', { url: posterUrl });
      await waitFor('页面加载', () => evaluate(`document.readyState === 'complete' && Boolean(document.getElementById('posterCanvas'))`), { timeoutMs: 30000 });
      await evaluate(`new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))`);
      if (runnerMode === 'main') {
        await evaluate(`window.__QinbenDisableImportWorker = true; true`);
      } else if (runnerMode !== 'main') {
        // Real users open the picker before choosing a file; the app warms the
        // import worker at that point. Mirror it so worker startup is not
        // counted as image processing time.
        await evaluate(`(async () => {
          const originalClick = HTMLInputElement.prototype.click;
          HTMLInputElement.prototype.click = function () {};
          const button = document.querySelector('.upload-card[data-layer="mother"] [data-card-action="select"]');
          if (button) button.click();
          HTMLInputElement.prototype.click = originalClick;
          await new Promise((resolve) => setTimeout(resolve, 300));
          return true;
        })()`);
      }
    }
    async function clearImprintDB() {
      await evaluate(`new Promise((resolve) => {
        try {
          const request = indexedDB.deleteDatabase('anthurium-poster-imprints');
          request.onsuccess = () => resolve(true);
          request.onerror = () => resolve(true);
          request.onblocked = () => resolve(true);
          setTimeout(() => resolve(true), 1500);
        } catch (error) { resolve(true); }
      })`);
      await resetPage();
    }

    const makeFileExpression = (width, height, type, seed = 1) => `(async () => {
      const width = ${width};
      const height = ${height};
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#f7f6f2';
      ctx.fillRect(0, 0, width, height);
      const gradient = ctx.createLinearGradient(width * 0.15, height * 0.1, width * 0.85, height * 0.9);
      gradient.addColorStop(0, 'hsl(${(seed * 47) % 360}, 46%, 42%)');
      gradient.addColorStop(1, 'hsl(${(seed * 47 + 80) % 360}, 52%, 26%)');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.ellipse(width * 0.5, height * 0.5, width * 0.32, height * 0.4, 0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(240, 245, 230, 0.55)';
      ctx.lineWidth = Math.max(2, width * 0.006);
      ctx.beginPath();
      ctx.moveTo(width * 0.32, height * 0.7);
      ctx.quadraticCurveTo(width * 0.5, height * 0.5, width * 0.68, height * 0.3);
      ctx.stroke();
      const blob = await new Promise((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error('toBlob failed')), ${JSON.stringify(type)}, 0.92));
      return blob;
    })()`;

    async function measureParent(width, height, type = 'image/jpeg') {
      await resetPage();
      const result = await evaluate(`(async () => {
        const blob = await ${makeFileExpression(width, height, type)};
        const file = new File([blob], ${JSON.stringify(`bench-${width}x${height}.jpg`)}, { type: ${JSON.stringify(type)} });
        const input = document.getElementById('fileInput');
        input.dataset.layer = 'mother';
        const transfer = new DataTransfer();
        transfer.items.add(file);
        input.files = transfer.files;
        const root = document.querySelector('.upload-card[data-layer="mother"]');
        const count = () => (Array.isArray(window.QinbenImportTimings) ? window.QinbenImportTimings.length : 0);
        const before = count();
        const startedAt = performance.now();
        input.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise((resolve, reject) => {
          const deadline = performance.now() + 180000;
          const tick = () => {
            if (root.classList.contains('has-image') && !root.classList.contains('is-busy')) resolve();
            else if (performance.now() > deadline) reject(new Error('parent import timeout'));
            else setTimeout(tick, 5);
          };
          tick();
        });
        const elapsed = performance.now() - startedAt;
        const timings = Array.isArray(window.QinbenImportTimings) ? window.QinbenImportTimings.slice(before) : [];
        return { ms: elapsed, record: timings.length ? timings[timings.length - 1] : null };
      })()`);
      return result;
    }

    async function measureGallery(width, height, type = 'image/jpeg') {
      await resetPage();
      const result = await evaluate(`(async () => {
        const blob = await ${makeFileExpression(width, height, type, 2)};
        const file = new File([blob], ${JSON.stringify(`bench-gallery-${width}x${height}.jpg`)}, { type: ${JSON.stringify(type)} });
        const input = document.getElementById('galleryFileInput');
        const transfer = new DataTransfer();
        transfer.items.add(file);
        input.files = transfer.files;
        const count = () => (Array.isArray(window.QinbenImportTimings) ? window.QinbenImportTimings.length : 0);
        const before = count();
        const startedAt = performance.now();
        input.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise((resolve, reject) => {
          const deadline = performance.now() + 180000;
          const tick = () => {
            const label = document.getElementById('galleryCount');
            const drop = document.getElementById('galleryDrop');
            if (label && label.textContent.includes('1') && drop && !drop.disabled) resolve();
            else if (performance.now() > deadline) reject(new Error('gallery import timeout'));
            else setTimeout(tick, 5);
          };
          tick();
        });
        const elapsed = performance.now() - startedAt;
        const timings = Array.isArray(window.QinbenImportTimings) ? window.QinbenImportTimings.slice(before) : [];
        return { ms: elapsed, record: timings.length ? timings[timings.length - 1] : null };
      })()`);
      return result;
    }

    async function measureImprint(width, height, type = 'image/jpeg') {
      await clearImprintDB();
      const result = await evaluate(`(async () => {
        const blob = await ${makeFileExpression(width, height, type, 3)};
        const file = new File([blob], ${JSON.stringify(`bench-imprint-${width}x${height}.jpg`)}, { type: ${JSON.stringify(type)} });
        const input = document.getElementById('imprintQuickFileInput');
        const transfer = new DataTransfer();
        transfer.items.add(file);
        input.files = transfer.files;
        const toast = document.getElementById('toast');
        toast.textContent = '';
        toast.classList.remove('is-visible');
        const count = () => (Array.isArray(window.QinbenImportTimings) ? window.QinbenImportTimings.length : 0);
        const before = count();
        const startedAt = performance.now();
        input.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise((resolve, reject) => {
          const deadline = performance.now() + 180000;
          const tick = () => {
            const text = toast.textContent || '';
            if (toast.classList.contains('is-visible') && /已导入 1 张母本照片/.test(text)) resolve();
            else if (/失败|没有导入/.test(text) && toast.classList.contains('is-visible')) reject(new Error('imprint import failed: ' + text));
            else if (performance.now() > deadline) reject(new Error('imprint import timeout'));
            else setTimeout(tick, 5);
          };
          tick();
        });
        const elapsed = performance.now() - startedAt;
        const timings = Array.isArray(window.QinbenImportTimings) ? window.QinbenImportTimings.slice(before) : [];
        return { ms: elapsed, record: timings.length ? timings[timings.length - 1] : null, toast: toast.textContent };
      })()`);
      return result;
    }

    const output = {
      label,
      generatedAt: new Date().toISOString(),
      posterBytes: (await fs.stat(posterPath)).size,
      poster: posterPath,
      cpuThrottle,
      runnerMode,
      runs,
      scenarios: {}
    };
    try {
      output.environment = await evaluate(`(async () => {
        const info = {
          imageDecoder: typeof ImageDecoder,
          isSecureContext: window.isSecureContext,
          createImageBitmap: typeof createImageBitmap,
          worker: typeof Worker,
          offscreenCanvas: typeof OffscreenCanvas
        };
        if (typeof ImageDecoder === 'function') {
          try { info.jpegSupported = await ImageDecoder.isTypeSupported('image/jpeg'); } catch (error) { info.jpegSupported = String(error); }
          try {
            const canvas = document.createElement('canvas');
            canvas.width = 64;
            canvas.height = 32;
            canvas.getContext('2d').fillRect(0, 0, 64, 32);
            const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
            const decoder = new ImageDecoder({ data: blob.stream(), type: 'image/jpeg', preferAnimation: false });
            try {
              await decoder.tracks.ready;
              const track = decoder.tracks.selectedTrack;
              info.trackKeys = track ? Object.keys(track) : null;
              info.trackProto = track ? Object.getOwnPropertyNames(Object.getPrototypeOf(track)) : null;
              info.track = track ? {
                codedWidth: track.codedWidth,
                codedHeight: track.codedHeight,
                displayWidth: track.displayWidth,
                displayHeight: track.displayHeight
              } : null;
            } finally {
              decoder.close();
            }
          } catch (error) {
            info.trackError = String(error);
          }
        }
        return info;
      })()`);
    } catch (error) {
      output.environment = { error: error.message };
    }

    const scenarios = [
      { name: 'parent-12mp-jpeg', measure: () => measureParent(4000, 3000) },
      { name: 'gallery-12mp-jpeg', measure: () => measureGallery(4000, 3000) },
      { name: 'imprint-12mp-jpeg', measure: () => measureImprint(4000, 3000) }
    ];
    if (includeLarge) {
      scenarios.push({ name: 'parent-48mp-jpeg', measure: () => measureParent(8000, 6000) });
    }

    for (const scenario of scenarios) {
      const samples = [];
      for (let index = 0; index < runs; index += 1) {
        try {
          const result = await scenario.measure();
          samples.push(result);
          console.log(`[${label}] ${scenario.name} #${index + 1}: ${result.ms.toFixed(0)} ms`);
        } catch (error) {
          samples.push({ error: error.message });
          console.log(`[${label}] ${scenario.name} #${index + 1}: ERROR ${error.message}`);
        }
      }
      const msValues = samples.map((sample) => sample.ms).filter((value) => Number.isFinite(value));
      output.scenarios[scenario.name] = {
        samples,
        medianMs: median(msValues),
        minMs: msValues.length ? Math.min(...msValues) : null,
        maxMs: msValues.length ? Math.max(...msValues) : null
      };
      console.log(`[${label}] ${scenario.name}: median ${output.scenarios[scenario.name].medianMs === null ? 'n/a' : Math.round(output.scenarios[scenario.name].medianMs)} ms`);
    }

    output.pageErrors = pageErrors;
    output.consoleErrors = consoleErrors;
    const outFile = path.join(ARTIFACTS, `import-perf-${label}.json`);
    await fs.writeFile(outFile, JSON.stringify(output, null, 2), 'utf8');
    console.log(`Saved ${outFile}`);
    console.log(`pageErrors=${pageErrors.length} consoleErrors=${consoleErrors.length}`);
    if (pageErrors.length || consoleErrors.length) process.exitCode = 1;
  } finally {
    try { if (client) client.close(); } catch (error) { /* ignore */ }
    try { chrome.kill(); } catch (error) { /* ignore */ }
    await sleep(300);
    try { await fs.rm(sandbox, { recursive: true, force: true }); } catch (error) { /* ignore */ }
  }
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
