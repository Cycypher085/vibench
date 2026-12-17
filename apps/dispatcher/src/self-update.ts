import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { downloadBinary, replaceBinary } from './download.ts';

interface UpdateInput { serverUrl: string; reason: string; executable: string; stateDir: string; now?: number }
/**
 * Top-level update operation. Failure persists across launchd restarts, without touching the old executable.
 * The new binary gets the version the Server gives for it next to it (`<executable>.version`, spec T3).
 */
export async function selfUpdate(input: UpdateInput): Promise<'updated' | 'backoff'> {
  const now = input.now ?? Date.now();
  const marker = join(input.stateDir, 'self-update-backoff.json');
  const temporary = input.executable + '.update-' + randomUUID();
  mkdirSync(input.stateDir, { recursive: true, mode: 0o700 });
  try {
    if (existsSync(marker)) {
      const last = JSON.parse(readFileSync(marker, 'utf8')) as { attemptedAt: number };
      if (Number.isFinite(last.attemptedAt) && now - last.attemptedAt < 600_000) return 'backoff';
    }
    // Mark before IO, so crashes or termination during a download also back off.
    writeFileSync(marker, JSON.stringify({ attemptedAt: now }), { mode: 0o600 });
    const version = /^server speaks protocol version ([1-9][0-9]*)$/.exec(input.reason)?.[1];
    if (!version || !Number.isSafeInteger(Number(version))) throw new Error('Unrecognized protocol upgrade reason');
    replaceBinary(input.executable, await downloadBinary(input.serverUrl, Number(version)), temporary);
    rmSync(marker, { force: true });
    return 'updated';
  } catch (error) {
    writeFileSync(marker, JSON.stringify({ attemptedAt: now }), { mode: 0o600 });
    throw error;
  } finally {
    rmSync(temporary, { force: true });
  }
}
