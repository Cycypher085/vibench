import { inflateSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { FRUITS, textPng } from '../src/png.ts';

// The picture of a word an e2e scenario attaches to an issue: claude saying the word shows it saw the
// image without reading the file. Big black capitals on white, no font needed.

/** The width and height in the PNG header, and its rows of RGB pixels. */
function decode(png: Buffer) {
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const idat = png.indexOf('IDAT');
  const length = png.readUInt32BE(idat - 4);
  const raw = inflateSync(png.subarray(idat + 4, idat + 4 + length));
  const stride = 1 + width * 3;
  const dark = (x: number, y: number) => raw[y * stride + 1 + x * 3] === 0;
  return { width, height, dark };
}

it('draws each letter 5×7 cells with a gap, at the scale given, on a margin', () => {
  const png = textPng('MANGO', 10);
  expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const { width, height, dark } = decode(png);
  // 5 letters of 5 cells, 4 gaps of 1, a margin of 2 cells on each side.
  expect(width).toBe((5 * 5 + 4 + 4) * 10);
  expect(height).toBe((7 + 4) * 10);
  // The margin is white; M's top-left cell is black.
  expect(dark(0, 0)).toBe(false);
  expect(dark(20, 20)).toBe(true);
  // M's top middle cell is white.
  expect(dark(20 + 2 * 10, 20)).toBe(false);
});

it('knows every letter of the words it picks from, and no other', () => {
  for (const word of FRUITS) expect(() => textPng(word)).not.toThrow();
  expect(() => textPng('XYZ')).toThrow(/X/);
});
