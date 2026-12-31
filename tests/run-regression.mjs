#!/usr/bin/env node
// 《植物亲本画报》回归测试基线（P0）
// 零第三方依赖：Node.js 22+ 全局 WebSocket + 本机 Chrome/Edge CDP。
// 运行：node tests/run-regression.mjs
// 可选：CHROME_PATH 指定浏览器路径；KEEP_TEST_ARTIFACTS=1 保留临时目录便于排查。

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CDPConnection } from './cdp.mjs';
import { createFixtures } from './fixtures.mjs';

const TESTS_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(TESTS_DIR, '..');
const POSTER_FILE = path.join(PROJECT_ROOT, '亲本画报.html');
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const BG_NAMES = ['柔光棚拍', '暗黑丝绒', '实验蓝晒', '赛博朋克'];
const TAB_NAMES = ['亲本画布', '文案', '背景', '多叶画布', '母本拓印'];
const TEXT_GROUP_NAMES = ['母本标注', '父本标注', '厂牌名', '新品命名'];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function fail(message, detail = '') {
  const suffix = detail === '' ? '' : `（${detail}）`;
  console.log(`  ✗ ${message}${suffix}`);
  outcomes.push({ ok: false, name: message, detail });
}

function pass(message) {
  console.log(`  ✓ ${message}`);
  outcomes.push({ ok: true, name: message });
}

function check(message, condition, detail = '') {
  if (condition) pass(message);
  else fail(message, detail);
  return Boolean(condition);
}

function deepEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

const outcomes = [];

async function test(title, fn) {
  console.log(`\n[${title}]`);
  try {
    await fn();
  } catch (error) {
    fail(`${title}：执行中断`, error && error.message ? error.message : String(error));
  }
}

function findChrome() {
  const candidates = [];
  if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH);
  if (process.platform === 'win32') {
    const roots = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean);
    for (const root of roots) {
      candidates.push(path.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'));
      candidates.push(path.join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    }
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
    );
  } else {
    candidates.push(
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/usr/bin/microsoft-edge'
    );
  }
  const found = candidates.find((candidate) => candidate && existsSync(candidate));
  if (!found) {
    throw new Error('找不到 Chrome / Edge。请设置环境变量 CHROME_PATH 指向浏览器可执行文件。');
  }
  return found;
}

async function waitForFile(description, probe, { timeoutMs = 15000, intervalMs = 100 } = {}) {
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
  throw new Error(`等待超时：${description}${lastError ? `（最后错误：${lastError.message}）` : ''}`);
}

function fileExpression(fixture) {
  const base64 = JSON.stringify(fixture.base64);
  const name = JSON.stringify(fixture.name);
  const type = JSON.stringify(fixture.type);
  return `new File([Uint8Array.from(atob(${base64}), (char) => char.charCodeAt(0))], ${name}, { type: ${type} })`;
}

async function inspectPng(filePath) {
  const buffer = await fs.readFile(filePath);
  const signatureOk = buffer.subarray(0, 8).equals(PNG_SIGNATURE);
  const ihdrType = buffer.subarray(12, 16).toString('ascii');
  if (!signatureOk || ihdrType !== 'IHDR') {
    throw new Error(`不是有效的 PNG 文件：${path.basename(filePath)}`);
  }
  return {
    buffer,
    signatureOk,
    ihdrType,
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
    bitDepth: buffer[24],
    colorType: buffer[25],
    bytes: buffer.length
  };
}

const INIT_SCRIPT = [
  '(() => {',
  "  try { Object.defineProperty(window, 'showDirectoryPicker', { configurable: true, writable: true, value: undefined }); } catch (error) {}",
  '  window.__testErrors = [];',
  "  window.addEventListener('error', (event) => {",
  "    window.__testErrors.push('error: ' + (event.message || String(event.error)));",
  '  });',
  "  window.addEventListener('unhandledrejection', (event) => {",
  "    const reason = event.reason && event.reason.stack ? event.reason.stack : String(event.reason);",
  "    window.__testErrors.push('unhandledrejection: ' + reason);",
  '  });',
  '})();'
].join('\n');

async function main() {
  if (!existsSync(POSTER_FILE)) {
    throw new Error(`找不到主文件：${POSTER_FILE}`);
  }
  const chromePath = findChrome();
  console.log(`浏览器：${chromePath}`);
  console.log(`主文件：${POSTER_FILE}`);

  const sandboxDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hzb-regression-'));
  const profileDir = path.join(sandboxDir, 'profile');
  const downloadDir = path.join(sandboxDir, 'downloads');
  await fs.mkdir(profileDir, { recursive: true });
  await fs.mkdir(downloadDir, { recursive: true });

  const chromeArgs = [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-extensions',
    '--disable-sync',
    '--mute-audio',
    '--window-size=1280,900',
    '--allow-file-access-from-files',
    `--user-data-dir=${profileDir}`,
    '--remote-debugging-port=0',
    'about:blank'
  ];

  let stderrTail = '';
  const chrome = spawn(chromePath, chromeArgs, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  chrome.stderr.setEncoding('utf8');
  chrome.stderr.on('data', (chunk) => {
    stderrTail = (stderrTail + chunk).slice(-6000);
  });

  let client = null;
  let exitCode = 0;

  try {
    const portInfo = await waitForFile('Chrome DevToolsActivePort', async () => {
      if (chrome.exitCode !== null) {
        throw new Error(`Chrome 提前退出（code=${chrome.exitCode}）\n${stderrTail}`);
      }
      const portFile = path.join(profileDir, 'DevToolsActivePort');
      if (!existsSync(portFile)) return null;
      const lines = (await fs.readFile(portFile, 'utf8')).trim().split(/\r?\n/);
      if (lines.length < 2 || !Number(lines[0])) return null;
      return { port: Number(lines[0]), browserPath: lines[1] };
    }, { timeoutMs: 25000 });

    client = await CDPConnection.connect(`ws://127.0.0.1:${portInfo.port}${portInfo.browserPath}`);
    await client.send('Browser.setDownloadBehavior', {
      behavior: 'allow',
      downloadPath: downloadDir,
      eventsEnabled: true
    });

    const { targetId } = await client.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await client.send('Target.attachToTarget', { targetId, flatten: true });
    const send = (method, params = {}) => client.send(method, params, sessionId);

    const consoleErrors = [];
    const pageErrors = [];
    const logErrors = [];
    const requestedUrls = [];

    client.on('Runtime.exceptionThrown', (message) => {
      if (message.sessionId !== sessionId) return;
      const details = message.params.exceptionDetails;
      pageErrors.push(`exception: ${details.exception?.description || details.text}`);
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
      requestedUrls.push(message.params.request.url);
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
        throw new Error(`页面脚本执行失败：${details.exception?.description || details.text}`);
      }
      return response.result ? response.result.value : undefined;
    }

    async function waitFor(description, probe, options = {}) {
      return waitForFile(description, probe, options);
    }

    async function settle() {
      await evaluate('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
    }

    async function click(selector) {
      const clicked = await evaluate(`(() => {
        const element = document.querySelector(${JSON.stringify(selector)});
        if (!element) return false;
        element.click();
        return true;
      })()`);
      if (!clicked) throw new Error(`找不到可点击元素：${selector}`);
    }

    async function canvasHash() {
      return evaluate(`(() => {
        const canvas = document.getElementById('posterCanvas');
        const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        let hash = 2166136261;
        for (let index = 0; index < data.length; index += 131) {
          hash ^= data[index];
          hash = Math.imul(hash, 16777619);
        }
        return (hash >>> 0).toString(16);
      })()`);
    }

    async function uploadMaterial(key, fixture) {
      const dispatched = await evaluate(`(() => {
        const input = document.getElementById('fileInput');
        if (!input) return false;
        input.dataset.layer = ${JSON.stringify(key)};
        const transfer = new DataTransfer();
        transfer.items.add(${fileExpression(fixture)});
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      if (!dispatched) throw new Error('找不到素材文件输入框');
      await waitFor(`素材 ${key} 处理完成`, () => evaluate(`(() => {
        const root = document.querySelector('.upload-card[data-layer="${key}"]');
        if (!root) return false;
        const edit = root.querySelector('[data-card-action="edit"]');
        return root.classList.contains('has-image') && !root.classList.contains('is-busy') && edit && !edit.disabled;
      })()`), { timeoutMs: 20000 });
      await settle();
    }

    async function uploadGalleryFixtures(list, expectedCount = list.length) {
      const fileList = list.map((fixture) => fileExpression(fixture)).join(', ');
      const dispatched = await evaluate(`(() => {
        const input = document.getElementById('galleryFileInput');
        const transfer = new DataTransfer();
        [${fileList}].forEach((file) => transfer.items.add(file));
        const selectedCount = transfer.files.length;
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return selectedCount;
      })()`);
      await waitFor(`展厅 ${expectedCount} 张照片读取完成`, () => evaluate(`(() => {
        return document.getElementById('galleryCount').textContent === ${JSON.stringify(`${expectedCount} 张`)}
          && !document.getElementById('galleryDrop').disabled
          && document.getElementById('galleryShuffle').disabled === false;
      })()`), { timeoutMs: 25000 });
      await settle();
      return dispatched;
    }

    // 多叶画布已不显示缩略图，测试改为直接在预览画布上点选叶片。
    // 先用合成指针事件扫描预览，收集不同层级按钮状态下可点中的叶片坐标。
    async function scanGalleryLeafStates() {
      return evaluate(`(() => {
        const overlay = document.getElementById('overlayCanvas');
        const rect = overlay.getBoundingClientRect();
        const controls = document.getElementById('galleryLayerControls');
        const up = document.getElementById('galleryLayerUpBtn');
        const down = document.getElementById('galleryLayerDownBtn');
        const remove = document.getElementById('galleryLayerDeleteBtn');
        const seen = new Map();
        const fire = (type, target, x, y) => target.dispatchEvent(new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX: x,
          clientY: y,
          pointerId: 1,
          pointerType: 'mouse',
          button: 0,
          buttons: type === 'pointerdown' ? 1 : 0
        }));
        const columns = 25;
        const rows = 23;
        for (let row = 0; row < rows; row += 1) {
          const fy = 0.07 + (0.86 * row) / (rows - 1);
          for (let column = 0; column < columns; column += 1) {
            const fx = 0.06 + (0.88 * column) / (columns - 1);
            const x = rect.left + fx * rect.width;
            const y = rect.top + fy * rect.height;
            fire('pointerdown', overlay, x, y);
            fire('pointerup', window, x, y);
            if (controls.hidden) continue;
            const signature = [up.disabled, down.disabled, remove.disabled].map(Number).join('');
            if (!seen.has(signature)) {
              seen.set(signature, {
                x,
                y,
                upDisabled: up.disabled,
                downDisabled: down.disabled,
                deleteDisabled: remove.disabled
              });
            }
          }
        }
        return [...seen.values()];
      })()`);
    }

    async function clickPreviewPoint(point) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
      await send('Input.dispatchMouseEvent', {
        type: 'mousePressed',
        x: point.x,
        y: point.y,
        button: 'left',
        buttons: 1,
        clickCount: 1
      });
      await send('Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        x: point.x,
        y: point.y,
        button: 'left',
        buttons: 0,
        clickCount: 1
      });
      await settle();
    }

    async function readGalleryControlState() {
      return evaluate(`(() => {
        const controls = document.getElementById('galleryLayerControls');
        const up = document.getElementById('galleryLayerUpBtn');
        const down = document.getElementById('galleryLayerDownBtn');
        const remove = document.getElementById('galleryLayerDeleteBtn');
        return {
          hidden: controls.hidden,
          groupLabel: controls.getAttribute('aria-label'),
          upDisabled: up.disabled,
          downDisabled: down.disabled,
          deleteDisabled: remove.disabled,
          upLabel: up.textContent.trim(),
          downLabel: down.textContent.trim(),
          deleteLabel: remove.textContent.trim()
        };
      })()`);
    }

    async function measureGalleryControlLayout() {
      return evaluate(`(() => {
        const read = (id) => {
          const element = document.getElementById(id);
          const rect = element.getBoundingClientRect();
          return {
            left: rect.left,
            right: rect.right,
            top: rect.top,
            bottom: rect.bottom,
            width: rect.width,
            height: rect.height,
            cx: (rect.left + rect.right) / 2,
            cy: (rect.top + rect.bottom) / 2,
            styleLeft: element.style.left,
            styleTop: element.style.top,
            transform: getComputedStyle(element).transform
          };
        };
        const frame = document.getElementById('posterFrame').getBoundingClientRect();
        return {
          up: read('galleryLayerUpBtn'),
          down: read('galleryLayerDownBtn'),
          remove: read('galleryLayerDeleteBtn'),
          frame: { left: frame.left, top: frame.top, right: frame.right, bottom: frame.bottom, width: frame.width, height: frame.height },
          viewport: { width: window.innerWidth, height: window.innerHeight },
          scrollWidth: document.documentElement.scrollWidth,
          bodyScrollWidth: document.body.scrollWidth
        };
      })()`);
    }

    async function measureArrangeButtonStyles() {
      return evaluate(`(() => {
        const read = (id) => {
          const element = document.getElementById(id);
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return {
            className: element.className,
            disabled: element.disabled,
            left: rect.left,
            right: rect.right,
            top: rect.top,
            width: rect.width,
            height: rect.height,
            background: style.backgroundColor,
            color: style.color,
            borderColor: style.borderColor,
            borderRadius: style.borderRadius,
            fontSize: style.fontSize,
            fontWeight: style.fontWeight,
            letterSpacing: style.letterSpacing,
            padding: style.padding
          };
        };
        return {
          shuffle: read('galleryShuffle'),
          clear: read('galleryClear'),
          viewportWidth: window.innerWidth
        };
      })()`);
    }

    async function setText(key, value) {
      const applied = await evaluate(`(() => {
        const input = document.querySelector('[data-text="${key}"]');
        if (!input) return false;
        input.value = ${JSON.stringify(value)};
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return input.value === ${JSON.stringify(value)};
      })()`);
      if (!applied) throw new Error(`无法设置文案输入框：${key}`);
    }

    async function pressBackgroundKey(key) {
      await evaluate(`document.getElementById('bgSlider').dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true }))`);
      await sleep(60);
    }

    async function readBackground() {
      return evaluate(`(() => {
        const slider = document.getElementById('bgSlider');
        return {
          value: Number(slider.getAttribute('aria-valuenow')),
          text: slider.getAttribute('aria-valuetext'),
          pill: document.getElementById('bgSliderName').textContent
        };
      })()`);
    }

    async function listDownloads() {
      try {
        const names = await fs.readdir(downloadDir);
        return names.filter((name) => !name.endsWith('.crdownload') && !name.endsWith('.tmp'));
      } catch {
        return [];
      }
    }

    async function waitForNewDownload(previousNames, timeoutMs = 45000) {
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

    async function exportAndVerify(label, previousFiles) {
      const before = await listDownloads();
      await waitFor('上一条页面提示消失', () => evaluate(`!document.getElementById('toast').classList.contains('is-visible')`), { timeoutMs: 6000 });
      const toastPromise = waitFor('导出下载提示出现', async () => {
        const text = await evaluate("document.getElementById('toast').textContent");
        return text.includes('开始下载') ? text : null;
      }, { timeoutMs: 45000 });
      await click('#exportBtn');
      const toast = await toastPromise;
      const download = await waitForNewDownload(before);
      check(`${label}：文件名符合 hzhb+14 位时间戳.png`, /^hzhb\d{14}\.png$/.test(download.name), download.name);
      const info = await inspectPng(download.path);
      check(`${label}：PNG 签名与 IHDR 有效`, info.signatureOk && info.ihdrType === 'IHDR');
      check(`${label}：导出尺寸为 1440 × 2560`, info.width === 1440 && info.height === 2560, `${info.width} × ${info.height}`);
      check(`${label}：文件大小合理（> 100 KB）`, info.bytes > 100 * 1024, `${info.bytes} 字节`);
      await waitFor('导出按钮恢复', () => evaluate(`(() => {
        const button = document.getElementById('exportBtn');
        return button.disabled === false && document.getElementById('exportBtnLabel').textContent === '导出高清海报';
      })()`), { timeoutMs: 8000 });
      check(`${label}：页面提示已开始下载`, toast.includes('开始下载'), toast);
      check(`${label}：导出按钮恢复可用`, true);
      if (!previousFiles) await sleep(1200);
      return { ...info, name: download.name };
    }

    const fixtures = createFixtures();

    await send('Page.enable');
    await send('Runtime.enable');
    await send('Log.enable');
    await send('Network.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Page.addScriptToEvaluateOnNewDocument', { source: INIT_SCRIPT });

    const loaded = client.waitForEvent('Page.loadEventFired', {
      predicate: (message) => message.sessionId === sessionId,
      timeoutMs: 25000
    });
    await send('Page.navigate', { url: pathToFileURL(POSTER_FILE).href });
    await loaded;
    await waitFor('页面初始化完成（内嵌 LOGO 已加载）', () => evaluate(`(() => {
      const removeLogo = document.getElementById('removeLogoBtn');
      const exportButton = document.getElementById('exportBtn');
      const exportLabel = document.getElementById('exportBtnLabel');
      return document.readyState === 'complete'
        && Boolean(removeLogo) && removeLogo.title === '清空当前品牌LOGO'
        && Boolean(exportButton) && Boolean(exportLabel)
        && exportLabel.textContent === '导出高清海报';
    })()`), { timeoutMs: 25000 });
    await settle();

    // ---------------------------------------------------------------
    await test('1. 页面加载与五标签页', async () => {
      const title = await evaluate('document.title');
      check('标题为「植物亲本画报」', title === '植物亲本画报', title);
      const tabs = await evaluate("[...document.querySelectorAll('.tab')].map((tab) => tab.textContent.trim())");
      check('五个主标签页顺序正确', deepEqual(tabs, TAB_NAMES), JSON.stringify(tabs));
      const initial = await evaluate(`(() => ({
        active: document.querySelector('.tab.is-active')?.id,
        materialHidden: document.getElementById('panel-material').hidden,
        othersHidden: ['panel-text', 'panel-bg', 'panel-gallery', 'panel-imprint'].every((id) => document.getElementById(id).hidden)
      }))()`);
      check('默认停留在「亲本画布」面板', initial.active === 'tab-material' && initial.materialHidden === false && initial.othersHidden, JSON.stringify(initial));
      const logoState = await evaluate(`(() => ({
        removeTitle: document.getElementById('removeLogoBtn').title,
        addTitle: document.getElementById('logoBtn').title
      }))()`);
      check('内嵌默认 LOGO 已加载且可清空', logoState.removeTitle === '清空当前品牌LOGO' && logoState.addTitle === '添加或替换品牌LOGO', JSON.stringify(logoState));
      const exportBar = await evaluate(`(() => ({
        foot: document.getElementById('exportFoot'),
        footNodes: document.querySelectorAll('.export-foot').length,
        button: Boolean(document.getElementById('exportBtn')),
        label: document.getElementById('exportBtnLabel')?.textContent,
        barText: document.querySelector('.export-bar')?.textContent.replace(/\\s+/g, ' ').trim()
      }))()`);
      check('导出按钮下方不再显示文字说明，导出按钮仍存在且文字不变',
        exportBar.foot === null && exportBar.footNodes === 0 && exportBar.button
          && exportBar.label === '导出高清海报' && exportBar.barText === '导出高清海报',
        JSON.stringify(exportBar));
      const bootErrors = await evaluate('window.__testErrors.slice()');
      check('加载过程无页面错误', bootErrors.length === 0, JSON.stringify(bootErrors));
      const staleNames = await evaluate(`(() => {
        const text = document.body.textContent || '';
        return {
          oldParentGallery: text.includes('母本展厅'),
          oldGallery: text.includes('多叶展示'),
          oldMaterialTab: text.includes('素材')
        };
      })()`);
      check('页面文本中不再出现旧界面名称「母本展厅」「多叶展示」「素材」',
        staleNames.oldParentGallery === false && staleNames.oldGallery === false && staleNames.oldMaterialTab === false,
        JSON.stringify(staleNames));
    });

    // ---------------------------------------------------------------
    await test('2. 未上传照片时的导出保护', async () => {
      await click('#exportBtn');
      const toast = await waitFor('出现未上传照片提示', async () => {
        const text = await evaluate("document.getElementById('toast').textContent");
        return text.includes('请先上传母本或父本照片') ? text : null;
      }, { timeoutMs: 5000 });
      check('空海报导出被拒绝并给出明确提示', toast.includes('请先上传母本或父本照片'), toast);
      const files = await listDownloads();
      check('未生成任何 PNG 文件', files.length === 0, JSON.stringify(files));
      const state = await evaluate(`({
        buttonDisabled: document.getElementById('exportBtn').disabled,
        label: document.getElementById('exportBtnLabel').textContent,
        activeTab: document.querySelector('.tab.is-active')?.id
      })`);
      check('被拒绝后按钮可用且仍停在亲本画布', state.buttonDisabled === false && state.label === '导出高清海报' && state.activeTab === 'tab-material', JSON.stringify(state));
    });

    // ---------------------------------------------------------------
    await test('3. 四张亲本照片上传', async () => {
      const plan = [
        ['mother', fixtures.mother, '母本照片'],
        ['father', fixtures.father, '父本照片'],
        ['accent', fixtures.accent, '母本转色图'],
        ['accent2', fixtures.accent2, '父本转色图']
      ];
      const emptyClears = await evaluate(`[...document.querySelectorAll('.upload-card[data-layer] [data-card-action="clear"]')].map((button) => ({
        hidden: button.hidden,
        display: getComputedStyle(button).display,
        label: button.getAttribute('aria-label'),
        title: button.title
      }))`);
      check('空导入框不显示清空 × 按钮',
        emptyClears.length === 4 && emptyClears.every((item) => item.hidden === true && item.display === 'none'
          && item.label.startsWith('清空') && item.title === item.label),
        JSON.stringify(emptyClears));
      for (const [key, fixture, title] of plan) {
        await uploadMaterial(key, fixture);
        const state = await evaluate(`(() => {
          const root = document.querySelector('.upload-card[data-layer="${key}"]');
          const canvas = root.querySelector('.thumb-canvas');
          const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
          let visible = 0;
          for (let index = 3; index < data.length; index += 4) if (data[index] > 0) visible += 1;
          return {
            hasImage: root.classList.contains('has-image'),
            editDisabled: root.querySelector('[data-card-action="edit"]').disabled,
            selected: root.classList.contains('is-selected'),
            thumbPixels: visible,
            inspectorAbsent: !document.getElementById('inspector') && !document.getElementById('insTitle')
          };
        })()`);
        check(`上传${title}后卡片亮起、可编辑且有缩略图`, state.hasImage && !state.editDisabled && state.selected && state.thumbPixels > 200, JSON.stringify(state));
        check(`上传${title}后不再出现属性面板或标题`, state.inspectorAbsent === true, JSON.stringify(state));
      }
      const count = await evaluate("document.querySelectorAll('.upload-card.has-image').length");
      check('四张亲本照片全部就绪', count === 4, String(count));
      const clearGeometry = await evaluate(`(() => {
        const titles = { mother: '母本照片', father: '父本照片', accent: '母本转色图', accent2: '父本转色图' };
        return Object.keys(titles).map((key) => {
          const root = document.querySelector('.upload-card[data-layer="' + key + '"]');
          const thumb = root.querySelector('.thumb');
          const button = root.querySelector('[data-card-action="clear"]');
          const thumbRect = thumb.getBoundingClientRect();
          const rect = button.getBoundingClientRect();
          const style = getComputedStyle(button);
          const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
          return {
            key,
            hidden: button.hidden,
            disabled: button.disabled,
            width: rect.width,
            height: rect.height,
            color: style.color,
            ariaLabel: button.getAttribute('aria-label'),
            title: button.title,
            expectedLabel: '清空' + titles[key],
            nestedButtons: root.querySelectorAll('.card-select button').length,
            insideThumb: rect.left >= thumbRect.left && rect.top >= thumbRect.top
              && rect.right <= thumbRect.right && rect.bottom <= thumbRect.bottom,
            inTopRight: rect.left + rect.width / 2 > thumbRect.left + thumbRect.width / 2
              && rect.top + rect.height / 2 < thumbRect.top + thumbRect.height / 2,
            hitIsClear: hit === button || button.contains(hit)
          };
        });
      })()`);
      check('四框上传后缩略图右上角显示红色 ×，尺寸、位置与可访问名称正确',
        clearGeometry.length === 4 && clearGeometry.every((item) => item.hidden === false && item.disabled === false
          && item.width === 20 && item.height === 20 && item.color === 'rgb(200, 57, 63)'
          && item.insideThumb && item.inTopRight && item.hitIsClear
          && item.nestedButtons === 0 && item.ariaLabel === item.expectedLabel && item.title === item.ariaLabel),
        JSON.stringify(clearGeometry));
      await settle();
      globalThis.__posterHashAfterUploads = await canvasHash();
    });

    // ---------------------------------------------------------------
    await test('3b. 取消选择图片时清空对应导入框（四框逐一验证）', async () => {
      const plan = [
        ['mother', fixtures.mother, '母本照片'],
        ['father', fixtures.father, '父本照片'],
        ['accent', fixtures.accent, '母本转色图'],
        ['accent2', fixtures.accent2, '父本转色图']
      ];
      for (const [key, fixture, title] of plan) {
        await click(`.upload-card[data-layer="${key}"] [data-card-action="edit"]`);
        await settle();
        const selected = await evaluate(`(() => {
          const root = document.querySelector('.upload-card[data-layer="${key}"]');
          return root.classList.contains('is-selected')
            && !document.getElementById('inspector')
            && !document.getElementById('insTitle');
        })()`);
        check(`[${title}] 取消前可在卡片选中态确认已选中（无属性面板）`, selected);
        const beforeHash = await canvasHash();
        await evaluate(`(() => {
          const input = document.getElementById('fileInput');
          input.dataset.layer = ${JSON.stringify(key)};
          input.dispatchEvent(new Event('cancel', { bubbles: true }));
        })()`);
        await settle();
        const state = await evaluate(`(() => {
          const root = document.querySelector('.upload-card[data-layer="${key}"]');
          const canvas = root.querySelector('.thumb-canvas');
          const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
          let visible = 0;
          for (let index = 3; index < data.length; index += 4) if (data[index] > 0) visible += 1;
          const keys = ['mother', 'father', 'accent', 'accent2'];
          return {
            hasImage: root.classList.contains('has-image'),
            editDisabled: root.querySelector('[data-card-action="edit"]').disabled,
            ariaLabel: root.querySelector('[data-card-action="select"]').getAttribute('aria-label'),
            thumbPixels: visible,
            inspectorAbsent: !document.getElementById('inspector') && !document.getElementById('insTitle'),
            otherHasImage: keys.filter((other) => other !== ${JSON.stringify(key)}
              && document.querySelector('.upload-card[data-layer="' + other + '"]').classList.contains('has-image')).length,
            dataLayer: document.getElementById('fileInput').dataset.layer,
            toast: document.getElementById('toast').textContent
          };
        })()`);
        const afterHash = await canvasHash();
        check(`[${title}] 取消选择后只清空本框并恢复空框状态`,
          state.hasImage === false && state.editDisabled === true && state.ariaLabel.includes('点击上传照片')
            && state.thumbPixels === 0 && state.inspectorAbsent === true && state.otherHasImage === 3 && state.dataLayer === '',
          JSON.stringify(state));
        check(`[${title}] 取消选择后预览中该照片消失`, beforeHash !== afterHash, `${beforeHash} → ${afterHash}`);
        check(`[${title}] 取消选择提示正确`, state.toast.includes(`未选择图片，已清空${title}。`), state.toast);
        if (key === 'mother') {
          const repeated = await evaluate(`(() => {
            const input = document.getElementById('fileInput');
            input.dataset.layer = 'mother';
            input.dispatchEvent(new Event('cancel', { bubbles: true }));
            return {
              hasImage: document.querySelector('.upload-card[data-layer="mother"]').classList.contains('has-image'),
              toast: document.getElementById('toast').textContent
            };
          })()`);
          check('[已空框再次取消] 保持空框且不重复提示',
            repeated.hasImage === false && repeated.toast === state.toast, JSON.stringify(repeated));
        }
        await uploadMaterial(key, fixture);
        const restored = await evaluate("document.querySelectorAll('.upload-card.has-image').length");
        check(`[${title}] 重新上传后四框恢复`, restored === 4, String(restored));
      }

      // 空 change 事件兜底：浏览器取消时若只触发不带文件的 change，也应清空目标框。
      await click('.upload-card[data-layer="accent2"] [data-card-action="edit"]');
      await settle();
      await evaluate(`(() => {
        const input = document.getElementById('fileInput');
        input.dataset.layer = 'accent2';
        input.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
      await settle();
      const fallbackState = await evaluate(`(() => {
        const root = document.querySelector('.upload-card[data-layer="accent2"]');
        const keys = ['mother', 'father', 'accent'];
        return {
          hasImage: root.classList.contains('has-image'),
          editDisabled: root.querySelector('[data-card-action="edit"]').disabled,
          otherHasImage: keys.filter((other) => document.querySelector('.upload-card[data-layer="' + other + '"]').classList.contains('has-image')).length,
          toast: document.getElementById('toast').textContent
        };
      })()`);
      check('未选文件的空 change 事件同样只清空目标框',
        fallbackState.hasImage === false && fallbackState.editDisabled === true && fallbackState.otherHasImage === 3
          && fallbackState.toast.includes('未选择图片，已清空父本转色图。'),
        JSON.stringify(fallbackState));
      await uploadMaterial('accent2', fixtures.accent2);
      const finalCount = await evaluate("document.querySelectorAll('.upload-card.has-image').length");
      check('空 change 兜底清空后重新上传，四框再次全部就绪', finalCount === 4, String(finalCount));
      await settle();
    });

    // ---------------------------------------------------------------
    await test('3c. 缩略图右上角 × 同时清空导入框与预览照片（四框逐一验证）', async () => {
      const plan = [
        ['mother', fixtures.mother, '母本照片'],
        ['father', fixtures.father, '父本照片'],
        ['accent', fixtures.accent, '母本转色图'],
        ['accent2', fixtures.accent2, '父本转色图']
      ];
      for (const [key, fixture, title] of plan) {
        await click(`.upload-card[data-layer="${key}"] [data-card-action="edit"]`);
        await settle();
        const beforeHash = await canvasHash();
        const beforeSelected = await evaluate(`(() => {
          const root = document.querySelector('.upload-card[data-layer="${key}"]');
          return root.classList.contains('is-selected')
            && !document.getElementById('inspector')
            && !document.getElementById('insTitle');
        })()`);
        check(`[${title}] 清空前照片在海报预览中处于选中状态`, beforeSelected);

        await click(`.upload-card[data-layer="${key}"] [data-card-action="clear"]`);
        await settle();
        const state = await evaluate(`(() => {
          const root = document.querySelector('.upload-card[data-layer="${key}"]');
          const canvas = root.querySelector('.thumb-canvas');
          const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
          let visible = 0;
          for (let index = 3; index < data.length; index += 4) if (data[index] > 0) visible += 1;
          const keys = ['mother', 'father', 'accent', 'accent2'];
          const clear = root.querySelector('[data-card-action="clear"]');
          return {
            hasImage: root.classList.contains('has-image'),
            editDisabled: root.querySelector('[data-card-action="edit"]').disabled,
            ariaLabel: root.querySelector('[data-card-action="select"]').getAttribute('aria-label'),
            thumbPixels: visible,
            clearHidden: clear.hidden,
            clearDisplay: getComputedStyle(clear).display,
            inspectorAbsent: !document.getElementById('inspector') && !document.getElementById('insTitle'),
            selected: root.classList.contains('is-selected'),
            otherHasImage: keys.filter((other) => other !== ${JSON.stringify(key)}
              && document.querySelector('.upload-card[data-layer="' + other + '"]').classList.contains('has-image')).length,
            dataLayer: document.getElementById('fileInput').dataset.layer,
            toast: document.getElementById('toast').textContent,
            focusOnSelect: document.activeElement === root.querySelector('[data-card-action="select"]')
          };
        })()`);
        const afterHash = await canvasHash();
        check(`[${title}] 点击 × 后只清空本框并隐藏清空按钮`,
          state.hasImage === false && state.editDisabled === true && state.ariaLabel.includes('点击上传照片')
            && state.thumbPixels === 0 && state.clearHidden === true && state.clearDisplay === 'none'
            && state.inspectorAbsent === true && state.selected === false
            && state.otherHasImage === 3 && state.dataLayer === '',
          JSON.stringify(state));
        check(`[${title}] 点击 × 后预览海报中对应照片同步清除`,
          beforeHash !== afterHash, `${beforeHash} → ${afterHash}`);
        check(`[${title}] 点击 × 的清空提示与焦点正确`,
          state.toast === `已清空${title}。` && state.focusOnSelect === true,
          JSON.stringify({ toast: state.toast, focusOnSelect: state.focusOnSelect }));

        await uploadMaterial(key, fixture);
        const restored = await evaluate(`(() => {
          const root = document.querySelector('.upload-card[data-layer="${key}"]');
          const clear = root.querySelector('[data-card-action="clear"]');
          const canvas = root.querySelector('.thumb-canvas');
          const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
          let visible = 0;
          for (let index = 3; index < data.length; index += 4) if (data[index] > 0) visible += 1;
          return {
            hasImage: root.classList.contains('has-image'),
            clearHidden: clear.hidden,
            clearDisabled: clear.disabled,
            thumbPixels: visible,
            count: document.querySelectorAll('.upload-card.has-image').length
          };
        })()`);
        check(`[${title}] 清空后重新上传恢复缩略图且 × 重新出现`,
          restored.hasImage && restored.clearHidden === false && restored.clearDisabled === false
            && restored.thumbPixels > 200 && restored.count === 4,
          JSON.stringify(restored));
      }
    });

    // ---------------------------------------------------------------
    await test('4. 文案修改与实时渲染', async () => {
      await click('#tab-text');
      await settle();
      const textActions = await evaluate(`(() => {
        const reset = document.getElementById('resetLabelsBtn');
        const clear = document.getElementById('clearTextBtn');
        const card = document.querySelector('#textForm .text-card');
        const resetRect = reset.getBoundingClientRect();
        const clearRect = clear.getBoundingClientRect();
        const cardRect = card.getBoundingClientRect();
        const resetStyle = getComputedStyle(reset);
        const clearStyle = getComputedStyle(clear);
        return {
          resetText: reset.textContent.trim(),
          clearText: clear.textContent.trim(),
          resetVisible: resetRect.width > 0 && resetRect.height > 0,
          clearVisible: clearRect.width > 0 && clearRect.height > 0,
          widthDiff: Math.abs(resetRect.width - clearRect.width),
          heightDiff: Math.abs(resetRect.height - clearRect.height),
          sameRow: Math.abs(resetRect.top - clearRect.top) <= 0.5 && resetRect.right <= clearRect.left + 0.5,
          resetWidth: resetRect.width,
          resetHeight: resetRect.height,
          leftGap: Math.abs(resetRect.left - cardRect.left),
          rightGap: Math.abs(clearRect.right - cardRect.right),
          buttonGap: clearRect.left - resetRect.right,
          sameClass: reset.className === clear.className,
          sameFont: resetStyle.fontSize === clearStyle.fontSize && resetStyle.fontWeight === clearStyle.fontWeight
        };
      })()`);
      check('「恢复文字」旁新增「删除文字」，两按钮并排等宽等高且与上方外框左右对齐',
        textActions.resetText === '恢复文字' && textActions.clearText === '删除文字'
          && textActions.resetVisible && textActions.clearVisible
          && textActions.widthDiff <= 0.5 && textActions.heightDiff <= 0.5
          && textActions.sameRow && textActions.sameClass && textActions.sameFont
          && textActions.leftGap <= 0.5 && textActions.rightGap <= 0.5
          && textActions.buttonGap >= 7 && textActions.buttonGap <= 9,
        JSON.stringify(textActions));
      const textFrame = await evaluate(`(() => {
        const form = document.getElementById('textForm');
        const card = form.querySelector(':scope > .text-card');
        const tabs = card.querySelector('.text-subtabs');
        const tabButtons = [...tabs.querySelectorAll('.text-subtab')];
        const panel = card.querySelector('.field-group[data-text-group]:not([hidden])');
        const cardRect = card.getBoundingClientRect();
        const tabsRect = tabs.getBoundingClientRect();
        const panelRect = panel ? panel.getBoundingClientRect() : null;
        const cardStyle = getComputedStyle(card);
        return {
          cardCount: form.querySelectorAll('.text-card').length,
          tabCount: tabButtons.length,
          tabsInside: tabsRect.top >= cardRect.top - 0.5 && tabsRect.left >= cardRect.left - 0.5
            && tabsRect.right <= cardRect.right + 0.5 && tabsRect.bottom <= cardRect.bottom + 0.5,
          panelInside: Boolean(panelRect) && panelRect.top >= cardRect.top - 0.5
            && panelRect.bottom <= cardRect.bottom + 0.5 && panelRect.left >= cardRect.left - 0.5
            && panelRect.right <= cardRect.right + 0.5,
          tabsAbovePanel: Boolean(panelRect) && tabsRect.bottom <= panelRect.top + 0.5,
          cardBorder: parseFloat(cardStyle.borderTopWidth) > 0 && parseFloat(cardStyle.borderLeftWidth) > 0,
          panelBorder: panel ? parseFloat(getComputedStyle(panel).borderTopWidth) : -1,
          cardRadius: parseFloat(cardStyle.borderTopLeftRadius) > 0
        };
      })()`);
      check('四个子标签纳入同一外框，当前输入区位于框内且不再单独套框',
        textFrame.cardCount === 1 && textFrame.tabCount === 4 && textFrame.tabsInside
          && textFrame.panelInside && textFrame.tabsAbovePanel && textFrame.cardBorder
          && textFrame.panelBorder === 0 && textFrame.cardRadius,
        JSON.stringify(textFrame));
      const tabs = await evaluate("[...document.querySelectorAll('#textForm .text-subtab')].map((tab) => tab.textContent.trim())");
      check('文案子标签为 母本标注 / 父本标注 / 厂牌名 / 新品命名', deepEqual(tabs, TEXT_GROUP_NAMES), JSON.stringify(tabs));
      const fields = await evaluate(`(() => {
        const read = (key) => {
          const input = document.querySelector('[data-text="' + key + '"]');
          return input ? { value: input.value, maxLength: input.maxLength } : null;
        };
        return {
          count: document.querySelectorAll('[data-text]').length,
          motherName: read('motherName'),
          motherNote: read('motherNote'),
          fatherName: read('fatherName'),
          fatherNote: read('fatherNote'),
          brandLine2: read('brandLine2'),
          footerTitle: read('footerTitle')
        };
      })()`);
      check('文案输入框共 8 个', fields.count === 8, String(fields.count));
      check('默认值与字数上限正确', fields.motherName?.value === '母本名字' && fields.motherName?.maxLength === 24
        && fields.motherNote?.maxLength === 12 && fields.fatherName?.value === '父本名字' && fields.fatherName?.maxLength === 24
        && fields.fatherNote?.maxLength === 12 && fields.brandLine2?.value === 'JW95' && fields.brandLine2?.maxLength === 18
        && fields.footerTitle?.value === '新品命名' && fields.footerTitle?.maxLength === 26, JSON.stringify(fields));

      const before = await canvasHash();
      await setText('motherName', '测试母本·回归');
      await setText('motherNote', '母');
      await settle();
      const after = await canvasHash();
      check('修改母本名字后海报画布实时重绘', before !== after, `${before} → ${after}`);

      await click('#text-tab-father');
      check('父本标注分组可切换显示', await evaluate("document.getElementById('text-panel-father').hidden === false && document.getElementById('text-panel-mother').hidden === true"));
      await setText('fatherName', '测试父本');
      await setText('fatherNote', '父');

      await click('#text-tab-brand');
      await setText('brandLine2', '测试厂牌');

      await click('#text-tab-bottomLeft');
      await setText('footerTitle', '回归测试新品');

      await click('#text-tab-mother');
      const values = await evaluate(`Object.fromEntries(['motherName','motherNote','fatherName','fatherNote','brandLine2','footerTitle'].map((key) => [key, document.querySelector('[data-text="' + key + '"]').value]))`);
      check('各分组文案写入后保持不变', values.motherName === '测试母本·回归' && values.motherNote === '母'
        && values.fatherName === '测试父本' && values.fatherNote === '父'
        && values.brandLine2 === '测试厂牌' && values.footerTitle === '回归测试新品', JSON.stringify(values));
    });

    // ---------------------------------------------------------------
    await test('4b. 删除文字：只清空当前分组并同步移除预览文字', async () => {
      const groups = [
        { id: 'mother', label: '母本标注', keys: ['motherPrefix', 'motherName', 'motherNote'] },
        { id: 'father', label: '父本标注', keys: ['fatherPrefix', 'fatherName', 'fatherNote'] },
        { id: 'brand', label: '厂牌名', keys: ['brandLine2'] },
        { id: 'bottomLeft', label: '新品命名', keys: ['footerTitle'] }
      ];
      const allKeys = ['motherPrefix', 'motherName', 'motherNote', 'fatherPrefix', 'fatherName', 'fatherNote', 'brandLine2', 'footerTitle'];
      const readValues = () => evaluate(`Object.fromEntries(${JSON.stringify(allKeys)}.map((key) => [key, document.querySelector('[data-text="' + key + '"]').value]))`);
      for (const group of groups) {
        await click(`#text-tab-${group.id}`);
        await settle();
        const beforeValues = await readValues();
        check(`[${group.label}] 删除前本分组有文字`, group.keys.some((key) => beforeValues[key] !== ''), JSON.stringify(beforeValues));
        const beforeHash = await canvasHash();
        await click('#clearTextBtn');
        await settle();
        const afterValues = await readValues();
        const afterHash = await canvasHash();
        const toast = await evaluate("document.getElementById('toast').textContent");
        const othersIntact = allKeys.filter((key) => !group.keys.includes(key))
          .every((key) => afterValues[key] === beforeValues[key]);
        check(`[${group.label}] 「删除文字」只清空当前分组输入框，其他分组保持不变`,
          group.keys.every((key) => afterValues[key] === '') && othersIntact
            && await evaluate("document.querySelector('.tab.is-active')?.id === 'tab-text'"),
          JSON.stringify({ beforeValues, afterValues }));
        check(`[${group.label}] 删除后预览海报中对应文字同步消失`,
          beforeHash !== afterHash, `${beforeHash} → ${afterHash}`);
        check(`[${group.label}] 删除提示正确`,
          toast === `已清空${group.label}的文字。`, toast);
        for (const key of group.keys) await setText(key, beforeValues[key]);
        await settle();
        const restoredValues = await readValues();
        const restoredHash = await canvasHash();
        check(`[${group.label}] 恢复文字后输入框与预览恢复`,
          group.keys.every((key) => restoredValues[key] === beforeValues[key])
            && restoredHash === beforeHash,
          `${beforeHash} → ${restoredHash}`);
      }

      await click('#text-tab-mother');
      await settle();
      const motherBefore = await readValues();
      await click('#clearTextBtn');
      await settle();
      const emptyHash = await canvasHash();
      const motherEmptied = await evaluate("['motherPrefix','motherName','motherNote'].every((key) => document.querySelector('[data-text=\"' + key + '\"]').value === '')");
      await click('#clearTextBtn');
      await settle();
      const repeatedHash = await canvasHash();
      const repeatedToast = await evaluate("document.getElementById('toast').textContent");
      check('空分组再次点击「删除文字」提示没有可删除的文字且预览不变',
        motherEmptied && repeatedToast === '当前标签没有可删除的文字。'
          && emptyHash === repeatedHash,
        JSON.stringify({ motherEmptied, repeatedToast, emptyHash, repeatedHash }));
      for (const key of ['motherPrefix', 'motherName', 'motherNote']) await setText(key, motherBefore[key]);
      await settle();
    });

    // ---------------------------------------------------------------
    await test('5. 背景风格切换（键盘）', async () => {
      await click('#tab-bg');
      check('背景面板已打开', await evaluate("document.getElementById('panel-bg').hidden === false && document.getElementById('tab-bg').classList.contains('is-active')"));
      await evaluate("document.getElementById('bgSlider').focus()");
      const initial = await readBackground();
      check('初始背景为柔光棚拍', initial.value === 1 && initial.text === BG_NAMES[0] && initial.pill === BG_NAMES[0], JSON.stringify(initial));
      const before = await canvasHash();

      await pressBackgroundKey('ArrowRight');
      await settle();
      const velvet = await readBackground();
      check('方向键切到暗黑丝绒并同步名称', velvet.value === 2 && velvet.text === BG_NAMES[1] && velvet.pill === BG_NAMES[1], JSON.stringify(velvet));
      const after = await canvasHash();
      check('切换背景后海报画布重绘', before !== after, `${before} → ${after}`);

      const seen = [];
      for (const key of ['ArrowRight', 'ArrowRight']) {
        await pressBackgroundKey(key);
        seen.push((await readBackground()).text);
      }
      check('继续右移依次经过实验蓝晒、赛博朋克', deepEqual(seen, [BG_NAMES[2], BG_NAMES[3]]), JSON.stringify(seen));
      await pressBackgroundKey('ArrowRight');
      check('到达最后一个背景后保持赛博朋克', (await readBackground()).text === BG_NAMES[3]);
      await pressBackgroundKey('End');
      check('End 键跳到赛博朋克', (await readBackground()).value === 4);
      await pressBackgroundKey('Home');
      const home = await readBackground();
      check('Home 键回到柔光棚拍', home.value === 1 && home.text === BG_NAMES[0], JSON.stringify(home));
      await pressBackgroundKey('ArrowRight');
      await pressBackgroundKey('ArrowLeft');
      check('左右方向键可往返切换', (await readBackground()).value === 1);
    });

    // ---------------------------------------------------------------
    await test('6. 亲本画布模式导出 PNG', async () => {
      await click('#tab-text');
      await settle();
      globalThis.__exportRegular = await exportAndVerify('亲本画布模式导出', null);
    });

    // ---------------------------------------------------------------
    await test('7. 多叶画布上传、预览操作按钮与层级调整', async () => {
      const parentPreviewHash = await canvasHash();
      await click('#tab-gallery');
      await settle();
      const emptyGalleryPreviewHash = await canvasHash();
      const empty = await evaluate(`(() => {
        const panel = document.getElementById('panel-gallery');
        return {
          headingNodes: panel.querySelectorAll('.panel-heading, .panel-title').length,
          panelHasTitleText: panel.innerText.includes('多叶画布'),
          tabLabel: document.getElementById('tab-gallery').textContent.trim(),
          count: document.getElementById('galleryCount').textContent,
          thumbnailNodes: document.querySelectorAll('#galleryThumbs, .gallery-thumbs, .gallery-thumb').length,
          shuffleLabel: document.getElementById('galleryShuffle').textContent.trim(),
          shuffleDisabled: document.getElementById('galleryShuffle').disabled,
          clearDisabled: document.getElementById('galleryClear').disabled,
          controlsHidden: document.getElementById('galleryLayerControls').hidden,
          dropTitle: document.querySelector('#galleryDrop .gallery-drop-title')?.textContent.trim(),
          dropSubNodes: document.querySelectorAll('.gallery-drop-sub').length,
          dropAriaLabel: document.getElementById('galleryDrop').getAttribute('aria-label'),
          hasOldTitle: (document.body.textContent || '').includes('添加母本叶片'),
          hasOldSubtitle: (document.body.textContent || '').includes('点击选择或把多张照片拖到这里'),
          hasOldShuffleText: (document.body.textContent || '').includes('重新陈列')
        };
      })()`);
      check('多叶画布面板顶部不显示同名标题，标签页保留且「随机排列」按钮初始禁用',
        empty.headingNodes === 0 && empty.panelHasTitleText === false && empty.tabLabel === '多叶画布'
          && empty.count === '0 张' && empty.thumbnailNodes === 0
          && empty.shuffleLabel === '随机排列' && empty.hasOldShuffleText === false
          && empty.shuffleDisabled && empty.clearDisabled && empty.controlsHidden === true,
        JSON.stringify(empty));
      const removedUi = await evaluate(`(() => ({
        jumpToGallery: Boolean(document.getElementById('jumpToGalleryBtn')),
        jumpToMaterial: Boolean(document.getElementById('jumpToMaterialBtn')),
        displayToggle: Boolean(document.getElementById('galleryEnabled')),
        jumpRows: document.querySelectorAll('.canvas-jump-row').length,
        displayRows: document.querySelectorAll('.gallery-display-row').length,
        displayText: (document.body.textContent || '').includes('在画报中展示')
      }))()`);
      check('常驻跳转按钮与「在画报中展示」开关及文案已删除',
        removedUi.jumpToGallery === false && removedUi.jumpToMaterial === false && removedUi.displayToggle === false
          && removedUi.jumpRows === 0 && removedUi.displayRows === 0 && removedUi.displayText === false,
        JSON.stringify(removedUi));
      check('多叶画布上传框标题改为「添加多张叶片」，副文案与旧标题已删除',
        empty.dropTitle === '添加多张叶片' && empty.dropSubNodes === 0
          && empty.hasOldTitle === false && empty.hasOldSubtitle === false
          && empty.count === '0 张',
        JSON.stringify(empty));
      check('上传框可访问名称同步为「添加多张叶片」并保留当前张数',
        typeof empty.dropAriaLabel === 'string'
          && empty.dropAriaLabel.includes('添加多张叶片照片')
          && empty.dropAriaLabel.includes('当前 0 张')
          && !empty.dropAriaLabel.includes('母本叶片'),
        empty.dropAriaLabel);
      const dropLayout = await evaluate(`(() => {
        const drop = document.getElementById('galleryDrop');
        const panel = document.getElementById('galleryPanel');
        const rect = drop.getBoundingClientRect();
        const panelRect = panel.getBoundingClientRect();
        const style = getComputedStyle(drop);
        return {
          width: rect.width, height: rect.height, left: rect.left, right: rect.right,
          panelWidth: panelRect.width, panelLeft: panelRect.left,
          paddingLeft: style.paddingLeft, paddingRight: style.paddingRight,
          viewportWidth: window.innerWidth
        };
      })()`);
      check('桌面宽度下上传框与面板等宽、横向内边距不变且高度收紧',
        Math.abs(dropLayout.width - dropLayout.panelWidth) <= 0.5
          && dropLayout.paddingLeft === '14px' && dropLayout.paddingRight === '14px'
          && dropLayout.height >= 104 && dropLayout.height <= 116
          && dropLayout.left >= dropLayout.panelLeft - 0.5 && dropLayout.right <= dropLayout.viewportWidth,
        JSON.stringify(dropLayout));
      check('切到空白多叶画布时预览不再显示亲本照片',
        emptyGalleryPreviewHash !== parentPreviewHash, `${parentPreviewHash} → ${emptyGalleryPreviewHash}`);

      await click('#exportBtn');
      const emptyGalleryExportToast = await waitFor('空多叶画布导出提示', async () => {
        const text = await evaluate("document.getElementById('toast').textContent");
        return text.includes('请先在多叶画布添加照片') ? text : null;
      }, { timeoutMs: 5000 });
      check('空多叶画布导出被拒绝并提示先添加照片',
        emptyGalleryExportToast === '请先在多叶画布添加照片，再生成海报。', emptyGalleryExportToast);

      const dispatched = await uploadGalleryFixtures(fixtures.gallery);
      check('批量选择 3 张母本叶片', dispatched === 3, String(dispatched));
      const loaded = await evaluate(`(() => {
        return {
          count: document.getElementById('galleryCount').textContent,
          thumbnailNodes: document.querySelectorAll('#galleryThumbs, .gallery-thumbs, .gallery-thumb, .gallery-thumb-select, .gallery-thumb-remove').length,
          panelCanvases: document.querySelectorAll('#panel-gallery canvas').length,
          shuffleDisabled: document.getElementById('galleryShuffle').disabled,
          clearDisabled: document.getElementById('galleryClear').disabled,
          toast: document.getElementById('toast').textContent,
          controlsHidden: document.getElementById('galleryLayerControls').hidden,
          dropAriaLabel: document.getElementById('galleryDrop').getAttribute('aria-label')
        };
      })()`);
      check('张数更新为 3 张，侧栏不再出现缩略图叶片或缩略图画布', loaded.count === '3 张' && loaded.thumbnailNodes === 0 && loaded.panelCanvases === 0, JSON.stringify(loaded));
      check('上传后随机排列与清空按钮可用', loaded.shuffleDisabled === false && loaded.clearDisabled === false, JSON.stringify(loaded));
      check('添加完成提示出现', loaded.toast.includes('已添加 3 张母本叶片'), loaded.toast);
      check('未选中叶片时三个操作按钮整体隐藏', loaded.controlsHidden === true);
      check('上传后上传框可访问名称更新当前张数',
        typeof loaded.dropAriaLabel === 'string'
          && loaded.dropAriaLabel.includes('添加多张叶片照片')
          && loaded.dropAriaLabel.includes('当前 3 张')
          && !loaded.dropAriaLabel.includes('母本叶片'),
        loaded.dropAriaLabel);

      const arrangeButtonStyles = await measureArrangeButtonStyles();
      check('随机排列与清空照片均为白底同款按钮',
        arrangeButtonStyles.shuffle.background === 'rgb(255, 255, 255)'
          && arrangeButtonStyles.clear.background === 'rgb(255, 255, 255)'
          && arrangeButtonStyles.shuffle.color === arrangeButtonStyles.clear.color
          && arrangeButtonStyles.shuffle.borderColor === arrangeButtonStyles.clear.borderColor
          && arrangeButtonStyles.shuffle.fontSize === arrangeButtonStyles.clear.fontSize
          && arrangeButtonStyles.shuffle.fontWeight === arrangeButtonStyles.clear.fontWeight
          && arrangeButtonStyles.shuffle.borderRadius === arrangeButtonStyles.clear.borderRadius
          && arrangeButtonStyles.shuffle.padding === arrangeButtonStyles.clear.padding
          && arrangeButtonStyles.shuffle.className === 'ghost-btn'
          && arrangeButtonStyles.clear.className === 'ghost-btn',
        JSON.stringify(arrangeButtonStyles));
      check('随机排列与清空照片在桌面宽度下等宽等高',
        Math.abs(arrangeButtonStyles.shuffle.width - arrangeButtonStyles.clear.width) <= 0.5
          && Math.abs(arrangeButtonStyles.shuffle.height - arrangeButtonStyles.clear.height) <= 0.5
          && Math.abs(arrangeButtonStyles.shuffle.top - arrangeButtonStyles.clear.top) <= 0.5
          && arrangeButtonStyles.shuffle.width > 60
          && arrangeButtonStyles.shuffle.height === 39,
        JSON.stringify(arrangeButtonStyles));

      const galleryPreviewHash = await canvasHash();
      check('多叶画布已显示在预览中且与亲本画布预览不同',
        galleryPreviewHash !== parentPreviewHash, `${parentPreviewHash} / ${galleryPreviewHash}`);

      await click('#tab-material');
      await settle();
      const afterMaterialTab = await evaluate(`(() => ({
        activeTab: document.querySelector('.tab.is-active')?.id,
        oldNoteExists: Boolean(document.getElementById('galleryActiveNote')),
        jumpButtonExists: Boolean(document.getElementById('jumpToGalleryBtn')),
        displayRowExists: Boolean(document.querySelector('.gallery-display-row'))
      }))()`);
      const materialPreviewHash = await canvasHash();
      check('点击「亲本画布」标签后切回亲本预览并隐藏多叶画布内容',
        afterMaterialTab.activeTab === 'tab-material' && afterMaterialTab.oldNoteExists === false
          && afterMaterialTab.jumpButtonExists === false && afterMaterialTab.displayRowExists === false
          && materialPreviewHash === parentPreviewHash,
        JSON.stringify({ ...afterMaterialTab, materialPreviewHash, parentPreviewHash }));

      await click('#tab-gallery');
      await settle();
      const galleryPreviewAfterTab = await canvasHash();
      check('点击「多叶画布」标签后恢复多叶画布预览',
        await evaluate("document.querySelector('.tab.is-active')?.id === 'tab-gallery'") && galleryPreviewAfterTab === galleryPreviewHash,
        JSON.stringify({ activeTab: await evaluate("document.querySelector('.tab.is-active')?.id"), galleryPreviewAfterTab, galleryPreviewHash }));

      await click('#tab-text');
      await settle();
      const textTabPreviewHash = await canvasHash();
      await click('#tab-bg');
      await settle();
      const bgTabPreviewHash = await canvasHash();
      check('切换「文案」「背景」标签时保持当前的多叶画布预览',
        textTabPreviewHash === galleryPreviewHash && bgTabPreviewHash === galleryPreviewHash,
        `${galleryPreviewHash} / ${textTabPreviewHash} / ${bgTabPreviewHash}`);
      await click('#tab-gallery');
      await settle();
      check('返回多叶画布标签后预览保持为多叶画布', await canvasHash() === galleryPreviewHash);

      const buttonInfo = await evaluate(`(() => ({
        groupLabel: document.getElementById('galleryLayerControls').getAttribute('aria-label'),
        up: document.getElementById('galleryLayerUpBtn').textContent.trim(),
        down: document.getElementById('galleryLayerDownBtn').textContent.trim(),
        remove: document.getElementById('galleryLayerDeleteBtn').textContent.trim()
      }))()`);
      check('操作按钮为 上移 / 下移 / 删除，分组为「所选叶片操作」',
        buttonInfo.groupLabel === '所选叶片操作' && buttonInfo.up === '上移' && buttonInfo.down === '下移' && buttonInfo.remove === '删除',
        JSON.stringify(buttonInfo));

      // 初始层序由自动叠压布局决定（不是上传顺序），在预览中扫描可点选的叶片，
      // 依据上移/下移按钮禁用状态识别顶层 / 中间层 / 底层。
      const layerStates = await scanGalleryLeafStates();
      check('预览中可直接点选三张叶片，且删除按钮随选中出现',
        layerStates.length === 3 && layerStates.every((state) => state.deleteDisabled === false), JSON.stringify(layerStates));
      const selected = layerStates.find((state) => !state.upDisabled && !state.downDisabled);
      const bottomLayer = layerStates.find((state) => !state.upDisabled && state.downDisabled);
      const topLayer = layerStates.find((state) => state.upDisabled && !state.downDisabled);
      check('三张叶片分别处于顶层 / 中间层 / 底层（通过预览点选识别）',
        Boolean(selected && bottomLayer && topLayer)
          && new Set([selected, bottomLayer, topLayer]).size === 3,
        JSON.stringify(layerStates));
      check('中间层叶片的上移与下移均可用', Boolean(selected), JSON.stringify(selected));
      if (!selected) throw new Error('未能在预览中找到中间层叶片');

      await clickPreviewPoint(selected);
      const selectedState = await readGalleryControlState();
      check('预览点选后同时显示上移、下移、删除三个按钮',
        selectedState.hidden === false && selectedState.upDisabled === false && selectedState.downDisabled === false && selectedState.deleteDisabled === false,
        JSON.stringify(selectedState));
      const selectedLayout = await measureGalleryControlLayout();
      check('上移与下移集中在叶片左侧并上下排列',
        Math.abs(selectedLayout.up.right - selectedLayout.down.right) <= 1.5
          && selectedLayout.up.bottom < selectedLayout.down.top
          && selectedLayout.up.width > 20 && selectedLayout.down.width > 20,
        JSON.stringify({ up: selectedLayout.up, down: selectedLayout.down }));
      check('删除按钮单独位于叶片右侧并垂直居中',
        selectedLayout.remove.left > Math.max(selectedLayout.up.right, selectedLayout.down.right) + 20
          && Math.abs(selectedLayout.remove.cy - (selectedLayout.up.top + selectedLayout.down.bottom) / 2) <= 2,
        JSON.stringify({ up: selectedLayout.up, down: selectedLayout.down, remove: selectedLayout.remove }));

      // 拖动选中叶片后，三个操作按钮应随叶片一起移动。
      const dragDx = 18;
      const dragDy = 12;
      // 从叶片中心拖动，避免恰好从角点手柄开始一次缩放。
      const leafCenterX = ((selectedLayout.up.right + 8) + (selectedLayout.remove.left - 8)) / 2;
      const leafCenterY = selectedLayout.remove.cy;
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: leafCenterX, y: leafCenterY });
      await send('Input.dispatchMouseEvent', {
        type: 'mousePressed', x: leafCenterX, y: leafCenterY, button: 'left', buttons: 1, clickCount: 1
      });
      await send('Input.dispatchMouseEvent', {
        type: 'mouseMoved', x: leafCenterX + dragDx, y: leafCenterY + dragDy, button: 'left', buttons: 1
      });
      await send('Input.dispatchMouseEvent', {
        type: 'mouseReleased', x: leafCenterX + dragDx, y: leafCenterY + dragDy, button: 'left', buttons: 0, clickCount: 1
      });
      await settle();
      const draggedLayout = await measureGalleryControlLayout();
      check('拖动叶片时上移、下移与删除按钮同步跟随',
        Math.abs((draggedLayout.up.left - selectedLayout.up.left) - dragDx) <= 2.5
          && Math.abs((draggedLayout.down.left - selectedLayout.down.left) - dragDx) <= 2.5
          && Math.abs((draggedLayout.remove.left - selectedLayout.remove.left) - dragDx) <= 2.5
          && Math.abs((draggedLayout.remove.cy - selectedLayout.remove.cy) - dragDy) <= 2.5
          && Math.abs(draggedLayout.up.right - draggedLayout.down.right) <= 1.5
          && draggedLayout.up.bottom < draggedLayout.down.top
          && draggedLayout.remove.left > Math.max(draggedLayout.up.right, draggedLayout.down.right) + 20,
        JSON.stringify({ before: { up: selectedLayout.up, down: selectedLayout.down, remove: selectedLayout.remove }, after: { up: draggedLayout.up, down: draggedLayout.down, remove: draggedLayout.remove } }));

      await click('#galleryLayerDownBtn');
      await settle();
      const movedDown = await readGalleryControlState();
      check('下移一层后到达最底层：下移禁用、上移可用、删除仍可用',
        movedDown.upDisabled === false && movedDown.downDisabled === true && movedDown.hidden === false && movedDown.deleteDisabled === false,
        JSON.stringify(movedDown));

      await click('#galleryLayerUpBtn');
      await settle();
      const movedUp = await readGalleryControlState();
      check('上移一层后回到中间层：上移与下移再次可用',
        movedUp.upDisabled === false && movedUp.downDisabled === false && movedUp.hidden === false && movedUp.deleteDisabled === false,
        JSON.stringify(movedUp));

      await click('#galleryShuffle');
      await settle();
      const shuffled = await evaluate(`(() => ({
        hidden: document.getElementById('galleryLayerControls').hidden,
        count: document.getElementById('galleryCount').textContent,
        toast: document.getElementById('toast').textContent
      }))()`);
      check('随机排列清除选中状态并隐藏三个操作按钮', shuffled.hidden === true && shuffled.count === '3 张', JSON.stringify(shuffled));
      check('随机排列提示正确', shuffled.toast.includes('已随机排列 3 张母本叶片'), shuffled.toast);

      const shuffledStates = await scanGalleryLeafStates();
      const shuffledTop = shuffledStates.find((state) => state.upDisabled === true && state.downDisabled === false);
      check('随机排列后最上层叶片上移禁用、下移可用', Boolean(shuffledTop), JSON.stringify(shuffledStates));
      const shuffledInterior = shuffledStates.find((state) => state.upDisabled === false && state.downDisabled === false);
      check('随机排列后仍有可上下移动的中间层叶片', Boolean(shuffledInterior), JSON.stringify(shuffledStates));
      if (shuffledInterior) {
        await clickPreviewPoint(shuffledInterior);
        const reselected = await readGalleryControlState();
        check('随机排列后仍可在预览中选中叶片并显示删除按钮',
          reselected.hidden === false && reselected.upDisabled === false && reselected.downDisabled === false && reselected.deleteDisabled === false,
          JSON.stringify(reselected));
      }
    });

    // ---------------------------------------------------------------
    await test('8. 多叶画布模式导出 PNG', async () => {
      await sleep(1200);
      globalThis.__exportGallery = await exportAndVerify('展厅模式导出', null);
      check('两次导出的 PNG 内容不同（展厅确实进入画布）',
        !globalThis.__exportRegular.buffer.equals(globalThis.__exportGallery.buffer),
        `${globalThis.__exportRegular.bytes} / ${globalThis.__exportGallery.bytes} 字节`);
      check('两次导出文件名不同', globalThis.__exportRegular.name !== globalThis.__exportGallery.name,
        `${globalThis.__exportRegular.name} / ${globalThis.__exportGallery.name}`);
    });

    // ---------------------------------------------------------------
    await test('9. 390 × 844 手机宽度检查', async () => {
      await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      await sleep(350);
      await settle();
      const viewport = await evaluate(`(() => ({
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        docScrollWidth: document.documentElement.scrollWidth,
        bodyScrollWidth: document.body.scrollWidth,
        docClientWidth: document.documentElement.clientWidth
      }))()`);
      check('模拟视口为 390 × 844', viewport.innerWidth === 390 && viewport.innerHeight === 844, JSON.stringify(viewport));
      check('页面没有横向溢出', viewport.docScrollWidth <= viewport.innerWidth && viewport.bodyScrollWidth <= viewport.innerWidth, JSON.stringify(viewport));

      const tabsLayout = await evaluate(`[...document.querySelectorAll('.tab')].map((tab) => {
        const rect = tab.getBoundingClientRect();
        return { left: Math.round(rect.left), right: Math.round(rect.right), width: Math.round(rect.width), height: Math.round(rect.height) };
      })`);
      check('五个主标签页在手机宽度下完整可见', tabsLayout.length === 5 && tabsLayout.every((rect) => rect.width > 20 && rect.height > 20 && rect.left >= -0.5 && rect.right <= 390.5), JSON.stringify(tabsLayout));

      const mobileArrangeStyles = await measureArrangeButtonStyles();
      check('手机宽度下随机排列与清空照片仍为白底、等宽等高且在视口内',
        mobileArrangeStyles.shuffle.background === 'rgb(255, 255, 255)'
          && mobileArrangeStyles.clear.background === 'rgb(255, 255, 255)'
          && mobileArrangeStyles.shuffle.color === mobileArrangeStyles.clear.color
          && mobileArrangeStyles.shuffle.fontSize === mobileArrangeStyles.clear.fontSize
          && Math.abs(mobileArrangeStyles.shuffle.width - mobileArrangeStyles.clear.width) <= 0.5
          && Math.abs(mobileArrangeStyles.shuffle.height - mobileArrangeStyles.clear.height) <= 0.5
          && mobileArrangeStyles.shuffle.height >= 44
          && mobileArrangeStyles.shuffle.left >= 0 && mobileArrangeStyles.clear.right <= mobileArrangeStyles.viewportWidth,
        JSON.stringify(mobileArrangeStyles));

      const controls = await readGalleryControlState();
      check('手机宽度下仍显示选中叶片的上移、下移、删除按钮',
        controls.hidden === false && controls.upDisabled === false && controls.downDisabled === false && controls.deleteDisabled === false,
        JSON.stringify(controls));
      const controlsLayout = await measureGalleryControlLayout();
      check('手机宽度下上移与下移集中在左侧并上下排列',
        Math.abs(controlsLayout.up.right - controlsLayout.down.right) <= 1.5
          && controlsLayout.up.bottom < controlsLayout.down.top
          && controlsLayout.up.width > 20 && controlsLayout.down.width > 20,
        JSON.stringify({ up: controlsLayout.up, down: controlsLayout.down }));
      check('手机宽度下删除按钮在右侧并垂直居中',
        controlsLayout.remove.left > Math.max(controlsLayout.up.right, controlsLayout.down.right) + 20
          && Math.abs(controlsLayout.remove.cy - (controlsLayout.up.top + controlsLayout.down.bottom) / 2) <= 2,
        JSON.stringify({ up: controlsLayout.up, down: controlsLayout.down, remove: controlsLayout.remove }));
      check('手机宽度下三个操作按钮均在视口内且不产生横向溢出',
        controlsLayout.up.left >= 0 && controlsLayout.down.left >= 0
          && controlsLayout.up.right <= 390 && controlsLayout.down.right <= 390
          && controlsLayout.remove.right <= 390 && controlsLayout.remove.left >= 0
          && controlsLayout.scrollWidth <= controlsLayout.viewport.width
          && controlsLayout.bodyScrollWidth <= controlsLayout.viewport.width,
        JSON.stringify({ up: controlsLayout.up, down: controlsLayout.down, remove: controlsLayout.remove, scrollWidth: controlsLayout.scrollWidth }));
      check('海报预览在手机宽度下有有效尺寸', controlsLayout.frame.width > 100 && controlsLayout.frame.height > 100, JSON.stringify(controlsLayout.frame));

      await click('#tab-material');
      const materialLayout = await evaluate(`(() => {
        const scroller = document.getElementById('consoleScroll');
        const body = document.getElementById('consoleBody');
        const bar = document.querySelector('.export-bar');
        const button = document.getElementById('exportBtn');
        const scrollerRect = scroller.getBoundingClientRect();
        const bodyRect = body.getBoundingClientRect();
        const barRect = bar.getBoundingClientRect();
        const buttonRect = button.getBoundingClientRect();
        const tabsRect = document.querySelector('.tab-bar').getBoundingClientRect();
        return {
          scrollHeight: Math.round(scroller.scrollHeight),
          clientHeight: Math.round(scroller.clientHeight),
          overflowY: getComputedStyle(scroller).overflowY,
          bodyOverflowY: getComputedStyle(body).overflowY,
          barPosition: getComputedStyle(bar).position,
          inSameScroller: scroller.contains(body) && scroller.contains(bar),
          barAfterBody: barRect.top >= bodyRect.bottom - .5,
          barTop: Math.round(barRect.top),
          barBottom: Math.round(barRect.bottom),
          scrollerBottom: Math.round(scrollerRect.bottom),
          tabsTop: Math.round(tabsRect.top),
          tabsLeft: Math.round(tabsRect.left),
          tabsRight: Math.round(tabsRect.right)
        };
      })()`);
      check('手机宽度下导出栏位于编辑内容末尾且不是固定定位，内容超屏时初始不可见',
        materialLayout.inSameScroller && materialLayout.barAfterBody && materialLayout.barPosition === 'static'
          && materialLayout.overflowY === 'auto' && materialLayout.bodyOverflowY === 'visible'
          && (materialLayout.scrollHeight > materialLayout.clientHeight
            ? materialLayout.barTop >= materialLayout.scrollerBottom - 1
            : Math.abs(materialLayout.barBottom - materialLayout.scrollerBottom) <= 1)
          && materialLayout.tabsLeft >= 0 && materialLayout.tabsRight <= 390, JSON.stringify(materialLayout));
      await evaluate(`(() => {
        const scroller = document.getElementById('consoleScroll');
        scroller.scrollTop = scroller.scrollHeight;
      })()`);
      await sleep(150);
      const materialAtEnd = await evaluate(`(() => {
        const scroller = document.getElementById('consoleScroll');
        const button = document.getElementById('exportBtn');
        const scrollerRect = scroller.getBoundingClientRect();
        const buttonRect = button.getBoundingClientRect();
        const tabsRect = document.querySelector('.tab-bar').getBoundingClientRect();
        const hit = document.elementFromPoint(buttonRect.left + buttonRect.width / 2, buttonRect.top + buttonRect.height / 2);
        return {
          scrollTop: Math.round(scroller.scrollTop),
          maxScrollTop: Math.round(scroller.scrollHeight - scroller.clientHeight),
          buttonTop: Math.round(buttonRect.top),
          buttonBottom: Math.round(buttonRect.bottom),
          buttonLeft: Math.round(buttonRect.left),
          buttonRight: Math.round(buttonRect.right),
          buttonWidth: Math.round(buttonRect.width),
          scrollerTop: Math.round(scrollerRect.top),
          scrollerBottom: Math.round(scrollerRect.bottom),
          tabsTop: Math.round(tabsRect.top),
          viewportHeight: window.innerHeight,
          hitButton: Boolean(hit && (hit === button || button.contains(hit)))
        };
      })()`);
      check('手机宽度下滚到编辑内容末尾后导出按钮完整可见且可点击',
        materialAtEnd.scrollTop >= materialAtEnd.maxScrollTop - 1
          && materialAtEnd.buttonTop >= materialAtEnd.scrollerTop - .5
          && materialAtEnd.buttonBottom <= materialAtEnd.scrollerBottom + .5
          && materialAtEnd.buttonBottom <= materialAtEnd.viewportHeight
          && materialAtEnd.buttonLeft >= 0 && materialAtEnd.buttonRight <= 390
          && materialAtEnd.buttonWidth > 100
          && Math.abs(materialAtEnd.tabsTop - materialLayout.tabsTop) < 1
          && materialAtEnd.hitButton, JSON.stringify(materialAtEnd));
      await evaluate(`(() => {
        const body = document.getElementById('consoleBody');
        const scroller = document.getElementById('consoleScroll');
        body.style.minHeight = '900px';
        scroller.scrollTop = 0;
      })()`);
      await sleep(150);
      const materialOverflowInitial = await evaluate(`(() => {
        const scroller = document.getElementById('consoleScroll');
        const bar = document.querySelector('.export-bar');
        const scrollerRect = scroller.getBoundingClientRect();
        const barRect = bar.getBoundingClientRect();
        return {
          scrollHeight: Math.round(scroller.scrollHeight),
          clientHeight: Math.round(scroller.clientHeight),
          barTop: Math.round(barRect.top),
          scrollerBottom: Math.round(scrollerRect.bottom),
          barPosition: getComputedStyle(bar).position
        };
      })()`);
      check('手机宽度下编辑内容超出一屏时导出栏回到内容末尾并位于滚动区之外',
        materialOverflowInitial.scrollHeight > materialOverflowInitial.clientHeight
          && materialOverflowInitial.barTop >= materialOverflowInitial.scrollerBottom - 1
          && materialOverflowInitial.barPosition === 'static', JSON.stringify(materialOverflowInitial));
      await evaluate(`(() => {
        const scroller = document.getElementById('consoleScroll');
        scroller.scrollTop = scroller.scrollHeight;
      })()`);
      await sleep(150);
      const materialOverflowAtEnd = await evaluate(`(() => {
        const scroller = document.getElementById('consoleScroll');
        const button = document.getElementById('exportBtn');
        const scrollerRect = scroller.getBoundingClientRect();
        const buttonRect = button.getBoundingClientRect();
        const hit = document.elementFromPoint(buttonRect.left + buttonRect.width / 2, buttonRect.top + buttonRect.height / 2);
        return {
          buttonTop: Math.round(buttonRect.top),
          buttonBottom: Math.round(buttonRect.bottom),
          scrollerTop: Math.round(scrollerRect.top),
          scrollerBottom: Math.round(scrollerRect.bottom),
          viewportHeight: window.innerHeight,
          hitButton: Boolean(hit && (hit === button || button.contains(hit)))
        };
      })()`);
      check('手机宽度下超屏内容滚到末尾后导出按钮完整可见且可点击',
        materialOverflowAtEnd.buttonTop >= materialOverflowAtEnd.scrollerTop - .5
          && materialOverflowAtEnd.buttonBottom <= materialOverflowAtEnd.scrollerBottom + .5
          && materialOverflowAtEnd.buttonBottom <= materialOverflowAtEnd.viewportHeight
          && materialOverflowAtEnd.hitButton, JSON.stringify(materialOverflowAtEnd));
      await evaluate(`(() => {
        const body = document.getElementById('consoleBody');
        const scroller = document.getElementById('consoleScroll');
        body.style.removeProperty('min-height');
        scroller.scrollTop = 0;
      })()`);
      const mobileClearGeometry = await evaluate(`(() => {
        const titles = { mother: '母本照片', father: '父本照片', accent: '母本转色图', accent2: '父本转色图' };
        return Object.keys(titles).map((key) => {
          const root = document.querySelector('.upload-card[data-layer="' + key + '"]');
          const thumbRect = root.querySelector('.thumb').getBoundingClientRect();
          const button = root.querySelector('[data-card-action="clear"]');
          const rect = button.getBoundingClientRect();
          const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
          return {
            key,
            hidden: button.hidden,
            width: rect.width,
            height: rect.height,
            thumbWidth: thumbRect.width,
            thumbHeight: thumbRect.height,
            insideThumb: rect.left >= thumbRect.left && rect.top >= thumbRect.top
              && rect.right <= thumbRect.right && rect.bottom <= thumbRect.bottom,
            inTopRight: rect.left + rect.width / 2 > thumbRect.left + thumbRect.width / 2
              && rect.top + rect.height / 2 < thumbRect.top + thumbRect.height / 2,
            hitIsClear: hit === button || button.contains(hit),
            right: rect.right,
            viewportWidth: window.innerWidth,
            docScrollWidth: document.documentElement.scrollWidth
          };
        });
      })()`);
      check('手机宽度下四框缩略图右上角 × 可见、命中且不溢出',
        mobileClearGeometry.length === 4 && mobileClearGeometry.every((item) => item.hidden === false
          && item.width === 20 && item.height === 20 && item.thumbWidth === 52 && item.thumbHeight === 52
          && item.insideThumb && item.inTopRight && item.hitIsClear
          && item.right <= item.viewportWidth && item.docScrollWidth <= item.viewportWidth),
        JSON.stringify(mobileClearGeometry));
      await click('#tab-text');
      await settle();
      const mobileTextLayout = await evaluate(`(() => {
        const card = document.querySelector('#textForm .text-card');
        const tabs = card.querySelector('.text-subtabs');
        const panel = card.querySelector('.field-group[data-text-group]:not([hidden])');
        const reset = document.getElementById('resetLabelsBtn');
        const clear = document.getElementById('clearTextBtn');
        const resetRect = reset.getBoundingClientRect();
        const clearRect = clear.getBoundingClientRect();
        const cardRect = card.getBoundingClientRect();
        const tabsRect = tabs.getBoundingClientRect();
        const panelRect = panel ? panel.getBoundingClientRect() : null;
        return {
          resetVisible: resetRect.width > 0 && resetRect.height >= 44,
          clearVisible: clearRect.width > 0 && clearRect.height >= 44,
          widthDiff: Math.abs(resetRect.width - clearRect.width),
          heightDiff: Math.abs(resetRect.height - clearRect.height),
          sameRow: Math.abs(resetRect.top - clearRect.top) <= 0.5 && resetRect.right <= clearRect.left + 0.5,
          leftGap: Math.abs(resetRect.left - cardRect.left),
          rightGap: Math.abs(clearRect.right - cardRect.right),
          resetHeight: resetRect.height,
          tabsInside: tabsRect.top >= cardRect.top - 0.5 && tabsRect.left >= cardRect.left - 0.5
            && tabsRect.right <= cardRect.right + 0.5 && tabsRect.bottom <= cardRect.bottom + 0.5,
          panelInside: Boolean(panelRect) && panelRect.top >= tabsRect.top
            && panelRect.bottom <= cardRect.bottom + 0.5 && panelRect.left >= cardRect.left - 0.5
            && panelRect.right <= cardRect.right + 0.5,
          cardLeft: cardRect.left,
          cardRight: cardRect.right,
          viewportWidth: window.innerWidth,
          docScrollWidth: document.documentElement.scrollWidth
        };
      })()`);
      check('手机宽度下恢复文字与删除文字并排、等宽等高且与外框左右对齐',
        mobileTextLayout.resetVisible && mobileTextLayout.clearVisible
          && mobileTextLayout.widthDiff <= 0.5 && mobileTextLayout.heightDiff <= 0.5
          && mobileTextLayout.sameRow && mobileTextLayout.leftGap <= 0.5 && mobileTextLayout.rightGap <= 0.5
          && mobileTextLayout.cardLeft >= 0 && mobileTextLayout.cardRight <= mobileTextLayout.viewportWidth
          && mobileTextLayout.docScrollWidth <= mobileTextLayout.viewportWidth,
        JSON.stringify(mobileTextLayout));
      check('手机宽度下文案外框包含四个子标签与当前输入区且无横向溢出',
        mobileTextLayout.tabsInside && mobileTextLayout.panelInside
          && mobileTextLayout.cardLeft >= 0 && mobileTextLayout.cardRight <= mobileTextLayout.viewportWidth
          && mobileTextLayout.docScrollWidth <= mobileTextLayout.viewportWidth,
        JSON.stringify(mobileTextLayout));
      await click('#tab-gallery');
      await settle();
      const mobileDropLayout = await evaluate(`(() => {
        const drop = document.getElementById('galleryDrop');
        const panel = document.getElementById('galleryPanel');
        const rect = drop.getBoundingClientRect();
        const panelRect = panel.getBoundingClientRect();
        const style = getComputedStyle(drop);
        return {
          width: rect.width, height: rect.height, left: rect.left, right: rect.right,
          panelWidth: panelRect.width, panelLeft: panelRect.left,
          paddingLeft: style.paddingLeft, paddingRight: style.paddingRight,
          viewportWidth: window.innerWidth,
          docScrollWidth: document.documentElement.scrollWidth
        };
      })()`);
      check('手机宽度下上传框仍贴合面板、无横向溢出且高度保持紧凑',
        Math.abs(mobileDropLayout.width - mobileDropLayout.panelWidth) <= 0.5
          && mobileDropLayout.paddingLeft === '12px' && mobileDropLayout.paddingRight === '12px'
          && mobileDropLayout.height >= 104 && mobileDropLayout.height <= 116
          && mobileDropLayout.left >= mobileDropLayout.panelLeft - 0.5
          && mobileDropLayout.right <= mobileDropLayout.viewportWidth
          && mobileDropLayout.docScrollWidth <= mobileDropLayout.viewportWidth,
        JSON.stringify(mobileDropLayout));
    });

    // ---------------------------------------------------------------
    await test('10. 预览单张删除、清空多叶画布与清空照片', async () => {
      await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
      await sleep(250);
      await settle();

      const statesBefore = await scanGalleryLeafStates();
      check('桌面预览中可点选 3 张叶片且删除按钮可用',
        statesBefore.length === 3 && statesBefore.every((state) => state.deleteDisabled === false), JSON.stringify(statesBefore));
      if (!statesBefore.length) throw new Error('未能在预览中找到可删除的叶片');

      await clickPreviewPoint(statesBefore[0]);
      const deleteState = await readGalleryControlState();
      check('选中叶片后预览显示可用的删除按钮',
        deleteState.hidden === false && deleteState.deleteDisabled === false && deleteState.deleteLabel === '删除',
        JSON.stringify(deleteState));
      await click('#galleryLayerDeleteBtn');
      await settle();
      const afterOne = await evaluate(`(() => ({
        count: document.getElementById('galleryCount').textContent,
        controlsHidden: document.getElementById('galleryLayerControls').hidden,
        thumbnailNodes: document.querySelectorAll('#galleryThumbs, .gallery-thumbs, .gallery-thumb').length,
        toast: document.getElementById('toast').textContent
      }))()`);
      check('点击删除只移除当前选中的一张叶片，剩余 2 张且选中态清除',
        afterOne.count === '2 张' && afterOne.controlsHidden === true,
        JSON.stringify(afterOne));
      check('单张删除后选中态清除、提示正确且侧栏仍无缩略图',
        afterOne.controlsHidden === true && afterOne.toast.includes('已移除这张母本叶片') && afterOne.thumbnailNodes === 0,
        JSON.stringify(afterOne));

      const statesTwo = await scanGalleryLeafStates();
      check('删除后剩余 2 张叶片仍可在预览中分别点选', statesTwo.length === 2, JSON.stringify(statesTwo));
      if (!statesTwo.length) throw new Error('删除一张后无法在预览中点选剩余叶片');
      await clickPreviewPoint(statesTwo[0]);
      await settle();
      await click('#galleryLayerDeleteBtn');
      await settle();
      const afterTwo = await evaluate(`(() => ({
        count: document.getElementById('galleryCount').textContent,
        controlsHidden: document.getElementById('galleryLayerControls').hidden,
        toast: document.getElementById('toast').textContent
      }))()`);
      check('再删除一张后剩余 1 张且选中态清除',
        afterTwo.count === '1 张' && afterTwo.controlsHidden === true,
        JSON.stringify(afterTwo));

      const statesOne = await scanGalleryLeafStates();
      check('最后一张叶片仍可在预览中点选', statesOne.length === 1, JSON.stringify(statesOne));
      if (!statesOne.length) throw new Error('最后一张叶片无法在预览中点选');
      await clickPreviewPoint(statesOne[0]);
      await settle();
      await click('#galleryLayerDeleteBtn');
      await settle();
      const afterLast = await evaluate(`(() => ({
        count: document.getElementById('galleryCount').textContent,
        shuffleDisabled: document.getElementById('galleryShuffle').disabled,
        clearDisabled: document.getElementById('galleryClear').disabled,
        controlsHidden: document.getElementById('galleryLayerControls').hidden,
        materialCards: document.querySelectorAll('.upload-card.has-image').length,
        toast: document.getElementById('toast').textContent
      }))()`);
      check('删除最后一张后多叶画布为空并禁用相关按钮',
        afterLast.count === '0 张' && afterLast.shuffleDisabled === true && afterLast.clearDisabled === true
          && afterLast.controlsHidden === true,
        JSON.stringify(afterLast));
      check('删除最后一张的提示正确，四张亲本照片仍保留',
        afterLast.toast.includes('已移除这张母本叶片') && afterLast.materialCards === 4,
        JSON.stringify({ toast: afterLast.toast, materialCards: afterLast.materialCards }));

      const readded = await uploadGalleryFixtures([fixtures.gallery[0]], 1);
      check('删除完后再添加 1 张叶片可恢复正常展示',
        readded === 1 && await evaluate("document.getElementById('galleryCount').textContent === '1 张'"),
        String(readded));
      await click('#galleryClear');
      await settle();
      const cleared = await evaluate(`(() => ({
        count: document.getElementById('galleryCount').textContent,
        thumbnailNodes: document.querySelectorAll('#galleryThumbs, .gallery-thumbs, .gallery-thumb').length,
        shuffleDisabled: document.getElementById('galleryShuffle').disabled,
        clearDisabled: document.getElementById('galleryClear').disabled,
        controlsHidden: document.getElementById('galleryLayerControls').hidden,
        toast: document.getElementById('toast').textContent,
        dropAriaLabel: document.getElementById('galleryDrop').getAttribute('aria-label')
      }))()`);
      check('「清空照片」仍可批量清空并禁用相关按钮，侧栏无缩略图', cleared.count === '0 张' && cleared.thumbnailNodes === 0
        && cleared.shuffleDisabled && cleared.clearDisabled && cleared.controlsHidden === true, JSON.stringify(cleared));
      check('清空展厅提示正确', cleared.toast.includes('已清空多叶画布'), cleared.toast);
      check('清空后上传框可访问名称恢复为 0 张并使用新标题',
        typeof cleared.dropAriaLabel === 'string'
          && cleared.dropAriaLabel.includes('添加多张叶片照片')
          && cleared.dropAriaLabel.includes('当前 0 张')
          && !cleared.dropAriaLabel.includes('母本叶片'),
        cleared.dropAriaLabel);
      await click('#tab-material');
      const restored = await evaluate(`(() => ({
        materialCards: document.querySelectorAll('.upload-card.has-image').length,
        materialHidden: document.getElementById('panel-material').hidden,
        activeTab: document.querySelector('.tab.is-active')?.id
      }))()`);
      check('切回亲本画布后四张亲本照片仍保留且面板正常显示', restored.materialCards === 4 && restored.materialHidden === false && restored.activeTab === 'tab-material', JSON.stringify(restored));
    });

    // ---------------------------------------------------------------
    await test('11. 页面错误、控制台错误与离线请求', async () => {
      await sleep(400);
      const initErrors = await evaluate('window.__testErrors.slice()');
      check('页面错误（window error / unhandledrejection）为 0', initErrors.length === 0 && pageErrors.length === 0, JSON.stringify([...initErrors, ...pageErrors]));
      check('控制台错误为 0', consoleErrors.length === 0 && logErrors.length === 0, JSON.stringify([...consoleErrors, ...logErrors]));
      const external = requestedUrls.filter((url) => /^(https?|wss?):/i.test(url));
      check('没有发出任何 http(s)/ws 外部请求', external.length === 0, JSON.stringify(external));
      check('页面发出的请求均来自本地/内联资源', requestedUrls.every((url) => /^(file:|data:|blob:|about:)/i.test(url)), JSON.stringify(requestedUrls.slice(0, 8)));
      const saved = await evaluate(`({
        materialCards: document.querySelectorAll('.upload-card.has-image').length,
        title: document.title,
        exportLabel: document.getElementById('exportBtnLabel').textContent,
        activeTab: document.querySelector('.tab.is-active')?.id
      })`);
      check('测试结束时页面仍处于可用状态', saved.materialCards === 4 && saved.title === '植物亲本画报' && saved.exportLabel === '导出高清海报' && saved.activeTab === 'tab-material', JSON.stringify(saved));
    });
  } catch (error) {
    console.error('\n运行失败：', error && error.stack ? error.stack : error);
    exitCode = 1;
  } finally {
    try {
      if (client) client.close();
    } catch {
      // ignore
    }
    if (chrome.exitCode === null) {
      if (process.platform === 'win32') {
        spawnSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' });
      } else {
        try {
          chrome.kill('SIGKILL');
        } catch {
          // ignore
        }
      }
    }
    if (process.env.KEEP_TEST_ARTIFACTS === '1') {
      console.log(`\n临时目录已保留：${sandboxDir}`);
    } else {
      for (let attempt = 0; attempt < 6; attempt += 1) {
        try {
          await fs.rm(sandboxDir, { recursive: true, force: true, maxRetries: 2, retryDelay: 150 });
          break;
        } catch {
          await sleep(250);
        }
      }
    }
  }

  const passed = outcomes.filter((outcome) => outcome.ok).length;
  const failed = outcomes.length - passed;
  console.log(`\n汇总：${passed}/${outcomes.length} 项通过，${failed} 项失败。`);
  if (failed) {
    console.log('失败项：');
    for (const outcome of outcomes.filter((entry) => !entry.ok)) {
      console.log(`  - ${outcome.name}${outcome.detail ? `（${outcome.detail}）` : ''}`);
    }
    exitCode = 1;
  }
  process.exitCode = exitCode;
}

main().catch((error) => {
  console.error('回归测试无法启动：', error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
