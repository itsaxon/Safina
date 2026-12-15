import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { inflateSync } from 'node:zlib';

type Bounds = { width: number; height: number; minX: number; minY: number; maxX: number; maxY: number };

function opaqueBounds(file: string): Bounds {
  const png = readFileSync(file);
  let offset = 8;
  let width = 0;
  let height = 0;
  let depth = 0;
  let colorType = 0;
  let interlace = 0;
  const chunks: Buffer[] = [];
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString('ascii', offset + 4, offset + 8);
    const data = png.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      depth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'IDAT') {
      chunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }
  assert.equal(depth, 8);
  assert.equal(colorType, 6, 'Expected an RGBA PNG');
  assert.equal(interlace, 0, 'Expected a non-interlaced PNG');

  const raw = inflateSync(Buffer.concat(chunks));
  const bpp = 4;
  const stride = width * bpp;
  let previous = Buffer.alloc(stride);
  let cursor = 0;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    const filter = raw[cursor];
    cursor += 1;
    const source = raw.subarray(cursor, cursor + stride);
    cursor += stride;
    const row = Buffer.alloc(stride);
    for (let x = 0; x < stride; x += 1) {
      const left = x >= bpp ? row[x - bpp] : 0;
      const up = previous[x];
      const upLeft = x >= bpp ? previous[x - bpp] : 0;
      let predictor = 0;
      if (filter === 1) predictor = left;
      else if (filter === 2) predictor = up;
      else if (filter === 3) predictor = (left + up) >> 1;
      else if (filter === 4) {
        const estimate = left + up - upLeft;
        const pa = Math.abs(estimate - left);
        const pb = Math.abs(estimate - up);
        const pc = Math.abs(estimate - upLeft);
        predictor = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      } else {
        assert.equal(filter, 0, `Unsupported PNG filter ${filter}`);
      }
      row[x] = (source[x] + predictor) & 0xff;
    }
    for (let x = 0; x < width; x += 1) {
      if (row[x * bpp + 3] >= 250) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    previous = row;
  }
  return { width, height, minX, minY, maxX, maxY };
}

test('macOS app icon keeps Apple safe-area padding', () => {
  const bounds = opaqueBounds('build/icon-mac.png');
  assert.equal(bounds.width, 1024);
  assert.equal(bounds.height, 1024);
  const width = bounds.maxX - bounds.minX + 1;
  const height = bounds.maxY - bounds.minY + 1;
  assert.ok(Math.abs(width - 824) <= 2 && Math.abs(height - 824) <= 2,
    `Expected an 824px rounded body, got ${width}x${height}`);
  assert.ok(Math.abs((bounds.minX + bounds.maxX + 1) / 2 - 512) <= 1);
  assert.ok(Math.abs((bounds.minY + bounds.maxY + 1) / 2 - 512) <= 1);

  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
    build?: { mac?: { icon?: string } };
  };
  assert.equal(pkg.build?.mac?.icon, 'build/icon-mac.png');
});
