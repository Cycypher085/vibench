import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { asReplicaItems, asReplicaSessions } from '@vibench/sessions';
import { expect, it } from '@vibench/test-kit';
import { openDatabase } from '../src/db/client.ts';
import { writeDeviceStore } from './support/device-store.ts';

const command = promisify(execFile);
const AT = '2026-11-30T01:30:00.000Z';

it('inspects a Coordinator session in a file database and only locates the native Codex record', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'vibench-coordinator-inspect-'));
  try {
    const dbPath = join(tmp, 'server.sqlite');
    const claudePath = join(tmp, 'claude.jsonl');
    const codexPath = join(tmp, 'codex.jsonl');
    const nativeClaude = { type: 'assistant', message: { content: [{ type: 'text', text: '原生记录' }] } };
    writeFileSync(claudePath, JSON.stringify(nativeClaude) + '\n');
    writeFileSync(codexPath, 'Codex 的这一行不经过 Claude 格式化');
    const db = openDatabase(dbPath);
    try {
      const common = {
        owner: 'coordinator',
        deviceId: 'dsp_test',
        cwd: '/repo',
        status: 'running' as const,
        observeGit: false,
        launch: { systemPrompt: 'not-in-the-summary' },
        createdAt: AT,
        updatedAt: AT,
      };
      // The server's copy of the devices' rows (phase 5 step 11). The events are on the device (the store below).
      db.insert(asReplicaSessions)
        .values([
          { ...common, id: 'as_claude', agent: 'claude', transcriptPath: claudePath },
          { ...common, id: 'as_codex', agent: 'codex', transcriptPath: codexPath },
        ])
        .run();
      db.insert(asReplicaItems)
        .values({
          id: 1,
          sessionId: 'as_claude',
          kind: 'user_message',
          createdAt: AT,
          updatedAt: AT,
          origin: 'coordinator_batch',
          delivery: 'delivered',
          turn: 2,
          data: { kind: 'user_message', text: '送给 Router 的 batch', delivery: 'delivered' },
        })
        .run();
    } finally {
      // The commands below open the file from other processes; Bun's close() alone is deferred to garbage collection.
      db.$client.exec('PRAGMA journal_mode = DELETE');
      db.$client.close();
    }
    const storePath = join(tmp, 'dispatcher', 'dsp_test@host', 'sessions.sqlite');
    writeDeviceStore(storePath, [
      {
        id: 'as_claude',
        events: [
          {
            seq: 4,
            at: AT,
            name: 'session.started',
            payload: { mcpServers: [{ name: 'coordinator', status: 'connected' }] },
          },
        ],
      },
    ]);
    const inspect = async (...args: string[]) =>
      (
        await command(process.execPath, [
          join(import.meta.dirname, '../src/cli/session-inspect.ts'),
          ...args,
          '--db',
          dbPath,
          '--device-db',
          storePath,
        ])
      ).stdout;
    const summary = await inspect('as_claude');
    expect(summary).toContain('会话 as_claude');
    expect(summary).toContain('owner: coordinator');
    expect(summary).not.toContain('not-in-the-summary');
    expect(summary).toContain('事件（events）：1 条');
    expect(summary).toContain('时间线上的条目（items）：1 条');
    expect(summary).toContain('claude 的记录（transcript）：1 条');
    expect(JSON.parse(await inspect('as_claude', 'events', '--seq', '4', '--json'))).toMatchObject({
      seq: 4,
      ts: AT,
      payload: { mcpServers: [{ name: 'coordinator', status: 'connected' }] },
    });
    const item = await inspect('as_claude', 'items', '--full');
    expect(item).toContain('送给 Router 的 batch');
    expect(item).toContain('origin: coordinator_batch');
    expect(JSON.parse(await inspect('as_claude', 'transcript', '--json'))).toEqual(nativeClaude);
    expect(await inspect('as_codex', 'transcript')).toContain(codexPath);
    expect(await inspect('as_codex')).toContain(codexPath);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
