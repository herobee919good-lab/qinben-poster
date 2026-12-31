// Decode-level checks for the generated Live Photo probes. Independent of XHS.
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const outputDir = path.join(root, 'test-artifacts', 'livephoto-verification');
const probeDir = path.join(outputDir, 'probes');
const workDir = path.join(root, '.toolchain', 'livephoto-work');
const manifest = JSON.parse(await fs.readFile(path.join(probeDir, 'build-manifest.json'), 'utf8'));
const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
const ffprobe = process.env.FFPROBE_PATH || 'ffprobe';

function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`${command} failed (${result.status}):\n${result.stderr || result.stdout}`);
  }
  return { stdout: (result.stdout || '').trim(), stderr: (result.stderr || '').trim() };
}

async function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function probe(file) {
  const { stdout } = run(ffprobe, [
    '-v', 'error', '-show_format', '-show_streams', '-of', 'json', file
  ]);
  return JSON.parse(stdout);
}

const report = {
  generatedAt: new Date().toISOString(),
  tools: {
    ffmpeg: run(ffmpeg, ['-version']).stdout.split(/\r?\n/)[0],
    ffprobe: run(ffprobe, ['-version']).stdout.split(/\r?\n/)[0]
  },
  checks: [],
  media: {}
};
function check(name, condition, detail = '') {
  report.checks.push({ name, ok: Boolean(condition), detail });
  if (!condition) throw new Error(`FAIL ${name}: ${detail}`);
}

for (const item of manifest.files) {
  const bytes = await fs.readFile(path.join(probeDir, item.name));
  check(`${item.name} SHA-256 与构建清单一致`, (await sha256(bytes)) === item.sha256, item.sha256);
  check(`${item.name} 字节数与构建清单一致`, bytes.length === item.bytes, `${bytes.length}`);
}

// The XMP says the MP4 starts at jpegBytes and runs to EOF.
const motionPath = path.join(probeDir, 'candidate-motion-photo.jpg');
const motionBytes = await fs.readFile(motionPath);
check(
  'Motion Photo 的 JPEG 结束标记与 XMP 偏移一致',
  motionBytes[manifest.motionPhoto.jpegBytes - 2] === 0xff
    && motionBytes[manifest.motionPhoto.jpegBytes - 1] === 0xd9,
  `EOI at ${manifest.motionPhoto.jpegBytes}`
);
const internalMp4 = path.join(workDir, 'extracted-from-motion-photo.mp4');
await fs.writeFile(internalMp4, motionBytes.subarray(manifest.motionPhoto.jpegBytes));
const internalProbe = probe(internalMp4);
const internalVideo = internalProbe.streams.find((stream) => stream.codec_type === 'video');
check('内嵌视频是 1080×1920 H.264', internalVideo.width === 1080 && internalVideo.height === 1920 && internalVideo.codec_name === 'h264',
  `${internalVideo.codec_name} ${internalVideo.width}×${internalVideo.height}`);
check('内嵌视频时长约 3 秒', Math.abs(Number(internalProbe.format.duration) - 3) < 0.1, internalProbe.format.duration);
check('内嵌视频没有音轨', !internalProbe.streams.some((stream) => stream.codec_type === 'audio'), 'no audio');
report.media.motionPhotoInternalVideo = {
  codec: internalVideo.codec_name,
  width: internalVideo.width,
  height: internalVideo.height,
  duration: internalProbe.format.duration,
  bytes: (await fs.stat(internalMp4)).size
};

// Standard decoders must still read each JPEG as a normal still image.
for (const name of ['candidate-motion-photo.jpg', 'candidate-apple-live.JPG', 'control-plain.jpg']) {
  const file = path.join(probeDir, name);
  const { stderr } = run(ffmpeg, ['-y', '-v', 'error', '-i', file, '-frames:v', '1', '-f', 'null', '-']);
  check(`${name} 可被标准 JPEG 解码器读取`, stderr === '', stderr.slice(0, 300));
  const p = probe(file);
  const video = p.streams.find((stream) => stream.codec_type === 'video');
  check(`${name} 的静态图为 1080×1920`, video.width === 1080 && video.height === 1920, `${video.width}×${video.height}`);
  report.media[name] = { codec: video.codec_name, width: video.width, height: video.height };
}

const movProbe = probe(path.join(probeDir, 'candidate-apple-live.MOV'));
const movVideo = movProbe.streams.find((stream) => stream.codec_type === 'video');
check('Apple 配对 MOV 是可解码的 1080×1920 H.264', movVideo.codec_name === 'h264' && movVideo.width === 1080 && movVideo.height === 1920,
  `${movVideo.codec_name} ${movVideo.width}×${movVideo.height}`);
check('Apple 配对 MOV 时长约 3 秒', Math.abs(Number(movProbe.format.duration) - 3) < 0.1, movProbe.format.duration);
const movDecoder = run(ffmpeg, ['-y', '-v', 'error', '-i', path.join(probeDir, 'candidate-apple-live.MOV'), '-f', 'null', '-']);
check('Apple 配对 MOV 可完整解码', movDecoder.stderr === '', movDecoder.stderr.slice(0, 300));
report.media.appleMov = {
  codec: movVideo.codec_name,
  width: movVideo.width,
  height: movVideo.height,
  duration: movProbe.format.duration,
  bytes: (await fs.stat(path.join(probeDir, 'candidate-apple-live.MOV'))).size
};

report.result = 'all-decode-checks-passed';
await fs.writeFile(path.join(outputDir, 'validation.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
