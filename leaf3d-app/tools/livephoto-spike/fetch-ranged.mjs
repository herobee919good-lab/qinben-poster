// Fetch a large file in parallel HTTP ranges when the origin supports it.
import fs from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';

const [url, output, sizeText, connectionsText] = process.argv.slice(2);
if (!url || !output || !sizeText) {
  console.error('usage: fetch-ranged.mjs <url> <output> <total-bytes> [connections]');
  process.exit(2);
}
const total = Number(sizeText);
const connections = Number(connectionsText || 8);
const workDir = output + '.parts';
await fs.rm(workDir, { recursive: true, force: true });
await fs.mkdir(workDir, { recursive: true });
const headers = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  Referer: 'https://sj.qq.com/'
};

async function fetchPart(index, start, end) {
  const partPath = path.join(workDir, `part-${String(index).padStart(2, '0')}`);
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { ...headers, Range: `bytes=${start}-${end}` },
        signal: AbortSignal.timeout(15 * 60 * 1000)
      });
      if (response.status !== 206) {
        throw new Error(`expected HTTP 206, got ${response.status}`);
      }
      const expected = end - start + 1;
      const declared = Number(response.headers.get('content-length') || 0);
      if (declared !== expected) throw new Error(`part length ${declared}, expected ${expected}`);
      await pipeline(Readable.fromWeb(response.body), createWriteStream(partPath));
      const stat = await fs.stat(partPath);
      if (stat.size !== expected) throw new Error(`saved ${stat.size}, expected ${expected}`);
      console.log(`part ${index}: ${start}-${end} (${expected} bytes)`);
      return partPath;
    } catch (error) {
      console.error(`part ${index} attempt ${attempt}: ${error.message}`);
      if (attempt === 5) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
    }
  }
  throw new Error('unreachable');
}

const chunkSize = Math.ceil(total / connections);
const jobs = [];
for (let index = 0; index < connections; index += 1) {
  const start = index * chunkSize;
  if (start >= total) break;
  jobs.push(fetchPart(index, start, Math.min(total - 1, start + chunkSize - 1)));
}
const parts = await Promise.all(jobs);
await fs.writeFile(output, Buffer.alloc(0));
for (const part of parts) {
  await fs.appendFile(output, await fs.readFile(part));
}
const stat = await fs.stat(output);
if (stat.size !== total) throw new Error(`assembled ${stat.size}, expected ${total}`);
await fs.rm(workDir, { recursive: true, force: true });
console.log(`assembled ${output}: ${stat.size} bytes`);
