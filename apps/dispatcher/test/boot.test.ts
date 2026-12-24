import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'bun:test';
import { parseBoot, readBoot } from '../src/boot.ts';

const ID = '5A6153F5-6B82-4D90-AEC1-E8EDE0D31A2C';
const TIME = '{ sec = 1797919443, usec = 186551 } Tue Dec 22 14:04:03 2026';

describe('which start of the device this is', () => {
  it('reads the id and the time as macOS prints them', () => {
    expect(parseBoot(`${ID}\n${TIME}\n`)).toEqual({ id: ID, at: '2026-12-22T06:04:03.186Z' });
  });

  it('says nothing when either is missing or something else', () => {
    for (const text of [
      '',
      ID,
      `${ID}\n`,
      `${TIME}\n`,
      `\n${TIME}\n`,
      `unknown\n${TIME}\n`,
      `${ID}\nTue Dec 22 14:04:03 2026\n`,
    ])
      expect(parseBoot(text), JSON.stringify(text)).toBeUndefined();
  });

  it.skipIf(process.platform !== 'darwin')(
    'is the same however often it is read, and is what the system says',
    async () => {
      const id = execFileSync('/usr/sbin/sysctl', ['-n', 'kern.bootsessionuuid'], { encoding: 'utf8' }).trim();
      const [first, second] = [await readBoot(), await readBoot()];
      expect(first).toEqual({ id, at: expect.any(String) });
      expect(second?.id).toBe(id);
      expect(Date.parse(first!.at)).toBeLessThan(Date.now());
    },
  );
});
