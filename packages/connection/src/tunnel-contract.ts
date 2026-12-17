import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { TUNNEL_LAYOUT, TUNNEL_LIMITS } from './tunnel.ts';

const historyPath = 'packages/connection/contracts/tunnel-history.json';
type Entry = { version: number; sha256: string };

/**
 * Fingerprints what peers depend on, not the source text: the generated metadata schema, the
 * record layout and every limit. Refactoring tunnel.ts without changing these keeps the version.
 * Development-only Node tool; not exported to browsers.
 */
export function tunnelFingerprintOf(contract: { schema: unknown; layout: string; limits: object }): string {
  const canonical = JSON.stringify({ ...contract, discovery: '{"kind":"versions","versions":VersionInfo}' });
  return createHash('sha256').update(canonical).digest('hex');
}

function tunnelFingerprint(root: string): string {
  const schema: unknown = JSON.parse(readFileSync(join(root, 'packages/connection/schema/tunnel.schema.json'), 'utf8'));
  return tunnelFingerprintOf({ schema, layout: TUNNEL_LAYOUT, limits: TUNNEL_LIMITS });
}

function readHistory(root: string): Entry[] {
  const value: unknown = JSON.parse(readFileSync(join(root, historyPath), 'utf8'));
  if (!Array.isArray(value)) throw Error('invalid tunnel history');
  let previous = 0;
  for (const entry of value) {
    if (
      !entry ||
      Object.keys(entry).length !== 2 ||
      !Number.isSafeInteger(entry.version) ||
      entry.version <= previous ||
      !/^[a-f0-9]{64}$/.test(entry.sha256)
    )
      throw Error('invalid tunnel history');
    previous = entry.version;
  }
  return value as Entry[];
}

export function verifyTunnelHistory(root: string, base: string): void {
  execFileSync('git', ['-C', root, 'rev-parse', '--verify', `${base}^{commit}`], { stdio: 'pipe' });
  const paths = execFileSync('git', ['-C', root, 'ls-tree', '--name-only', base, '--', historyPath], {
    encoding: 'utf8',
  });
  if (!paths.trim()) return;
  const prior: Entry[] = JSON.parse(
    execFileSync('git', ['-C', root, 'show', `${base}:${historyPath}`], { encoding: 'utf8' }),
  );
  const current = readHistory(root);
  if (
    current.length < prior.length ||
    prior.some((entry, index) => JSON.stringify(entry) !== JSON.stringify(current[index]))
  ) {
    throw Error('tunnel history must be append-only');
  }
}

export function verifyTunnel(root: string, version: number): void {
  const latest = readHistory(root).at(-1);
  if (latest?.version !== version || latest.sha256 !== tunnelFingerprint(root))
    throw Error('tunnel fingerprint changed: increase TUNNEL_VERSION');
}

export function recordTunnel(root: string, version: number, base: string): void {
  verifyTunnelHistory(root, base);
  const entries = readHistory(root);
  if (entries.some((entry) => entry.version >= version)) throw Error('cannot replace existing tunnel version');
  entries.push({ version, sha256: tunnelFingerprint(root) });
  writeFileSync(join(root, historyPath), JSON.stringify(entries, null, 2) + '\n');
}
