#!/usr/bin/env node
// 本轮六项界面调整的定向回归：滑条删除但画布变换保留、放大预览布局/毛玻璃退出、
// 标注恢复按钮、旋转钮尺寸、Android 返回钩子；同时保存逐项验收截图。
// 运行：node tests/run-preview-tweaks.mjs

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
const BEFORE_POSTER = path.join(PROJECT_ROOT, 'backups', '亲本画报-预览交互与滑条删除前.html');
const ARTIFACTS = path.join(PROJECT_ROOT, 'test-artifacts');
const SHOTS = path.join(ARTIFACTS, '验收截图');
const fixtures = createFixtures();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const W = 1200;
const H = 2133;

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

async function main() {
  if (!existsSync(POSTER)) throw new Error(`找不到 ${POSTER}`);
  if (!existsSync(BEFORE_POSTER)) throw new Error(`找不到修改前备份 ${BEFORE_POSTER}`);
  await fs.mkdir(SHOTS, { recursive: true });
  const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), 'qinben-preview-tweaks-'));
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
    async function setViewport(width, height, mobile = false, dsf = 1) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dsf, mobile });
      await send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: mobile ? 5 : 1 });
      await settle();
    }
    async function navigate(url) {
      const previous = pageErrors.length;
      await send('Page.navigate', { url });
      await waitFor('页面加载', () => evaluate(`document.readyState === 'complete' && Boolean(document.getElementById('previewExpandBtn'))`), { timeoutMs: 20000 });
      await settle();
      if (pageErrors.length > previous) {
        // 导航期间的旧上下文销毁事件不算页面错误；由最终检查汇总真正异常。
      }
    }
    async function screenshot(name) {
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      await fs.writeFile(path.join(SHOTS, name), Buffer.from(shot.data, 'base64'));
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
    async function frameRect() {
      return evaluate(`(() => {
        const r = document.getElementById('posterFrame').getBoundingClientRect();
        return { left: r.left, top: r.top, width: r.width, height: r.height };
      })()`);
    }
    function worldToClient(rect, wx, wy) {
      return { x: rect.left + (wx / W) * rect.width, y: rect.top + (wy / H) * rect.height };
    }
    async function clickAt(point) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', buttons: 1, clickCount: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', buttons: 0, clickCount: 1 });
      await settle();
    }
    async function drag(start, end, steps = 4) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: start.x, y: start.y });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: start.x, y: start.y, button: 'left', buttons: 1, clickCount: 1 });
      for (let index = 1; index <= steps; index += 1) {
        const t = index / steps;
        await send('Input.dispatchMouseEvent', {
          type: 'mouseMoved',
          x: start.x + (end.x - start.x) * t,
          y: start.y + (end.y - start.y) * t,
          button: 'left',
          buttons: 1
        });
        await sleep(16);
      }
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: end.x, y: end.y, button: 'left', buttons: 0, clickCount: 1 });
      await settle();
    }
    async function mouseWheel(point, deltaY, modifiers = 0) {
      await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: point.x, y: point.y, deltaX: 0, deltaY, modifiers });
      await settle();
    }
    async function touchStart(point, id = 1) {
      await send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: point.x, y: point.y, id, radiusX: 1, radiusY: 1, force: 1 }]
      });
      await settle();
    }
    async function touchMove(point, id = 1) {
      await send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: point.x, y: point.y, id, radiusX: 1, radiusY: 1, force: 1 }]
      });
      await settle();
    }
    async function touchEnd() {
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await settle();
    }
    async function activeTabName() {
      return evaluate(`document.querySelector('.tab.is-active')?.dataset.tab || ''`);
    }
    async function performTouchSwipe(dx, dy = 0) {
      const point = await findSwipePoint();
      if (!point) throw new Error('未找到控制台空白滑动点');
      await touchStart(point);
      await touchMove({ x: point.x + dx, y: point.y + dy });
      const tab = await activeTabName();
      await touchEnd();
      return tab;
    }
    async function findConsolePoint(kind) {
      return evaluate(`(() => {
        const consoleEl = document.querySelector('.console');
        const rect = consoleEl.getBoundingClientRect();
        const blocked = (el) => !el || !consoleEl.contains(el)
          || Boolean(el.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""], .bg-selector'));
        if (${JSON.stringify(kind)} === 'blank') {
          const preferredIds = new Set(['consoleBody', 'consoleScroll', 'panel-material', 'panel-text', 'panel-bg', 'panel-gallery', 'panel-imprint']);
          for (let y = rect.top + 56; y < rect.bottom - 24; y += 10) {
            for (let x = rect.left + 8; x < rect.right - 8; x += 12) {
              const el = document.elementFromPoint(x, y);
              if (blocked(el)) continue;
              if (!preferredIds.has(el.id) && !el.classList.contains('console')) continue;
              return { x, y, tag: el.tagName, id: el.id, cls: String(el.className || '') };
            }
          }
          for (let y = rect.top + 56; y < rect.bottom - 24; y += 10) {
            for (let x = rect.left + 8; x < rect.right - 8; x += 12) {
              const el = document.elementFromPoint(x, y);
              if (blocked(el) || el.closest('button, .export-bar, canvas')) continue;
              return { x, y, tag: el.tagName, id: el.id, cls: String(el.className || '') };
            }
          }
          return null;
        }
        if (${JSON.stringify(kind)} === 'control') {
          const el = document.querySelector('#tab-material');
          const r = el.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2, tag: el.tagName, id: el.id };
        }
        return null;
      })()`);
    }
    async function findPointInSelector(selector) {
      return evaluate(`(() => {
        const root = document.querySelector(${JSON.stringify(selector)});
        if (!root) return null;
        const r = root.getBoundingClientRect();
        for (let y = r.top + 4; y < r.bottom - 4; y += 6) {
          for (let x = r.left + 4; x < r.right - 4; x += 8) {
            const el = document.elementFromPoint(x, y);
            if (!el || !root.contains(el)) continue;
            if (el.closest('input, textarea, select, button, [contenteditable="true"], [contenteditable=""]')) continue;
            return { x, y, tag: el.tagName, cls: String(el.className || ''), id: el.id || '' };
          }
        }
        return null;
      })()`);
    }
    async function findSwipePoint() {
      return evaluate(`(() => {
        const consoleEl = document.querySelector('.console');
        const r = consoleEl.getBoundingClientRect();
        const blocked = (el) => !el || !consoleEl.contains(el)
          || Boolean(el.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""], .bg-selector'));
        const xs = [];
        for (let x = r.left + 64; x <= r.right - 64; x += 18) xs.push(x);
        xs.sort((a, b) => Math.abs(a - (r.left + r.width / 2)) - Math.abs(b - (r.left + r.width / 2)));
        for (const x of xs) {
          for (let y = r.top + 58; y <= r.bottom - 30; y += 10) {
            const el = document.elementFromPoint(x, y);
            if (blocked(el)) continue;
            return { x, y, tag: el.tagName, id: el.id, cls: String(el.className || '') };
          }
        }
        return null;
      })()`);
    }
    async function clickTabByName(name) {
      const point = await evaluate(`(() => {
        const tab = document.querySelector('.tab[data-tab="' + ${JSON.stringify(name)} + '"]');
        const r = tab.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`);
      await clickAt(point);
      await settle();
    }
    async function dragMouse(start, end, steps = 5) {
      await drag(start, end, steps);
    }
    async function resetPhotoFromExpandedPreview() {
      await evaluate(`document.getElementById('previewExpandBtn').click()`);
      await waitFor('进入放大预览以恢复照片默认', () => evaluate(`document.getElementById('previewStage').classList.contains('is-preview-expanded')`), { timeoutMs: 5000 });
      await settle();
      const visible = await evaluate(`(() => {
        const controls = document.getElementById('photoLayerControls');
        const button = document.getElementById('photoLayerResetBtn');
        const r = button.getBoundingClientRect();
        return controls.hidden === false && r.width > 0 && r.height > 0;
      })()`);
      if (!visible) throw new Error('放大预览的照片恢复默认按钮不可见');
      await evaluate(`document.getElementById('photoLayerResetBtn').click()`);
      await settle();
      await evaluate(`document.getElementById('previewExpandBtn').click()`);
      await waitFor('关闭放大预览', () => evaluate(`!document.getElementById('previewStage').classList.contains('is-preview-expanded')`), { timeoutMs: 5000 });
      await settle();
    }
    // 选择框/手柄均为绿色描边；返回 overlay 上所有绿色像素的 CSS 像素包围盒。
    async function measureGreenBox(region = null) {
      return evaluate(`(() => {
        const c = document.getElementById('overlayCanvas');
        const rect = c.getBoundingClientRect();
        const dpr = c.width / rect.width;
        const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        const region = ${JSON.stringify(region)};
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, count = 0;
        for (let y = 0; y < c.height; y += 1) {
          const wy = (y / c.height) * ${H};
          if (region && (wy < region.y0 || wy > region.y1)) continue;
          for (let x = 0; x < c.width; x += 1) {
            const i = (y * c.width + x) * 4;
            const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
            if (a > 120 && g - r > 25 && g - b > 8) {
              const wx = (x / c.width) * ${W};
              if (region && (wx < region.x0 || wx > region.x1)) continue;
              count += 1;
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
        if (!count) return null;
        return {
          left: (minX / c.width) * ${W},
          top: (minY / c.height) * ${H},
          width: ((maxX - minX + 1) / c.width) * ${W},
          height: ((maxY - minY + 1) / c.height) * ${H},
          cssWidth: (maxX - minX + 1) / dpr,
          cssHeight: (maxY - minY + 1) / dpr,
          count
        };
      })()`);
    }
    // 选中对象时，旋转圆钮是最顶部的绿色像素簇；量取该簇最大水平跨度（CSS px）。
    async function measureTopRotateDiameter() {
      return evaluate(`(() => {
        const c = document.getElementById('overlayCanvas');
        const rect = c.getBoundingClientRect();
        const dpr = c.width / rect.width;
        const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        const rows = [];
        for (let y = 0; y < c.height; y += 1) {
          let first = -1, last = -1, count = 0;
          for (let x = 0; x < c.width; x += 1) {
            const i = (y * c.width + x) * 4;
            const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
            if (a > 120 && g - r > 25 && g - b > 8) {
              if (first < 0) first = x;
              last = x;
              count += 1;
            }
          }
          if (count > 0) rows.push({ span: (last - first + 1) / dpr, count });
        }
        if (!rows.length) return null;
        let maxSpan = 0;
        let seenWide = false;
        for (const row of rows) {
          if (row.span > 4) {
            seenWide = true;
            if (row.span > maxSpan) maxSpan = row.span;
          } else if (seenWide) {
            break;
          }
        }
        return { diameter: maxSpan };
      })()`);
    }

    // ===== 1. 桌面：亲本画布滑条删除，画布缩放/旋转/滚轮仍可用 =====
    await setViewport(1280, 900, false, 1);
    await navigate(pathToFileURL(POSTER).href);
    await uploadMaterial('mother', fixtures.mother);
    const panel = await evaluate(`(() => ({
      inspector: Boolean(document.getElementById('inspector')),
      insTitle: Boolean(document.getElementById('insTitle')),
      sliderList: Boolean(document.querySelector('#inspector .slider-list')),
      scaleRange: Boolean(document.getElementById('scaleRange')),
      scaleValue: Boolean(document.getElementById('scaleValue')),
      rotationRange: Boolean(document.getElementById('rotationRange')),
      rotationValue: Boolean(document.getElementById('rotationValue')),
      resetLayerBtn: Boolean(document.getElementById('resetLayerBtn')),
      photoReset: document.getElementById('photoLayerResetBtn').getAttribute('aria-label')
    }))()`);
    check('亲本画布属性面板整块与「母本照片」标题已删除；滑条、数字输入与恢复按钮均不存在',
      panel.inspector === false && panel.insTitle === false && !panel.sliderList
        && !panel.scaleRange && !panel.scaleValue && !panel.rotationRange && !panel.rotationValue
        && panel.resetLayerBtn === false,
      JSON.stringify(panel));
    const brand = await evaluate(`(() => {
      const title = document.querySelector('.brand-title');
      const copy = document.querySelector('.brand-copy');
      const topbar = document.querySelector('.topbar');
      const tr = title.getBoundingClientRect();
      const cr = copy.getBoundingClientRect();
      const br = topbar.getBoundingClientRect();
      return {
        title: title.textContent.trim(),
        brandSub: Boolean(document.querySelector('.brand-sub')),
        copyChildren: copy.children.length,
        titleHeight: tr.height,
        copyHeight: cr.height,
        titleInlineInTopbar: tr.top >= br.top && tr.bottom <= br.bottom,
        centered: Math.abs((tr.top + tr.bottom) / 2 - (br.top + br.bottom) / 2) <= 1.5,
        englishText: document.body.innerText.includes('BOTANICAL PARENT PICTORIAL')
      };
    })()`);
    check('顶部英文副标题已删除且不留空行：仅保留中文主标题，品牌区高度等于标题高度并垂直居中',
      brand.title === '植物亲本画报' && brand.brandSub === false && brand.copyChildren === 1
        && brand.copyHeight <= brand.titleHeight + 1 && brand.titleInlineInTopbar
        && brand.centered && brand.englishText === false,
      JSON.stringify(brand));
    await screenshot('02-亲本滑条-修改后-桌面.png');
    const initialBox = await measureGreenBox();
    const desktopRotate = await measureTopRotateDiameter();
    check('桌面亲本照片仍绘制四角缩放手柄与旋转圆钮，旋转圆钮视觉外径约 24px',
      Boolean(initialBox && desktopRotate) && Math.abs(desktopRotate.diameter - 24) <= 2.5,
      JSON.stringify({ initialBox, desktopRotate }));

    const motherCx = 0.56 * W;
    const motherCy = 0.365 * H;
    const motherW = 0.52 * W;
    const motherH = motherW * (320 / 420);
    let rect = await frameRect();
    const nw = worldToClient(rect, motherCx - motherW / 2, motherCy - motherH / 2);
    await drag(nw, { x: nw.x - 40, y: nw.y - 28 });
    const scaledBox = await measureGreenBox();
    check('画布拖角缩放仍可用：尺寸明显放大',
      Boolean(scaledBox) && scaledBox.width > initialBox.width + 20 && scaledBox.height > initialBox.height + 15,
      JSON.stringify({ initialBox, scaledBox }));
    await resetPhotoFromExpandedPreview();
    const resetBox = await measureGreenBox();
    check('放大预览照片「恢复默认」仍恢复位置/大小/旋转',
      Boolean(resetBox) && Math.abs(resetBox.width - initialBox.width) <= 1.5
        && Math.abs(resetBox.height - initialBox.height) <= 1.5
        && Math.abs(resetBox.left - initialBox.left) <= 1.5,
      JSON.stringify({ initialBox, resetBox }));

    rect = await frameRect();
    const rotateStart = worldToClient(rect, motherCx, motherCy - motherH / 2 - 60);
    const rotateEnd = worldToClient(rect, motherCx + motherH / 2 + 80, motherCy);
    await drag(rotateStart, rotateEnd);
    const rotatedBox = await measureGreenBox();
    check('画布旋转圆钮仍可用：旋转后选中框形状改变',
      Boolean(rotatedBox) && (Math.abs(rotatedBox.width - initialBox.width) > 8 || Math.abs(rotatedBox.height - initialBox.height) > 8),
      JSON.stringify({ initialBox, rotatedBox }));
    await screenshot('04-亲本缩放旋转仍可用.png');
    await resetPhotoFromExpandedPreview();

    rect = await frameRect();
    const photoCenter = worldToClient(rect, motherCx, motherCy);
    await mouseWheel(photoCenter, -240);
    const wheelBox = await measureGreenBox();
    await mouseWheel(photoCenter, 160, 8);
    const shiftWheelBox = await measureGreenBox();
    check('滚轮缩放与 Shift+滚轮旋转仍可用',
      Boolean(wheelBox && shiftWheelBox) && wheelBox.width > initialBox.width + 10
        && (Math.abs(shiftWheelBox.width - wheelBox.width) > 1 || Math.abs(shiftWheelBox.height - wheelBox.height) > 1),
      JSON.stringify({ initialBox, wheelBox, shiftWheelBox }));
    await resetPhotoFromExpandedPreview();

    // ===== 2. 放大预览布局、3. 毛玻璃点击退出 =====
    await evaluate(`document.getElementById('previewExpandBtn').click()`);
    await waitFor('进入放大预览', () => evaluate(`document.getElementById('previewStage').classList.contains('is-preview-expanded')`), { timeoutMs: 5000 });
    await settle();
    const expandedLayout = await evaluate(`(() => {
      const title = document.querySelector('.preview-expanded-title').getBoundingClientRect();
      const poster = document.getElementById('posterFrame').getBoundingClientRect();
      const stage = document.getElementById('previewStage').getBoundingClientRect();
      const body = document.querySelector('.stage.is-preview-expanded .stage-body').getBoundingClientRect();
      const wrap = document.getElementById('posterWrap').getBoundingClientRect();
      const head = document.querySelector('.stage.is-preview-expanded .stage-head').getBoundingClientRect();
      const tools = document.getElementById('previewTools').getBoundingClientRect();
      const box = (r) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height });
      return {
        gap: poster.top - title.bottom,
        leftDiff: Math.abs(poster.left - title.left),
        posterInside: poster.left >= stage.left - .5 && poster.right <= stage.right + .5 && poster.top >= stage.top - .5 && poster.bottom <= stage.bottom + .5,
        bodyTop: body.top,
        toolsInside: tools.top >= stage.top && tools.bottom <= stage.bottom + .5 && tools.right <= stage.right + .5,
        title: document.querySelector('.preview-expanded-title').textContent.trim(),
        rects: { title: box(title), poster: box(poster), stage: box(stage), body: box(body), wrap: box(wrap), head: box(head) }
      };
    })()`);
    check('放大预览：标题到海报间距收紧（约 6–12px）、左边缘对齐、海报与工具胶囊不溢出',
      expandedLayout.gap >= 2 && expandedLayout.gap <= 16 && expandedLayout.leftDiff <= 2
        && expandedLayout.posterInside && expandedLayout.toolsInside && expandedLayout.title === '放大预览',
      JSON.stringify(expandedLayout));
    await screenshot('07-放大预览布局-修改后-桌面.png');

    const titlePoint = await evaluate(`(() => {
      const r = document.querySelector('.preview-expanded-title').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await clickAt(titlePoint);
    const afterTitleClick = await evaluate(`document.getElementById('previewStage').classList.contains('is-preview-expanded')`);
    check('放大预览点击标题毛玻璃区域退出', afterTitleClick === false);

    await evaluate(`document.getElementById('previewExpandBtn').click()`);
    await waitFor('再次进入放大预览', () => evaluate(`document.getElementById('previewStage').classList.contains('is-preview-expanded')`), { timeoutMs: 5000 });
    await settle();
    const emptyGlassPoint = await evaluate(`(() => {
      const stage = document.getElementById('previewStage').getBoundingClientRect();
      const poster = document.getElementById('posterFrame').getBoundingClientRect();
      const x = stage.left + 6;
      const y = Math.min(stage.bottom - 40, poster.top + poster.height * 0.5);
      const target = document.elementFromPoint(x, y);
      return { x, y, target: target ? target.id || target.className : '' };
    })()`);
    await clickAt(emptyGlassPoint);
    const afterGlassClick = await evaluate(`document.getElementById('previewStage').classList.contains('is-preview-expanded')`);
    check('放大预览点击窗口空白毛玻璃退出', afterGlassClick === false, JSON.stringify(emptyGlassPoint));

    await evaluate(`document.getElementById('previewExpandBtn').click()`);
    await waitFor('第三次进入放大预览', () => evaluate(`document.getElementById('previewStage').classList.contains('is-preview-expanded')`), { timeoutMs: 5000 });
    await settle();
    rect = await frameRect();
    const posterCenter = worldToClient(rect, W / 2, H / 2);
    await clickAt(posterCenter);
    const stillExpanded = await evaluate(`document.getElementById('previewStage').classList.contains('is-preview-expanded')`);
    check('放大预览点击海报本体不退出', stillExpanded === true);
    const outsidePoint = await evaluate(`(() => {
      const stage = document.getElementById('previewStage').getBoundingClientRect();
      return { x: Math.max(2, stage.left / 2), y: Math.max(2, stage.top / 2) };
    })()`);
    await clickAt(outsidePoint);
    const afterBackdropClick = await evaluate(`document.getElementById('previewStage').classList.contains('is-preview-expanded')`);
    check('放大预览点击窗口外遮罩仍退出', afterBackdropClick === false);

    // ===== 4. 返回钩子 =====
    await evaluate(`document.getElementById('previewExpandBtn').click()`);
    await waitFor('第四次进入放大预览', () => evaluate(`document.getElementById('previewStage').classList.contains('is-preview-expanded')`), { timeoutMs: 5000 });
    await settle();
    const backResult = await evaluate(`(() => {
      const first = window.QinbenHandleBack();
      const expandedAfter = document.getElementById('previewStage').classList.contains('is-preview-expanded');
      const second = window.QinbenHandleBack();
      return { first, expandedAfter, second };
    })()`);
    check('QinbenHandleBack 在放大预览时消费返回键并退出放大，否则返回 false',
      backResult.first === true && backResult.expandedAfter === false && backResult.second === false,
      JSON.stringify(backResult));

    // ===== 5. 放大预览中的母本/父本标注恢复按钮 =====
    await evaluate(`document.getElementById('previewExpandBtn').click()`);
    await waitFor('进入放大预览做标注测试', () => evaluate(`document.getElementById('previewStage').classList.contains('is-preview-expanded')`), { timeoutMs: 5000 });
    await settle();
    rect = await frameRect();
    const motherLabelPoint = worldToClient(rect, 0.195 * W, 0.31 * H);
    await clickAt(motherLabelPoint);
    await settle();
    const labelState = await evaluate(`(() => {
      const controls = document.getElementById('labelLayerControls');
      const btn = document.getElementById('labelLayerResetBtn');
      const r = btn.getBoundingClientRect();
      const poster = document.getElementById('posterFrame').getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return {
        hidden: controls.hidden,
        groupLabel: controls.getAttribute('aria-label'),
        buttonText: btn.textContent.trim(),
        aria: btn.getAttribute('aria-label'),
        inside: r.width > 0 && r.height > 0 && r.left >= poster.left - .5 && r.right <= poster.right + .5 && r.top >= poster.top - .5 && r.bottom <= poster.bottom + .5,
        hitIsButton: Boolean(hit && (hit === btn || btn.contains(hit))),
        activeTab: document.querySelector('.tab.is-active').dataset.tab
      };
    })()`);
    check('放大预览选中母本标注后显示「恢复默认」按钮，位置在海报内且可点',
      labelState.hidden === false && labelState.groupLabel === '所选母本标注操作'
        && labelState.buttonText === '恢复默认' && labelState.inside && labelState.hitIsButton,
      JSON.stringify(labelState));
    await screenshot('13-标注恢复按钮-母本.png');
    await evaluate(`(() => {
      const input = document.querySelector('[data-text="motherName"]');
      input.value = '保留文案';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    const motherLabelBox = await measureGreenBox({ x0: 80, x1: 480, y0: 500, y1: 900 });
    const motherLabelFrame = await measureGreenBox({ x0: 60, x1: 500, y0: 480, y1: 920 });
    // 移动标注
    rect = await frameRect();
    const labelDragStart = worldToClient(rect, 0.195 * W, 0.31 * H);
    await drag(labelDragStart, { x: labelDragStart.x + 26, y: labelDragStart.y + 16 });
    const movedLabelBox = await measureGreenBox({ x0: 0, x1: 700, y0: 400, y1: 1100 });
    // 用四角手柄放大字号
    const labelCornerWorld = {
      x: (movedLabelBox && movedLabelBox.left) || motherLabelBox.left,
      y: (movedLabelBox && movedLabelBox.top) || motherLabelBox.top
    };
    rect = await frameRect();
    const labelCornerPoint = worldToClient(rect, labelCornerWorld.x, labelCornerWorld.y);
    await drag(labelCornerPoint, { x: labelCornerPoint.x + 26, y: labelCornerPoint.y + 20 });
    const scaledLabelBox = await measureGreenBox({ x0: 0, x1: 800, y0: 400, y1: 1200 });
    const resetPoint = await evaluate(`(() => {
      const r = document.getElementById('labelLayerResetBtn').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await clickAt(resetPoint);
    await settle();
    const restoredLabelBox = await measureGreenBox({ x0: 0, x1: 800, y0: 400, y1: 1200 });
    const textAfterReset = await evaluate(`document.querySelector('[data-text="motherName"]').value`);
    check('标注恢复默认只恢复选中标注的位置/字号，不改动已输入文案',
      Boolean(motherLabelBox && movedLabelBox && scaledLabelBox && restoredLabelBox)
        && (Math.abs(movedLabelBox.left - motherLabelBox.left) > 1 || Math.abs(movedLabelBox.top - motherLabelBox.top) > 1)
        && (Math.abs(scaledLabelBox.width - movedLabelBox.width) > 1.5 || Math.abs(scaledLabelBox.height - movedLabelBox.height) > 1.5)
        && Math.abs(restoredLabelBox.left - motherLabelBox.left) <= 2
        && Math.abs(restoredLabelBox.top - motherLabelBox.top) <= 2
        && Math.abs(restoredLabelBox.width - motherLabelBox.width) <= 2
        && textAfterReset === '保留文案',
      JSON.stringify({ motherLabelBox, movedLabelBox, scaledLabelBox, restoredLabelBox, textAfterReset }));
    await screenshot('15-母本恢复后.png');

    rect = await frameRect();
    const fatherLabelPoint = worldToClient(rect, 0.715 * W, 0.74 * H);
    await clickAt(fatherLabelPoint);
    await settle();
    const fatherState = await evaluate(`(() => {
      const controls = document.getElementById('labelLayerControls');
      const btn = document.getElementById('labelLayerResetBtn');
      const r = btn.getBoundingClientRect();
      return { hidden: controls.hidden, groupLabel: controls.getAttribute('aria-label'), visible: r.width > 0 && r.height > 0 };
    })()`);
    check('放大预览选中父本标注也显示恢复按钮', fatherState.hidden === false && fatherState.groupLabel === '所选父本标注操作' && fatherState.visible, JSON.stringify(fatherState));
    await screenshot('14-标注恢复按钮-父本.png');
    const fatherResetPoint = await evaluate(`(() => {
      const r = document.getElementById('labelLayerResetBtn').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await clickAt(fatherResetPoint);
    await settle();
    await screenshot('16-父本恢复后.png');
    await evaluate(`document.getElementById('previewExpandBtn').click()`);
    await settle();
    const hiddenAfterClose = await evaluate(`document.getElementById('labelLayerControls').hidden`);
    check('退出放大后标注恢复按钮隐藏', hiddenAfterClose === true);

    // ===== 6. 多叶画布旋转圆钮尺寸 =====
    await evaluate(`document.getElementById('tab-gallery').click()`);
    await settle();
    await uploadGallery([fixtures.gallery[0]]);
    await evaluate(`document.getElementById('tab-gallery').click()`);
    await settle();
    const leafPoint = await evaluate(`(() => {
      const overlay = document.getElementById('overlayCanvas');
      const rect = overlay.getBoundingClientRect();
      const fire = (type, target, x, y) => target.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', button: 0, buttons: type === 'pointerdown' ? 1 : 0
      }));
      for (let row = 6; row < 25; row += 1) {
        for (let column = 6; column < 25; column += 1) {
          const x = rect.left + (column / 25) * rect.width;
          const y = rect.top + (row / 25) * rect.height;
          fire('pointerdown', overlay, x, y);
          fire('pointerup', window, x, y);
          if (!document.getElementById('galleryLayerControls').hidden) return { x, y };
        }
      }
      return null;
    })()`);
    check('多叶画布可点选叶片并显示旋转手柄', Boolean(leafPoint), JSON.stringify(leafPoint));
    await settle();
    const galleryRotate = await measureTopRotateDiameter();
    check('多叶叶片旋转圆钮视觉外径约 24px（原 30px 的 80%）',
      Boolean(galleryRotate) && Math.abs(galleryRotate.diameter - 24) <= 2.5,
      JSON.stringify(galleryRotate));

    // ===== 手机视口：布局、毛玻璃点击、返回钩子与截图 =====
    await setViewport(390, 844, true, 2);
    await navigate(pathToFileURL(POSTER).href);
    await uploadMaterial('mother', fixtures.mother);
    await screenshot('03-亲本滑条-修改后-手机.png');
    await evaluate(`document.getElementById('previewExpandBtn').click()`);
    await waitFor('手机进入放大预览', () => evaluate(`document.getElementById('previewStage').classList.contains('is-preview-expanded')`), { timeoutMs: 5000 });
    await settle();
    const mobileLayout = await evaluate(`(() => {
      const title = document.querySelector('.preview-expanded-title').getBoundingClientRect();
      const poster = document.getElementById('posterFrame').getBoundingClientRect();
      const stage = document.getElementById('previewStage').getBoundingClientRect();
      const body = document.querySelector('.stage.is-preview-expanded .stage-body').getBoundingClientRect();
      const wrap = document.getElementById('posterWrap').getBoundingClientRect();
      const box = (r) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height });
      return {
        gap: poster.top - title.bottom,
        leftDiff: Math.abs(poster.left - title.left),
        inside: poster.left >= stage.left - .5 && poster.right <= stage.right + .5 && poster.top >= stage.top - .5 && poster.bottom <= stage.bottom + .5,
        viewport: { width: innerWidth, height: innerHeight, overflowX: document.documentElement.scrollWidth > innerWidth + 1 },
        rects: { title: box(title), poster: box(poster), stage: box(stage), body: box(body), wrap: box(wrap) }
      };
    })()`);
    check('手机放大预览：海报紧贴标题、左对齐、无溢出',
      mobileLayout.gap >= 2 && mobileLayout.gap <= 16 && mobileLayout.leftDiff <= 2
        && mobileLayout.inside && !mobileLayout.viewport.overflowX,
      JSON.stringify(mobileLayout));
    await screenshot('06-放大预览布局-修改后-手机.png');
    await screenshot('08-点击毛玻璃前-手机.png');
    await screenshot('10-返回键前-放大预览-手机.png');
    const mobileGlassPoint = await evaluate(`(() => {
      const stage = document.getElementById('previewStage').getBoundingClientRect();
      const poster = document.getElementById('posterFrame').getBoundingClientRect();
      const x = stage.left + stage.width * 0.5;
      const y = Math.max(stage.top + 8, poster.top - 4);
      return { x, y };
    })()`);
    await clickAt(mobileGlassPoint);
    const mobileCollapsed = await evaluate(`document.getElementById('previewStage').classList.contains('is-preview-expanded')`);
    check('手机点击放大窗口顶部空白毛玻璃退出', mobileCollapsed === false);
    await screenshot('09-点击毛玻璃后-手机.png');
    await evaluate(`document.getElementById('previewExpandBtn').click()`);
    await waitFor('手机再次进入放大预览', () => evaluate(`document.getElementById('previewStage').classList.contains('is-preview-expanded')`), { timeoutMs: 5000 });
    await settle();
    const mobileBack = await evaluate(`(() => {
      const first = window.QinbenHandleBack();
      return { first, expanded: document.getElementById('previewStage').classList.contains('is-preview-expanded') };
    })()`);
    check('手机尺寸下返回钩子退出放大预览', mobileBack.first === true && mobileBack.expanded === false, JSON.stringify(mobileBack));
    await screenshot('11-返回键后-退出放大-手机.png');
    const mobileHandle = await measureTopRotateDiameter();

    // 手机亲本画布旋转钮视觉尺寸（触屏 36px 的 80% = 28.8px）
    await evaluate(`document.getElementById('previewExpandBtn').click()`);
    await settle();
    const mobileExpandedHandle = await (async () => {
      await settle();
      return measureTopRotateDiameter();
    })();
    check('手机（触屏尺寸）旋转圆钮视觉外径约 28.8px（原 36px 的 80%）',
      Boolean(mobileExpandedHandle) && Math.abs(mobileExpandedHandle.diameter - 28.8) <= 2.5,
      JSON.stringify({ mobileHandle, mobileExpandedHandle }));

    if (await evaluate(`document.getElementById('previewStage').classList.contains('is-preview-expanded')`)) {
      await evaluate(`document.getElementById('previewExpandBtn').click()`);
      await waitFor('关闭放大预览以进行手势测试', () => evaluate(`!document.getElementById('previewStage').classList.contains('is-preview-expanded')`), { timeoutMs: 5000 });
      await settle();
    }

    // ===== 7. 长按 UI 文字不选中 =====
    const selectionStyles = await evaluate(`(() => {
      const read = (selector) => {
        const el = document.querySelector(selector);
        if (!el) return null;
        const cs = getComputedStyle(el);
        return { selector, userSelect: cs.userSelect, webkitUserSelect: cs.webkitUserSelect || '' };
      };
      const ui = ['.brand-title', '.tab', '#bgSliderName', '.card-title', '.card-edit']
        .map(read).filter(Boolean);
      const editable = ['[data-text="motherName"]', '#customBgCode']
        .map(read).filter(Boolean);
      const brand = document.querySelector('.brand-title');
      const uiEvent = new Event('selectstart', { bubbles: true, cancelable: true });
      const uiAllowed = brand.dispatchEvent(uiEvent);
      const input = document.querySelector('[data-text="motherName"]');
      const inputEvent = new Event('selectstart', { bubbles: true, cancelable: true });
      const inputAllowed = input.dispatchEvent(inputEvent);
      input.focus();
      input.setSelectionRange(0, Math.min(2, input.value.length));
      return {
        ui, editable, uiAllowed, inputAllowed,
        selectedLength: input.selectionEnd - input.selectionStart
      };
    })()`);
    check('长按/拖动 UI 文字不被选中：标题/栏目/按钮/卡片/背景标签 user-select 均为 none；输入框与 textarea 仍为 text 且可选择',
      selectionStyles.ui.length >= 5 && selectionStyles.ui.every((item) => item.userSelect === 'none')
        && selectionStyles.editable.length === 2 && selectionStyles.editable.every((item) => item.userSelect === 'text')
        && selectionStyles.uiAllowed === false && selectionStyles.inputAllowed === true
        && selectionStyles.selectedLength === 2,
      JSON.stringify(selectionStyles));
    await screenshot('19-长按文字不选中-手机.png');

    // ===== 8. 五栏目滑动切栏 =====
    await clickTabByName('material');
    const swipeStartTab = await activeTabName();
    const swipeBlankPoint = await findConsolePoint('blank');
    check('手机控制台存在可滑动空白点且初始在亲本画布',
      swipeStartTab === 'material' && Boolean(swipeBlankPoint),
      JSON.stringify({ swipeStartTab, swipeBlankPoint }));
    await screenshot('20-切栏滑动前-手机.png');
    await touchStart(swipeBlankPoint);
    await touchMove({ x: swipeBlankPoint.x + 26, y: swipeBlankPoint.y });
    const immediateBlankTab = await activeTabName();
    check('空白处识别到横向滑动后立即切换（未松手，首尾循环从亲本画布到母本拓印）',
      immediateBlankTab === 'imprint', immediateBlankTab);
    await touchMove({ x: swipeBlankPoint.x + 90, y: swipeBlankPoint.y });
    const sameGestureTab = await activeTabName();
    check('同一连续滑动只切换一个栏目', sameGestureTab === 'imprint', sameGestureTab);
    await touchEnd();
    await settle();

    await clickTabByName('material');
    const swipePoint = await findSwipePoint();
    await touchStart(swipePoint);
    await touchMove({ x: swipePoint.x - 26, y: swipePoint.y });
    const immediateSwipeTab = await activeTabName();
    check('控件/卡片起点识别到横向滑动后立即切换（未松手已从亲本画布到文案）',
      immediateSwipeTab === 'text', JSON.stringify({ swipePoint, immediateSwipeTab }));
    await screenshot('21-切栏滑动后-手机.png');
    await touchEnd();
    await settle();

    const leftSequence = [];
    for (const expected of ['bg', 'gallery', 'imprint', 'material']) {
      leftSequence.push(await performTouchSwipe(-46));
    }
    check('继续左滑依次经过背景/多叶画布/母本拓印并首尾循环回亲本画布',
      leftSequence.join(',') === 'bg,gallery,imprint,material', leftSequence.join(','));
    const rightWrap = await performTouchSwipe(46);
    check('亲本画布右滑首尾循环到母本拓印', rightWrap === 'imprint', rightWrap);
    const rightSequence = [];
    for (const expected of ['gallery', 'bg', 'text', 'material']) {
      rightSequence.push(await performTouchSwipe(46));
    }
    check('右滑逐级返回亲本画布', rightSequence.join(',') === 'gallery,bg,text,material', rightSequence.join(','));

    // 控件起点：栏目按钮
    await clickTabByName('material');
    const buttonSwipePoint = await evaluate(`(() => {
      const r = document.getElementById('tab-material').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await touchStart(buttonSwipePoint);
    await touchMove({ x: buttonSwipePoint.x - 30, y: buttonSwipePoint.y });
    const afterButtonMove = await activeTabName();
    await touchEnd();
    await settle();
    const afterButtonEnd = await activeTabName();
    check('按在栏目按钮上横向滑动也能切栏目，松手不会触发原按钮把栏目切回去',
      afterButtonMove === 'text' && afterButtonEnd === 'text',
      JSON.stringify({ afterButtonMove, afterButtonEnd }));

    // 控件起点：上传按钮，验证不误打开导入弹层
    await clickTabByName('material');
    const uploadSwipePoint = await evaluate(`(() => {
      const el = document.querySelector('.upload-card[data-layer="mother"] [data-card-action="select"]');
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await touchStart(uploadSwipePoint);
    await touchMove({ x: uploadSwipePoint.x - 30, y: uploadSwipePoint.y });
    const afterUploadMove = await activeTabName();
    await touchEnd();
    await settle();
    const uploadSwipeResult = await evaluate(`({
      tab: document.querySelector('.tab.is-active')?.dataset.tab || '',
      dialogOpen: Boolean(document.getElementById('importDialog')?.open)
    })`);
    check('按在上传卡片按钮上横向滑动也能切栏目，且不会误打开导入弹层',
      afterUploadMove === 'text' && uploadSwipeResult.tab === 'text' && uploadSwipeResult.dialogOpen === false,
      JSON.stringify({ afterUploadMove, uploadSwipeResult }));

    // 内容卡片起点：自定义背景卡片非输入区域
    await clickTabByName('bg');
    const customCardPoint = await findPointInSelector('#customBgPanel');
    let customCardTab = null;
    if (customCardPoint) {
      await touchStart(customCardPoint);
      await touchMove({ x: customCardPoint.x - 30, y: customCardPoint.y });
      customCardTab = await activeTabName();
      await touchEnd();
      await settle();
    }
    check('按在内容卡片（自定义背景卡片非输入区）上横向滑动也切栏目',
      Boolean(customCardPoint) && customCardTab === 'gallery',
      JSON.stringify({ customCardPoint, customCardTab }));

    // 文本输入框内部不切栏目
    await clickTabByName('text');
    const inputSwipePoint = await evaluate(`(() => {
      const el = document.querySelector('[data-text="motherName"]');
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await touchStart(inputSwipePoint);
    await touchMove({ x: inputSwipePoint.x - 30, y: inputSwipePoint.y });
    const afterInputMove = await activeTabName();
    await touchEnd();
    await settle();
    check('文本输入框内部横向拖动保留文字编辑，不切换栏目', afterInputMove === 'text', afterInputMove);

    // 纵向滚动与短抖动不切栏目
    await setViewport(390, 568, true, 2);
    await clickTabByName('material');
    const verticalPoint = await findConsolePoint('blank');
    await evaluate(`(() => {
      window.__lastTouchMovePrevented = null;
      window.__verticalTouchRecorder = (event) => { window.__lastTouchMovePrevented = event.defaultPrevented; };
      window.addEventListener('touchmove', window.__verticalTouchRecorder, true);
      return true;
    })()`);
    await touchStart(verticalPoint);
    await touchMove({ x: verticalPoint.x + 2, y: verticalPoint.y + 70 });
    const afterVerticalMove = await activeTabName();
    const verticalTouchPrevented = await evaluate(`window.__lastTouchMovePrevented`);
    await touchEnd();
    await settle();
    const jitterPoint = await findConsolePoint('blank');
    await touchStart(jitterPoint);
    await touchMove({ x: jitterPoint.x + 8, y: jitterPoint.y + 1 });
    const afterJitterMove = await activeTabName();
    await touchEnd();
    await settle();
    const consoleTouchAction = await evaluate(`getComputedStyle(document.querySelector('.console')).touchAction`);
    await evaluate(`(() => {
      window.removeEventListener('touchmove', window.__verticalTouchRecorder, true);
      delete window.__verticalTouchRecorder;
      delete window.__lastTouchMovePrevented;
      return true;
    })()`);
    check('空白处纵向拖动与小于识别距离的抖动不切换栏目，竖向触摸未被 preventDefault 且保留 pan-y',
      afterVerticalMove === 'material' && afterJitterMove === 'material'
        && verticalTouchPrevented === false && consoleTouchAction === 'pan-y',
      JSON.stringify({ afterVerticalMove, afterJitterMove, verticalTouchPrevented, consoleTouchAction }));
    await setViewport(390, 844, true, 2);

    // 真机上手指略斜向移动时，浏览器会在旧 18px 阈值前接管 pan-y。
    // 新触摸路径应在 (14, 9) 就锁定横向、阻止系统滚动并立即切栏。
    await clickTabByName('material');
    const diagonalPoint = await findConsolePoint('blank');
    await touchStart(diagonalPoint);
    await touchMove({ x: diagonalPoint.x + 14, y: diagonalPoint.y + 9 });
    const afterDiagonalMove = await activeTabName();
    await touchMove({ x: diagonalPoint.x + 26, y: diagonalPoint.y + 11 });
    const afterDiagonalMore = await activeTabName();
    await touchEnd();
    await settle();
    check('略斜向的横向滑动在 12px 方向锁定后立即切栏，且同一手势只切一次',
      afterDiagonalMove === 'imprint' && afterDiagonalMore === 'imprint',
      JSON.stringify({ afterDiagonalMove, afterDiagonalMore, diagonalPoint }));

    // ===== 9. 背景栏横幅滑动选风格 =====
    await clickTabByName('bg');
    const bannerGeometry = await evaluate(`(() => {
      const track = document.getElementById('bgSelectorTrack').getBoundingClientRect();
      const banner = document.getElementById('bgBanner').getBoundingClientRect();
      const slider = document.getElementById('bgSlider');
      return {
        left: track.left,
        width: track.width,
        y: banner.top + banner.height / 2,
        name: document.getElementById('bgSliderName').textContent.trim(),
        value: slider.getAttribute('aria-valuenow')
      };
    })()`);
    await screenshot('22-背景横幅拖动前-手机.png');
    await touchStart({ x: bannerGeometry.left + bannerGeometry.width * 0.125, y: bannerGeometry.y });
    await touchMove({ x: bannerGeometry.left + bannerGeometry.width * 0.5, y: bannerGeometry.y });
    const midBanner = await evaluate(`(() => {
      const slider = document.getElementById('bgSlider');
      const matrixMatch = /translateX\\(([-\\d.]+)%\\)/.exec(slider.style.transform || '');
      return {
        transform: slider.style.transform,
        offset: matrixMatch ? Number(matrixMatch[1]) / 100 : null,
        name: document.getElementById('bgSliderName').textContent.trim(),
        value: slider.getAttribute('aria-valuenow'),
        tab: document.querySelector('.tab.is-active')?.dataset.tab || ''
      };
    })()`);
    await screenshot('23-背景横幅拖动中-手机.png');
    await touchMove({ x: bannerGeometry.left + bannerGeometry.width * 0.875, y: bannerGeometry.y });
    await touchEnd();
    await settle();
    const endBanner = await evaluate(`(() => {
      const slider = document.getElementById('bgSlider');
      return {
        transform: slider.style.transform,
        name: document.getElementById('bgSliderName').textContent.trim(),
        value: slider.getAttribute('aria-valuenow'),
        tab: document.querySelector('.tab.is-active')?.dataset.tab || ''
      };
    })()`);
    check('背景栏四格横幅按住左右滑动：拖动中上方标签连续跟随（非整数档位）并更新背景预览，松手吸附到最近风格',
      midBanner.offset !== null && Math.abs(midBanner.offset - 1.5) <= 0.2
        && midBanner.name === '实验蓝晒' && midBanner.tab === 'bg'
        && endBanner.name === '赛博朋克' && endBanner.value === '4' && endBanner.tab === 'bg',
      JSON.stringify({ bannerGeometry, midBanner, endBanner }));
    await screenshot('24-背景横幅拖动后-手机.png');
    const bannerClickPoint = await evaluate(`(() => {
      const item = document.querySelectorAll('.bg-banner-item')[1].getBoundingClientRect();
      return { x: item.left + item.width / 2, y: item.top + item.height / 2 };
    })()`);
    await clickAt(bannerClickPoint);
    await settle();
    const clickedBannerName = await evaluate(`(() => ({
      name: document.getElementById('bgSliderName').textContent.trim(),
      tab: document.querySelector('.tab.is-active')?.dataset.tab || ''
    }))()`);
    check('背景横幅单击仍可选中对应风格，且横幅交互不切换栏目',
      clickedBannerName.name === '暗黑丝绒' && clickedBannerName.tab === 'bg',
      JSON.stringify(clickedBannerName));

    // ===== 10. 桌面鼠标左键横向拖动 =====
    await setViewport(1280, 900, false, 1);
    await navigate(pathToFileURL(POSTER).href);
    await settle();
    const desktopBlankPoint = await findConsolePoint('blank');
    await drag(desktopBlankPoint, { x: desktopBlankPoint.x - 60, y: desktopBlankPoint.y });
    const desktopBlankTab = await activeTabName();
    await clickTabByName('material');
    const desktopButtonPoint = await evaluate(`(() => {
      const r = document.getElementById('tab-material').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await drag(desktopButtonPoint, { x: desktopButtonPoint.x - 45, y: desktopButtonPoint.y });
    const desktopButtonTab = await activeTabName();
    check('桌面鼠标左键在控制台空白处与栏目按钮上横向拖动也能切栏目',
      Boolean(desktopBlankPoint) && desktopBlankTab === 'text' && desktopButtonTab === 'text',
      JSON.stringify({ desktopBlankPoint, desktopBlankTab, desktopButtonTab }));

    // ===== 11. 母本拓印三个导入框读取提示 =====
    await setViewport(390, 844, true, 2);
    await navigate(pathToFileURL(POSTER).href);
    await clickTabByName('imprint');
    await waitFor('母本拓印三个空闲导入框', () => evaluate(`document.querySelectorAll('#imprintGrid .imprint-quick-import').length === 3`), { timeoutMs: 10000 });
    await settle();
    const idleImprint = await evaluate(`(() => {
      const buttons = [...document.querySelectorAll('#imprintGrid .imprint-quick-import')];
      return {
        count: buttons.length,
        labels: buttons.map((button) => {
          const label = button.querySelector('.imprint-quick-import-label');
          return { text: label ? label.textContent : null, hidden: label ? label.hidden : null };
        }),
        ariaBusy: buttons.map((button) => button.getAttribute('aria-busy')),
        disabled: buttons.map((button) => button.disabled)
      };
    })()`);
    check('母本拓印空闲时三个导入框只显示加号，不新增常驻提示',
      idleImprint.count === 3
        && idleImprint.labels.every((label) => label.hidden === true && label.text === '')
        && idleImprint.ariaBusy.every((value) => value === 'false')
        && idleImprint.disabled.every((value) => value === false),
      JSON.stringify(idleImprint));
    await screenshot('25-母本拓印导入框-空闲-手机.png');

    await evaluate(`(() => {
      window.__QinbenDisableImportWorker = true;
      window.__origImprintToBlob = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
        const target = this;
        const args = arguments;
        setTimeout(() => window.__origImprintToBlob.apply(target, args), 400);
      };
      window.__origImprintInputClick = HTMLInputElement.prototype.click;
      HTMLInputElement.prototype.click = function () {
        window.__imprintPickerClicked = this.id;
      };
      const buttons = [...document.querySelectorAll('#imprintGrid .imprint-quick-import')];
      buttons[2].click();
      return true;
    })()`);
    const imprintFiles = fixtures.gallery.map((fixture) => fileExpression(fixture)).join(', ');
    await evaluate(`(() => {
      const input = document.getElementById('imprintQuickFileInput');
      const transfer = new DataTransfer();
      [${imprintFiles}].forEach((file) => transfer.items.add(file));
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    await waitFor('母本拓印读取提示出现', () => evaluate(`(() => {
      const buttons = [...document.querySelectorAll('#imprintGrid .imprint-quick-import')];
      const label = buttons[2] && buttons[2].querySelector('.imprint-quick-import-label');
      return buttons.length === 3 && label && !label.hidden && /正在读取照片|读取 \\d+ \\/ 3/.test(label.textContent);
    })()`), { timeoutMs: 6000, intervalMs: 30 });
    const busyImprint = await evaluate(`(() => {
      const buttons = [...document.querySelectorAll('#imprintGrid .imprint-quick-import')];
      return {
        count: buttons.length,
        origin: window.__imprintPickerClicked,
        disabled: buttons.map((button) => button.disabled),
        ariaBusy: buttons.map((button) => button.getAttribute('aria-busy')),
        ariaLabels: buttons.map((button) => button.getAttribute('aria-label')),
        labels: buttons.map((button) => {
          const label = button.querySelector('.imprint-quick-import-label');
          return { text: label ? label.textContent : '', hidden: label ? label.hidden : null };
        })
      };
    })()`);
    check('读取照片时只有发起导入的第三个空框显示进度，其余两个保持加号并禁用',
      busyImprint.count === 3
        && busyImprint.origin === 'imprintQuickFileInput'
        && busyImprint.disabled.every(Boolean)
        && busyImprint.ariaBusy[0] === 'false'
        && busyImprint.ariaBusy[1] === 'false'
        && busyImprint.ariaBusy[2] === 'true'
        && busyImprint.labels.slice(0, 2).every((label) => label.hidden === true && label.text === '')
        && busyImprint.labels[2].hidden === false
        && /正在读取照片|读取 \d+ \/ 3/.test(busyImprint.labels[2].text)
        && busyImprint.ariaLabels.slice(0, 2).every((label) => label === '导入母本照片，可多选')
        && /正在读取照片|读取 \d+ \/ 3/.test(busyImprint.ariaLabels[2]),
      JSON.stringify(busyImprint));
    await screenshot('26-母本拓印读取中-手机.png');
    await waitFor('母本拓印读取进度推进到 2/3', () => evaluate(`(() => {
      const buttons = [...document.querySelectorAll('#imprintGrid .imprint-quick-import')];
      const label = buttons[2] && buttons[2].querySelector('.imprint-quick-import-label');
      return buttons.length === 3 && label && !label.hidden && label.textContent.includes('读取 2 / 3');
    })()`), { timeoutMs: 10000, intervalMs: 30 });
    const progressImprint = await evaluate(`(() => {
      const buttons = [...document.querySelectorAll('#imprintGrid .imprint-quick-import')];
      const labels = buttons.map((button) => button.querySelector('.imprint-quick-import-label'));
      return {
        onlyThird: buttons.length === 3 && labels[0].hidden && labels[1].hidden
          && labels[2].textContent === '读取 2 / 3…',
        ariaBusy: buttons.map((button) => button.getAttribute('aria-busy'))
      };
    })()`);
    check('读取进度推进时只有发起框更新为「读取 2 / 3…」',
      progressImprint.onlyThird === true
        && progressImprint.ariaBusy[0] === 'false'
        && progressImprint.ariaBusy[1] === 'false'
        && progressImprint.ariaBusy[2] === 'true',
      JSON.stringify(progressImprint));
    await waitFor('母本拓印导入完成', () => evaluate(`document.querySelectorAll('#imprintGrid .imprint-card').length === 3 && document.querySelectorAll('#imprintGrid .imprint-quick-import').length === 0`), { timeoutMs: 20000, intervalMs: 50 });
    await evaluate(`(() => {
      if (window.__origImprintToBlob) {
        HTMLCanvasElement.prototype.toBlob = window.__origImprintToBlob;
        delete window.__origImprintToBlob;
      }
      if (window.__origImprintInputClick) {
        HTMLInputElement.prototype.click = window.__origImprintInputClick;
        delete window.__origImprintInputClick;
      }
      window.__QinbenDisableImportWorker = false;
      delete window.__imprintPickerClicked;
      return true;
    })()`);
    await settle();
    const completedImprint = await evaluate(`({
      cards: document.querySelectorAll('#imprintGrid .imprint-card').length,
      quickButtons: document.querySelectorAll('#imprintGrid .imprint-quick-import').length,
      toast: document.getElementById('toast').textContent.trim()
    })`);
    check('母本拓印导入完成后提示消失并显示三张照片',
      completedImprint.cards === 3 && completedImprint.quickButtons === 0
        && completedImprint.toast.includes('已导入 3 张母本照片')
        && !completedImprint.toast.includes('读取'),
      JSON.stringify(completedImprint));
    await screenshot('27-母本拓印读取完成-手机.png');

    // 从「所有母本照片」弹窗导入时，进度只属于弹窗导入格，底部主栏不显示进度。
    await navigate(pathToFileURL(POSTER).href);
    await evaluate(`new Promise((resolve) => {
      const request = indexedDB.deleteDatabase('anthurium-poster-imprints');
      request.onsuccess = () => resolve(true);
      request.onerror = () => resolve(true);
      request.onblocked = () => resolve(true);
    })`);
    await navigate(pathToFileURL(POSTER).href);
    await clickTabByName('imprint');
    await waitFor('母本拓印三个空闲导入框（弹窗进度用例）', () => evaluate(`document.querySelectorAll('#imprintGrid .imprint-quick-import').length === 3`), { timeoutMs: 10000 });
    await evaluate(`(() => {
      window.__QinbenDisableImportWorker = true;
      window.__origImprintToBlob = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
        const target = this;
        const args = arguments;
        setTimeout(() => window.__origImprintToBlob.apply(target, args), 400);
      };
      window.__origImprintInputClick = HTMLInputElement.prototype.click;
      HTMLInputElement.prototype.click = function () {
        window.__imprintPickerClicked = this.id;
      };
      document.getElementById('imprintExpandBtn').click();
      return true;
    })()`);
    await waitFor('所有母本照片弹窗打开', () => evaluate(`Boolean(document.getElementById('imprintViewerDialog')?.open)`), { timeoutMs: 5000 });
    await evaluate(`document.getElementById('imprintImportBtn').click()`);
    await evaluate(`(() => {
      const input = document.getElementById('imprintImportFileInput');
      const transfer = new DataTransfer();
      transfer.items.add(${fileExpression(fixtures.gallery[0])});
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    await waitFor('弹窗导入格显示读取进度', () => evaluate(`(() => {
      const label = document.querySelector('#imprintImportBtn .imprint-import-label');
      return Boolean(label && /正在读取照片|读取 \\d+ \\/ 1|读取照片/.test(label.textContent));
    })()`), { timeoutMs: 6000, intervalMs: 30 });
    const viewerImportBusy = await evaluate(`(() => {
      const quick = [...document.querySelectorAll('#imprintGrid .imprint-quick-import')];
      const modalLabel = document.querySelector('#imprintImportBtn .imprint-import-label');
      return {
        quickCount: quick.length,
        quickBusy: quick.map((button) => button.getAttribute('aria-busy')),
        quickLabels: quick.map((button) => {
          const label = button.querySelector('.imprint-quick-import-label');
          return { text: label ? label.textContent : null, hidden: label ? label.hidden : null };
        }),
        modalText: modalLabel ? modalLabel.textContent : '',
        picker: window.__imprintPickerClicked
      };
    })()`);
    check('弹窗导入时只有弹窗导入格显示进度，底部主栏三个空框保持加号',
      viewerImportBusy.picker === 'imprintImportFileInput'
        && viewerImportBusy.quickCount === 3
        && viewerImportBusy.quickBusy.every((value) => value === 'false')
        && viewerImportBusy.quickLabels.every((label) => label.hidden === true && label.text === '')
        && /正在读取照片|读取 \d+ \/ 1|读取照片/.test(viewerImportBusy.modalText),
      JSON.stringify(viewerImportBusy));
    await waitFor('弹窗导入完成并关闭前恢复', () => evaluate(`(() => {
      const card = document.getElementById('imprintViewerDialog')?.querySelector('.imprint-gallery-card');
      return Boolean(card && !document.getElementById('imprintImportBtn')?.disabled);
    })()`), { timeoutMs: 15000, intervalMs: 50 });
    await evaluate(`(() => {
      if (window.__origImprintToBlob) {
        HTMLCanvasElement.prototype.toBlob = window.__origImprintToBlob;
        delete window.__origImprintToBlob;
      }
      if (window.__origImprintInputClick) {
        HTMLInputElement.prototype.click = window.__origImprintInputClick;
        delete window.__origImprintInputClick;
      }
      window.__QinbenDisableImportWorker = false;
      delete window.__imprintPickerClicked;
      return true;
    })()`);

    // ===== 修改前对比截图（备份 HTML） =====
    await setViewport(1280, 900, false, 1);
    await navigate(pathToFileURL(BEFORE_POSTER).href);
    await uploadMaterial('mother', fixtures.mother);
    await screenshot('01-亲本滑条-修改前-桌面.png');
    await screenshot('17-旋转按钮-修改前.png');
    await setViewport(390, 844, true, 2);
    await navigate(pathToFileURL(BEFORE_POSTER).href);
    await uploadMaterial('mother', fixtures.mother);
    await evaluate(`document.getElementById('previewExpandBtn').click()`);
    await waitFor('备份页进入放大预览', () => evaluate(`document.getElementById('previewStage').classList.contains('is-preview-expanded')`), { timeoutMs: 5000 });
    await settle();
    await screenshot('05-放大预览布局-修改前-手机.png');

    // 新页面桌面旋转按钮截图（修改后）
    await setViewport(1280, 900, false, 1);
    await navigate(pathToFileURL(POSTER).href);
    await uploadMaterial('mother', fixtures.mother);
    await screenshot('18-旋转按钮-修改后.png');

    // 统一错误检查
    const testErrors = await evaluate(`window.__testErrors || []`);
    check('页面错误、控制台错误、日志错误与外部请求均为 0',
      pageErrors.length === 0 && consoleErrors.length === 0 && logErrors.length === 0
        && externalRequests.length === 0 && testErrors.length === 0,
      JSON.stringify({ pageErrors, consoleErrors, logErrors, externalRequests, testErrors }));
  } finally {
    if (client) client.close();
    if (chrome.exitCode === null) chrome.kill();
    await sleep(400);
    await fs.rm(sandbox, { recursive: true, force: true }).catch(() => {});
  }

  const failed = results.filter((result) => !result.ok);
  console.log('\n========================================');
  console.log(`汇总：${results.length - failed.length}/${results.length} 项通过，${failed.length} 项失败。`);
  if (failed.length) {
    for (const item of failed) console.log(`FAILED: ${item.name} — ${item.detail}`);
  }
  process.exitCode = failed.length ? 1 : 0;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
