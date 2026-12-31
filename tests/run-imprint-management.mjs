#!/usr/bin/env node
// 母本拓印管理定向回归：返回键分层关闭、图库式选择弹层、批量删除/拖动选择、主档案去重。
// 运行：node tests/run-imprint-management.mjs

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

function fileExpression(fixture) {
  return `new File([Uint8Array.from(atob(${JSON.stringify(fixture.base64)}), (char) => char.charCodeAt(0))], ${JSON.stringify(fixture.name)}, { type: ${JSON.stringify(fixture.type)} })`;
}

async function waitFor(description, probe, { timeoutMs = 20000, intervalMs = 80 } = {}) {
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
  const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), 'qinben-imprint-management-'));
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
    const pageErrors = [];
    const consoleErrors = [];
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
    async function navigate() {
      await send('Page.navigate', { url: pathToFileURL(POSTER).href });
      await waitFor('页面加载', () => evaluate(`document.readyState === 'complete' && Boolean(document.getElementById('previewExpandBtn'))`), { timeoutMs: 20000 });
      await settle();
    }
    async function clearArchiveAndReload() {
      await evaluate(`new Promise((resolve) => {
        try {
          const request = indexedDB.deleteDatabase('anthurium-poster-imprints');
          request.onsuccess = () => resolve(true);
          request.onerror = () => resolve(true);
          request.onblocked = () => resolve(true);
          setTimeout(() => resolve(true), 1500);
        } catch (error) { resolve(true); }
      })`);
      await navigate();
    }
    async function clearToast() {
      await evaluate(`(() => {
        const toast = document.getElementById('toast');
        toast.textContent = '';
        toast.classList.remove('is-visible');
        return true;
      })()`);
    }
    async function waitToast(pattern, timeoutMs = 15000) {
      return waitFor(`Toast ${pattern}`, () => evaluate(`(() => {
        const toast = document.getElementById('toast');
        const text = toast.textContent || '';
        return toast.classList.contains('is-visible') && ${pattern}.test(text) ? text : '';
      })()`), { timeoutMs });
    }
    async function waitImprintCards(count, timeoutMs = 25000) {
      await waitFor(`拓印主栏 ${count} 张`, () => evaluate(`document.querySelectorAll('#imprintGrid .imprint-card').length === ${count}`), { timeoutMs });
      await settle();
    }
    async function importQuick(fixtureList) {
      const files = fixtureList.map((fixture) => fileExpression(fixture)).join(', ');
      await evaluate(`(() => {
        const input = document.getElementById('imprintQuickFileInput');
        const transfer = new DataTransfer();
        [${files}].forEach((file) => transfer.items.add(file));
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
    }
    async function importViewer(fixtureList) {
      const files = fixtureList.map((fixture) => fileExpression(fixture)).join(', ');
      await evaluate(`(() => {
        const input = document.getElementById('imprintImportFileInput');
        const transfer = new DataTransfer();
        [${files}].forEach((file) => transfer.items.add(file));
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
    }
    async function openViewer() {
      await evaluate(`(() => {
        const tab = document.querySelector('.tab[data-tab="imprint"]');
        if (tab) tab.click();
        document.getElementById('imprintExpandBtn').click();
        return true;
      })()`);
      await waitFor('所有母本照片弹窗打开', () => evaluate(`Boolean(document.getElementById('imprintViewerDialog')?.open)`), { timeoutMs: 5000 });
      await settle();
    }
    async function waitViewerIdle(timeoutMs = 25000) {
      await waitFor('母本照片图库空闲', () => evaluate(`(() => {
        const dialog = document.getElementById('imprintViewerDialog');
        const tile = document.getElementById('imprintImportBtn');
        return Boolean(dialog && dialog.open && (!tile || !tile.disabled));
      })()`), { timeoutMs });
      await settle();
    }
    async function clickGroupByName(name) {
      const clicked = await evaluate(`(() => {
        const button = [...document.querySelectorAll('#imprintViewerBody .imprint-group-select')]
          .find((entry) => entry.textContent === ${JSON.stringify(name)});
        if (!button) return false;
        button.click();
        return true;
      })()`);
      if (!clicked) throw new Error(`找不到分组 ${name}`);
      await settle();
    }
    async function countDbRecords() {
      return evaluate(`new Promise((resolve) => {
        const request = indexedDB.open('anthurium-poster-imprints', 5);
        request.onerror = () => resolve(-1);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction('photos', 'readonly');
          const count = tx.objectStore('photos').count();
          count.onsuccess = () => { const value = count.result; db.close(); resolve(value); };
          count.onerror = () => { db.close(); resolve(-1); };
        };
      })`);
    }
    async function viewerSelectedCount() {
      return evaluate(`document.querySelectorAll('#imprintViewerBody .imprint-select-toggle[aria-pressed="true"]').length`);
    }
    async function cardCenter(index) {
      return evaluate(`(() => {
        const cards = [...document.querySelectorAll('#imprintViewerBody .imprint-select-card .imprint-select-toggle')];
        const card = cards[${index}];
        if (!card) return null;
        const r = card.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`);
    }
    async function mouseDragSelect(cardIndexes, holdMs = 380) {
      const points = [];
      for (const index of cardIndexes) {
        const point = await cardCenter(index);
        if (!point) throw new Error(`找不到第 ${index} 张卡片`);
        points.push(point);
      }
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: points[0].x, y: points[0].y });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: points[0].x, y: points[0].y, button: 'left', buttons: 1, clickCount: 1 });
      await sleep(holdMs);
      for (let index = 1; index < points.length; index += 1) {
        for (let step = 1; step <= 4; step += 1) {
          const t = step / 4;
          await send('Input.dispatchMouseEvent', {
            type: 'mouseMoved',
            x: points[index - 1].x + (points[index].x - points[index - 1].x) * t,
            y: points[index - 1].y + (points[index].y - points[index - 1].y) * t,
            button: 'left',
            buttons: 1
          });
          await sleep(20);
        }
      }
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: points[points.length - 1].x, y: points[points.length - 1].y, button: 'left', buttons: 0, clickCount: 1 });
      await settle();
    }
    async function enableTouch() {
      await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    }
    function touchPoint(point) {
      return { x: point.x, y: point.y, id: 1, radiusX: 3, radiusY: 3, force: 1 };
    }
    async function touchTapPoint(point) {
      await enableTouch();
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [touchPoint(point)] });
      await sleep(40);
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await settle();
    }
    async function touchHoldPoint(point, holdMs = 380) {
      await enableTouch();
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [touchPoint(point)] });
      await sleep(holdMs);
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await settle();
    }
    async function touchDragSelect(cardIndexes, { holdMs = 380, steps = 4, stepDelayMs = 20 } = {}) {
      const points = [];
      for (const index of cardIndexes) {
        const point = await cardCenter(index);
        if (!point) throw new Error(`找不到第 ${index} 张卡片`);
        points.push(point);
      }
      await touchDragPoints(points, { holdMs, steps, stepDelayMs });
    }
    async function touchDragPoints(points, { holdMs = 380, steps = 4, stepDelayMs = 20 } = {}) {
      if (!Array.isArray(points) || points.length < 2) throw new Error('拖选至少需要两个坐标点');
      await enableTouch();
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [touchPoint(points[0])] });
      if (holdMs) await sleep(holdMs);
      for (let index = 1; index < points.length; index += 1) {
        for (let step = 1; step <= steps; step += 1) {
          const t = step / steps;
          await send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: [touchPoint({
              x: points[index - 1].x + (points[index].x - points[index - 1].x) * t,
              y: points[index - 1].y + (points[index].y - points[index - 1].y) * t
            })]
          });
          if (stepDelayMs) await sleep(stepDelayMs);
        }
      }
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await settle();
    }
    async function normalCardPoint(preferIndex = 0) {
      return evaluate(`(() => {
        const body = document.getElementById('imprintViewerBody');
        const br = body.getBoundingClientRect();
        const cards = [...document.querySelectorAll('#imprintViewerBody .imprint-gallery-card')];
        const candidates = cards.map((card, index) => {
          const button = card.querySelector('.imprint-thumb-open');
          if (!button) return null;
          const r = button.getBoundingClientRect();
          const cy = r.top + r.height / 2;
          if (cy <= br.top + 20 || cy >= br.bottom - 20) return null;
          return { index, id: card.dataset.imprintId, x: r.left + r.width / 2, y: cy };
        }).filter(Boolean);
        if (!candidates.length) return null;
        return candidates[${preferIndex} % candidates.length] || candidates[0];
      })()`);
    }
    async function selectableCardPoint(skipId = '') {
      return evaluate(`(() => {
        const body = document.getElementById('imprintViewerBody');
        const br = body.getBoundingClientRect();
        const cards = [...document.querySelectorAll('#imprintViewerBody .imprint-select-card')];
        for (const card of cards) {
          if (card.dataset.imprintId === ${JSON.stringify(skipId)}) continue;
          const button = card.querySelector('.imprint-select-toggle');
          if (!button) continue;
          const r = button.getBoundingClientRect();
          const cy = r.top + r.height / 2;
          if (cy <= br.top + 20 || cy >= br.bottom - 20) continue;
          return { id: card.dataset.imprintId, x: r.left + r.width / 2, y: cy };
        }
        return null;
      })()`);
    }
    async function touchQuickSwipe(fromPoint, toPoint, steps = 3) {
      await enableTouch();
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [touchPoint(fromPoint)] });
      for (let step = 1; step <= steps; step += 1) {
        const t = step / steps;
        await send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [touchPoint({
            x: fromPoint.x + (toPoint.x - fromPoint.x) * t,
            y: fromPoint.y + (toPoint.y - fromPoint.y) * t
          })]
        });
        await sleep(20);
      }
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await settle();
    }

    await navigate();
    await clearArchiveAndReload();
    const buildMeta = await evaluate(`({
      version: document.querySelector('meta[name="qinben-app-version"]')?.content || '',
      code: document.querySelector('meta[name="qinben-app-version-code"]')?.content || ''
    })`);
    check('页面 <meta> 标明当前构建版本 0.6.0 / versionCode 11',
      buildMeta.version === '0.6.0' && buildMeta.code === '11', JSON.stringify(buildMeta));

    // ---------- Seed archive: 3 photos in 抽屉1, 1 photo in 抽屉2 ----------
    await importQuick([fixtures.gallery[0], fixtures.gallery[1], fixtures.gallery[2]]);
    await waitImprintCards(3);
    await openViewer();
    const initialViewer = await evaluate(`(() => ({
      open: document.getElementById('imprintViewerDialog').open,
      title: document.getElementById('imprintViewerTitle').textContent,
      groups: document.querySelectorAll('#imprintViewerBody .imprint-group-tab').length,
      cards: document.querySelectorAll('#imprintViewerBody .imprint-gallery-card').length,
      hasSelectMode: Boolean(document.getElementById('imprintSelectModeBtn'))
    }))()`);
    check('图库初始显示分组栏、照片与批量选择入口', initialViewer.open && initialViewer.title === '所有母本照片'
      && initialViewer.groups === 1 && initialViewer.cards === 3 && initialViewer.hasSelectMode,
    JSON.stringify(initialViewer));

    await evaluate(`document.getElementById('imprintGroupAddBtn').click()`);
    await waitFor('第二个抽屉创建', () => evaluate(`document.querySelectorAll('#imprintViewerBody .imprint-group-tab').length === 2`), { timeoutMs: 5000 });
    await importViewer([fixtures.mother]);
    await waitViewerIdle();
    await waitFor('第二个抽屉导入照片', () => evaluate(`document.querySelectorAll('#imprintViewerBody .imprint-gallery-card').length === 1`), { timeoutMs: 15000 });
    const dbBefore = await countDbRecords();
    check('两个抽屉共保存 4 张主照片', dbBefore === 4, String(dbBefore));

    // ---------- Back hook: close gallery, detail, confirm, selection ----------
    const backGallery = await evaluate(`window.QinbenHandleBack()`);
    const closedAfterBack = await evaluate(`!document.getElementById('imprintViewerDialog').open`);
    check('图库打开时返回键只关闭「所有母本照片」', backGallery === true && closedAfterBack, JSON.stringify({ backGallery, closedAfterBack }));

    await openViewer();
    await clickGroupByName('抽屉1');
    await evaluate(`document.querySelector('#imprintViewerBody .imprint-gallery-card .imprint-thumb-open').click()`);
    await waitFor('进入母本照片详情', () => evaluate(`document.getElementById('imprintViewerTitle').textContent === '母本照片'`), { timeoutMs: 5000 });
    const backDetail = await evaluate(`window.QinbenHandleBack()`);
    const detailBackState = await evaluate(`({ title: document.getElementById('imprintViewerTitle').textContent, open: document.getElementById('imprintViewerDialog').open })`);
    check('详情页返回键先回图库而不是关闭弹窗', backDetail === true && detailBackState.open && detailBackState.title === '所有母本照片', JSON.stringify({ backDetail, detailBackState }));

    await evaluate(`document.getElementById('imprintViewerClose').click()`);
    await settle();

    // ---------- Picker UI references viewer layout ----------
    await evaluate(`document.querySelector('.tab[data-tab="material"]').click(); true`);
    await evaluate(`document.querySelector('.upload-card[data-layer="mother"] [data-card-action="select"]').click()`);
    await waitFor('亲本来源选择弹层打开', () => evaluate(`Boolean(document.getElementById('importDialog')?.open)`), { timeoutMs: 5000 });
    await evaluate(`(() => {
      const button = [...document.querySelectorAll('#importDialog .import-source-btn')]
        .find((entry) => entry.textContent.includes('从母本拓印选择'));
      button.click();
      return true;
    })()`);
    await waitFor('从母本拓印选择视图', () => evaluate(`document.getElementById('importDialogTitle').textContent === '从母本拓印选择'`), { timeoutMs: 5000 });
    const pickerLayout = await evaluate(`(() => {
      const dialog = document.getElementById('importDialog');
      const grid = dialog.querySelector('.imprint-viewer-grid');
      const style = grid ? getComputedStyle(grid) : null;
      const cols = style ? style.gridTemplateColumns.split(' ').filter(Boolean).length : 0;
      return {
        pickerClass: dialog.classList.contains('is-imprint-picker'),
        groupTabs: dialog.querySelectorAll('.imprint-group-tab').length,
        grid: Boolean(grid),
        cols,
        legacyGrid: dialog.querySelectorAll('.import-picker-grid').length,
        firstCard: Boolean(dialog.querySelector('.imprint-gallery-card.imprint-select-card .imprint-thumb')),
        editableGroupControls: dialog.querySelectorAll('.imprint-group-edit, .imprint-group-delete, .imprint-group-add').length
      };
    })()`);
    check('「从母本拓印选择」复用三列图库网格与只读分组栏，不再使用旧二列列表',
      pickerLayout.pickerClass && pickerLayout.groupTabs === 2 && pickerLayout.grid && pickerLayout.cols === 3
        && pickerLayout.legacyGrid === 0 && pickerLayout.firstCard && pickerLayout.editableGroupControls === 0,
      JSON.stringify(pickerLayout));

    // Single-select picker: switch group and confirm one photo to parent.
    await evaluate(`(() => {
      const tabs = [...document.querySelectorAll('#importDialog .imprint-group-select')];
      tabs.find((tab) => tab.textContent === '抽屉2').click();
      return true;
    })()`);
    await settle();
    const pickerGroup2Count = await evaluate(`document.querySelectorAll('#importDialog .imprint-select-card').length`);
    await evaluate(`document.querySelector('#importDialog .imprint-select-toggle').click()`);
    const pickerConfirm = await evaluate(`({ text: document.getElementById('importConfirmBtn').textContent, disabled: document.getElementById('importConfirmBtn').disabled })`);
    await evaluate(`document.getElementById('importConfirmBtn').click()`);
    await waitFor('从拓印选择导入母本', () => evaluate(`document.querySelector('.upload-card[data-layer="mother"]').classList.contains('has-image')`), { timeoutMs: 15000 });
    check('选择页切换分组后显示对应照片，单选确认可导入亲本',
      pickerGroup2Count === 1 && pickerConfirm.text === '使用这张照片' && pickerConfirm.disabled === false,
      JSON.stringify({ pickerGroup2Count, pickerConfirm }));

    // Multi-select picker across groups.
    await evaluate(`document.querySelector('.tab[data-tab="gallery"]').click(); document.getElementById('galleryDrop').click(); true`);
    await waitFor('多叶来源选择弹层打开', () => evaluate(`Boolean(document.getElementById('importDialog')?.open)`), { timeoutMs: 5000 });
    await evaluate(`(() => {
      const button = [...document.querySelectorAll('#importDialog .import-source-btn')]
        .find((entry) => entry.textContent.includes('从母本拓印选择'));
      button.click();
      return true;
    })()`);
    await waitFor('多叶选择页分组栏', () => evaluate(`document.querySelectorAll('#importDialog .imprint-group-tab').length === 2`), { timeoutMs: 5000 });
    await evaluate(`document.querySelector('#importDialog .imprint-select-toggle').click()`);
    await evaluate(`(() => {
      const tabs = [...document.querySelectorAll('#importDialog .imprint-group-select')];
      tabs.find((tab) => tab.textContent === '抽屉2').click();
      return true;
    })()`);
    await settle();
    await evaluate(`document.querySelector('#importDialog .imprint-select-toggle').click()`);
    const multiPicker = await evaluate(`({ text: document.getElementById('importConfirmBtn').textContent, selected: document.querySelectorAll('#importDialog .imprint-select-toggle[aria-pressed="true"]').length, groupTabs: document.querySelectorAll('#importDialog .imprint-group-tab').length })`);
    await evaluate(`document.getElementById('importConfirmBtn').click()`);
    await waitFor('多叶导入两张', () => evaluate(`document.getElementById('galleryCount').textContent === '2 张'`), { timeoutMs: 20000 });
    check('多选选择页跨分组保留选择并添加对应照片', multiPicker.text === '添加 2 张叶片' && multiPicker.groupTabs === 2, JSON.stringify(multiPicker));

    // ---------- Batch delete: selection, drag select, confirm/cancel ----------
    await openViewer();
    await clickGroupByName('抽屉1');
    await evaluate(`document.getElementById('imprintSelectModeBtn').click()`);
    await waitFor('进入批量选择模式', () => evaluate(`document.getElementById('imprintViewerTitle').textContent === '选择照片' && document.querySelectorAll('#imprintViewerBody .imprint-select-card').length === 3`), { timeoutMs: 5000 });
    await evaluate(`document.querySelector('#imprintViewerBody .imprint-select-toggle').click()`);
    const clickSelected = await viewerSelectedCount();
    await evaluate(`document.querySelector('#imprintViewerBody .imprint-select-toggle').click()`);
    const clickDeselected = await viewerSelectedCount();
    check('批量选择模式点击可选中并可再次点击取消', clickSelected === 1 && clickDeselected === 0, JSON.stringify({ clickSelected, clickDeselected }));

    await mouseDragSelect([0, 1]);
    const dragSelected = await viewerSelectedCount();
    const dragState = await evaluate(`({ count: document.getElementById('imprintSelectionCount').textContent, deleteText: document.getElementById('imprintBatchDeleteOpenBtn').textContent, title: document.getElementById('imprintViewerTitle').textContent })`);
    check('长按后拖过两张照片可连续加选', dragSelected === 2 && dragState.count === '已选 2 张' && dragState.deleteText === '删除已选 2 张', JSON.stringify({ dragSelected, dragState }));

    await evaluate(`document.getElementById('imprintSelectionAllBtn').click()`);
    const allSelected = await viewerSelectedCount();
    await evaluate(`document.getElementById('imprintSelectionAllBtn').click()`);
    const noneSelected = await viewerSelectedCount();
    check('全选本组与取消全选本组可用', allSelected === 3 && noneSelected === 0, JSON.stringify({ allSelected, noneSelected }));

    await touchDragSelect([0, 2], { steps: 1, stepDelayMs: 0 });
    const rangeSelected = await viewerSelectedCount();
    check('触摸长按后一次跨到第 3 张，中间照片也被补选（3 张）', rangeSelected === 3, String(rangeSelected));

    const allButtonPoint = await evaluate(`(() => {
      const button = document.getElementById('imprintSelectionAllBtn');
      const r = button.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await touchTapPoint(allButtonPoint);
    const afterDragTapAll = await viewerSelectedCount();
    check('拖选松手后立即触摸「取消全选本组」第一次就生效（不被吞点击）', afterDragTapAll === 0, JSON.stringify({ afterDragTapAll }));

    await touchDragSelect([2, 0], { steps: 1, stepDelayMs: 0 });
    const reverseSelected = await viewerSelectedCount();
    check('反方向从第 3 张拖回第 1 张同样连续加选 3 张', reverseSelected === 3, String(reverseSelected));

    const thirdCardPoint = await cardCenter(2);
    await touchTapPoint(thirdCardPoint);
    const afterDragTapCard = await viewerSelectedCount();
    check('拖选松手后立即触摸一张已选照片可取消，起始卡未被拖选误切换', afterDragTapCard === 2, JSON.stringify({ afterDragTapCard }));

    await evaluate(`document.getElementById('imprintBatchDeleteOpenBtn').click()`);
    await waitFor('批量删除确认框', () => evaluate(`Boolean(document.getElementById('imprintBatchDeleteDialog')?.open)`), { timeoutMs: 5000 });
    const confirmMessage = await evaluate(`document.getElementById('imprintBatchDeleteMessage').textContent`);
    const backConfirm = await evaluate(`window.QinbenHandleBack()`);
    const confirmClosedByBack = await evaluate(`!document.getElementById('imprintBatchDeleteDialog').open && document.getElementById('imprintViewerDialog').open`);
    check('批量删除确认框显示数量，返回键只关闭确认框', backConfirm === true && confirmClosedByBack && /2 张/.test(confirmMessage), JSON.stringify({ backConfirm, confirmClosedByBack, confirmMessage }));

    await evaluate(`document.getElementById('imprintBatchDeleteOpenBtn').click()`);
    await waitFor('批量删除确认框再次打开', () => evaluate(`Boolean(document.getElementById('imprintBatchDeleteDialog')?.open)`), { timeoutMs: 5000 });
    await evaluate(`document.getElementById('imprintBatchDeleteConfirm').click()`);
    await waitFor('批量删除完成', () => evaluate(`!document.getElementById('imprintBatchDeleteDialog').open && document.getElementById('imprintViewerTitle').textContent === '所有母本照片'`), { timeoutMs: 10000 });
    await settle();
    const afterBatchDelete = await evaluate(`({ cards: document.querySelectorAll('#imprintViewerBody .imprint-gallery-card').length, selected: document.querySelectorAll('#imprintViewerBody .imprint-select-toggle').length })`);
    const dbAfter = await countDbRecords();
    check('批量确认后删除选中的两张并退出选择模式', afterBatchDelete.cards === 1 && afterBatchDelete.selected === 0 && dbAfter === 2, JSON.stringify({ afterBatchDelete, dbAfter }));

    // Back in selection mode: first exits selection, second closes viewer.
    await evaluate(`document.getElementById('imprintSelectModeBtn').click()`);
    await waitFor('再次进入选择模式', () => evaluate(`document.getElementById('imprintViewerTitle').textContent === '选择照片'`), { timeoutMs: 5000 });
    await evaluate(`document.querySelector('#imprintViewerBody .imprint-select-toggle').click()`);
    const backSelection = await evaluate(`window.QinbenHandleBack()`);
    const afterBackSelection = await evaluate(`({ open: document.getElementById('imprintViewerDialog').open, title: document.getElementById('imprintViewerTitle').textContent })`);
    const backClose = await evaluate(`window.QinbenHandleBack()`);
    const afterBackClose = await evaluate(`!document.getElementById('imprintViewerDialog').open`);
    check('选择模式下返回先退出选择模式，再返回才关闭弹窗', backSelection === true && afterBackSelection.open && afterBackSelection.title === '所有母本照片' && backClose === true && afterBackClose, JSON.stringify({ backSelection, afterBackSelection, backClose, afterBackClose }));

    // ---------- Dedupe: sequential, same batch, across groups ----------
    await clearArchiveAndReload();
    await importQuick([fixtures.gallery[0]]);
    await waitImprintCards(1);
    await clearToast();
    await importQuick([fixtures.gallery[0]]);
    const duplicateToast = await waitToast(/重复|已在母本拓印中/);
    await waitImprintCards(1);
    const dbAfterDuplicate = await countDbRecords();
    check('同一照片连续导入两次只保留一张并提示重复', dbAfterDuplicate === 1 && /重复|已在母本拓印中/.test(duplicateToast), JSON.stringify({ duplicateToast, dbAfterDuplicate }));

    await clearArchiveAndReload();
    await importQuick([fixtures.gallery[1], fixtures.gallery[1]]);
    const batchDuplicateToast = await waitToast(/已导入 1 张母本照片|重复/);
    await waitImprintCards(1);
    const dbAfterBatchDuplicate = await countDbRecords();
    check('同一批选择两张相同内容只保存一张，提示跳过重复', dbAfterBatchDuplicate === 1 && /跳过 1 张重复照片/.test(batchDuplicateToast), JSON.stringify({ batchDuplicateToast, dbAfterBatchDuplicate }));

    await clearArchiveAndReload();
    await importQuick([fixtures.gallery[0]]);
    await waitImprintCards(1);
    await openViewer();
    await evaluate(`document.getElementById('imprintGroupAddBtn').click()`);
    await waitFor('重复用例第二分组', () => evaluate(`document.querySelectorAll('#imprintViewerBody .imprint-group-tab').length === 2`), { timeoutMs: 5000 });
    await importViewer([fixtures.gallery[0]]);
    await waitFor('跨分组重复提示', () => evaluate(`(() => {
      const notice = document.getElementById('imprintViewerNotice');
      return notice && !notice.hidden && /已在母本拓印中|重复/.test(notice.textContent || '');
    })()`), { timeoutMs: 12000 });
    await waitViewerIdle();
    const crossGroup = await evaluate(`({ cards: document.querySelectorAll('#imprintViewerBody .imprint-gallery-card').length, notice: document.getElementById('imprintViewerNotice').textContent })`);
    const dbAfterCross = await countDbRecords();
    check('同一内容导入另一个抽屉分组也被跳过', crossGroup.cards === 0 && dbAfterCross === 1 && /重复|已在母本拓印中/.test(crossGroup.notice), JSON.stringify({ crossGroup, dbAfterCross }));

    // Legacy records without contentKey still dedupe after load.
    await clearArchiveAndReload();
    await importQuick([fixtures.gallery[2]]);
    await waitImprintCards(1);
    await evaluate(`new Promise((resolve) => {
      const request = indexedDB.open('anthurium-poster-imprints', 5);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('photos', 'readwrite');
        const store = tx.objectStore('photos');
        const getAll = store.getAll();
        getAll.onsuccess = () => {
          for (const record of getAll.result) {
            delete record.contentKey;
            delete record.contentSize;
            store.put(record);
          }
        };
        tx.oncomplete = () => { db.close(); resolve(true); };
        tx.onerror = () => { db.close(); resolve(false); };
      };
    })`);
    await navigate();
    await clearToast();
    await importQuick([fixtures.gallery[2]]);
    const legacyToast = await waitToast(/重复|已在母本拓印中/);
    await waitImprintCards(1);
    const dbAfterLegacy = await countDbRecords();
    check('旧记录缺少内容指纹时重新计算后仍能识别重复', dbAfterLegacy === 1 && /重复|已在母本拓印中/.test(legacyToast), JSON.stringify({ legacyToast, dbAfterLegacy }));

    // Updating a main photo to content already present elsewhere is rejected.
    await clearArchiveAndReload();
    await importQuick([fixtures.gallery[0], fixtures.gallery[1]]);
    await waitImprintCards(2);
    await openViewer();
    const updateCardIndex = await evaluate(`new Promise((resolve) => {
      const ids = [...document.querySelectorAll('#imprintViewerBody .imprint-gallery-card')].map((card) => card.dataset.imprintId);
      const request = indexedDB.open('anthurium-poster-imprints', 5);
      request.onerror = () => resolve(0);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('photos', 'readonly');
        const getAll = tx.objectStore('photos').getAll();
        getAll.onsuccess = () => {
          const target = getAll.result.find((record) => record.sourceName === ${JSON.stringify(fixtures.gallery[0].name)});
          const index = target ? ids.indexOf(target.id) : 0;
          db.close();
          resolve(index >= 0 ? index : 0);
        };
        getAll.onerror = () => { db.close(); resolve(0); };
      };
    })`);
    await evaluate(`document.querySelectorAll('#imprintViewerBody .imprint-gallery-card .imprint-thumb-open')[${updateCardIndex}].click()`);
    await waitFor('打开待更新照片详情', () => evaluate(`document.getElementById('imprintViewerTitle').textContent === '母本照片'`), { timeoutMs: 5000 });
    await evaluate(`document.getElementById('imprintUpdateBtn').click()`);
    await evaluate(`(() => {
      const input = document.getElementById('imprintEditFileInput');
      const transfer = new DataTransfer();
      transfer.items.add(${fileExpression(fixtures.gallery[1])});
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    await waitFor('更新重复照片被拒绝', () => evaluate(`(() => {
      const notice = document.getElementById('imprintViewerNotice');
      return notice && !notice.hidden && /未更新/.test(notice.textContent || '');
    })()`), { timeoutMs: 12000 });
    const updateDuplicate = await evaluate(`({ notice: document.getElementById('imprintViewerNotice').textContent, busy: document.getElementById('imprintViewerDialog').getAttribute('aria-busy') })`);
    const dbAfterUpdateDuplicate = await countDbRecords();
    check('详情更新照片时若内容已存在则拒绝更新并保留原记录', /已在母本拓印中/.test(updateDuplicate.notice) && dbAfterUpdateDuplicate === 2, JSON.stringify({ updateDuplicate, dbAfterUpdateDuplicate }));

    // Lineage photos may reuse a main photo's content across records.
    await evaluate(`document.getElementById('imprintTraceToggleBtn').click()`);
    await waitFor('显示溯源添加入口', () => evaluate(`Boolean(document.querySelector('#imprintViewerBody .imprint-trace-add'))`), { timeoutMs: 5000 });
    await evaluate(`document.querySelector('#imprintViewerBody .imprint-trace-add').click()`);
    await evaluate(`(() => {
      const input = document.getElementById('imprintEditFileInput');
      const transfer = new DataTransfer();
      transfer.items.add(${fileExpression(fixtures.gallery[1])});
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    await waitFor('溯源照片保存成功', () => evaluate(`Boolean(document.querySelector('#imprintViewerBody .imprint-trace-thumb'))`), { timeoutMs: 15000 });
    const dbAfterTrace = await countDbRecords();
    check('溯源照片允许复用主档案中的同一照片内容', dbAfterTrace === 2, String(dbAfterTrace));

    // ---------- Long list: touch scrolling, long-press entry, auto-scroll ----------
    await clearArchiveAndReload();
    await importQuick(fixtures.galleryMany);
    await waitFor('长列表导入 15 张', async () => (await countDbRecords()) === 15, { timeoutMs: 90000, intervalMs: 200 });
    await waitFor('长列表导入结束', () => evaluate(`(() => {
      const button = document.getElementById('imprintExpandBtn');
      return Boolean(button && !button.disabled);
    })()`), { timeoutMs: 30000 });
    await sleep(300);
    await openViewer();

    const firstNormalPoint = await normalCardPoint(0);
    if (!firstNormalPoint) throw new Error('长列表没有可见的普通照片');
    const swipeTarget = await evaluate(`(() => {
      const body = document.getElementById('imprintViewerBody');
      const r = body.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.bottom - 40 };
    })()`);
    await evaluate(`(() => {
      window.__imprintQuickSwipePrevented = false;
      if (!window.__imprintQuickSwipeProbe) {
        window.__imprintQuickSwipeProbe = true;
        window.addEventListener('touchmove', (event) => {
          if (event.defaultPrevented) window.__imprintQuickSwipePrevented = true;
        });
      }
      return true;
    })()`);
    await touchQuickSwipe(firstNormalPoint, swipeTarget, 3);
    await sleep(250);
    const quickSwipeState = await evaluate(`({
      title: document.getElementById('imprintViewerTitle').textContent,
      selectCards: document.querySelectorAll('#imprintViewerBody .imprint-select-card').length,
      scrollTop: document.getElementById('imprintViewerBody').scrollTop,
      touchMovePrevented: window.__imprintQuickSwipePrevented
    })`);
    check('未满 300ms 的快速触摸拖动仍走滚动路径，不进入选择模式',
      quickSwipeState.title === '所有母本照片' && quickSwipeState.selectCards === 0
        && quickSwipeState.touchMovePrevented === false,
      JSON.stringify(quickSwipeState));

    const entryDragStart = await normalCardPoint(0);
    const entryDragEnd = await normalCardPoint(1);
    if (!entryDragStart || !entryDragEnd) throw new Error('长按拖选用例没有可见的普通照片');
    await touchDragPoints([entryDragStart, entryDragEnd], { holdMs: 380, steps: 3 });
    const entryDragState = await evaluate(`({
      title: document.getElementById('imprintViewerTitle').textContent,
      selected: document.querySelectorAll('#imprintViewerBody .imprint-select-toggle[aria-pressed="true"]').length
    })`);
    check('普通图库长按后不松手直接拖到下一张，可进入选择模式并连续加选',
      entryDragState.title === '选择照片' && entryDragState.selected === 2,
      JSON.stringify(entryDragState));
    await evaluate(`document.getElementById('imprintSelectionCancelBtn').click()`);
    await waitFor('长按拖选用例退出选择模式', () => evaluate(`document.getElementById('imprintViewerTitle').textContent === '所有母本照片'`), { timeoutMs: 5000 });

    await evaluate(`(() => {
      const body = document.getElementById('imprintViewerBody');
      body.scrollTop = 260;
      return body.scrollTop;
    })()`);
    await settle();
    const scrollBefore = await evaluate(`document.getElementById('imprintViewerBody').scrollTop`);
    const longPressPoint = await normalCardPoint(0);
    if (!longPressPoint) throw new Error('滚动后没有可见的普通照片');
    await touchHoldPoint(longPressPoint, 380);
    const entryState = await evaluate(`({
      title: document.getElementById('imprintViewerTitle').textContent,
      scrollTop: document.getElementById('imprintViewerBody').scrollTop,
      selected: document.querySelectorAll('#imprintViewerBody .imprint-select-toggle[aria-pressed="true"]').length
    })`);
    check('滚动后长按进入选择模式会选中起始卡并保持滚动位置',
      entryState.title === '选择照片' && entryState.selected === 1
        && entryState.scrollTop > 0 && Math.abs(entryState.scrollTop - scrollBefore) <= 8,
      JSON.stringify({ scrollBefore, entryState }));

    const otherPoint = await selectableCardPoint(longPressPoint.id);
    if (!otherPoint) throw new Error('选择模式下没有其他可见照片');
    await touchTapPoint(otherPoint);
    const afterEntryTap = await viewerSelectedCount();
    check('长按进入选择模式松手后立即触摸另一张照片即生效', afterEntryTap === 2, JSON.stringify({ afterEntryTap }));

    await evaluate(`document.getElementById('imprintSelectionCancelBtn').click()`);
    await waitFor('退出选择模式', () => evaluate(`document.getElementById('imprintViewerTitle').textContent === '所有母本照片'`), { timeoutMs: 5000 });
    await evaluate(`(() => {
      const body = document.getElementById('imprintViewerBody');
      body.scrollTop = 0;
      document.getElementById('imprintSelectModeBtn').click();
      return true;
    })()`);
    await waitFor('自动滚动用例进入选择模式', () => evaluate(`document.getElementById('imprintViewerTitle').textContent === '选择照片'`), { timeoutMs: 5000 });
    await settle();
    const autoPoints = await evaluate(`(() => {
      const body = document.getElementById('imprintViewerBody');
      const br = body.getBoundingClientRect();
      const first = document.querySelector('#imprintViewerBody .imprint-select-toggle');
      const r = first.getBoundingClientRect();
      return {
        startX: r.left + r.width / 2,
        startY: r.top + r.height / 2,
        edgeX: br.left + br.width / 2,
        edgeY: br.bottom - 8
      };
    })()`);
    await enableTouch();
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [touchPoint({ x: autoPoints.startX, y: autoPoints.startY })] });
    await sleep(380);
    await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [touchPoint({ x: autoPoints.edgeX, y: autoPoints.edgeY })] });
    let autoScrollReached = false;
    try {
      await waitFor('拖选自动滚动并继续加选', () => evaluate(`(() => {
        const body = document.getElementById('imprintViewerBody');
        const selected = document.querySelectorAll('#imprintViewerBody .imprint-select-toggle[aria-pressed="true"]').length;
        return body.scrollTop > 20 && selected >= 5 ? true : false;
      })()`), { timeoutMs: 6000, intervalMs: 100 });
      autoScrollReached = true;
    } finally {
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await settle();
    }
    const autoState = await evaluate(`({
      scrollTop: document.getElementById('imprintViewerBody').scrollTop,
      selected: document.querySelectorAll('#imprintViewerBody .imprint-select-toggle[aria-pressed="true"]').length
    })`);
    check('拖到滚动区下边缘会自动滚动并继续加选视口外照片',
      autoScrollReached && autoState.scrollTop > 20 && autoState.selected >= 5,
      JSON.stringify(autoState));

    await sleep(200);
    const scrollAfterRelease = await evaluate(`document.getElementById('imprintViewerBody').scrollTop`);
    await sleep(350);
    const scrollLater = await evaluate(`document.getElementById('imprintViewerBody').scrollTop`);
    check('松开手指后自动滚动立即停止', scrollAfterRelease === scrollLater, JSON.stringify({ scrollAfterRelease, scrollLater }));

    await evaluate(`document.getElementById('imprintViewerClose').click()`);
    await waitFor('关闭长列表图库', () => evaluate(`!document.getElementById('imprintViewerDialog').open`), { timeoutMs: 5000 });

    check('无未捕获页面错误', pageErrors.length === 0, JSON.stringify(pageErrors));
    check('无控制台/日志错误', consoleErrors.length === 0 && logErrors.length === 0, JSON.stringify({ consoleErrors, logErrors }));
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
  if (failed) {
    console.log('FAILED:');
    for (const entry of results.filter((item) => !item.ok)) console.log(`  - ${entry.name}`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
