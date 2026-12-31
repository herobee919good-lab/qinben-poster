// Build format-level Live Photo probes from the existing 3D sample.
// This is verification-only tooling. It does not change the app or its exporter.
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const sourceVideo = path.join(root, 'test-artifacts', 'photo3d-android.mp4');
const outputDir = path.join(root, 'test-artifacts', 'livephoto-verification', 'probes');
const workDir = path.join(root, '.toolchain', 'livephoto-work');
const moduleDir = path.join(root, '.toolchain', 'livephoto-node', 'node_modules');
const { pairLivePhoto, readAppleLivePhotoExifId } = await import(
  pathToFileURL(path.join(moduleDir, 'apple-live-photo-pair-js', 'dist', 'index.js')).href
);

await fs.rm(outputDir, { recursive: true, force: true });
await fs.rm(workDir, { recursive: true, force: true });
await fs.mkdir(outputDir, { recursive: true });
await fs.mkdir(workDir, { recursive: true });

function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`${command} failed (${result.status}):\n${result.stderr || result.stdout}`);
  }
  return (result.stdout || '').trim();
}

async function sha256(file) {
  return createHash('sha256').update(await fs.readFile(file)).digest('hex');
}

const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
const ffprobe = process.env.FFPROBE_PATH || 'ffprobe';

// A three-second H.264 clip, remuxed without re-encoding.
const clipMp4 = path.join(workDir, 'clip-3s.mp4');
run(ffmpeg, [
  '-y', '-hide_banner', '-loglevel', 'error', '-i', sourceVideo,
  '-t', '3', '-map', '0:v:0', '-c', 'copy', '-an', '-movflags', '+faststart',
  clipMp4
]);

// The same frames in a QuickTime container for the Apple-style pair.
const clipMov = path.join(workDir, 'clip-3s.mov');
run(ffmpeg, [
  '-y', '-hide_banner', '-loglevel', 'error', '-i', clipMp4,
  '-map', '0:v:0', '-c', 'copy', '-an', '-f', 'mov', '-movflags', '+faststart',
  clipMov
]);

async function extractJpeg(seconds, destination) {
  run(ffmpeg, [
    '-y', '-hide_banner', '-loglevel', 'error', '-ss', String(seconds), '-i', sourceVideo,
    '-frames:v', '1', '-q:v', '1', '-pix_fmt', 'yuvj420p', destination
  ]);
}

const stillPlain = path.join(workDir, 'still-plain.jpg');
await extractJpeg(0, stillPlain);
await fs.copyFile(stillPlain, path.join(outputDir, 'control-plain.jpg'));

// ---- Google Motion Photo (single JPEG with appended MP4 and XMP) ----
// Layout mirrors Google's Motion Photo XMP: legacy MicroVideoOffset plus the
// Container:Directory item lengths. Offsets are cross-checked by the inspector.
const motionVideo = await fs.readFile(clipMp4);
const motionStill = await fs.readFile(stillPlain);
const xmp = [
  '<x:xmpmeta xmlns:x="adobe:ns:meta/">',
  '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">',
  '<rdf:Description rdf:about=""',
  ' xmlns:GCamera="http://ns.google.com/photos/1.0/camera/"',
  ' xmlns:Container="http://ns.google.com/photos/1.0/container/"',
  ' xmlns:Item="http://ns.google.com/photos/1.0/container/item/"',
  ' GCamera:MotionPhoto="1"',
  ' GCamera:MotionPhotoVersion="1"',
  ' GCamera:MotionPhotoPresentationTimestampUs="0"',
  ' GCamera:MicroVideo="1"',
  ' GCamera:MicroVideoVersion="1"',
  ` GCamera:MicroVideoOffset="${motionVideo.length}"`,
  ' GCamera:MicroVideoPresentationTimestampUs="0">',
  '<Container:Directory><rdf:Seq>',
  '<rdf:li rdf:parseType="Resource"><Container:Item Item:Semantic="Primary" Item:Mime="image/jpeg" Item:Length="0" Item:Padding="0"/></rdf:li>',
  `<rdf:li rdf:parseType="Resource"><Container:Item Item:Semantic="MotionPhoto" Item:Mime="video/mp4" Item:Length="${motionVideo.length}" Item:Padding="0"/></rdf:li>`,
  '</rdf:Seq></Container:Directory>',
  '</rdf:Description></rdf:RDF></x:xmpmeta>'
].join('\n');

function injectXmp(jpegBytes, xml) {
  if (jpegBytes.readUInt16BE(0) !== 0xffd8) throw new Error('JPEG SOI missing');
  const identifier = Buffer.from('http://ns.adobe.com/xap/1.0/\0', 'ascii');
  const payload = Buffer.concat([identifier, Buffer.from(xml, 'utf8')]);
  if (payload.length + 2 > 0xffff) throw new Error('XMP APP1 segment too large');
  const segment = Buffer.alloc(2 + 2 + payload.length);
  segment.writeUInt16BE(0xffe1, 0);
  segment.writeUInt16BE(payload.length + 2, 2);
  payload.copy(segment, 4);

  // Keep a JFIF APP0 first if present, then insert XMP so all other segments follow.
  let at = 2;
  if (jpegBytes[at] === 0xff && jpegBytes[at + 1] === 0xe0) {
    at += 2 + jpegBytes.readUInt16BE(at + 2);
  }
  return Buffer.concat([jpegBytes.subarray(0, at), segment, jpegBytes.subarray(at)]);
}

const motionJpeg = Buffer.concat([injectXmp(motionStill, xmp), motionVideo]);
await fs.writeFile(path.join(outputDir, 'candidate-motion-photo.jpg'), motionJpeg);

// ---- Apple-style Live Photo pair (JPEG + MOV with shared AssetIdentifier) ----
// The library is MIT-licensed (apple-live-photo-pair-js) and writes EXIF Tag 17,
// QuickTime content.identifier, and the mebx still-image-time timed metadata track.
const keyTimeSec = 1.2;
const appleStillPath = path.join(workDir, 'still-apple.jpg');
await extractJpeg(keyTimeSec, appleStillPath);
const appleStill = await fs.readFile(appleStillPath);
const appleMov = await fs.readFile(clipMov);
const paired = pairLivePhoto({
  jpeg: appleStill,
  mov: appleMov,
  keyTimeSec,
  contentIdentifier: '19B89049-F070-4A74-92D6-91C02993B75C'
});
await fs.writeFile(path.join(outputDir, 'candidate-apple-live.JPG'), paired.jpeg);
await fs.writeFile(path.join(outputDir, 'candidate-apple-live.MOV'), paired.mov);
const readBackId = readAppleLivePhotoExifId(paired.jpeg);
const livpPath = path.join(outputDir, 'candidate-apple-live.livp');
run('python', [
  path.join(root, 'tools', 'livephoto-spike', 'make-livp.py'),
  livpPath,
  path.join(outputDir, 'candidate-apple-live.JPG'),
  path.join(outputDir, 'candidate-apple-live.MOV')
]);

// A plain standalone video is the control for how XHS treats normal video posts.
await fs.copyFile(sourceVideo, path.join(outputDir, 'control-video.mp4'));

const manifest = {
  generatedAt: new Date().toISOString(),
  purpose: 'Format-level probes for Xiaohongshu Android Live Photo feasibility; not product output.',
  source: {
    file: 'test-artifacts/photo3d-android.mp4',
    bytes: (await fs.stat(sourceVideo)).size,
    sha256: await sha256(sourceVideo)
  },
  clip: {
    durationSec: 3,
    width: 1080,
    height: 1920,
    codec: 'copy of the existing H.264 MP4 without audio',
    bytes: motionVideo.length,
    sha256: await sha256(clipMp4)
  },
  apple: {
    contentIdentifier: paired.contentIdentifier,
    readBackContentIdentifier: readBackId,
    keyTimeSec,
    note: 'Format-level JPEG+MOV pair, not a camera-origin Live Photo and not imported into iOS Photos.'
  },
  motionPhoto: {
    method: 'JPEG with XMP APP1 followed by the MP4 payload',
    videoOffsetFromEof: motionVideo.length,
    jpegBytes: motionJpeg.length - motionVideo.length,
    totalBytes: motionJpeg.length
  },
  files: []
};

for (const name of [
  'candidate-motion-photo.jpg',
  'candidate-apple-live.JPG',
  'candidate-apple-live.MOV',
  'candidate-apple-live.livp',
  'control-plain.jpg',
  'control-video.mp4'
]) {
  const file = path.join(outputDir, name);
  manifest.files.push({
    name,
    bytes: (await fs.stat(file)).size,
    sha256: await sha256(file)
  });
}
await fs.writeFile(path.join(outputDir, 'build-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(JSON.stringify(manifest, null, 2));
