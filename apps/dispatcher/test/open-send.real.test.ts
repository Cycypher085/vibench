import { expect, test } from 'bun:test';
import { mkdtempSync, realpathSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveClaudePath } from '../src/config.ts';
import { SdkDriver } from '../src/agents/claude/sdk-driver.ts';
import type { AgentSession, DriverEvent } from '../src/agents/interface.ts';
import { createLogger } from '../src/log.ts';
import { archiveTranscripts } from './support/transcripts.ts';
import { claudeProxy } from './support/claude-proxy.ts';

const real = test.skipIf(process.env.VIBENCH_REAL_CLAUDE !== '1');
real('opening is not a persisted conversation until the first input: resume must fail without replacement', async () => {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-p1-open-')));
  const out = join(import.meta.dir, '../tmp', `open-send-${Date.now()}`);
  mkdirSync(out, { recursive: true });
  const driver = new SdkDriver(() => resolveClaudePath(undefined, process.env.PATH), createLogger('error'), 'vibench-real-test', undefined, undefined, claudeProxy());
  const options = { cwd, permissions: 'full' as const, planMode: false, model: 'claude-sonnet-5' };
  const events: DriverEvent[] = [];
  let first: AgentSession | undefined;
  let resumed: AgentSession | undefined;
  try {
    first = await driver.create(options, e => events.push(e));
    const started = events.find(e => e.type === 'started');
    if (started?.type !== 'started') throw new Error('missing started');
    expect(events.filter(e => e.type === 'message' && ['user', 'assistant', 'result'].includes(String(e.message.type)))).toEqual([]);
    await first.stop();
    await expect(first.send('never sent')).rejects.toMatchObject({ code: 'session_not_found' });
    const after: DriverEvent[] = [];
    const opening = driver.resume({ agent: 'claude', agentSessionId: started.agentSessionId }, options, e => { after.push(e); events.push(e); });
    await expect(opening.then(session => { resumed = session; })).rejects.toMatchObject({ code: 'spawn_failed' });
    expect(after.filter(e => e.type === 'started')).toEqual([]);
  } finally {
    await Promise.allSettled([first?.stop(), resumed?.stop()]);
    writeFileSync(join(out, 'events.json'), JSON.stringify(events, null, 2));
    archiveTranscripts([cwd], out);
    rmSync(cwd, { recursive: true, force: true });
  }
}, 60_000);

real('stop confirms the running tool process has exited before resolving', async () => {
  const { existsSync, readFileSync } = await import('node:fs');
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-p1-stop-')));
  const out = join(import.meta.dir, '../tmp', `stop-tool-${Date.now()}`);
  mkdirSync(out, { recursive: true });
  const driver = new SdkDriver(() => resolveClaudePath(undefined, process.env.PATH), createLogger('error'), 'vibench-real-test', undefined, undefined, claudeProxy());
  const session = await driver.create({ cwd, permissions: 'full', planMode: false, model: 'claude-sonnet-5' }, () => {});
  let pid: number | undefined;
  try {
    await session.send('只用 Bash 执行 `echo $$ > tool.pid; sleep 20; echo done`，不要放到后台。完成后只回复 OK。');
    const deadline = Date.now() + 30_000;
    while (!existsSync(join(cwd, 'tool.pid')) && Date.now() < deadline) await Bun.sleep(50);
    pid = Number(readFileSync(join(cwd, 'tool.pid'), 'utf8').trim());
    expect(pid).toBeGreaterThan(1);
    process.kill(pid, 0);
    await session.stop();
    expect(() => process.kill(pid!, 0)).toThrow();
  } finally {
    await session.stop();
    // Only the PID written by this test's own tool, should an assertion find a leak.
    if (pid) { try { process.kill(pid, 'SIGKILL'); } catch {} }
    archiveTranscripts([cwd], out);
    rmSync(cwd, { recursive: true, force: true });
  }
}, 90_000);
