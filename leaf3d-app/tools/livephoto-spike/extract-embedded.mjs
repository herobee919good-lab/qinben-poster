// Extract the MP4 payload from a Motion Photo JPEG using its XMP offset.
import fs from 'node:fs/promises';

const [source, destination] = process.argv.slice(2);
if (!source || !destination) {
  console.error('usage: extract-embedded.mjs <motion-photo.jpg> <output.mp4>');
  process.exit(2);
}
const bytes = await fs.readFile(source);
const text = bytes.toString('latin1');
const match = /GCamera:MicroVideoOffset="(\d+)"/.exec(text);
if (!match) throw new Error('GCamera:MicroVideoOffset not found');
const length = Number(match[1]);
if (!Number.isSafeInteger(length) || length <= 0 || length >= bytes.length) {
  throw new Error(`invalid video length: ${length}`);
}
const video = bytes.subarray(bytes.length - length);
if (video.subarray(4, 8).toString('ascii') !== 'ftyp') throw new Error('embedded MP4 has no ftyp box');
await fs.writeFile(destination, video);
console.log(JSON.stringify({ source, destination, videoOffset: bytes.length - length, videoBytes: length }));
