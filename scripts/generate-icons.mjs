import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createPng(size, drawPixel) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter none
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = drawPixel(x, y, size);
      const idx = rowStart + 1 + x * 4;
      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = a;
    }
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function drawBetterBilIcon(x, y, size) {
  const nx = (x + 0.5) / size;
  const ny = (y + 0.5) / size;

  // Rounded square mask
  const r = 0.22;
  const cx = Math.max(r, Math.min(1 - r, nx));
  const cy = Math.max(r, Math.min(1 - r, ny));
  const dist = Math.hypot(nx - cx, ny - cy);
  if (dist > r) {
    return [0, 0, 0, 0];
  }

  // Diagonal gradient from Bilibili pink (#FB7299) to cyber blue (#00AEEC)
  const t = Math.max(0, Math.min(1, nx * 0.55 + ny * 0.45));
  let red = Math.round(251 * (1 - t) + 0 * t);
  let green = Math.round(114 * (1 - t) + 174 * t);
  let blue = Math.round(153 * (1 - t) + 236 * t);

  // Subtle white rounded TV antenna ears at top
  const leftEar = Math.abs((ny - 0.16) - (nx - 0.34) * 1.1) < 0.045 && nx >= 0.28 && nx <= 0.44 && ny >= 0.12 && ny <= 0.28;
  const rightEar = Math.abs((ny - 0.16) + (nx - 0.66) * 1.1) < 0.045 && nx >= 0.56 && nx <= 0.72 && ny >= 0.12 && ny <= 0.28;

  // Stylized crisp white "B" + lightning bolt emblem inside
  const inStem = nx >= 0.28 && nx <= 0.40 && ny >= 0.28 && ny <= 0.78;
  const topLoop =
    ny >= 0.28 && ny <= 0.54 &&
    nx >= 0.36 && nx <= 0.70 &&
    (ny <= 0.37 || ny >= 0.46 || nx >= 0.60);
  const botLoop =
    ny >= 0.47 && ny <= 0.78 &&
    nx >= 0.36 && nx <= 0.73 &&
    (ny <= 0.56 || ny >= 0.69 || nx >= 0.63);

  // Small cyan/gold boost dot at bottom right
  const boostDot = Math.hypot(nx - 0.78, ny - 0.25) < 0.085;

  if (boostDot) {
    return [255, 240, 120, 255];
  }
  if (leftEar || rightEar || inStem || topLoop || botLoop) {
    return [255, 255, 255, 255];
  }

  return [red, green, blue, 255];
}

const outDir = path.resolve(process.cwd(), 'public', 'icon');
fs.mkdirSync(outDir, { recursive: true });

for (const size of [16, 32, 48, 128]) {
  const png = createPng(size, drawBetterBilIcon);
  fs.writeFileSync(path.join(outDir, `${size}.png`), png);
}

console.log('Generated BetterBil icons: 16, 32, 48, 128');
