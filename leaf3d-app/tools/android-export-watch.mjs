// Click the WebView export button and watch the exported Live Photo JPG reach MediaStore.
import { CDPConnection } from '../tests/cdp.mjs';

const endpoint = process.env.WEBVIEW_CDP || 'http://127.0.0.1:9223/json';
const targets = await (await fetch(endpoint)).json();
const target = targets.find((item) => item.type === 'page' && item.url.includes('index.html')) || targets[0];
if (!target) throw new Error('No WebView page target found');
const client = await CDPConnection.connect(target.webSocketDebuggerUrl);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function evaluate(expression) {
  const response = await client.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true
  });
  if (response.exceptionDetails) {
    throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
  }
  return response.result ? response.result.value : undefined;
}
try {
  const before = await evaluate(`document.getElementById('photo3dStatus').textContent`);
  console.log(`before: ${before}`);
  await evaluate(`document.getElementById('exportBtn').click()`);
  const started = Date.now();
  let last = '';
  while (Date.now() - started < 180000) {
    const state = await evaluate(`(() => {
      const status = document.getElementById('photo3dStatus').textContent;
      const button = document.getElementById('exportBtn');
      return {
        status,
        disabled: button.disabled,
        label: document.getElementById('exportBtnLabel').textContent,
        shareHidden: document.getElementById('photo3dShareBtn').hidden,
        busy: button.classList.contains('is-busy')
      };
    })()`);
    const line = `${state.label} | ${state.status} | shareHidden=${state.shareHidden}`;
    if (line !== last) {
      console.log(`[${Math.round((Date.now() - started) / 1000)}s] ${line}`);
      last = line;
    }
    if (!state.busy && state.status.startsWith('已保存到相册')) {
      console.log('EXPORTED');
      break;
    }
    if (!state.busy && state.status.startsWith('导出失败')) {
      console.error('EXPORT FAILED');
      process.exitCode = 1;
      break;
    }
    await sleep(500);
  }
} finally {
  client.close();
}
