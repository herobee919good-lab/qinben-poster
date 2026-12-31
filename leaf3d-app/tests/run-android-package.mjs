import fs from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CDPConnection } from './cdp.mjs';
import { createFixtures } from './fixtures.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const htmlPath = path.join(root, 'android', 'assets', 'www', 'index.html');
const generatedPath = path.join(root, 'web', 'leaf3d.html');
const builtHtml = readFileSync(htmlPath, 'utf8');
const testChrome = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const fixtures = createFixtures();

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

const BRIDGE_MOCK = `(() => {
  try {
    Object.defineProperty(window, 'showDirectoryPicker', { value: undefined, writable: true, configurable: true });
  } catch (error) { /* ignore */ }
  const state = {
    begins: [],
    finishes: 0,
    aborts: 0,
    failNextFinish: false,
    lastResult: null
  };
  let active = null;
  let activeChunks = [];
  window.__androidBridgeState = state;
  window.Qinben3DAndroid = {
    beginImageExport(fileName, mimeType) {
      active = { fileName: String(fileName), mimeType: String(mimeType) };
      activeChunks = [];
      state.begins.push({ fileName: active.fileName, mimeType: active.mimeType });
    },
    appendImageExport(base64Chunk) {
      activeChunks.push(String(base64Chunk));
    },
    finishImageExport() {
      if (state.failNextFinish) {
        state.failNextFinish = false;
        throw new Error('模拟相册写入失败');
      }
      state.finishes += 1;
      const parts = activeChunks.map((chunk) => atob(chunk));
      const binary = parts.join('');
      const bytes = new Uint8Array(binary.length);
      let writeOffset = 0;
      for (const part of parts) {
        for (let index = 0; index < part.length; index += 1) {
          bytes[writeOffset] = part.charCodeAt(index);
          writeOffset += 1;
        }
      }
      const signature = Array.from(bytes.slice(0, 8));
      state.lastResult = {
        fileName: active ? active.fileName : '',
        mimeType: active ? active.mimeType : '',
        byteLength: bytes.length,
        signature,
        png: signature[0] === 137 && signature[1] === 80 && signature[2] === 78 && signature[3] === 71,
        jpeg: signature[0] === 255 && signature[1] === 216 && signature[2] === 255,
        motionPhoto: binary.includes('GCamera:MotionPhoto')
      };
      const folder = active && active.mimeType === 'image/png' ? '亲本画报' : '亲本画报3D';
      return 'Pictures/' + folder + '/' + (active ? active.fileName : '');
    },
    abortImageExport() {
      state.aborts += 1;
    },
    shareLastLivePhoto() {}
  };
})();`;

async function main() {
  if (!existsSync(htmlPath)) throw new Error(`找不到 ${htmlPath}，请先运行 web/build_web.py`);
  const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), 'qinben-android-package-'));
  const profile = path.join(sandbox, 'profile');
  await fs.mkdir(profile, { recursive: true });
  const port = 14000 + Math.floor(Math.random() * 15000);
  const chrome = spawn(testChrome, [
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-extensions',
    '--disable-sync',
    '--mute-audio',
    '--hide-scrollbars',
    '--window-size=412,684',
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
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true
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

    const mockScript = await send('Page.addScriptToEvaluateOnNewDocument', { source: BRIDGE_MOCK });
    await send('Page.navigate', { url: pathToFileURL(htmlPath).href });
    try {
      await waitFor('根目录成品网页初始化', () => evaluate(`Boolean(window.QinbenPosterHasContent && document.getElementById('exportBtn') && window.QinbenHost)`), { timeoutMs: 25000 });
    } catch (error) {
      const diagnostics = await evaluate(`({
        readyState: document.readyState,
        title: document.title,
        hasContentHook: typeof window.QinbenPosterHasContent,
        hasHost: typeof window.QinbenHost,
        hasBridge: typeof window.Qinben3DAndroid,
        hasExportButton: Boolean(document.getElementById('exportBtn')),
        hostScript: Boolean(document.getElementById('android-host-adapter'))
      })`);
      console.log('INIT_DIAGNOSTICS', JSON.stringify({ diagnostics, pageErrors, consoleErrors, logErrors }));
      throw error;
    }
    await settle();

    check('生成文件与 Android APK 使用的网页字节一致', readFileSync(generatedPath).equals(readFileSync(htmlPath)));
    check('页面来源包含根目录成品的适配器标记且只注入一次', builtHtml.includes('id="android-host-adapter"') && builtHtml.split('id="android-host-adapter"').length === 2);

    const initial = await evaluate(`(() => ({
      title: document.title,
      applicationName: document.querySelector('meta[name="application-name"]')?.content || '',
      tabs: [...document.querySelectorAll('.tab')].map((tab) => tab.textContent.trim()),
      hasConsoleScroll: Boolean(document.querySelector('.console-scroll')),
      hasShaderTheme: getComputedStyle(document.querySelector('.app')).backgroundImage.includes('gradient'),
      hasLegacyTab: Boolean(document.getElementById('tab-photo3d')),
      hasShareButton: Boolean(document.getElementById('photo3dShareBtn')),
      hostType: typeof window.QinbenHost?.saveBlob,
      bridgeType: typeof window.Qinben3DAndroid?.beginImageExport,
      updateBridge: typeof window.Qinben3DAndroid?.checkForUpdates,
      updateButtonHidden: (() => {
        const button = document.getElementById('checkUpdateBtn');
        return Boolean(button) && getComputedStyle(button).display === 'none';
      })(),
      backGuard: typeof window.QinbenPosterHasContent === 'function' && window.QinbenPosterHasContent(),
      launcher: document.getElementById('photo3dLauncherBtn')?.textContent.trim() || '',
      exportLabel: document.getElementById('exportBtnLabel')?.textContent.trim() || '',
      scrollOverflow: document.documentElement.scrollWidth > window.innerWidth
    }))()`);
    check('APK 网页加载的是根目录五栏目成品，不是旧的单栏 3D 页面',
      initial.title === '植物亲本画报'
        && initial.applicationName === '植物亲本画报'
        && initial.tabs.length === 5
        && initial.tabs.join(',') === '亲本画布,文案,背景,多叶画布,母本拓印'
        && initial.hasConsoleScroll && initial.hasShaderTheme
        && !initial.hasLegacyTab && !initial.hasShareButton
        && initial.backGuard === false
        && initial.launcher === '开启 3D' && initial.exportLabel === '导出高清海报'
        && !initial.scrollOverflow, JSON.stringify(initial));
    check('根目录可选宿主钩子与 Android 图片保存适配器均已就绪', initial.hostType === 'function' && initial.bridgeType === 'function', JSON.stringify(initial));
    check('Android 页面隐藏手动检查更新入口，且不提供手动检查桥接',
      initial.updateButtonHidden && initial.updateBridge === 'undefined', JSON.stringify({ updateButtonHidden: initial.updateButtonHidden, updateBridge: initial.updateBridge }));

    await sleep(300);
    const mobile = await evaluate(`(() => {
      const scroller = document.querySelector('.console-scroll');
      const body = document.getElementById('consoleBody');
      const bar = document.querySelector('.export-bar');
      const sr = scroller.getBoundingClientRect();
      const br = bar.getBoundingClientRect();
      return {
        scrollOverflow: document.documentElement.scrollWidth > window.innerWidth,
        inSameScroller: scroller.contains(body) && scroller.contains(bar),
        barPosition: getComputedStyle(bar).position,
        overflowY: getComputedStyle(scroller).overflowY,
        bodyOverflowY: getComputedStyle(body).overflowY,
        barBottom: Math.round(br.bottom),
        scrollerBottom: Math.round(sr.bottom),
        fits: scroller.scrollHeight <= scroller.clientHeight
      };
    })()`);
    check('APK 内手机导出栏仍位于编辑滚动区末尾并贴底，不是固定悬浮',
      !mobile.scrollOverflow && mobile.inSameScroller
        && mobile.barPosition === 'static'
        && mobile.overflowY === 'auto' && mobile.bodyOverflowY === 'visible'
        && (!mobile.fits || Math.abs(mobile.barBottom - mobile.scrollerBottom) <= 1),
      JSON.stringify(mobile));

    async function upload(key, fixture) {
      const dispatched = await evaluate(`(() => {
        const input = document.getElementById('fileInput');
        input.dataset.layer = ${JSON.stringify(key)};
        const transfer = new DataTransfer();
        transfer.items.add(${fileExpression(fixture)});
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      if (!dispatched) throw new Error('上传事件未发出');
      await waitFor(`上传 ${key}`, () => evaluate(`(() => {
        const root = document.querySelector('.upload-card[data-layer="${key}"]');
        const edit = root && root.querySelector('[data-card-action="edit"]');
        return Boolean(root && root.classList.contains('has-image') && !root.classList.contains('is-busy') && edit && !edit.disabled);
      })()`), { timeoutMs: 25000 });
      await settle();
    }

    await upload('mother', fixtures.mother);
    await sleep(400);
    const backGuardAfterUpload = await evaluate(`typeof window.QinbenPosterHasContent === 'function' && window.QinbenPosterHasContent()`);
    check('Adapter 的原生返回键内容保护能识别已上传的海报内容', backGuardAfterUpload === true, String(backGuardAfterUpload));
    const backHookIdle = await evaluate(`({
      type: typeof window.QinbenHandleBack,
      consumed: typeof window.QinbenHandleBack === 'function' ? window.QinbenHandleBack() : null
    })`);
    check('打包网页提供返回键优先退出放大预览的钩子；未放大时返回 false 交给原生内容保护',
      backHookIdle.type === 'function' && backHookIdle.consumed === false, JSON.stringify(backHookIdle));
    await evaluate(`document.getElementById('previewExpandBtn').click()`);
    await waitFor('打包网页进入放大预览', () => evaluate(`document.getElementById('previewStage').classList.contains('is-preview-expanded')`), { timeoutMs: 5000 });
    await settle();
    const backHookExpanded = await evaluate(`(() => {
      const first = window.QinbenHandleBack();
      const expanded = document.getElementById('previewStage').classList.contains('is-preview-expanded');
      const second = window.QinbenHandleBack();
      const guard = window.QinbenPosterHasContent();
      return { first, expanded, second, guard };
    })()`);
    check('放大预览时返回键钩子消费返回并退出放大，关闭后内容保护仍要求退出确认',
      backHookExpanded.first === true && backHookExpanded.expanded === false
        && backHookExpanded.second === false && backHookExpanded.guard === true,
      JSON.stringify(backHookExpanded));
    await evaluate(`(() => {
      const scroller = document.querySelector('.console-scroll');
      scroller.scrollTop = scroller.scrollHeight;
    })()`);
    await sleep(150);

    const pngStart = await evaluate('window.__androidBridgeState.begins.length');
    await evaluate(`document.getElementById('exportBtn').click()`);
    await waitFor('PNG 宿主保存完成', () => evaluate(`window.__androidBridgeState.finishes >= 1`), { timeoutMs: 30000 });
    await waitFor('PNG 导出状态恢复', () => evaluate(`!document.getElementById('exportBtn').classList.contains('is-busy') && !document.getElementById('exportBtn').disabled`), { timeoutMs: 15000 });
    const pngState = await evaluate(`(() => ({
      state: window.__androidBridgeState,
      label: document.getElementById('exportBtnLabel').textContent.trim(),
      toast: document.getElementById('toast').textContent.trim()
    }))()`);
    check('普通海报在 APK 中走 Android PNG 宿主保存，不落到 WebView 下载',
      pngState.state.begins.length === pngStart + 1
        && pngState.state.begins[pngStart].fileName.endsWith('.png')
        && pngState.state.begins[pngStart].mimeType === 'image/png'
        && pngState.state.finishes === 1
        && pngState.state.lastResult.png && pngState.state.lastResult.byteLength > 50000
        && pngState.label === '导出高清海报'
        && pngState.toast.includes('已保存') && pngState.toast.includes('Pictures/亲本画报/'),
      JSON.stringify({ begin: pngState.state.begins[pngStart], result: pngState.state.lastResult, label: pngState.label, toast: pngState.toast }));

    await evaluate(`document.getElementById('photo3dLauncherBtn').click()`);
    await waitFor('APK 内根目录 3D 开启', () => evaluate(`document.getElementById('posterFrame').classList.contains('is-photo3d')`), { timeoutMs: 15000 });
    await waitFor('3D 导出标签切换', () => evaluate(`document.getElementById('exportBtnLabel').textContent.trim() === '导出 Live 图'`), { timeoutMs: 5000 });
    await sleep(500);
    await evaluate(`document.getElementById('exportBtn').click()`);
    await waitFor('Live 图宿主保存完成', () => evaluate(`window.__androidBridgeState.finishes >= 2`), { timeoutMs: 120000, intervalMs: 200 });
    await waitFor('Live 导出状态恢复', () => evaluate(`!document.getElementById('exportBtn').classList.contains('is-busy') && !document.getElementById('exportBtn').disabled`), { timeoutMs: 15000 });
    const liveState = await evaluate(`(() => ({
      state: window.__androidBridgeState,
      label: document.getElementById('exportBtnLabel').textContent.trim(),
      toast: document.getElementById('toast').textContent.trim(),
      active: document.getElementById('posterFrame').classList.contains('is-photo3d')
    }))()`);
    check('Live 图在 APK 中走 Android JPEG 宿主保存并保留 Motion Photo 结构',
      liveState.state.begins.length === pngStart + 2
        && liveState.state.begins[pngStart + 1].fileName.endsWith('.jpg')
        && liveState.state.begins[pngStart + 1].mimeType === 'image/jpeg'
        && liveState.state.finishes === 2
        && liveState.state.lastResult.jpeg && liveState.state.lastResult.motionPhoto
        && liveState.state.lastResult.byteLength > 50000
        && liveState.active && liveState.label === '导出 Live 图'
        && liveState.toast.includes('Live 图已保存') && liveState.toast.includes('Pictures/亲本画报3D/'),
      JSON.stringify({ begin: liveState.state.begins[pngStart + 1], result: liveState.state.lastResult, label: liveState.label, toast: liveState.toast }));

    await evaluate(`document.getElementById('photo3dLauncherBtn').click()`);
    await waitFor('退出 APK 内 3D', () => evaluate(`!document.getElementById('posterFrame').classList.contains('is-photo3d')`), { timeoutMs: 10000 });
    await sleep(250);

    await evaluate(`window.__androidBridgeState.failNextFinish = true`);
    const beginsBeforeFailure = await evaluate('window.__androidBridgeState.begins.length');
    await evaluate(`document.getElementById('exportBtn').click()`);
    await waitFor('模拟保存失败并中止', () => evaluate(`window.__androidBridgeState.aborts >= 1 && !document.getElementById('exportBtn').classList.contains('is-busy') && !document.getElementById('exportBtn').disabled`), { timeoutMs: 30000 });
    const failureState = await evaluate(`(() => ({
      state: window.__androidBridgeState,
      label: document.getElementById('exportBtnLabel').textContent.trim(),
      toast: document.getElementById('toast').textContent.trim()
    }))()`);
    check('Android 宿主保存失败时正确中断并显示失败提示，按钮恢复',
      failureState.state.begins.length === beginsBeforeFailure + 1
        && failureState.state.finishes === 2
        && failureState.state.aborts === 1
        && failureState.label === '导出高清海报'
        && failureState.toast.includes('导出失败') && failureState.toast.includes('模拟相册写入失败'),
      JSON.stringify({ begins: failureState.state.begins.slice(-1), finishes: failureState.state.finishes, aborts: failureState.state.aborts, label: failureState.label, toast: failureState.toast }));

    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: mockScript.identifier });
    await send('Page.navigate', { url: pathToFileURL(htmlPath).href });
    await waitFor('无桥接页面初始化', () => evaluate(`document.readyState === 'complete' && Boolean(document.getElementById('exportBtn')) && document.querySelectorAll('.tab').length === 5`), { timeoutMs: 20000 });
    await settle();
    const fallback = await evaluate(`({
      hostAbsent: typeof window.QinbenHost === 'undefined',
      bridgeAbsent: typeof window.Qinben3DAndroid === 'undefined',
      tabs: document.querySelectorAll('.tab').length,
      adapterCount: document.querySelectorAll('#android-host-adapter').length
    })`);
    check('没有 Android 桥接时适配器不启用宿主保存，页面仍可按桌面浏览器方式使用',
      fallback.hostAbsent && fallback.bridgeAbsent && fallback.tabs === 5 && fallback.adapterCount === 1,
      JSON.stringify(fallback));

    const expectedConsole = consoleErrors.filter((error) => !error.includes('模拟相册写入失败'));
    const expectedLogs = logErrors.filter((error) => !error.includes('模拟相册写入失败'));
    check('页面无未预期的脚本错误、控制台错误或外部网络请求',
      pageErrors.length === 0 && expectedConsole.length === 0 && expectedLogs.length === 0 && externalRequests.length === 0,
      JSON.stringify({ pageErrors, consoleErrors, logErrors, externalRequests }));

    console.log(`\nSUMMARY: ${results.filter((item) => item.ok).length}/${results.length} passed`);
    if (results.some((item) => !item.ok)) process.exitCode = 1;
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
