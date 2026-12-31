// Small ADB helper for the verification emulator. Not part of the app.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const adb = 'D:\\azmnq\\Androidbox\\sdk\\platform-tools\\adb.exe';
const serial = 'emulator-5580';
process.env.ADB_SERVER_SOCKET = process.env.ADB_SERVER_SOCKET || 'tcp:127.0.0.1:5137';
function run(args, options = {}) {
  const result = spawnSync(adb, ['-s', serial, ...args], { encoding: 'utf8', ...options });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout || `adb ${args.join(' ')} failed`);
  return result.stdout || '';
}

const [command, ...rest] = process.argv.slice(2);
if (command === 'dump') {
  run(['shell', 'uiautomator', 'dump', '/sdcard/livephoto-ui.xml']);
  const xml = run(['exec-out', 'cat', '/sdcard/livephoto-ui.xml']);
  const nodes = [...xml.matchAll(/<node\b[^>]*>/g)].map((match) => match[0]);
  let index = 0;
  for (const node of nodes) {
    const attr = (name) => (node.match(new RegExp(`${name}="([^"]*)"`)) || [])[1] || '';
    const text = attr('text');
    const desc = attr('content-desc');
    const bounds = attr('bounds');
    if (!text && !desc) continue;
    console.log(`${String(index).padStart(3)} text=${text} desc=${desc} clickable=${attr('clickable')} bounds=${bounds}`);
    index += 1;
  }
} else if (command === 'tap') {
  run(['shell', 'input', 'tap', rest[0], rest[1]]);
} else if (command === 'key') {
  run(['shell', 'input', 'keyevent', rest[0]]);
} else if (command === 'screenshot') {
  const remote = '/sdcard/livephoto-shot.png';
  run(['shell', 'screencap', '-p', remote]);
  const destination = path.resolve(rest[0]);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const bytes = spawnSync(adb, ['-s', serial, 'exec-out', 'cat', remote], { env: process.env });
  if (bytes.status !== 0) throw new Error(String(bytes.stderr));
  fs.writeFileSync(destination, bytes.stdout);
  console.log(destination);
} else {
  console.error('usage: node android-ui.mjs dump | tap X Y | key KEYCODE | screenshot FILE');
  process.exitCode = 2;
}
