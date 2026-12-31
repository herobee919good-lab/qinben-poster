#!/usr/bin/env node
// 合并版《亲本画报》的 3D 回归：亲本画布、多叶画布、普通 PNG 与两种 Live 图。
// 运行：node tests/run-3d-merge.mjs

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CDPConnection } from './cdp.mjs';
import { createFixtures } from './fixtures.mjs';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(TEST_DIR, '..');
const POSTER = path.join(PROJECT_ROOT, '亲本画报.html');
const ARTIFACTS = path.join(PROJECT_ROOT, 'test-artifacts');
const INSPECTOR = path.join(PROJECT_ROOT, 'leaf3d-app', '.toolchain', 'livephoto-node',
  'node_modules', 'live-photo-inspector', 'bin', 'live-photo-inspector.js');
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const fixtures = createFixtures();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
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

function fileExpression(fixture) {
  return `new File([Uint8Array.from(atob(${JSON.stringify(fixture.base64)}), (char) => char.charCodeAt(0))], ${JSON.stringify(fixture.name)}, { type: ${JSON.stringify(fixture.type)} })`;
}

async function waitFor(description, probe, { timeoutMs = 20000, intervalMs = 100 } = {}) {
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

function inspectPng(filePath) {
  const buffer = readFileSync(filePath);
  return {
    valid: buffer.subarray(0, 8).equals(PNG_SIGNATURE) && buffer.subarray(12, 16).toString('ascii') === 'IHDR',
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
    bytes: buffer.length
  };
}

async function main() {
  if (!existsSync(POSTER)) throw new Error(`找不到 ${POSTER}`);
  await fs.mkdir(ARTIFACTS, { recursive: true });
  const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), 'qinben-3d-merge-'));
  const profile = path.join(sandbox, 'profile');
  const downloads = path.join(sandbox, 'downloads');
  await Promise.all([fs.mkdir(profile, { recursive: true }), fs.mkdir(downloads, { recursive: true })]);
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
    '--autoplay-policy=no-user-gesture-required',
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
      downloadPath: downloads,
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
        try { Object.defineProperty(window, 'showDirectoryPicker', { configurable: true, writable: true, value: undefined }); } catch (error) {}
        window.__testErrors = [];
        window.addEventListener('error', (event) => window.__testErrors.push('error: ' + (event.message || String(event.error))));
        window.addEventListener('unhandledrejection', (event) => window.__testErrors.push('unhandledrejection: ' + String(event.reason)));
      })();`
    });
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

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
    async function screenshot(name) {
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      await fs.writeFile(path.join(ARTIFACTS, name), Buffer.from(shot.data, 'base64'));
    }
    async function uploadMaterial(key, fixture) {
      await evaluate(`(() => {
        const input = document.getElementById('fileInput');
        input.dataset.layer = ${JSON.stringify(key)};
        const transfer = new DataTransfer();
        transfer.items.add(${fileExpression(fixture)});
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      await waitFor(`亲本照片 ${key} 就绪`, () => evaluate(`(() => {
        const root = document.querySelector('.upload-card[data-layer="${key}"]');
        if (!root) return false;
        const edit = root.querySelector('[data-card-action="edit"]');
        return root.classList.contains('has-image') && !root.classList.contains('is-busy') && edit && !edit.disabled;
      })()`), { timeoutMs: 20000 });
      await settle();
    }
    async function uploadGallery(list) {
      const fileList = list.map((fixture) => fileExpression(fixture)).join(', ');
      await evaluate(`(() => {
        const input = document.getElementById('galleryFileInput');
        const transfer = new DataTransfer();
        [${fileList}].forEach((file) => transfer.items.add(file));
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      await waitFor(`多叶照片 ${list.length} 张就绪`, () => evaluate(`document.getElementById('galleryCount').textContent === ${JSON.stringify(`${list.length} 张`)} && !document.getElementById('galleryDrop').disabled`), { timeoutMs: 25000 });
      await settle();
    }
    async function listDownloads() {
      const names = await fs.readdir(downloads).catch(() => []);
      return names.filter((name) => !name.endsWith('.crdownload') && !name.endsWith('.tmp'));
    }
    async function waitForDownload(extension, before, timeoutMs = 240000) {
      return waitFor(`${extension} 下载完成`, async () => {
        const names = await listDownloads();
        const fresh = names.filter((name) => !before.includes(name) && name.endsWith(extension));
        if (!fresh.length) return null;
        const full = path.join(downloads, fresh[0]);
        const stat = await fs.stat(full);
        if (!stat.size) return null;
        return { name: fresh[0], full, size: stat.size };
      }, { timeoutMs, intervalMs: 400 });
    }
    async function canvasSnapshot(name) {
      await evaluate(`(() => {
        const canvas = document.getElementById('posterCanvas');
        window[${JSON.stringify(name)}] = new Uint8ClampedArray(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data);
        return true;
      })()`);
    }
    async function compareWithSnapshot(name) {
      return evaluate(`(() => {
        const canvas = document.getElementById('posterCanvas');
        const now = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        const before = window[${JSON.stringify(name)}];
        let total = 0;
        let max = 0;
        let changed = 0;
        for (let index = 0; index < now.length; index += 4) {
          const delta = Math.abs(now[index] - before[index]);
          total += delta;
          if (delta > max) max = delta;
          if (delta > 12) changed += 1;
        }
        return { meanAbs: total / (now.length / 4), max, changed };
      })()`);
    }
    async function canvasHash() {
      return evaluate(`(() => {
        const canvas = document.getElementById('posterCanvas');
        const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        let hash = 2166136261;
        for (let index = 0; index < data.length; index += 97) {
          hash ^= data[index];
          hash = Math.imul(hash, 16777619);
        }
        return (hash >>> 0).toString(16);
      })()`);
    }
    async function centerMouseOnFrame() {
      const point = await evaluate(`(() => {
        const rect = document.getElementById('posterFrame').getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      })()`);
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
    }
    async function pressEscape() {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
    }
    async function validateLive(download, label, artifactName) {
      const bytes = await fs.readFile(download.full);
      const text = bytes.toString('latin1');
      const offsetMatch = text.match(/GCamera:MicroVideoOffset="(\d+)"/);
      const videoLength = offsetMatch ? Number(offsetMatch[1]) : 0;
      const videoStart = bytes.length - videoLength;
      check(`${label}：文件名与 JPEG 头有效`, /^hzhb3d\d{14}\.jpg$/.test(download.name) && bytes[0] === 0xff && bytes[1] === 0xd8, download.name);
      check(`${label}：包含 Motion Photo XMP 与容器目录`, text.includes('<x:xmpmeta') && text.includes('GCamera:MotionPhoto="1"') && text.includes('Container:Directory') && Boolean(offsetMatch), `video=${videoLength}`);
      check(`${label}：内嵌 MP4 紧跟在 JPEG EOI 后`, videoLength > 1024 && videoStart > 2 && bytes[videoStart - 2] === 0xff && bytes[videoStart - 1] === 0xd9 && bytes.subarray(videoStart + 4, videoStart + 8).toString('ascii') === 'ftyp', `start=${videoStart}, bytes=${bytes.length}`);
      await fs.copyFile(download.full, path.join(ARTIFACTS, artifactName));

      const still = await evaluate(`(async () => {
        const bytes = Uint8Array.from(atob(${JSON.stringify(bytes.toString('base64'))}), (char) => char.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
        const result = { width: bitmap.width, height: bitmap.height };
        bitmap.close();
        return result;
      })()`);
      check(`${label}：封面为 1080 × 1920`, still.width === 1080 && still.height === 1920, JSON.stringify(still));

      const videoBytes = bytes.subarray(videoStart);
      const media = await evaluate(`(async () => {
        const bytes = Uint8Array.from(atob(${JSON.stringify(videoBytes.toString('base64'))}), (char) => char.charCodeAt(0));
        const url = URL.createObjectURL(new Blob([bytes], { type: 'video/mp4' }));
        const video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        video.preload = 'auto';
        video.src = url;
        await new Promise((resolve, reject) => {
          video.addEventListener('loadedmetadata', resolve, { once: true });
          video.addEventListener('error', () => reject(new Error('video error')), { once: true });
        });
        await new Promise((resolve, reject) => {
          video.addEventListener('loadeddata', resolve, { once: true });
          video.addEventListener('error', () => reject(new Error('video data error')), { once: true });
        });
        const drawAt = async (time) => {
          await new Promise((resolve, reject) => {
            const done = () => resolve();
            video.addEventListener('seeked', done, { once: true });
            video.addEventListener('error', () => reject(new Error('seek error')), { once: true });
            video.currentTime = time;
          });
          const canvas = document.createElement('canvas');
          canvas.width = 270;
          canvas.height = 480;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          let hash = 2166136261;
          for (let index = 0; index < data.length; index += 29) {
            hash ^= data[index];
            hash = Math.imul(hash, 16777619);
          }
          return (hash >>> 0).toString(16);
        };
        const first = await drawAt(0.15);
        const middle = await drawAt(2.0);
        const post = { width: video.videoWidth, height: video.videoHeight, duration: video.duration, first, middle };
        URL.revokeObjectURL(url);
        return post;
      })()`);
      check(`${label}：视频为 1080 × 1920、约 3 秒`, media.width === 1080 && media.height === 1920 && Math.abs(media.duration - 3) < .35, JSON.stringify({ width: media.width, height: media.height, duration: media.duration }));
      check(`${label}：视频前后帧存在真正的画面变化`, media.first !== media.middle, `${media.first} vs ${media.middle}`);

      if (existsSync(INSPECTOR)) {
        const inspected = spawnSync(process.execPath, [INSPECTOR, download.full], { encoding: 'utf8' });
        const output = `${inspected.stdout || ''}\n${inspected.stderr || ''}`;
        check(`${label}：独立检查器判定 motion-photo healthy`, inspected.status === 0 && /verdict:\s*motion-photo\s+—\s+healthy/.test(output), output.trim().split('\n')[0]);
      } else {
        check(`${label}：独立检查器可用`, false, INSPECTOR);
      }
    }

    await send('Page.navigate', { url: pathToFileURL(POSTER).href });
    await waitFor('合并页初始化', () => evaluate(`Boolean(document.querySelectorAll('.tab').length === 5 && document.getElementById('photo3dLauncherBtn') && window.Mp4Muxer)`), { timeoutMs: 25000 });
    await settle();
    await waitFor('海报预览自适应到稳定尺寸', () => evaluate(`(() => {
      const frame = document.getElementById('posterFrame').getBoundingClientRect();
      const wrap = document.getElementById('posterWrap').getBoundingClientRect();
      return frame.width > 0 && frame.height > 0 && Math.abs(frame.height - wrap.height) < 1;
    })()`), { timeoutMs: 5000 });

    const initial = await evaluate(`(() => {
      const launcher = document.getElementById('photo3dLauncherBtn');
      const expand = document.getElementById('previewExpandBtn');
      const tools = document.getElementById('previewTools');
      const stage = document.getElementById('previewStage');
      const frame = document.getElementById('posterFrame');
      const cs = (el) => getComputedStyle(el);
      const lr = launcher.getBoundingClientRect();
      const er = expand.getBoundingClientRect();
      const tr = tools.getBoundingClientRect();
      const sr = stage.getBoundingClientRect();
      const fr = frame.getBoundingClientRect();
      const exportButton = document.getElementById('exportBtn');
      const exportLabel = document.getElementById('exportBtnLabel');
      const exportSvg = exportButton.querySelector('svg');
      const exportRect = exportButton.getBoundingClientRect();
      const exportLabelRect = exportLabel.getBoundingClientRect();
      const exportSvgRect = exportSvg.getBoundingClientRect();
      return {
        title: document.title,
        tabs: [...document.querySelectorAll('.tab')].map((tab) => tab.textContent.trim()),
        launcherLabel: launcher.textContent.trim(),
        launcherPressed: launcher.getAttribute('aria-pressed'),
        launcherCount: document.querySelectorAll('#photo3dLauncherBtn').length,
        launcherInFrame: Boolean(launcher.closest('#posterFrame')),
        launcherInTools: Boolean(launcher.closest('#previewTools')),
        expandInTools: Boolean(expand.closest('#previewTools')),
        toolsDirectChild: Boolean(tools && tools.parentElement === stage),
        toolsRole: tools ? tools.getAttribute('role') : null,
        toolsLabel: tools ? tools.getAttribute('aria-label') : null,
        toolsButtonCount: tools ? tools.querySelectorAll('button').length : 0,
        launcherFirst: Boolean(tools && tools.firstElementChild === launcher && launcher.nextElementSibling === expand),
        sameRow: Math.abs(lr.top - er.top) < 1 && Math.abs(lr.bottom - er.bottom) < 1,
        leftToRight: lr.right <= er.left + 1,
        sameFont: cs(launcher).fontSize === cs(expand).fontSize && cs(launcher).fontWeight === cs(expand).fontWeight && cs(launcher).color === cs(expand).color && cs(launcher).fontFamily === cs(expand).fontFamily,
        sameBackground: cs(launcher).backgroundColor === cs(expand).backgroundColor,
        samePadding: cs(launcher).paddingLeft === cs(expand).paddingLeft && cs(launcher).paddingRight === cs(expand).paddingRight,
        sameHeight: Math.abs(lr.height - er.height) < 1,
        toolsInStage: tr.left >= sr.left - .5 && tr.right <= sr.right + .5 && tr.top >= sr.top - .5 && tr.bottom <= sr.bottom + .5,
        toolsAnchor: Math.abs((sr.right - tr.right) - 24) < 1 && Math.abs((sr.bottom - tr.bottom) - 18) < 1,
        toolsClearsPoster: tr.left >= fr.right - .5 || tr.top >= fr.bottom - .5 || tr.right <= fr.left + .5 || tr.bottom <= fr.top + .5,
        exportLabel: exportLabel.textContent.trim(),
        exportLabelWidth: +exportLabelRect.width.toFixed(2),
        exportIconOffset: +(exportSvgRect.left - exportRect.left).toFixed(2),
        exportContentWidth: +((exportSvgRect.width + (exportLabelRect.left - exportSvgRect.right) + exportLabelRect.width)).toFixed(2),
        exportButtonWidth: +exportRect.width.toFixed(2),
        exportButtonHeight: +exportRect.height.toFixed(2),
        hasShare: Boolean(document.getElementById('photo3dShareBtn')),
        oldControlsAbsent: ['photo3dStrength', 'photo3dThickness', 'photo3dAuto', 'photo3dStatus',
          'tab-photo3d', 'panel-photo3d', 'photo3dLightDirection', 'photo3dLightStrength',
          'photo3dLightSize', 'photo3dLightAngle', 'photo3dLightSpeed', 'photo3dLightAuto']
          .every((id) => document.getElementById(id) === null),
        androidBridgeAbsent: typeof window.Qinben3DAndroid === 'undefined',
        frame3d: frame.classList.contains('is-photo3d'),
        noOverflow: document.documentElement.scrollWidth <= window.innerWidth
      };
    })()`);
    check('保留原文件五个栏目', initial.title === '植物亲本画报' && JSON.stringify(initial.tabs) === JSON.stringify(['亲本画布', '文案', '背景', '多叶画布', '母本拓印']), JSON.stringify(initial.tabs));
    check('预览内只有一个 3D 按钮且初始关闭', initial.launcherCount === 1 && initial.launcherInFrame === false && initial.launcherInTools && initial.launcherLabel === '开启 3D' && initial.launcherPressed === 'false', JSON.stringify({ label: initial.launcherLabel, pressed: initial.launcherPressed }));
    check('3D 与放大预览合并在同一个右下角横向胶囊，3D 在左、放大在右', initial.toolsDirectChild && initial.expandInTools && initial.toolsButtonCount === 2 && initial.launcherFirst && initial.sameRow && initial.leftToRight && initial.toolsRole === 'group' && initial.toolsLabel === '预览工具', JSON.stringify({ toolsButtonCount: initial.toolsButtonCount, sameRow: initial.sameRow, leftToRight: initial.leftToRight }));
    check('胶囊两段样式统一、位于预览区右下角且不遮挡桌面海报', initial.sameFont && initial.sameBackground && initial.samePadding && initial.sameHeight && initial.toolsInStage && initial.toolsAnchor && initial.toolsClearsPoster, JSON.stringify({ sameFont: initial.sameFont, sameBackground: initial.sameBackground, samePadding: initial.samePadding, sameHeight: initial.sameHeight, toolsInStage: initial.toolsInStage, toolsAnchor: initial.toolsAnchor, toolsClearsPoster: initial.toolsClearsPoster }));
    check('导出按钮只显示「导出高清海报」、不再带 PNG 后缀，桌面无分享桥接', initial.exportLabel === '导出高清海报' && !/PNG|JPG/.test(initial.exportLabel) && initial.hasShare === false && initial.androidBridgeAbsent, JSON.stringify({ label: initial.exportLabel, labelWidth: initial.exportLabelWidth, contentWidth: initial.exportContentWidth }));
    check('未加入 3D 面板、调节项或灯光控件', initial.oldControlsAbsent === true);
    check('桌面初始布局无横向溢出', initial.noOverflow === true);

    await evaluate(`document.getElementById('photo3dLauncherBtn').click()`);
    await sleep(120);
    const emptyGuard = await evaluate(`({
      active: document.getElementById('posterFrame').classList.contains('is-photo3d'),
      label: document.getElementById('exportBtnLabel').textContent.trim(),
      toast: document.getElementById('toast').textContent
    })`);
    check('空亲本画布点击 3D 只提示、不进入', emptyGuard.active === false && emptyGuard.label === '导出高清海报' && emptyGuard.toast.includes('请先上传'), JSON.stringify(emptyGuard));

    await uploadMaterial('mother', fixtures.mother);
    await uploadMaterial('father', fixtures.father);
    await canvasSnapshot('__parent2d');
    await evaluate(`window.__motherNameBefore3d = document.querySelector('[data-text="motherName"]').value`);

    await evaluate(`document.getElementById('photo3dLauncherBtn').click()`);
    await waitFor('亲本 3D 开启', () => evaluate(`document.getElementById('posterFrame').classList.contains('is-photo3d')`));
    const parentEnter = await evaluate(`(() => {
      const frame = document.getElementById('posterFrame');
      const overlay = document.getElementById('overlayCanvas');
      const exportButton = document.getElementById('exportBtn');
      const exportLabel = document.getElementById('exportBtnLabel');
      const exportSvg = exportButton.querySelector('svg');
      const exportRect = exportButton.getBoundingClientRect();
      const exportLabelRect = exportLabel.getBoundingClientRect();
      const exportSvgRect = exportSvg.getBoundingClientRect();
      return {
        frame3d: frame.classList.contains('is-photo3d'),
        label: document.getElementById('photo3dLauncherBtn').textContent.trim(),
        pressed: document.getElementById('photo3dLauncherBtn').getAttribute('aria-pressed'),
        exportLabel: exportLabel.textContent.trim(),
        exportLabelWidth: +exportLabelRect.width.toFixed(2),
        exportIconOffset: +(exportSvgRect.left - exportRect.left).toFixed(2),
        exportContentWidth: +((exportSvgRect.width + (exportLabelRect.left - exportSvgRect.right) + exportLabelRect.width)).toFixed(2),
        exportButtonWidth: +exportRect.width.toFixed(2),
        exportButtonHeight: +exportRect.height.toFixed(2),
        overlayPointer: overlay.style.pointerEvents,
        overlayLabel: overlay.getAttribute('aria-label'),
        stageClass: document.getElementById('previewStage').classList.contains('is-photo3d')
      };
    })()`);
    check('亲本 3D 开启后按钮、导出和覆盖层同步', parentEnter.frame3d && parentEnter.label === '退出 3D' && parentEnter.pressed === 'true' && parentEnter.exportLabel === '导出 Live 图' && !/PNG|JPG/.test(parentEnter.exportLabel) && parentEnter.overlayPointer === 'none' && parentEnter.overlayLabel.includes('3D') && parentEnter.stageClass, JSON.stringify(parentEnter));
    check('PNG / Live 两种常驻文案的文字盒、图标位置与整体横宽一致（桌面）', Math.abs(initial.exportLabelWidth - parentEnter.exportLabelWidth) < .5 && Math.abs(initial.exportIconOffset - parentEnter.exportIconOffset) < .5 && Math.abs(initial.exportContentWidth - parentEnter.exportContentWidth) < .5 && Math.abs(initial.exportButtonWidth - parentEnter.exportButtonWidth) < .5 && Math.abs(initial.exportButtonHeight - parentEnter.exportButtonHeight) < .5, JSON.stringify({ png: { label: initial.exportLabel, labelWidth: initial.exportLabelWidth, iconOffset: initial.exportIconOffset, contentWidth: initial.exportContentWidth }, live: { label: parentEnter.exportLabel, labelWidth: parentEnter.exportLabelWidth, iconOffset: parentEnter.exportIconOffset, contentWidth: parentEnter.exportContentWidth } }));
    await sleep(900);
    const parent3dDifference = await compareWithSnapshot('__parent2d');
    check('亲本预览进入 3D 后出现立体画面变化', parent3dDifference.changed > 1200 && parent3dDifference.meanAbs > .3, JSON.stringify(parent3dDifference));

    await evaluate(`document.getElementById('tab-text').click()`);
    await settle();
    const staysOnText = await evaluate(`({
      active: document.getElementById('posterFrame').classList.contains('is-photo3d'),
      tab: document.getElementById('tab-text').classList.contains('is-active')
    })`);
    check('切换文案栏目不退出当前画布的 3D', staysOnText.active && staysOnText.tab, JSON.stringify(staysOnText));
    await centerMouseOnFrame();
    await sleep(1600);
    const beforeTextHash = await canvasHash();
    await evaluate(`(() => {
      const input = document.querySelector('[data-text="motherName"]');
      input.value = '三D 合并测试';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await settle();
    await sleep(200);
    const afterTextHash = await canvasHash();
    check('3D 开启时改文案仍实时重绘且不退出', afterTextHash !== beforeTextHash && await evaluate(`document.getElementById('posterFrame').classList.contains('is-photo3d')`), `${beforeTextHash} -> ${afterTextHash}`);
    await evaluate(`(() => {
      const input = document.querySelector('[data-text="motherName"]');
      input.value = window.__motherNameBefore3d;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await settle();
    await evaluate(`document.getElementById('tab-material').click()`);
    await settle();
    await sleep(250);
    await screenshot('merged-3d-parent.png');

    await evaluate(`document.getElementById('previewExpandBtn').click()`);
    await waitFor('进入放大预览', () => evaluate(`document.getElementById('previewStage').classList.contains('is-preview-expanded')`), { timeoutMs: 5000 });
    const expandedTools = await evaluate(`(() => {
      const tools = document.getElementById('previewTools');
      const launcher = document.getElementById('photo3dLauncherBtn');
      const expand = document.getElementById('previewExpandBtn');
      const stage = document.getElementById('previewStage');
      const tr = tools.getBoundingClientRect();
      const sr = stage.getBoundingClientRect();
      const lr = launcher.getBoundingClientRect();
      const er = expand.getBoundingClientRect();
      return {
        toolsInStage: tr.left >= sr.left - .5 && tr.right <= sr.right + .5 && tr.top >= sr.top - .5 && tr.bottom <= sr.bottom + .5,
        anchor: Math.abs((sr.right - tr.right) - 15) < 1.5 && Math.abs((sr.bottom - tr.bottom) - 15) < 1.5,
        sameRow: Math.abs(lr.top - er.top) < 1 && Math.abs(lr.bottom - er.bottom) < 1,
        visible: lr.width > 0 && lr.height > 0 && er.width > 0 && er.height > 0,
        labels: [launcher.textContent.trim(), expand.textContent.trim()]
      };
    })()`);
    check('放大预览中同一胶囊仍在窗口右下角，两段同行可见', expandedTools.toolsInStage && expandedTools.anchor && expandedTools.sameRow && expandedTools.visible && expandedTools.labels[0] === '退出 3D' && expandedTools.labels[1] === '退出放大', JSON.stringify(expandedTools));
    await pressEscape();
    await waitFor('放大预览中按 Esc 先退出 3D', () => evaluate(`!document.getElementById('posterFrame').classList.contains('is-photo3d')`), { timeoutMs: 5000 });
    const firstEscape = await evaluate(`({
      expanded: document.getElementById('previewStage').classList.contains('is-preview-expanded'),
      label: document.getElementById('exportBtnLabel').textContent.trim()
    })`);
    check('放大预览中第一次 Esc 只退出 3D，不关闭放大窗口', firstEscape.expanded && firstEscape.label === '导出高清海报', JSON.stringify(firstEscape));
    await pressEscape();
    await sleep(180);
    const secondEscape = await evaluate(`({
      expanded: document.getElementById('previewStage').classList.contains('is-preview-expanded'),
      photoControlsHidden: document.getElementById('photoLayerControls').hidden
    })`);
    check('退出 3D 恢复原选择后，第二次 Esc 按原规则取消选择', secondEscape.expanded && secondEscape.photoControlsHidden === true, JSON.stringify(secondEscape));
    await pressEscape();
    await waitFor('第三次 Esc 关闭放大预览', () => evaluate(`!document.getElementById('previewStage').classList.contains('is-preview-expanded')`), { timeoutMs: 5000 });
    await evaluate(`document.getElementById('previewExpandBtn').click()`);
    await waitFor('再次进入放大预览以验证 2D 下开启 3D', () => evaluate(`document.getElementById('previewStage').classList.contains('is-preview-expanded')`), { timeoutMs: 5000 });
    await evaluate(`document.getElementById('photo3dLauncherBtn').click()`);
    await waitFor('放大预览内 2D 状态下点击 3D 可进入', () => evaluate(`document.getElementById('posterFrame').classList.contains('is-photo3d')`), { timeoutMs: 5000 });
    const expandedEnter = await evaluate(`({
      expanded: document.getElementById('previewStage').classList.contains('is-preview-expanded'),
      active: document.getElementById('posterFrame').classList.contains('is-photo3d'),
      label: document.getElementById('photo3dLauncherBtn').textContent.trim(),
      pressed: document.getElementById('photo3dLauncherBtn').getAttribute('aria-pressed')
    })`);
    check('放大预览中仍可从同一胶囊开启 3D', expandedEnter.expanded && expandedEnter.active && expandedEnter.label === '退出 3D' && expandedEnter.pressed === 'true', JSON.stringify(expandedEnter));
    await evaluate(`document.getElementById('photo3dLauncherBtn').click()`);
    await waitFor('放大预览内退出 3D', () => evaluate(`!document.getElementById('posterFrame').classList.contains('is-photo3d')`), { timeoutMs: 5000 });
    await evaluate(`document.getElementById('previewExpandBtn').click()`);
    await waitFor('关闭放大预览后再次开启 3D 供导出', () => evaluate(`!document.getElementById('previewStage').classList.contains('is-preview-expanded')`), { timeoutMs: 5000 });
    await evaluate(`document.getElementById('photo3dLauncherBtn').click()`);
    await waitFor('再次开启亲本 3D 供导出', () => evaluate(`document.getElementById('posterFrame').classList.contains('is-photo3d')`));
    await sleep(350);

    // 亲本 3D 的 Live 图导出
    let before = await listDownloads();
    await evaluate(`document.getElementById('exportBtn').click()`);
    await waitFor('亲本 Live 图导出开始', () => evaluate(`document.getElementById('exportBtn').classList.contains('is-busy')`), { timeoutMs: 10000 });
    const parentLock = await evaluate(`({
      exporterDisabled: document.getElementById('exportBtn').disabled,
      launcherDisabled: document.getElementById('photo3dLauncherBtn').disabled,
      expandDisabled: document.getElementById('previewExpandBtn').disabled,
      consoleInert: document.getElementById('consoleBody').hasAttribute('inert'),
      tabBarInert: document.querySelector('.tab-bar').hasAttribute('inert'),
      label: document.getElementById('exportBtnLabel').textContent
    })`);
    check('Live 导出期间锁定 3D、放大预览、导出、编辑区和页签', parentLock.exporterDisabled && parentLock.launcherDisabled && parentLock.expandDisabled && parentLock.consoleInert && parentLock.tabBarInert, JSON.stringify(parentLock));
    const parentLive = await waitForDownload('.jpg', before);
    await waitFor('亲本 Live 导出结束', () => evaluate(`!document.getElementById('exportBtn').classList.contains('is-busy')`), { timeoutMs: 10000 });
    await validateLive(parentLive, '亲本 3D Live 图', 'photo3d-merged-parent-live.jpg');
    const parentAfterExport = await evaluate(`({
      active: document.getElementById('posterFrame').classList.contains('is-photo3d'),
      label: document.getElementById('exportBtnLabel').textContent.trim(),
      launcherDisabled: document.getElementById('photo3dLauncherBtn').disabled,
      expandDisabled: document.getElementById('previewExpandBtn').disabled,
      consoleInert: document.getElementById('consoleBody').hasAttribute('inert'),
      tabBarInert: document.querySelector('.tab-bar').hasAttribute('inert')
    })`);
    check('亲本 Live 导出结束后恢复 3D、放大预览与编辑区', parentAfterExport.active && parentAfterExport.label === '导出 Live 图' && !parentAfterExport.launcherDisabled && !parentAfterExport.expandDisabled && !parentAfterExport.consoleInert && !parentAfterExport.tabBarInert, JSON.stringify(parentAfterExport));

    await evaluate(`(() => {
      const button = document.getElementById('photo3dLauncherBtn');
      button.click();
      return true;
    })()`);
    await waitFor('亲本 3D 退出', () => evaluate(`!document.getElementById('posterFrame').classList.contains('is-photo3d')`));
    await settle();
    await sleep(250);
    const parentExit = await evaluate(`({
      label: document.getElementById('photo3dLauncherBtn').textContent.trim(),
      exportLabel: document.getElementById('exportBtnLabel').textContent.trim(),
      overlayPointer: document.getElementById('overlayCanvas').style.pointerEvents
    })`);
    const exitDifference = await compareWithSnapshot('__parent2d');
    check('退出亲本 3D 恢复按钮、「导出高清海报」标签与覆盖层', !parentExit.label.includes('退出') && parentExit.exportLabel === '导出高清海报' && parentExit.overlayPointer === '', JSON.stringify(parentExit));
    check('退出亲本 3D 后画面恢复 2D（允许栅格舍入）', exitDifference.meanAbs < 2 && exitDifference.max <= 24, JSON.stringify(exitDifference));

    before = await listDownloads();
    await evaluate(`document.getElementById('exportBtn').click()`);
    await waitFor('PNG 导出开始', () => evaluate(`document.getElementById('exportBtn').classList.contains('is-busy')`), { timeoutMs: 10000 });
    const normalPng = await waitForDownload('.png', before);
    await waitFor('PNG 导出结束', () => evaluate(`!document.getElementById('exportBtn').classList.contains('is-busy')`), { timeoutMs: 15000 });
    const pngInfo = inspectPng(normalPng.full);
    check('3D 关闭时普通导出仍是 1440 × 2560 PNG', pngInfo.valid && pngInfo.width === 1440 && pngInfo.height === 2560 && /^hzhb\d{14}\.png$/.test(normalPng.name), `${normalPng.name} ${pngInfo.width} × ${pngInfo.height}, ${pngInfo.bytes} bytes`);

    // 多叶画布
    await uploadGallery(fixtures.gallery);
    await evaluate(`document.getElementById('tab-gallery').click()`);
    await waitFor('切到多叶画布', () => evaluate(`document.getElementById('tab-gallery').classList.contains('is-active')`));
    await settle();
    await sleep(300);
    await evaluate(`(() => {
      const canvas = document.getElementById('posterCanvas');
      window.__gallery2d = new Uint8ClampedArray(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data);
      return true;
    })()`);
    const gallery2d = await canvasHash();

    await evaluate(`document.getElementById('photo3dLauncherBtn').click()`);
    await waitFor('多叶 3D 开启', () => evaluate(`document.getElementById('posterFrame').classList.contains('is-photo3d')`));
    const galleryEnter = await evaluate(`({
      label: document.getElementById('photo3dLauncherBtn').textContent.trim(),
      exportLabel: document.getElementById('exportBtnLabel').textContent.trim(),
      tab: document.getElementById('tab-gallery').classList.contains('is-active')
    })`);
    check('多叶画布可开启 3D 并切换到 Live 导出', galleryEnter.label === '退出 3D' && galleryEnter.exportLabel === '导出 Live 图' && galleryEnter.tab, JSON.stringify(galleryEnter));
    await sleep(1000);
    await screenshot('merged-3d-gallery.png');
    const gallery3dDifference = await compareWithSnapshot('__gallery2d');
    check('多叶预览进入 3D 后整张多叶画面出现立体变化', gallery3dDifference.changed > 1200 && gallery3dDifference.meanAbs > .3, JSON.stringify(gallery3dDifference));

    before = await listDownloads();
    await evaluate(`document.getElementById('exportBtn').click()`);
    await waitFor('多叶 Live 图导出开始', () => evaluate(`document.getElementById('exportBtn').classList.contains('is-busy')`), { timeoutMs: 10000 });
    const galleryLock = await evaluate(`({
      exporterDisabled: document.getElementById('exportBtn').disabled,
      launcherDisabled: document.getElementById('photo3dLauncherBtn').disabled,
      expandDisabled: document.getElementById('previewExpandBtn').disabled,
      consoleInert: document.getElementById('consoleBody').hasAttribute('inert'),
      tabBarInert: document.querySelector('.tab-bar').hasAttribute('inert'),
      label: document.getElementById('exportBtnLabel').textContent
    })`);
    check('多叶 Live 导出期间同样锁定全部编辑入口', galleryLock.exporterDisabled && galleryLock.launcherDisabled && galleryLock.expandDisabled && galleryLock.consoleInert && galleryLock.tabBarInert, JSON.stringify(galleryLock));
    const galleryLive = await waitForDownload('.jpg', before);
    await waitFor('多叶 Live 导出结束', () => evaluate(`!document.getElementById('exportBtn').classList.contains('is-busy')`), { timeoutMs: 10000 });
    await validateLive(galleryLive, '多叶 3D Live 图', 'photo3d-merged-gallery-live.jpg');

    await evaluate(`document.getElementById('photo3dLauncherBtn').click()`);
    await waitFor('多叶 3D 退出', () => evaluate(`!document.getElementById('posterFrame').classList.contains('is-photo3d')`));
    await settle();
    await sleep(250);
    const galleryExitDifference = await compareWithSnapshot('__gallery2d');
    check('退出多叶 3D 后恢复原 2D 多叶排列', galleryExitDifference.meanAbs < 2 && galleryExitDifference.max <= 24, JSON.stringify(galleryExitDifference));

    // 3D 开启时切换画布：自动退出并恢复普通导出语义
    await evaluate(`document.getElementById('photo3dLauncherBtn').click()`);
    await waitFor('多叶 3D 再次开启', () => evaluate(`document.getElementById('posterFrame').classList.contains('is-photo3d')`));
    await evaluate(`document.getElementById('tab-material').click()`);
    await waitFor('切到亲本画布后自动退出 3D', () => evaluate(`!document.getElementById('posterFrame').classList.contains('is-photo3d')`));
    const afterCanvasSwitch = await evaluate(`({
      launcher: document.getElementById('photo3dLauncherBtn').textContent.trim(),
      exportLabel: document.getElementById('exportBtnLabel').textContent.trim(),
      tab: document.getElementById('tab-material').classList.contains('is-active')
    })`);
    check('亲本与多叶画布切换会自动退出 3D 并恢复「导出高清海报」标签', afterCanvasSwitch.launcher === '开启 3D' && afterCanvasSwitch.exportLabel === '导出高清海报' && afterCanvasSwitch.tab, JSON.stringify(afterCanvasSwitch));

    // 删除多叶画布最后一批照片时自动退出
    await evaluate(`document.getElementById('tab-gallery').click()`);
    await waitFor('回到多叶画布', () => evaluate(`document.getElementById('tab-gallery').classList.contains('is-active')`));
    await evaluate(`document.getElementById('photo3dLauncherBtn').click()`);
    await waitFor('多叶 3D 开启并准备清空', () => evaluate(`document.getElementById('posterFrame').classList.contains('is-photo3d')`));
    await evaluate(`document.getElementById('galleryClear').click()`);
    await waitFor('清空多叶画布后自动退出 3D', () => evaluate(`!document.getElementById('posterFrame').classList.contains('is-photo3d')`), { timeoutMs: 5000 });
    const afterClear = await evaluate(`({
      launcher: document.getElementById('photo3dLauncherBtn').textContent.trim(),
      exportLabel: document.getElementById('exportBtnLabel').textContent.trim(),
      toast: document.getElementById('toast').textContent
    })`);
    check('清空当前画布照片后自动退出 3D 并提示', afterClear.launcher === '开启 3D' && afterClear.exportLabel === '导出高清海报' && afterClear.toast.includes('退出 3D'), JSON.stringify(afterClear));

    // 小屏布局
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await evaluate(`document.getElementById('tab-material').click()`);
    await sleep(300);
    const mobile = await evaluate(`(() => {
      const launcher = document.getElementById('photo3dLauncherBtn');
      const expand = document.getElementById('previewExpandBtn');
      const tools = document.getElementById('previewTools');
      const stage = document.getElementById('previewStage').getBoundingClientRect();
      const toolsRect = tools.getBoundingClientRect();
      const lr = launcher.getBoundingClientRect();
      const er = expand.getBoundingClientRect();
      const exportButton = document.getElementById('exportBtn');
      const exportLabel = document.getElementById('exportBtnLabel');
      const exportSvg = exportButton.querySelector('svg');
      const exportRect = exportButton.getBoundingClientRect();
      const exportLabelRect = exportLabel.getBoundingClientRect();
      const exportSvgRect = exportSvg.getBoundingClientRect();
      return {
        noOverflow: document.documentElement.scrollWidth <= window.innerWidth,
        visible: lr.width > 0 && lr.height > 0 && er.width > 0 && er.height > 0,
        toolsInsideStage: toolsRect.left >= stage.left && toolsRect.right <= stage.right && toolsRect.top >= stage.top && toolsRect.bottom <= stage.bottom,
        sameRow: Math.abs(lr.top - er.top) < 1 && Math.abs(lr.bottom - er.bottom) < 1,
        leftToRight: lr.right <= er.left + 1,
        label: launcher.textContent.trim(),
        exportLabel: exportLabel.textContent.trim(),
        exportLabelWidth: +exportLabelRect.width.toFixed(2),
        exportIconOffset: +(exportSvgRect.left - exportRect.left).toFixed(2),
        exportContentWidth: +((exportSvgRect.width + (exportLabelRect.left - exportSvgRect.right) + exportLabelRect.width)).toFixed(2),
        exportButtonWidth: +exportRect.width.toFixed(2),
        exportButtonHeight: +exportRect.height.toFixed(2)
      };
    })()`);
    check('390 × 844 下统一胶囊两按钮可见、同排、位于预览区内且不横向溢出', mobile.noOverflow && mobile.visible && mobile.toolsInsideStage && mobile.sameRow && mobile.leftToRight && mobile.label === '开启 3D', JSON.stringify(mobile));
    const mobileExportInitial = await evaluate(`(() => {
      const scroller = document.getElementById('consoleScroll');
      const body = document.getElementById('consoleBody');
      const bar = document.querySelector('.export-bar');
      const scrollerRect = scroller.getBoundingClientRect();
      const bodyRect = body.getBoundingClientRect();
      const barRect = bar.getBoundingClientRect();
      return {
        inSameScroller: scroller.contains(body) && scroller.contains(bar),
        barAfterBody: barRect.top >= bodyRect.bottom - .5,
        barPosition: getComputedStyle(bar).position,
        overflowY: getComputedStyle(scroller).overflowY,
        bodyOverflowY: getComputedStyle(body).overflowY,
        barTop: Math.round(barRect.top),
        scrollerBottom: Math.round(scrollerRect.bottom),
        scrollHeight: Math.round(scroller.scrollHeight),
        clientHeight: Math.round(scroller.clientHeight)
      };
    })()`);
    check('390 × 844 下导出栏位于编辑内容末尾且不再固定，内容超屏时初始不可见',
      mobileExportInitial.inSameScroller && mobileExportInitial.barAfterBody && mobileExportInitial.barPosition === 'static'
        && mobileExportInitial.overflowY === 'auto' && mobileExportInitial.bodyOverflowY === 'visible'
        && (mobileExportInitial.scrollHeight <= mobileExportInitial.clientHeight
          || mobileExportInitial.barTop >= mobileExportInitial.scrollerBottom - 1),
      JSON.stringify(mobileExportInitial));
    await evaluate(`document.getElementById('photo3dLauncherBtn').click()`);
    await waitFor('390 × 844 下开启 3D 以检查导出文字盒宽度', () => evaluate(`document.getElementById('posterFrame').classList.contains('is-photo3d')`), { timeoutMs: 5000 });
    const mobileLiveExport = await evaluate(`(() => {
      const exportButton = document.getElementById('exportBtn');
      const exportLabel = document.getElementById('exportBtnLabel');
      const exportSvg = exportButton.querySelector('svg');
      const exportRect = exportButton.getBoundingClientRect();
      const exportLabelRect = exportLabel.getBoundingClientRect();
      const exportSvgRect = exportSvg.getBoundingClientRect();
      return {
        exportLabel: exportLabel.textContent.trim(),
        exportLabelWidth: +exportLabelRect.width.toFixed(2),
        exportIconOffset: +(exportSvgRect.left - exportRect.left).toFixed(2),
        exportContentWidth: +((exportSvgRect.width + (exportLabelRect.left - exportSvgRect.right) + exportLabelRect.width)).toFixed(2),
        exportButtonWidth: +exportRect.width.toFixed(2),
        exportButtonHeight: +exportRect.height.toFixed(2)
      };
    })()`);
    check('PNG / Live 两种常驻文案的文字盒、图标位置与整体横宽一致（390 × 844）', mobile.exportLabel === '导出高清海报' && mobileLiveExport.exportLabel === '导出 Live 图' && Math.abs(mobile.exportLabelWidth - mobileLiveExport.exportLabelWidth) < .5 && Math.abs(mobile.exportIconOffset - mobileLiveExport.exportIconOffset) < .5 && Math.abs(mobile.exportContentWidth - mobileLiveExport.exportContentWidth) < .5 && Math.abs(mobile.exportButtonWidth - mobileLiveExport.exportButtonWidth) < .5 && Math.abs(mobile.exportButtonHeight - mobileLiveExport.exportButtonHeight) < .5, JSON.stringify({ png: { label: mobile.exportLabel, labelWidth: mobile.exportLabelWidth, iconOffset: mobile.exportIconOffset, contentWidth: mobile.exportContentWidth }, live: { label: mobileLiveExport.exportLabel, labelWidth: mobileLiveExport.exportLabelWidth, iconOffset: mobileLiveExport.exportIconOffset, contentWidth: mobileLiveExport.exportContentWidth } }));
    await evaluate(`(() => {
      const scroller = document.getElementById('consoleScroll');
      scroller.scrollTop = scroller.scrollHeight;
    })()`);
    await sleep(150);
    const mobileLiveAtEnd = await evaluate(`(() => {
      const scroller = document.getElementById('consoleScroll');
      const button = document.getElementById('exportBtn');
      const scrollerRect = scroller.getBoundingClientRect();
      const buttonRect = button.getBoundingClientRect();
      const hit = document.elementFromPoint(buttonRect.left + buttonRect.width / 2, buttonRect.top + buttonRect.height / 2);
      return {
        label: document.getElementById('exportBtnLabel').textContent.trim(),
        hidden: document.querySelector('.export-bar').hidden,
        active: document.getElementById('posterFrame').classList.contains('is-photo3d'),
        buttonTop: Math.round(buttonRect.top),
        buttonBottom: Math.round(buttonRect.bottom),
        scrollerTop: Math.round(scrollerRect.top),
        scrollerBottom: Math.round(scrollerRect.bottom),
        buttonWidth: Math.round(buttonRect.width),
        hitButton: Boolean(hit && (hit === button || button.contains(hit)))
      };
    })()`);
    check('390 × 844 下滚到编辑内容末尾后 Live 导出按钮完整可见且可点击',
      mobileLiveAtEnd.active && !mobileLiveAtEnd.hidden && mobileLiveAtEnd.label === '导出 Live 图'
        && mobileLiveAtEnd.buttonTop >= mobileLiveAtEnd.scrollerTop - .5
        && mobileLiveAtEnd.buttonBottom <= mobileLiveAtEnd.scrollerBottom + .5
        && mobileLiveAtEnd.buttonWidth > 100 && mobileLiveAtEnd.hitButton, JSON.stringify(mobileLiveAtEnd));
    await evaluate(`document.getElementById('photo3dLauncherBtn').click()`);
    await waitFor('390 × 844 下退出 3D', () => evaluate(`!document.getElementById('posterFrame').classList.contains('is-photo3d')`), { timeoutMs: 5000 });
    await sleep(200);
    await send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 1, mobile: true });
    await sleep(350);
    await evaluate(`document.getElementById('consoleScroll').scrollTop = 0`);
    const landscape = await evaluate(`(() => {
      const launcher = document.getElementById('photo3dLauncherBtn');
      const expand = document.getElementById('previewExpandBtn');
      const tools = document.getElementById('previewTools');
      const stage = document.getElementById('previewStage').getBoundingClientRect();
      const toolsRect = tools.getBoundingClientRect();
      const lr = launcher.getBoundingClientRect();
      const er = expand.getBoundingClientRect();
      return {
        noOverflow: document.documentElement.scrollWidth <= window.innerWidth,
        visible: lr.width > 0 && lr.height > 0 && er.width > 0 && er.height > 0,
        toolsInsideStage: toolsRect.left >= stage.left && toolsRect.right <= stage.right && toolsRect.top >= stage.top && toolsRect.bottom <= stage.bottom,
        sameRow: Math.abs(lr.top - er.top) < 1 && Math.abs(lr.bottom - er.bottom) < 1
      };
    })()`);
    check('844 × 390 矮横屏下统一胶囊两按钮同排可见且无横向溢出', landscape.noOverflow && landscape.visible && landscape.toolsInsideStage && landscape.sameRow, JSON.stringify(landscape));
    const landscapeExportInitial = await evaluate(`(() => {
      const scroller = document.getElementById('consoleScroll');
      const body = document.getElementById('consoleBody');
      const bar = document.querySelector('.export-bar');
      const scrollerRect = scroller.getBoundingClientRect();
      const bodyRect = body.getBoundingClientRect();
      const barRect = bar.getBoundingClientRect();
      return {
        inSameScroller: scroller.contains(body) && scroller.contains(bar),
        barAfterBody: barRect.top >= bodyRect.bottom - .5,
        barPosition: getComputedStyle(bar).position,
        overflowY: getComputedStyle(scroller).overflowY,
        bodyOverflowY: getComputedStyle(body).overflowY,
        barTop: Math.round(barRect.top),
        scrollerBottom: Math.round(scrollerRect.bottom),
        scrollHeight: Math.round(scroller.scrollHeight),
        clientHeight: Math.round(scroller.clientHeight)
      };
    })()`);
    check('844 × 390 矮横屏下导出栏同样位于编辑内容末尾且不再固定',
      landscapeExportInitial.inSameScroller && landscapeExportInitial.barAfterBody && landscapeExportInitial.barPosition === 'static'
        && landscapeExportInitial.overflowY === 'auto' && landscapeExportInitial.bodyOverflowY === 'visible',
      JSON.stringify(landscapeExportInitial));
    await evaluate(`(() => {
      const scroller = document.getElementById('consoleScroll');
      scroller.scrollTop = scroller.scrollHeight;
    })()`);
    await sleep(150);
    const landscapeAtEnd = await evaluate(`(() => {
      const scroller = document.getElementById('consoleScroll');
      const button = document.getElementById('exportBtn');
      const scrollerRect = scroller.getBoundingClientRect();
      const buttonRect = button.getBoundingClientRect();
      return {
        buttonTop: Math.round(buttonRect.top),
        buttonBottom: Math.round(buttonRect.bottom),
        scrollerTop: Math.round(scrollerRect.top),
        scrollerBottom: Math.round(scrollerRect.bottom),
        buttonWidth: Math.round(buttonRect.width),
        viewportHeight: window.innerHeight
      };
    })()`);
    check('844 × 390 矮横屏下滚到编辑内容末尾后导出按钮完整可见',
      landscapeAtEnd.buttonTop >= landscapeAtEnd.scrollerTop - .5
        && landscapeAtEnd.buttonBottom <= landscapeAtEnd.scrollerBottom + .5
        && landscapeAtEnd.buttonBottom <= landscapeAtEnd.viewportHeight
        && landscapeAtEnd.buttonWidth > 100, JSON.stringify(landscapeAtEnd));

    const finalErrors = await evaluate(`window.__testErrors || []`);
    check('页面无脚本错误、控制台错误或外部网络请求', pageErrors.length === 0 && consoleErrors.length === 0 && logErrors.length === 0 && externalRequests.length === 0 && finalErrors.length === 0,
      JSON.stringify({ pageErrors, consoleErrors, logErrors, externalRequests, finalErrors }));
    check('导出后未出现 Android 分享或旧控件', await evaluate(`Boolean(!document.getElementById('photo3dShareBtn') && !document.getElementById('tab-photo3d') && !document.getElementById('photo3dStrength'))`));
  } finally {
    try { if (client) client.close(); } catch (error) { /* ignore */ }
    try { chrome.kill(); } catch (error) { /* ignore */ }
    await sleep(300);
    try { await fs.rm(sandbox, { recursive: true, force: true }); } catch (error) { /* ignore */ }
  }
}

main().catch((error) => {
  console.error(error.stack || error);
  results.push({ name: '测试执行未中断', ok: false, detail: error.message });
  process.exitCode = 1;
}).finally(() => {
  const passed = results.filter((result) => result.ok).length;
  const failed = results.filter((result) => !result.ok);
  console.log(`\nSUMMARY: ${passed}/${results.length} passed`);
  if (failed.length) {
    console.log('FAILED:');
    for (const result of failed) console.log(`- ${result.name}${result.detail ? ` — ${result.detail}` : ''}`);
    process.exitCode = 1;
  }
});
