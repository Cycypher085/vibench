// KI-93: after /clear claude goes on in a session of its own with another id
// (kb/docs/claude-code-behavior.md M6). The dispatcher reports the id it sees as a
// session event, which the sessions package takes, so that a resume after a restart lands in the cleared conversation.
// kb/plans/2026-11-13-clear-follows-claude-session.md
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import type { SessionEvent } from '@vibench/sessions';
import type { DriverEvent } from '../src/agents/interface.ts';
import { SdkDriver } from '../src/agents/claude/sdk-driver.ts';
import { DriverRegistry } from '../src/agents/registry.ts';
import { EventLog } from '../src/event-log.ts';
import { createLogger } from '../src/log.ts';
import { SessionManager } from '../src/session-manager.ts';
import { FakeDriver } from './support/fake-driver.ts';
import { FakeSdk } from './support/fake-sdk.ts';
import { fixture } from './support/fixtures.ts';

const OLD = '2017d63b-280b-49a1-85d9-1d572a218838';
const NEW = '5c0e9a52-7d1b-4f3e-9a61-2f8b4d07c3e1';
const SESSION = 'ses_01K6A8Q2ZB7M3X9T4V5W6Y7Z8A';
const root = mkdtempSync(join(tmpdir(), 'vibench-clear-'));
const cwd = join(root, 'repo');
const configDir = join(root, 'claude-config');
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** The record claude keeps of a session in this test's config dir. */
function recordOf(id: string): string {
  return join(configDir, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${id}.jsonl`);
}

/** What claude sends on a /clear, as measured (2.1.321): the reset still carries the old id. */
function cleared(oldId: string, newId: string): SDKMessage[] {
  return [
    { type: 'conversation_reset', new_conversation_id: '4b173fc6-cb1c-4b47-9034-f3411ba95522', uuid: 'reset', trigger: 'clear', session_id: oldId },
    { type: 'system', subtype: 'background_tasks_changed', tasks: [], uuid: 'tasks', session_id: oldId },
    { type: 'system', subtype: 'hook_started', hook_name: 'SessionStart:clear', uuid: 'hook', session_id: newId },
    { type: 'system', subtype: 'init', uuid: 'init', session_id: newId },
  ] as unknown as SDKMessage[];
}

describe('驱动：claude 换了会话 ID', () => {
  let previous: string | undefined;
  beforeEach(() => { previous = process.env.CLAUDE_CONFIG_DIR; process.env.CLAUDE_CONFIG_DIR = configDir; });
  afterEach(() => { if (previous === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = previous; });

  async function open(resume?: string) {
    const sdk = new FakeSdk();
    const events: DriverEvent[] = [];
    const driver = new SdkDriver(() => process.execPath, createLogger('error'), 'test', sdk.factory);
    const options = { permissions: 'full' as const, cwd, planMode: false };
    const session = resume
      ? await driver.resume({ agent: 'claude', agentSessionId: resume }, options, e => events.push(e))
      : await driver.create(options, e => events.push(e));
    return { sdk, session, events };
  }

  async function settle(events: DriverEvent[], count: number) {
    for (let i = 0; i < 100 && events.filter(e => e.type === 'message').length < count; i++) await Bun.sleep(1);
  }

  it.each([['新会话', undefined], ['恢复的会话', OLD]] as const)('%s：/clear 之后先报新 ID 和它的记录路径，再转发第一条带新 ID 的消息，只报一次', async (_, resume) => {
    const { sdk, session, events } = await open(resume);
    const started = events.find(e => e.type === 'started') as Extract<DriverEvent, { type: 'started' }>;
    for (const message of cleared(started.agentSessionId, NEW)) sdk.emit(message);
    await settle(events, 4);
    await session.stop();

    const kinds = events.filter(e => e.type !== 'spawned' && e.type !== 'exited').map(e =>
      e.type === 'message' ? `message:${(e.message as { uuid: string }).uuid}` : e.type);
    expect(kinds).toEqual(['started', 'message:reset', 'message:tasks', 'agent_session_changed', 'message:hook', 'message:init']);
    expect(events.filter(e => e.type === 'agent_session_changed')).toEqual([
      { type: 'agent_session_changed', agentSessionId: NEW, transcriptPath: recordOf(NEW) },
    ]);
  });

  it('消息带的 ID 和记着的一样，或者没有 session_id：不报', async () => {
    const { sdk, session, events } = await open(OLD);
    sdk.emit({ type: 'system', subtype: 'init', uuid: 'a', session_id: OLD } as unknown as SDKMessage);
    sdk.emit({ type: 'command_lifecycle', command_uuid: 'x', state: 'started', uuid: 'b' } as unknown as SDKMessage);
    sdk.emit({ type: 'system', subtype: 'init', uuid: 'c', session_id: '' } as unknown as SDKMessage);
    await settle(events, 3);
    await session.stop();
    expect(events.filter(e => e.type === 'agent_session_changed')).toEqual([]);
  });
});

describe('会话事件', () => {
  function manager(events: EventLog) {
    const driver = new FakeDriver();
    const sent: SessionEvent[] = [];
    events.online(event => sent.push(event));
    return { driver, sent, manager: new SessionManager(new DriverRegistry([driver]), events, createLogger('error')) };
  }

  function changed() {
    return { type: 'agent_session_changed' as const, agentSessionId: NEW, transcriptPath: recordOf(NEW) };
  }

  it('上报 session.agent_session_changed，带新的 claude 会话 ID 和记录路径', async () => {
    const events = new EventLog();
    const { driver, sent, manager: sessions } = manager(events);
    await sessions.start({ ...fixture('command.session.start.resume').payload, cwd: root, sessionId: SESSION, firstSeq: 1 });
    driver.last.emit(changed());
    expect(sent.map(e => [e.seq, e.name])).toEqual([[1, 'session.started'], [2, 'session.agent_session_changed']]);
    expect(sent[1]!.payload).toEqual({ agentSessionId: NEW, transcriptPath: recordOf(NEW) });
  });
});
