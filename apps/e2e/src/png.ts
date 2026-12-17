// Solid-colour PNGs for artifacts: level 0 makes a large file (640×640 is over 1 MiB, stored by path
// rather than as a snapshot), the default level a small one. And the picture of a word, for an image
// an agent must look at to tell what it says.
import { crc32, deflateSync } from 'node:zlib';

export function solidPng(rgb: [number, number, number], size = 8, level = 6): Buffer {
  const row = Buffer.from([0, ...Array.from({ length: size }, () => rgb).flat()]);
  return png(size, size, Array.from({ length: size }, () => row), level);
}

/** Words of the letters below, to pick one at random. */
export const FRUITS = ['MANGO', 'LEMON', 'GRAPE', 'PEACH', 'OLIVE', 'MELON', 'KIWI', 'PECAN'];

/** Capitals in 5×7 cells, '#' black. */
const LETTERS: Record<string, string[]> = {
  A: [' ### ', '#   #', '#   #', '#####', '#   #', '#   #', '#   #'],
  C: [' ####', '#    ', '#    ', '#    ', '#    ', '#    ', ' ####'],
  E: ['#####', '#    ', '#    ', '#### ', '#    ', '#    ', '#####'],
  G: [' ####', '#    ', '#    ', '#  ##', '#   #', '#   #', ' ### '],
  H: ['#   #', '#   #', '#   #', '#####', '#   #', '#   #', '#   #'],
  I: ['#####', '  #  ', '  #  ', '  #  ', '  #  ', '  #  ', '#####'],
  K: ['#   #', '#  # ', '# #  ', '##   ', '# #  ', '#  # ', '#   #'],
  L: ['#    ', '#    ', '#    ', '#    ', '#    ', '#    ', '#####'],
  M: ['#   #', '## ##', '# # #', '#   #', '#   #', '#   #', '#   #'],
  N: ['#   #', '##  #', '# # #', '#  ##', '#   #', '#   #', '#   #'],
  O: [' ### ', '#   #', '#   #', '#   #', '#   #', '#   #', ' ### '],
  P: ['#### ', '#   #', '#   #', '#### ', '#    ', '#    ', '#    '],
  R: ['#### ', '#   #', '#   #', '#### ', '# #  ', '#  # ', '#   #'],
  V: ['#   #', '#   #', '#   #', '#   #', '#   #', ' # # ', '  #  '],
  W: ['#   #', '#   #', '#   #', '#   #', '# # #', '## ##', '#   #'],
};

/** `word` in black capitals on white, each cell `scale` pixels, a margin of two cells around it. */
export function textPng(word: string, scale = 12): Buffer {
  const glyphs = [...word].map((letter) => {
    const glyph = LETTERS[letter];
    if (!glyph) throw new Error(`no glyph for ${letter}`);
    return glyph;
  });
  const columns = glyphs.length * 6 - 1 + 4;
  const rows = 7 + 4;
  const dark = (column: number, row: number) => {
    const x = column - 2;
    const y = row - 2;
    if (x < 0 || y < 0 || y >= 7 || x % 6 === 5) return false;
    return glyphs[Math.floor(x / 6)]?.[y]?.[x % 6] === '#';
  };
  const lines = Array.from({ length: rows * scale }, (_, py) =>
    Buffer.from([
      0,
      ...Array.from({ length: columns * scale }, (_, px) =>
        dark(Math.floor(px / scale), Math.floor(py / scale)) ? [0, 0, 0] : [255, 255, 255],
      ).flat(),
    ]),
  );
  return png(columns * scale, rows * scale, lines);
}

/** An RGB PNG of these rows, each led by its filter byte. */
function png(width: number, height: number, rows: Buffer[], level = 6): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bits per channel
  header[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows), { level })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
