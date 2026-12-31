// Decode an exported MP4 in headless Chrome and report dimensions, duration and frame change.
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { CDPConnection } from './cdp.mjs';

const file = path.resolve(process.argv[2] || path.join('test-artifacts', 'photo3d-android.mp4'));
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
if (!existsSync(file)) throw new Error(`找不到 MP4：${file}`);
const bytes = await fs.readFile(file);
const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), 'leaf3d-inspect-'));
const port = 14000 + Math.floor(Math.random() * 15000);
const chrome = spawn(chromePath, [
  '--headless=new',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-background-networking',
  '--mute-audio',
  '--user-data-dir=' + path.join(sandbox, 'profile'),
  '--remote-debugging-port=' + port,
  'about:blank'
], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
let stderr = '';
chrome.stderr.setEncoding('utf8');
chrome.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-3000); });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let client;
try {
  let version;
  const started = Date.now();
  while (Date.now() - started < 20000) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (response.ok) {
        version = await response.json();
        break;
      }
    } catch (error) { /* not ready */ }
    if (chrome.exitCode !== null) throw new Error(`Chrome exited: ${stderr}`);
    await sleep(150);
  }
  if (!version) throw new Error('Chrome debugging port did not open');
  client = await CDPConnection.connect(version.webSocketDebuggerUrl);
  const { targetId } = await client.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await client.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params = {}) => client.send(method, params, sessionId);
  await send('Runtime.enable');
  const expression = `(async () => {
    const bytes = Uint8Array.from(atob(${JSON.stringify(bytes.toString('base64'))}), (char) => char.charCodeAt(0));
    const blob = new Blob([bytes], { type: 'video/mp4' });
    const url = URL.createObjectURL(blob);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = url;
    await new Promise((resolve, reject) => {
      video.addEventListener('loadedmetadata', resolve, { once: true });
      video.addEventListener('error', () => reject(new Error('video decode error')), { once: true });
    });
    const drawAt = async (time) => {
      await new Promise((resolve, reject) => {
        video.addEventListener('seeked', resolve, { once: true });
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
    const result = { width: video.videoWidth, height: video.videoHeight, duration: video.duration, first, middle };
    URL.revokeObjectURL(url);
    return result;
  })()`;
  const response = await send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true
  });
  if (response.exceptionDetails) {
    throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
  }
  const result = response.result.value;
  result.file = file;
  result.bytes = bytes.length;
  result.motion = result.first !== result.middle;
  console.log(JSON.stringify(result, null, 2));
  if (result.width !== 1080 || result.height !== 1920 || Math.abs(result.duration - 4) > .35 || !result.motion) {
    process.exitCode = 1;
  }
} finally {
  try { if (client) client.close(); } catch (error) { /* ignore */ }
  try { chrome.kill(); } catch (error) { /* ignore */ }
  await sleep(300);
  await fs.rm(sandbox, { recursive: true, force: true });
}
