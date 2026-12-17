import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from '@vibench/test-kit';
import { recordTunnel, tunnelFingerprintOf, verifyTunnel, verifyTunnelHistory } from '../src/tunnel-contract.ts';
import { TUNNEL_LAYOUT, TUNNEL_LIMITS } from '../src/tunnel.ts';
import { TUNNEL_VERSION } from '../src/version.ts';

it('current tunnel contract and append-only Git history match', () => {
  const root = fileURLToPath(new URL('../../..', import.meta.url));
  verifyTunnel(root, TUNNEL_VERSION);
  verifyTunnelHistory(root, 'HEAD');
});

it('fingerprint follows schema, layout and every limit', () => {
  const base = { schema: { a: 1 }, layout: TUNNEL_LAYOUT, limits: TUNNEL_LIMITS };
  const value = tunnelFingerprintOf(base);
  expect(tunnelFingerprintOf({ ...base })).toBe(value);
  expect(tunnelFingerprintOf({ ...base, schema: { a: 2 } })).not.toBe(value);
  expect(tunnelFingerprintOf({ ...base, layout: 'other' })).not.toBe(value);
  expect(tunnelFingerprintOf({ ...base, limits: { ...TUNNEL_LIMITS, body: 1 } })).not.toBe(value);
});

it('same-version overwrite, rewritten committed prefix, missing ref and schema mutation cannot bypass baseline', () => {
  const root = mkdtempSync(join(tmpdir(), 'tunnel-contract-'));
  const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args], { stdio: 'pipe' });
  const schema = join(root, 'packages/connection/schema/tunnel.schema.json');
  try {
    for (const dir of ['schema', 'contracts']) mkdirSync(join(root, 'packages/connection', dir), { recursive: true });
    writeFileSync(schema, '{}');
    const path = join(root, 'packages/connection/contracts/tunnel-history.json');
    writeFileSync(path, '[]');
    git('init', '-q');
    git('config', 'user.email', 'test@example.test');
    git('config', 'user.name', 'test');
    git('add', '.');
    git('commit', '-qm', 'empty');
    recordTunnel(root, 1, 'HEAD');
    git('add', '.');
    git('commit', '-qm', 'baseline');
    verifyTunnel(root, 1);
    expect(() => recordTunnel(root, 1, 'HEAD')).toThrow('existing');
    writeFileSync(schema, '{"changed":true}');
    expect(() => verifyTunnel(root, 1)).toThrow('fingerprint');
    recordTunnel(root, 2, 'HEAD');
    verifyTunnelHistory(root, 'HEAD');
    const entries = JSON.parse(readFileSync(path, 'utf8'));
    entries[0].sha256 = '0'.repeat(64);
    writeFileSync(path, JSON.stringify(entries));
    expect(() => verifyTunnelHistory(root, 'HEAD')).toThrow('append-only');
    expect(() => recordTunnel(root, 3, 'HEAD')).toThrow('append-only');
    expect(() => verifyTunnelHistory(root, 'no-such-ref')).toThrow();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
