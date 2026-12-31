// Evaluate expressions inside the debuggable Android WebView.
import { CDPConnection } from '../tests/cdp.mjs';

const endpoint = process.env.WEBVIEW_CDP || 'http://127.0.0.1:9223/json';
const expression = process.argv.slice(2).join(' ');
if (!expression) {
  console.error('usage: node tools/android-cdp-eval.mjs "<expression>"');
  process.exit(2);
}
const targets = await (await fetch(endpoint)).json();
const target = targets.find((item) => item.type === 'page' && item.url.includes('index.html')) || targets[0];
if (!target) throw new Error('No WebView page target found');
const client = await CDPConnection.connect(target.webSocketDebuggerUrl);
try {
  const response = await client.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true
  });
  if (response.exceptionDetails) {
    console.error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
    process.exitCode = 1;
  } else {
    const value = response.result ? response.result.value : undefined;
    console.log(typeof value === 'string' ? value : JSON.stringify(value, null, 2));
  }
} finally {
  client.close();
}
