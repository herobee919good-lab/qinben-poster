// Upload the deterministic transparent leaf fixtures into the debuggable WebView.
import { CDPConnection } from '../tests/cdp.mjs';
import { createFixtures } from '../tests/fixtures.mjs';

const endpoint = process.env.WEBVIEW_CDP || 'http://127.0.0.1:9223/json';
const targets = await (await fetch(endpoint)).json();
const target = targets.find((item) => item.type === 'page' && item.url.includes('index.html')) || targets[0];
if (!target) throw new Error('No WebView page target found');
const client = await CDPConnection.connect(target.webSocketDebuggerUrl);
const fixtures = createFixtures();
const plan = [
  ['mother', fixtures.mother],
  ['father', fixtures.father],
  ['accent', fixtures.accent],
  ['accent2', fixtures.accent2]
];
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
  for (const [key, fixture] of plan) {
    const expression = `(() => {
      const input = document.getElementById('fileInput');
      input.dataset.layer = ${JSON.stringify(key)};
      const transfer = new DataTransfer();
      transfer.items.add(new File([Uint8Array.from(atob(${JSON.stringify(fixture.base64)}), (char) => char.charCodeAt(0))], ${JSON.stringify(fixture.name)}, { type: 'image/png' }));
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return input.files.length;
    })()`;
    await evaluate(expression);
    const started = Date.now();
    while (Date.now() - started < 20000) {
      const ready = await evaluate(`(() => {
        const root = document.querySelector('.upload-card[data-layer="${key}"]');
        if (!root) return false;
        return root.classList.contains('has-image') && !root.classList.contains('is-busy');
      })()`);
      if (ready) break;
      await sleep(150);
    }
    console.log(`${key}: ${fixture.name}`);
  }
  console.log('done');
} finally {
  client.close();
}
