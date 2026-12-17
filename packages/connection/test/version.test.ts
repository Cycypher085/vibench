import { describe, expect, it } from '@vibench/test-kit';
import { API_VERSION, TUNNEL_VERSION, compareVersions, parseVersionInfo } from '../src/version.ts';
import { versions } from './fixtures.ts';

describe('永久版本发现信封', () => {
  it('接受当前 API 与 tunnel 版本的四字段信封', () => {
    const current = { ...versions, apiVersion: API_VERSION, tunnelVersion: TUNNEL_VERSION };
    expect(parseVersionInfo(current)).toEqual(current);
  });
  it.each([
    null,
    [],
    {},
    { ...versions, extra: 1 },
    { ...versions, build: '' },
    { ...versions, build: 'a'.repeat(129) },
    ...[0, -1, 1.5, '1', NaN, Infinity, Number.MAX_SAFE_INTEGER + 1].flatMap((value) =>
      ['apiVersion', 'tunnelVersion', 'dispatcherProtocolVersion'].map((key) => ({ ...versions, [key]: value })),
    ),
  ])('拒绝未知形状 %#', (value) => {
    expect(() => parseVersionInfo(value)).toThrow();
  });
  it.each([
    [1, 1, 'equal'],
    [1, 2, 'web_older'],
    [2, 1, 'web_older'],
    [3, 3, 'web_older'],
    [1, 0, 'host_older'],
    [0, 1, 'host_older'],
    [0, 2, 'mixed'],
    [2, 0, 'mixed'],
  ] as const)('只比较两个业务版本 %s/%s', (apiVersion, tunnelVersion, result) => {
    expect(
      compareVersions(versions, {
        ...versions,
        apiVersion,
        tunnelVersion,
        build: 'other',
        dispatcherProtocolVersion: 999,
      }),
    ).toBe(result);
  });
});
