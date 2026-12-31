#!/usr/bin/env node
// 自定义背景（Canvas 代码）缓存与卡顿定向验证。
// 运行：node tests/run-custom-bg.mjs
// 同时测量旧备份（每帧重跑用户代码）与当前成品；测试代码按应用内「复制提示词」
// 规则自行生成，另有用户提供的金箔丝绸脚本作为对照。

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CDPConnection } from './cdp.mjs';
import { createFixtures } from './fixtures.mjs';
import { createCustomBackgroundFixtures } from './fixtures-custom-bg.mjs';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(TEST_DIR, '..');
const POSTER = path.join(PROJECT_ROOT, '亲本画报.html');
const BEFORE_POSTER = path.join(PROJECT_ROOT, 'backups', '亲本画报-自定义背景缓存前.html');
const USER_CODE_PATH = path.join(TEST_DIR, 'fixtures-custom-bg-user.txt');
const ARTIFACTS = path.join(PROJECT_ROOT, 'test-artifacts');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const fixtures = createFixtures();
const results = [];
const METRICS = {};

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

async function waitFor(description, probe, { timeoutMs = 60000, intervalMs = 100 } = {}) {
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

const RUN_COUNTER_PREFIX = 'window.__customBgRuns = (window.__customBgRuns || 0) + 1;\n';

function median(values) {
  const sorted = values.filter((value) => Number.isFinite(value)).slice().sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function frameStats(times) {
  const intervals = [];
  for (let index = 1; index < times.length; index += 1) intervals.push(times[index] - times[index - 1]);
  return {
    frames: times.length,
    medianMs: median(intervals),
    maxMs: intervals.length ? Math.max(...intervals) : null,
    p90Ms: intervals.length ? intervals.slice().sort((a, b) => a - b)[Math.floor(intervals.length * 0.9)] : null
  };
}

async function main() {
  if (!existsSync(POSTER)) throw new Error(`找不到 ${POSTER}`);
  if (!existsSync(BEFORE_POSTER)) throw new Error(`找不到旧版备份 ${BEFORE_POSTER}`);
  if (!existsSync(USER_CODE_PATH)) throw new Error(`找不到用户代码样本 ${USER_CODE_PATH}`);
  await fs.mkdir(ARTIFACTS, { recursive: true });
  const userCode = (await fs.readFile(USER_CODE_PATH, 'utf8')).trim();
  const samples = [
    ...createCustomBackgroundFixtures(),
    { id: 'user-gold', label: '用户提供的金箔丝绸示例', code: userCode }
  ];

  const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), 'qinben-custom-bg-'));
  const profile = path.join(sandbox, 'profile');
  const downloadDir = path.join(sandbox, 'downloads');
  await fs.mkdir(profile, { recursive: true });
  await fs.mkdir(downloadDir, { recursive: true });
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
    await client.send('Browser.setDownloadBehavior', {
      behavior: 'allow',
      downloadPath: downloadDir,
      eventsEnabled: true
    });
    const { targetId } = await client.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await client.send('Target.attachToTarget', { targetId, flatten: true });
    const send = (method, params = {}) => client.send(method, params, sessionId);
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Log.enable');
    await send('Network.enable');
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        window.showDirectoryPicker = undefined;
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
      await sleep(30);
    }
    async function navigate(file) {
      await send('Page.navigate', { url: pathToFileURL(file).href });
      await waitFor(`页面加载 ${path.basename(file)}`, () => evaluate(`document.readyState === 'complete' && Boolean(document.getElementById('posterCanvas')) && Boolean(document.getElementById('customBgApply'))`), { timeoutMs: 30000 });
      await settle();
    }
    async function posterHash() {
      return evaluate(`(() => {
        const canvas = document.getElementById('posterCanvas');
        const data = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height).data;
        let hash = 2166136261;
        for (let index = 0; index < data.length; index += 1) {
          hash ^= data[index];
          hash = Math.imul(hash, 16777619);
        }
        return { width: canvas.width, height: canvas.height, hash: hash >>> 0 };
      })()`);
    }
    async function applyCode(code, { expectError = false } = {}) {
      const prefixed = RUN_COUNTER_PREFIX + code;
      await evaluate(`(() => {
        const toast = document.getElementById('toast');
        toast.textContent = '';
        toast.classList.remove('is-visible');
        const input = document.getElementById('customBgCode');
        input.value = ${JSON.stringify(prefixed)};
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        window.__customBgRuns = 0;
        const startedAt = performance.now();
        window.__customApplyStartedAt = startedAt;
        document.getElementById('customBgApply').click();
        return true;
      })()`);
      const toastText = await waitFor(expectError ? '自定义背景错误提示' : '自定义背景应用成功提示',
        () => evaluate(`(() => {
          const toast = document.getElementById('toast');
          const text = toast.textContent || '';
          if (!toast.classList.contains('is-visible')) return '';
          return ${expectError ? '/自定义背景未应用/' : '/已应用你的代码，海报背景已替换|已用 HTML\\/CSS 风格稿生成背景/'}.test(text) ? text : '';
        })()`), { timeoutMs: 60000 });
      await settle();
      return toastText;
    }
    async function uploadPhoto() {
      await evaluate(`(() => {
        const input = document.getElementById('fileInput');
        input.dataset.layer = 'mother';
        const transfer = new DataTransfer();
        transfer.items.add(new File([Uint8Array.from(atob(${JSON.stringify(fixtures.mother.base64)}), (ch) => ch.charCodeAt(0))], 'custom-bg-mother.png', { type: 'image/png' }));
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      await waitFor('测试照片就绪', () => evaluate(`(() => {
        const root = document.querySelector('.upload-card[data-layer="mother"]');
        return root && root.classList.contains('has-image') && !root.classList.contains('is-busy');
      })()`), { timeoutMs: 30000 });
      await settle();
    }
    async function startFrameSampler() {
      await evaluate(`(() => {
        window.__frameTimes = [];
        window.__sampling = true;
        const tick = () => {
          if (!window.__sampling) return;
          window.__frameTimes.push(performance.now());
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
        return true;
      })()`);
      await settle();
    }
    async function stopFrameSampler() {
      return evaluate(`(() => { window.__sampling = false; return window.__frameTimes || []; })()`);
    }
    async function dragPhoto(steps = 30, stepDelayMs = 16) {
      const rect = await evaluate(`(() => {
        const r = document.getElementById('posterFrame').getBoundingClientRect();
        return { left: r.left, top: r.top, width: r.width, height: r.height };
      })()`);
      const start = { x: rect.left + rect.width * 0.56, y: rect.top + rect.height * 0.365 };
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: start.x, y: start.y });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: start.x, y: start.y, button: 'left', buttons: 1, clickCount: 1 });
      for (let index = 1; index <= steps; index += 1) {
        const t = index / steps;
        await send('Input.dispatchMouseEvent', {
          type: 'mouseMoved',
          x: start.x + t * Math.min(90, rect.width * 0.12),
          y: start.y + t * Math.min(26, rect.height * 0.015),
          button: 'left',
          buttons: 1
        });
        await sleep(stepDelayMs);
      }
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: start.x + Math.min(90, rect.width * 0.12), y: start.y + Math.min(26, rect.height * 0.015), button: 'left', buttons: 0, clickCount: 1 });
      await settle();
    }
    async function measureDrag() {
      await startFrameSampler();
      const startedAt = performance.now();
      await dragPhoto();
      const elapsed = performance.now() - startedAt;
      const times = await stopFrameSampler();
      return { elapsedMs: Math.round(elapsed), ...frameStats(times) };
    }
    async function measureSample(file, sample, { doExport = false } = {}) {
      await navigate(file);
      const applyStarted = Date.now();
      const applyToast = await applyCode(sample.code);
      const applyWaitMs = Date.now() - applyStarted;
      const runsAfterApply = await evaluate(`window.__customBgRuns || 0`);
      const preview = await posterHash();
      const previewPng = await evaluate(`document.getElementById('posterCanvas').toDataURL('image/png')`);
      await uploadPhoto();
      const runsBeforeDrag = await evaluate(`window.__customBgRuns || 0`);
      const drag = await measureDrag();
      const runsAfterDrag = await evaluate(`window.__customBgRuns || 0`);
      const result = {
        applyWaitMs,
        applyToast,
        runsAfterApply,
        runsBeforeDrag,
        runsAfterDrag,
        dragRunDelta: runsAfterDrag - runsBeforeDrag,
        previewHash: preview.hash,
        previewPng,
        previewSize: `${preview.width}x${preview.height}`,
        drag
      };
      if (doExport) {
        const before = await listDownloads();
        await evaluate(`(() => { const toast = document.getElementById('toast'); toast.textContent = ''; toast.classList.remove('is-visible'); document.getElementById('exportBtn').click(); return true; })()`);
        const download = await waitForNewDownload(before);
        const stat = await fs.stat(download.path);
        result.export = { name: download.name, bytes: stat.size, path: download.path };
      }
      return result;
    }
    async function listDownloads() {
      try {
        const names = await fs.readdir(downloadDir);
        return names.filter((name) => !name.endsWith('.crdownload') && !name.endsWith('.tmp'));
      } catch (error) {
        return [];
      }
    }
    async function waitForNewDownload(previousNames, timeoutMs = 60000) {
      return waitFor('导出 PNG 下载完成', async () => {
        const names = await listDownloads();
        const fresh = names.filter((name) => !previousNames.includes(name));
        if (!fresh.length) return null;
        const filePath = path.join(downloadDir, fresh[0]);
        const stat = await fs.stat(filePath);
        if (!stat.size) return null;
        return { name: fresh[0], path: filePath };
      }, { timeoutMs, intervalMs: 120 });
    }
    async function exportGrainMetric(pngPath) {
      const bytes = await fs.readFile(pngPath);
      const width = bytes.readUInt32BE(16);
      const height = bytes.readUInt32BE(20);
      const base64 = bytes.toString('base64');
      const metric = await evaluate(`(async () => {
        const img = new Image();
        img.src = 'data:image/png;base64,' + ${JSON.stringify(base64)};
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        const sample = (x0, y0, w, h) => {
          const data = ctx.getImageData(x0, y0, w, h).data;
          let energy = 0;
          let count = 0;
          const lum = (i) => data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722;
          for (let y = 0; y < h - 1; y += 1) {
            for (let x = 0; x < w - 1; x += 1) {
              const i = (y * w + x) * 4;
              energy += Math.abs(lum(i) - lum(i + 4)) + Math.abs(lum(i) - lum(i + w * 4));
              count += 2;
            }
          }
          return energy / count;
        };
        return {
          width: canvas.width,
          height: canvas.height,
          topLeft: sample(40, 40, 120, 120),
          bottomRight: sample(1280, 2380, 120, 120)
        };
      })()`);
      return { ...metric, bytes: bytes.length, width, height };
    }

    const oldResults = {};
    const newResults = {};
    for (const sample of samples) {
      console.log(`\n=== 测量旧版：${sample.id} ${sample.label} ===`);
      oldResults[sample.id] = await measureSample(BEFORE_POSTER, sample, { doExport: sample.id === 'ai-default' });
      console.log(`old applyRuns=${oldResults[sample.id].runsAfterApply} dragRunDelta=${oldResults[sample.id].dragRunDelta} medianFrame=${oldResults[sample.id].drag.medianMs?.toFixed(1)}ms`);
    }
    for (const sample of samples) {
      console.log(`\n=== 测量新版：${sample.id} ${sample.label} ===`);
      newResults[sample.id] = await measureSample(POSTER, sample, { doExport: sample.id === 'ai-default' });
      console.log(`new applyRuns=${newResults[sample.id].runsAfterApply} dragRunDelta=${newResults[sample.id].dragRunDelta} medianFrame=${newResults[sample.id].drag.medianMs?.toFixed(1)}ms`);
    }
    const comparePreview = async (oldPng, newPng) => {
      await evaluate(`window.__oldPreviewPng = ${JSON.stringify(oldPng)}; window.__newPreviewPng = ${JSON.stringify(newPng)}; true`);
      return evaluate(`(async () => {
      const load = async (src) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, c.width, c.height).data;
      };
      const before = await load(window.__oldPreviewPng);
      const after = await load(window.__newPreviewPng);
      let diffPixels = 0;
      let alphaDiffPixels = 0;
      let maxDiff = 0;
      let sumDiff = 0;
      for (let i = 0; i < before.length; i += 4) {
        const d = Math.max(Math.abs(before[i] - after[i]), Math.abs(before[i + 1] - after[i + 1]), Math.abs(before[i + 2] - after[i + 2]));
        if (d > 0) diffPixels += 1;
        if (before[i + 3] !== after[i + 3]) alphaDiffPixels += 1;
        if (d > maxDiff) maxDiff = d;
        sumDiff += d;
      }
      return { totalPixels: before.length / 4, diffPixels, alphaDiffPixels, maxDiff, meanMaxChannelDiff: sumDiff / (before.length / 4) };
    })()`);
    };
    METRICS.previewDiff = {};
    for (const sample of samples) {
      METRICS.previewDiff[sample.id] = await comparePreview(oldResults[sample.id].previewPng, newResults[sample.id].previewPng);
      console.log(`${sample.id} preview pixel diff`, JSON.stringify(METRICS.previewDiff[sample.id]));
    }

    // 内置背景拖拽基线（新版本，不应用自定义代码）。
    await navigate(POSTER);
    await uploadPhoto();
    const builtinDrag = await measureDrag();
    METRICS.builtinDrag = builtinDrag;
    console.log(`builtin drag medianFrame=${builtinDrag.medianMs?.toFixed(1)}ms frames=${builtinDrag.frames}`);

    // 「复制提示词」仍必须能复制，并包含原核心规则与新增性能约束。
    await navigate(POSTER);
    await evaluate(`(() => {
      window.__copiedPrompt = '';
      try {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: async (text) => { window.__copiedPrompt = String(text); } }
        });
      } catch (error) {
        window.__clipboardStubError = String(error);
      }
      const toast = document.getElementById('toast');
      toast.textContent = '';
      toast.classList.remove('is-visible');
      document.getElementById('customBgPromptBtn').click();
      return true;
    })()`);
    await waitFor('提示词复制成功提示', () => evaluate(`(() => {
      const toast = document.getElementById('toast');
      return toast.classList.contains('is-visible') && /提示词已复制/.test(toast.textContent || '') ? toast.textContent : '';
    })()`));
    const copiedPrompt = await evaluate(`window.__copiedPrompt || ''`);
    const promptInfo = { chars: copiedPrompt.length, lines: copiedPrompt.split('\n').length };
    METRICS.prompt = promptInfo;
    check('复制提示词仍能复制且保留原核心规则',
      copiedPrompt.startsWith('我的风格需求：')
        && copiedPrompt.indexOf('我的风格需求：') < copiedPrompt.indexOf('你是一位擅长')
        && copiedPrompt.includes('注入的变量为 ctx、width、height')
        && copiedPrompt.includes('不要额外写')
        && copiedPrompt.includes('只输出一个 Markdown 代码块')
        && copiedPrompt.includes('Math.random')
        && !copiedPrompt.includes('细颗粒噪点'),
      JSON.stringify(promptInfo));
    check('复制提示词包含新增性能与静态单帧约束',
      copiedPrompt.includes('禁止对 1200×2133 全画幅做逐像素循环')
        && copiedPrompt.includes('getImageData/putImageData')
        && copiedPrompt.includes('createPattern')
        && copiedPrompt.includes('OffscreenCanvas')
        && copiedPrompt.includes('200–300')
        && copiedPrompt.includes('不使用 setInterval')
        && copiedPrompt.includes('小尺寸可平铺噪点'),
      JSON.stringify({ chars: promptInfo.chars, lines: promptInfo.lines }));

    const failures = [];
    for (const sample of samples) {
      const old = oldResults[sample.id];
      const now = newResults[sample.id];
      const diff = METRICS.previewDiff && METRICS.previewDiff[sample.id];
      const previewMatches = old.previewHash === now.previewHash && old.previewSize === now.previewSize;
      const previewClose = Boolean(diff)
        && diff.alphaDiffPixels === 0
        && diff.totalPixels > 0
        && diff.diffPixels / diff.totalPixels <= 0.002
        && diff.maxDiff <= 12
        && diff.meanMaxChannelDiff <= 0.01;
      check(`${sample.id}｜应用后旧实现每帧重跑用户代码（基线）`, old.dragRunDelta > 0, `applyRuns=${old.runsAfterApply} dragRunDelta=${old.dragRunDelta} medianFrame=${old.drag.medianMs?.toFixed(1)}ms`);
      check(`${sample.id}｜新实现应用后只执行一次、拖拽期间不再执行`, now.runsAfterApply === 1 && now.dragRunDelta === 0, `applyRuns=${now.runsAfterApply} dragRunDelta=${now.dragRunDelta}`);
      check(`${sample.id}｜预览像素与旧实现一致（仅允许极少量抗锯齿舍入差异）`, previewMatches || (old.previewSize === now.previewSize && previewClose),
        `old=${old.previewHash} new=${now.previewHash} size=${now.previewSize} diff=${JSON.stringify(diff || null)}`);
      const frameLimit = (builtinDrag.medianMs || 16.7) * 2 + 4;
      check(`${sample.id}｜修复后拖拽帧率与内置背景同一量级`, now.drag.medianMs !== null && now.drag.medianMs <= frameLimit && now.drag.maxMs <= Math.max(120, frameLimit * 3), `median=${now.drag.medianMs?.toFixed(1)}ms max=${now.drag.maxMs?.toFixed(1)}ms limit=${frameLimit.toFixed(1)}ms`);
    }

    // 缓存复用与失败回退。
    await navigate(POSTER);
    await applyCode(samples[0].code);
    const firstRuns = await evaluate(`window.__customBgRuns || 0`);
    const hashBeforeReuse = await posterHash();
    await evaluate(`document.querySelector('.bg-banner-item').click(); true`);
    await settle();
    await evaluate(`(() => { const toast = document.getElementById('toast'); toast.textContent=''; toast.classList.remove('is-visible'); document.getElementById('customBgApply').click(); return true; })()`);
    await waitFor('复用缓存成功提示', () => evaluate(`(() => { const toast = document.getElementById('toast'); return toast.classList.contains('is-visible') && /海报背景已替换/.test(toast.textContent || '') ? toast.textContent : ''; })()`));
    await settle();
    const reuseRuns = await evaluate(`window.__customBgRuns || 0`);
    const hashAfterReuse = await posterHash();
    check('切到内置背景后再次应用同一代码复用缓存、不重跑代码', reuseRuns === firstRuns, `runs ${firstRuns} -> ${reuseRuns}`);
    check('复用缓存后预览与首次应用一致', hashBeforeReuse.hash === hashAfterReuse.hash, `${hashBeforeReuse.hash} -> ${hashAfterReuse.hash}`);

    await evaluate(`(() => { const el = document.getElementById('customBgCode'); el.value += '\\n// changed'; el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await evaluate(`(() => { const toast = document.getElementById('toast'); toast.textContent=''; toast.classList.remove('is-visible'); document.getElementById('customBgApply').click(); return true; })()`);
    await waitFor('修改代码后重新应用', () => evaluate(`(() => { const toast = document.getElementById('toast'); return toast.classList.contains('is-visible') && /海报背景已替换/.test(toast.textContent || ''); })()`));
    await settle();
    const changedRuns = await evaluate(`window.__customBgRuns || 0`);
    check('修改代码后再应用会重新生成（计数 +1）', changedRuns === reuseRuns + 1, `runs ${reuseRuns} -> ${changedRuns}`);

    const hashBeforeError = await posterHash();
    const errorToast = await applyCode('const broken = ;', { expectError: true });
    const hashAfterError = await posterHash();
    check('语法错误代码被拒绝且旧背景保留', /自定义背景未应用/.test(errorToast) && hashBeforeError.hash === hashAfterError.hash, `${errorToast} hash=${hashAfterError.hash}`);

    const transparentToast = await applyCode('ctx.clearRect(0, 0, width, height);', { expectError: true });
    const hashAfterTransparent = await posterHash();
    check('没有可见内容的代码被拒绝且旧背景保留', /没有在画布上绘制任何可见内容/.test(transparentToast) && hashBeforeError.hash === hashAfterTransparent.hash, transparentToast);

    // 导出颗粒覆盖：旧实现右下区域（x>1200 或 y>2133）没有用户代码的颗粒。
    const oldExportMetric = await exportGrainMetric(oldResults['ai-default'].export.path);
    const newExportMetric = await exportGrainMetric(newResults['ai-default'].export.path);
    METRICS.exportGrain = { old: oldExportMetric, new: newExportMetric };
    check('导出 PNG 仍为 1440 × 2560', newExportMetric.width === 1440 && newExportMetric.height === 2560 && newExportMetric.bytes > 50 * 1024, `${newExportMetric.width}x${newExportMetric.height} ${newExportMetric.bytes}B`);
    check('修复后导出颗粒覆盖全画幅（右下高频能量显著高于旧实现）',
      newExportMetric.bottomRight > oldExportMetric.bottomRight * 1.5 + 0.3 && newExportMetric.bottomRight > 0.6,
      `oldBottomRight=${oldExportMetric.bottomRight.toFixed(3)} newBottomRight=${newExportMetric.bottomRight.toFixed(3)} newTopLeft=${newExportMetric.topLeft.toFixed(3)}`);

    // 页面/控制台错误与外部请求（语法错误/透明代码由页面 toast 处理，不应产生未捕获异常）。
    const pageState = await evaluate(`({ testErrors: window.__testErrors || [] })`);
    check('无未捕获页面错误', pageState.testErrors.length === 0 && pageErrors.length === 0, JSON.stringify({ testErrors: pageState.testErrors, pageErrors }));
    check('无未预期控制台错误', consoleErrors.length === 0 && logErrors.length === 0, JSON.stringify({ consoleErrors, logErrors }));
    check('无外部网络请求', externalRequests.length === 0, JSON.stringify(externalRequests));

    METRICS.old = oldResults;
    METRICS.new = newResults;
    for (const group of [oldResults, newResults]) {
      for (const entry of Object.values(group)) delete entry.previewPng;
    }
    await fs.writeFile(path.join(ARTIFACTS, 'custom-bg-perf.json'), JSON.stringify(METRICS, null, 2), 'utf8');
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
