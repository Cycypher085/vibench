import { expect, it } from 'vitest';
import { fc } from '../../../packages/connection/test/support/property.ts';
import { holdsBack } from '../src/lib/connection/version-hold.ts';

const page = { apiVersion: 1, tunnelVersion: 1 };
const record = { schema: 1 as const, hostId: 'rh_' + 'a'.repeat(43), page, host: page, at: 100 };
const expires = record.at + 14 * 86400000;

it('只在相等记录仍有效时拦下不同接口或隧道，满十四天即放行', () => {
  const next = { ...page, apiVersion: 2 };
  expect(holdsBack(record, next, expires - 1)).toBe(true);
  expect(holdsBack(record, { ...page, tunnelVersion: 2 }, record.at)).toBe(true);
  expect(holdsBack(record, next, expires)).toBe(false);
  expect(holdsBack(undefined, next, record.at)).toBe(false);
  expect(holdsBack(record, next, record.at - 1)).toBe(false);
});

it('任意版本的兼容更新、两端已不同或记录过期时都放行', () => {
  const version = fc.integer({ min: 1, max: 10000 });
  const pair = fc.record({ apiVersion: version, tunnelVersion: version });
  fc.assert(
    fc.property(pair, pair, fc.nat(), (page, mine, age) => {
      const equal = { ...record, page, host: page };
      expect(holdsBack(equal, page, record.at + age)).toBe(false);
      expect(holdsBack(equal, mine, expires + age)).toBe(false);
      for (const key of ['apiVersion', 'tunnelVersion'] as const) {
        const host = { ...page, [key]: page[key] + 1 };
        expect(holdsBack({ ...equal, host }, mine, record.at)).toBe(false);
      }
    }),
    { seed: 121714 },
  );
});
