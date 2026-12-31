#!/usr/bin/env node
// 顶栏右上角「反馈·赞助」按钮回归：位置、显示、复制微信号与提示。
// 运行：node tests/run-topbar-feedback.mjs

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
  await fs.mkdir(ARTIFACTS, { recursive: true });
  const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), 'qinben-topbar-feedback-'));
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
      await sleep(40);
    }
    async function setViewport(width, height, mobile = false, dsf = 1) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dsf, mobile });
      await send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: mobile ? 5 : 1 });
      await settle();
    }
    async function navigate() {
      await send('Page.navigate', { url: pathToFileURL(POSTER).href });
      await waitFor('页面加载', () => evaluate(`document.readyState === 'complete' && Boolean(document.getElementById('feedbackSponsorBtn'))`), { timeoutMs: 30000 });
      await settle();
    }
    async function layout() {
      return evaluate(`(() => {
        const top = document.querySelector('.topbar');
        const brand = document.querySelector('.brand');
        const actions = document.querySelector('.topbar-actions');
        const button = document.getElementById('feedbackSponsorBtn');
        if (!top || !brand || !actions || !button) return { exists: false };
        const topRect = top.getBoundingClientRect();
        const brandRect = brand.getBoundingClientRect();
        const rect = button.getBoundingClientRect();
        const style = getComputedStyle(button);
        const topStyle = getComputedStyle(top);
        return {
          exists: true,
          text: button.textContent.trim(),
          parentIsTopbar: button.parentElement === actions,
          actionsIsTopbarChild: actions.parentElement === top && top.lastElementChild === actions,
          lastChild: actions.lastElementChild === button,
          buttonVisible: style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0,
          topbarVisible: topStyle.display !== 'none' && topRect.height > 0,
          topbarPaddingRight: parseFloat(topStyle.paddingRight) || 0,
          topRect: { left: topRect.left, right: topRect.right, top: topRect.top, bottom: topRect.bottom, width: topRect.width },
          brandRect: { left: brandRect.left, right: brandRect.right, top: brandRect.top, bottom: brandRect.bottom, width: brandRect.width, height: brandRect.height },
          buttonRect: { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height },
          overflowsTopbar: button.scrollWidth > button.clientWidth + 1 || top.scrollWidth > top.clientWidth + 1,
          horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
          viewport: { width: window.innerWidth, height: window.innerHeight }
        };
      })()`);
    }
    async function clickFeedback() {
      await evaluate(`(() => {
        const toast = document.getElementById('toast');
        toast.textContent = '';
        toast.classList.remove('is-visible');
        document.getElementById('feedbackSponsorBtn').click();
        return true;
      })()`);
    }
    async function waitToast(pattern, timeoutMs = 5000) {
      return waitFor('反馈按钮 toast', () => evaluate(`(() => {
        const toast = document.getElementById('toast');
        const text = toast.textContent || '';
        return toast.classList.contains('is-visible') && ${pattern}.test(text) ? { text, kind: toast.dataset.kind || '' } : null;
      })()`), { timeoutMs, intervalMs: 40 });
    }

    await navigate();
    const viewports = [
      { name: 'desktop', width: 1280, height: 900, mobile: false, dsf: 1 },
      { name: 'phone-390x844', width: 390, height: 844, mobile: true, dsf: 2 },
      { name: 'phone-320x568', width: 320, height: 568, mobile: true, dsf: 2 }
    ];
    METRICS.layouts = {};
    for (const viewport of viewports) {
      await setViewport(viewport.width, viewport.height, viewport.mobile, viewport.dsf);
      const info = await layout();
      METRICS.layouts[viewport.name] = info;
      check(`${viewport.name}｜按钮存在于顶栏操作区最右侧`, info.exists && info.text === '反馈·赞助' && info.parentIsTopbar && info.actionsIsTopbarChild && info.lastChild && info.topbarVisible && info.buttonVisible, JSON.stringify({ text: info.text, lastChild: info.lastChild, buttonVisible: info.buttonVisible }));
      const expectedRight = info.topRect.right - info.topbarPaddingRight;
      check(`${viewport.name}｜按钮位于右上角且不溢出顶栏/视口`,
        info.exists && info.buttonVisible
          && Math.abs(info.buttonRect.right - expectedRight) <= 2
          && info.buttonRect.left >= info.topRect.left && info.buttonRect.right <= info.topRect.right + 0.5
          && info.buttonRect.top >= info.topRect.top - 0.5 && info.buttonRect.bottom <= info.topRect.bottom + 0.5
          && !info.overflowsTopbar && !info.horizontalOverflow,
        JSON.stringify({ rightGap: info.exists ? Number((info.topRect.right - info.buttonRect.right - info.topbarPaddingRight).toFixed(2)) : null, overflowsTopbar: info.overflowsTopbar, horizontalOverflow: info.horizontalOverflow }));
      check(`${viewport.name}｜按钮与主标题不重叠`,
        info.exists && info.buttonRect.left >= info.brandRect.right - 0.5
          && info.brandRect.height > 0 && info.buttonRect.height > 0,
        JSON.stringify({ brandRight: info.brandRect.right, buttonLeft: info.buttonRect.left, brandHeight: info.brandRect.height, buttonHeight: info.buttonRect.height }));
    }

    // 成功路径：navigator.clipboard.writeText('jiawei95m') → 提示「已复制微信账号」。
    await setViewport(1280, 900, false, 1);
    await evaluate(`(() => {
      window.__copiedWechat = '';
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (text) => { window.__copiedWechat = String(text); } }
      });
      return true;
    })()`);
    await clickFeedback();
    const successToast = await waitToast('/^已复制微信账号$/');
    const copiedWechat = await evaluate(`window.__copiedWechat`);
    METRICS.clipboardSuccess = { toast: successToast, copied: copiedWechat };
    check('点击按钮自动复制微信号 jiawei95m', copiedWechat === 'jiawei95m', copiedWechat);
    check('点击按钮提示「已复制微信账号」', successToast.text === '已复制微信账号' && successToast.kind === 'success', JSON.stringify(successToast));

    // 回退路径：剪贴板 API 不可用时用 execCommand，仍复制同一微信号。
    await evaluate(`(() => {
      window.__execCopied = '';
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('clipboard denied'); } } });
      document.execCommand = function (command) {
        if (command !== 'copy') return false;
        const active = document.activeElement;
        const textarea = active && typeof active.value === 'string' ? active : document.querySelector('body > textarea');
        window.__execCopied = textarea ? textarea.value : '';
        return true;
      };
      return true;
    })()`);
    await clickFeedback();
    const fallbackToast = await waitToast('/^已复制微信账号$/');
    const execCopied = await evaluate(`window.__execCopied`);
    METRICS.clipboardFallback = { toast: fallbackToast, copied: execCopied };
    check('剪贴板 API 失败时回退 execCommand 仍复制 jiawei95m', execCopied === 'jiawei95m', execCopied);
    check('回退复制成功仍提示「已复制微信账号」', fallbackToast.text === '已复制微信账号', JSON.stringify(fallbackToast));

    // 两条路径都失败：明确错误提示且无未捕获异常。
    await evaluate(`(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('clipboard denied'); } } });
      document.execCommand = function () { return false; };
      return true;
    })()`);
    await clickFeedback();
    const failureToast = await waitToast('/复制失败/');
    METRICS.clipboardFailure = failureToast;
    check('剪贴板与 execCommand 都失败时提示手动复制', /手动复制微信号：jiawei95m/.test(failureToast.text) && failureToast.kind === 'error', JSON.stringify(failureToast));

    await settle();
    const pageState = await evaluate(`({ testErrors: window.__testErrors || [] })`);
    check('反馈按钮不触发未捕获页面错误', pageState.testErrors.length === 0 && pageErrors.length === 0, JSON.stringify({ testErrors: pageState.testErrors, pageErrors }));
    check('反馈按钮不产生未预期控制台错误', consoleErrors.length === 0 && logErrors.length === 0, JSON.stringify({ consoleErrors, logErrors }));
    check('反馈按钮不产生外部网络请求', externalRequests.length === 0, JSON.stringify(externalRequests));

    await fs.writeFile(path.join(ARTIFACTS, 'topbar-feedback.json'), JSON.stringify(METRICS, null, 2), 'utf8');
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
