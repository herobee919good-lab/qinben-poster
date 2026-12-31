#!/usr/bin/env node
// 桌面端检查更新回归：默认不联网、清单校验、新版本提示、下载链接、异常与布局。
// 运行：node tests/run-update-check.mjs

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
let scenarioBody = '';
const TEST_FEED = 'https://updates.test/qinben/latest.js';
const TEST_REPO = 'example/qinben-poster';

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

function manifest(overrides = {}) {
  return {
    schema: 1,
    appId: 'com.jiawei.qinben3d',
    versionName: '0.7.0',
    versionCode: 12,
    publishedAt: '2026-12-31T12:00:00Z',
    notes: '<b>新版说明</b>\n- 不应被当作 HTML 渲染',
    apk: {
      url: 'https://github.com/example/qinben-poster/releases/download/v0.7.0/qinben-3d-v0.7.0-release.apk',
      sha256: 'b'.repeat(64),
      size: 500000
    },
    html: {
      url: 'https://github.com/example/qinben-poster/releases/download/v0.7.0/qinben-poster-v0.7.0.html',
      sha256: 'a'.repeat(64),
      size: 1234567
    },
    ...overrides
  };
}

function scriptFor(value) {
  return `window.QinbenUpdateManifest = ${JSON.stringify(value)};`;
}

async function main() {
  if (!existsSync(POSTER)) throw new Error(`找不到 ${POSTER}`);
  await fs.mkdir(ARTIFACTS, { recursive: true });
  const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), 'qinben-update-check-'));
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
    await send('Fetch.enable', { patterns: [{ urlPattern: 'https://updates.test/*', requestStage: 'Request' }] });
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
    client.on('Fetch.requestPaused', (message) => {
      if (message.sessionId !== sessionId) return;
      const requestId = message.params.requestId;
      const url = message.params.request.url;
      if (!url.startsWith('https://updates.test/')) {
        send('Fetch.continueRequest', { requestId }).catch(() => {});
        return;
      }
      const body = Buffer.from(scenarioBody, 'utf8').toString('base64');
      send('Fetch.fulfillRequest', {
        requestId,
        responseCode: 200,
        responseHeaders: [
          { name: 'Content-Type', value: 'application/javascript; charset=utf-8' },
          { name: 'Cache-Control', value: 'no-store' }
        ],
        body
      }).catch(() => {});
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
    async function configureFeed() {
      await evaluate(`(() => {
        document.querySelector('meta[name="qinben-update-feed"]').content = ${JSON.stringify(TEST_FEED)};
        document.querySelector('meta[name="qinben-update-repo"]').content = ${JSON.stringify(TEST_REPO)};
        window.__downloadClicks = [];
        HTMLAnchorElement.prototype.click = function () {
          window.__downloadClicks.push({ href: this.href, download: this.download });
        };
        return true;
      })()`);
    }
    async function clearToast() {
      await evaluate(`(() => {
        const toast = document.getElementById('toast');
        toast.textContent = '';
        toast.classList.remove('is-visible');
        return true;
      })()`);
    }
    async function clickCheck() {
      await evaluate(`document.getElementById('checkUpdateBtn').click()`);
    }
    async function waitToast(pattern, timeoutMs = 6000) {
      return waitFor('更新 toast', () => evaluate(`(() => {
        const toast = document.getElementById('toast');
        const text = toast.textContent || '';
        return toast.classList.contains('is-visible') && ${pattern}.test(text) ? { text, kind: toast.dataset.kind || '' } : null;
      })()`), { timeoutMs, intervalMs: 40 });
    }
    async function waitDialog(open) {
      return waitFor('更新弹层状态', () => evaluate(`(() => {
        const dialog = document.getElementById('updateDialog');
        return dialog && (dialog.open === ${open ? 'true' : 'false'}) ? {
          open: dialog.open,
          title: document.getElementById('updateDialogTitle').textContent.trim(),
          meta: document.getElementById('updateDialogMeta').textContent.trim(),
          notes: document.getElementById('updateDialogNotes').textContent,
          hint: document.getElementById('updateDialogHint').textContent.trim(),
          notesHtml: document.getElementById('updateDialogNotes').innerHTML
        } : null;
      })()`));
    }

    await send('Page.navigate', { url: pathToFileURL(POSTER).href });
    await waitFor('页面加载', () => evaluate(`document.readyState === 'complete' && Boolean(document.getElementById('checkUpdateBtn')) && Boolean(document.getElementById('updateDialog'))`), { timeoutMs: 30000 });
    await settle();
    check('页面加载后不发起任何外部网络请求', externalRequests.length === 0, JSON.stringify(externalRequests));

    const layout = await evaluate(`(() => {
      const top = document.querySelector('.topbar');
      const actions = document.querySelector('.topbar-actions');
      const brand = document.querySelector('.brand');
      const checkBtn = document.getElementById('checkUpdateBtn');
      const feedbackBtn = document.getElementById('feedbackSponsorBtn');
      if (!top || !actions || !brand || !checkBtn || !feedbackBtn) return { exists: false };
      const rect = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
      return {
        exists: true,
        text: checkBtn.textContent.trim(),
        actionsChildren: actions.children.length,
        checkRightOfBrand: checkBtn.getBoundingClientRect().left >= brand.getBoundingClientRect().right - 0.5,
        checkBeforeFeedback: checkBtn.getBoundingClientRect().right <= feedbackBtn.getBoundingClientRect().left + 0.5,
        withinTopbar: checkBtn.getBoundingClientRect().right <= top.getBoundingClientRect().right + 0.5
          && checkBtn.getBoundingClientRect().top >= top.getBoundingClientRect().top - 0.5
          && checkBtn.getBoundingClientRect().bottom <= top.getBoundingClientRect().bottom + 0.5,
        topbarOverflow: top.scrollWidth > top.clientWidth + 1,
        horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        top: rect(top), check: rect(checkBtn), feedback: rect(feedbackBtn)
      };
    })()`);
    METRICS.desktopLayout = layout;
    check('桌面端顶栏含「检查更新」与反馈按钮，位置正确且无溢出',
      layout.exists && layout.text === '检查更新' && layout.actionsChildren === 2
        && layout.checkRightOfBrand && layout.checkBeforeFeedback && layout.withinTopbar
        && !layout.topbarOverflow && !layout.horizontalOverflow, JSON.stringify(layout));

    for (const viewport of [
      { name: 'phone-390x844', width: 390, height: 844, mobile: true, dsf: 2 },
      { name: 'phone-320x568', width: 320, height: 568, mobile: true, dsf: 2 }
    ]) {
      await setViewport(viewport.width, viewport.height, viewport.mobile, viewport.dsf);
      const info = await evaluate(`(() => {
        const top = document.querySelector('.topbar');
        const actions = document.querySelector('.topbar-actions');
        const brand = document.querySelector('.brand');
        const checkBtn = document.getElementById('checkUpdateBtn');
        const feedbackBtn = document.getElementById('feedbackSponsorBtn');
        if (!top || !actions || !brand || !checkBtn || !feedbackBtn) return { exists: false };
        const topRect = top.getBoundingClientRect();
        const checkRect = checkBtn.getBoundingClientRect();
        const feedbackRect = feedbackBtn.getBoundingClientRect();
        const brandRect = brand.getBoundingClientRect();
        return {
          exists: true,
          visible: getComputedStyle(checkBtn).display !== 'none' && getComputedStyle(checkBtn).visibility !== 'hidden' && checkRect.width > 0,
          orderOk: checkRect.right <= feedbackRect.left + 0.5 && feedbackRect.right <= topRect.right + 0.5,
          noOverlapWithBrand: checkRect.left >= brandRect.right - 0.5,
          inTopbar: checkRect.top >= topRect.top - 0.5 && checkRect.bottom <= topRect.bottom + 0.5,
          topbarOverflow: top.scrollWidth > top.clientWidth + 1,
          horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 1
        };
      })()`);
      METRICS[viewport.name] = info;
      check(`${viewport.name}｜顶栏两个按钮可见、不重叠、不溢出`,
        info.exists && info.visible && info.orderOk && info.noOverlapWithBrand && info.inTopbar
          && !info.topbarOverflow && !info.horizontalOverflow, JSON.stringify(info));
    }

    await setViewport(1280, 900, false, 1);
    await configureFeed();

    scenarioBody = scriptFor(manifest());
    await clearToast();
    await clickCheck();
    const dialog = await waitDialog(true);
    METRICS.newVersionDialog = dialog;
    check('新版本清单：显示版本、大小、发布日期与更新说明',
      dialog.open && dialog.title === '发现新版本 v0.7.0'
        && dialog.meta.includes('当前 v0.6.0（版本代码 11）')
        && dialog.meta.includes('最新 v0.7.0（版本代码 12）')
        && dialog.meta.includes('1.18 MB') && dialog.meta.includes('2026-12-31')
        && dialog.notes.includes('<b>新版说明</b>') && !dialog.notesHtml.includes('<b>新版说明</b>'),
      JSON.stringify(dialog));
    check('新版本弹层说明本地 HTML 无法自动替换，并提示先导出当前海报',
      dialog.hint.includes('无法自动替换') && dialog.hint.includes('请先导出正在编辑的海报')
        && dialog.hint.includes('覆盖原来的「亲本画报.html」'), dialog.hint);

    const backClose = await evaluate(`(() => {
      const handled = window.QinbenHandleBack();
      const dialog = document.getElementById('updateDialog');
      const focus = document.activeElement && document.activeElement.id;
      return { handled, open: dialog.open, focus };
    })()`);
    check('返回键钩子优先关闭更新弹层并归还焦点',
      backClose.handled === true && backClose.open === false && backClose.focus === 'checkUpdateBtn', JSON.stringify(backClose));

    await clearToast();
    scenarioBody = scriptFor(manifest());
    await clickCheck();
    await waitDialog(true);
    const downloadState = await evaluate(`(() => {
      document.getElementById('updateDialogDownload').click();
      const toast = document.getElementById('toast');
      return {
        clicks: window.__downloadClicks,
        dialogOpen: document.getElementById('updateDialog').open,
        toast: toast.textContent.trim(),
        toastVisible: toast.classList.contains('is-visible'),
        toastKind: toast.dataset.kind || ''
      };
    })()`);
    METRICS.download = downloadState;
    check('点击下载只触发 GitHub Release HTML 链接并关闭弹层',
      downloadState.clicks.length === 1
        && downloadState.clicks[0].href === manifest().html.url
        && downloadState.clicks[0].download === '亲本画报-v0.7.0.html'
        && downloadState.dialogOpen === false
        && downloadState.toastVisible && downloadState.toastKind === 'info'
        && downloadState.toast.includes('请先导出当前海报'),
      JSON.stringify(downloadState));

    await clearToast();
    scenarioBody = scriptFor(manifest({ versionName: '0.6.0', versionCode: 11 }));
    await clickCheck();
    const latestToast = await waitToast(/已是最新版本/);
    const latestState = await evaluate(`({ open: document.getElementById('updateDialog').open, disabled: document.getElementById('checkUpdateBtn').disabled, label: document.getElementById('checkUpdateBtn').textContent.trim() })`);
    check('同版本清单提示已是最新，不打开更新弹层且按钮恢复',
      latestToast.kind === 'success' && latestState.open === false && latestState.disabled === false && latestState.label === '检查更新',
      JSON.stringify({ toast: latestToast, state: latestState }));

    await clearToast();
    scenarioBody = 'window.__noManifest = true;';
    await clickCheck();
    const invalidToast = await waitToast(/检查更新失败/);
    check('清单脚本缺少有效对象时提示检查失败而非页面错误', invalidToast.kind === 'error', JSON.stringify(invalidToast));

    await clearToast();
    await evaluate(`document.querySelector('meta[name="qinben-update-feed"]').content = ''`);
    await clickCheck();
    const missingFeedToast = await waitToast(/检查更新失败/);
    check('未配置更新源时不发起请求并显示失败提示', missingFeedToast.kind === 'error', JSON.stringify(missingFeedToast));

    const pageState = await evaluate(`({ testErrors: window.__testErrors || [] })`);
    check('桌面更新检查无未捕获页面错误或控制台错误',
      pageState.testErrors.length === 0 && pageErrors.length === 0 && consoleErrors.length === 0 && logErrors.length === 0,
      JSON.stringify({ testErrors: pageState.testErrors, pageErrors, consoleErrors, logErrors }));
    check('所有更新请求只访问受控测试清单地址',
      externalRequests.every((url) => url.startsWith('https://updates.test/')),
      JSON.stringify(externalRequests));

    await fs.writeFile(path.join(ARTIFACTS, 'update-check.json'), JSON.stringify(METRICS, null, 2), 'utf8');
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
