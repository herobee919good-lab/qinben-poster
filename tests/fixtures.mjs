// Generates small valid PNG fixtures on the fly (no binary files are committed).
// Leaf shapes use a transparent background so the page's alpha-trimming path is exercised too.
import zlib from 'node:zlib';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuffer = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

export function encodePng(width, height, fillPixel) {
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter: None
    for (let x = 0; x < width; x += 1) {
      const [r, g, b, a] = fillPixel(x, y);
      const offset = rowStart + 1 + x * 4;
      raw[offset] = r;
      raw[offset + 1] = g;
      raw[offset + 2] = b;
      raw[offset + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function leafFixture(width, height, [r, g, b], rotate = 0) {
  const cx = width / 2;
  const cy = height / 2;
  const radiusX = width * 0.4;
  const radiusY = height * 0.43;
  const cos = Math.cos(rotate);
  const sin = Math.sin(rotate);
  return encodePng(width, height, (x, y) => {
    const dx = x - cx;
    const dy = y - cy;
    const u = dx * cos + dy * sin;
    const v = -dx * sin + dy * cos;
    const q = (u * u) / (radiusX * radiusX) + (v * v) / (radiusY * radiusY);
    if (q > 1) return [0, 0, 0, 0];
    // Brighter toward the centre and along a soft midrib.
    const shade = 0.82 + 0.18 * (1 - q);
    const rib = Math.exp(-(u * u) / (width * width * 0.00018)) * 28;
    const edge = q > 0.93 ? 0.82 : 1;
    const channel = (value) => Math.max(0, Math.min(255, Math.round((value * shade + rib) * edge)));
    return [channel(r), channel(g), channel(b), 255];
  });
}

function toFixture(name, buffer) {
  return { name, type: 'image/png', base64: buffer.toString('base64'), bytes: buffer.length };
}

export function createFixtures() {
  return {
    mother: toFixture('mother.png', leafFixture(420, 320, [62, 120, 74], -0.08)),
    father: toFixture('father.png', leafFixture(400, 360, [116, 76, 132], 0.12)),
    accent: toFixture('mother-accent.png', leafFixture(220, 220, [214, 142, 58], 0.3)),
    accent2: toFixture('father-accent.png', leafFixture(220, 220, [48, 132, 142], -0.25)),
    gallery: [
      toFixture('leaf-01.png', leafFixture(320, 440, [58, 112, 72], 0.05)),
      toFixture('leaf-02.png', leafFixture(320, 440, [128, 74, 112], -0.1)),
      toFixture('leaf-03.png', leafFixture(320, 440, [176, 98, 62], 0.14))
    ],
    galleryMany: Array.from({ length: 15 }, (_, index) => {
      const r = 40 + ((index * 37) % 180);
      const g = 70 + ((index * 53) % 150);
      const b = 60 + ((index * 29) % 160);
      const rotate = ((index % 7) - 3) * 0.045;
      return toFixture(
        `leaf-many-${String(index + 1).padStart(2, '0')}.png`,
        leafFixture(300, 420, [r, g, b], rotate)
      );
    })
  };
}
