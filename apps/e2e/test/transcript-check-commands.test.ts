import { fixtureItems, fixtureRecord, fixtureStart, type TimelineFixture } from './support/session-record.ts';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Api } from '../src/api.ts';
import { checkTranscripts } from '../src/transcript-check.ts';
import type { Item } from '../src/types.ts';

// check-transcripts on a slash command the user sent from the page, e.g. /compact. Claude Code runs
// it itself and records it as tags, not as the text it got. No claude runs here: the server is a
// stand-in and the record is written by the test, in the shape Claude Code 2.1.311 wrote it in the
// A2 walkthrough (tmp/2026-10-26-session-context-usage/acceptance/native-claude.jsonl): the compact
// boundary, the summary, the caveat, the command, its output, then the next message.

const CLAUDE_SESSION = 'af8228fb-0000-4000-8000-000000000001';
const FIRST_MESSAGE = '只回复：READY。';
const AFTER = '压缩后确认：只回复 DONE。';
const SUMMARY =
  'This session is being continued from a previous conversation that ran out of context. The summary below covers the earlier portion of the conversation.\n\nSummary: ...';
const CAVEAT =
  "<local-command-caveat>The command below was run directly in Claude Code, not sent to you as a request, and its output goes straight to the user. It's recorded here as context for later messages.</local-command-caveat>";

/** Claude Code's record of a command it ran: the name, the message (the name again) and the args, 12 spaces in. */
function commandEntry(name: string, args: string): string {
  return `<command-name>/${name}</command-name>\n            <command-message>${name}</command-message>\n            <command-args>${args}</command-args>`;
}

let claudeDir: string;

beforeEach(() => {
  claudeDir = mkdtempSync(join(tmpdir(), 'vibench-transcript-commands-'));
});

afterEach(() => {
  rmSync(claudeDir, { recursive: true, force: true });
});

const userMessage = (content: string) => ({
  type: 'user',
  message: { role: 'user', content },
  permissionMode: 'bypassPermissions',
  promptSource: 'sdk',
});
const answer = (text: string) => ({
  type: 'assistant',
  message: { role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text }] },
});

/** claude's record of the session with this id. */
function writeEntries(id: string, entries: unknown[]): void {
  const project = join(claudeDir, 'projects', '-tmp-ctx-accept');
  mkdirSync(project, { recursive: true });
  writeFileSync(join(project, `${id}.jsonl`), entries.map((entry) => JSON.stringify(entry)).join('\n'));
}

/** claude's record: the first message, then what stands where the command was, then the next message. */
function writeRecord(command: unknown[]): void {
  writeEntries(CLAUDE_SESSION, [userMessage(FIRST_MESSAGE), answer('READY'), ...command, userMessage(AFTER), answer('DONE')]);
}

/** What /compact leaves in the record, in the order Claude Code 2.1.311 wrote it. */
function compacted(content: string): unknown[] {
  return [
    {
      type: 'system',
      subtype: 'compact_boundary',
      content: 'Conversation compacted',
      isMeta: false,
      compactMetadata: { trigger: 'manual', preTokens: 78438, postTokens: 10665 },
    },
    {
      type: 'user',
      message: { role: 'user', content: SUMMARY },
      isCompactSummary: true,
      isVisibleInTranscriptOnly: true,
    },
    { type: 'user', message: { role: 'user', content: CAVEAT }, isMeta: true },
    { type: 'user', message: { role: 'user', content } },
    { type: 'user', message: { role: 'user', content: '<local-command-stdout>Compacted </local-command-stdout>' } },
  ];
}

/** A server holding one issue whose session got the first message, the command as the user wrote it, and one more. */
function serverWith(
  command: string,
  delivery: 'delivered' | 'failed' = 'delivered',
  events: TimelineFixture[] = [fixtureStart(1, CLAUDE_SESSION)],
): Api {
  const base = { sessionId: 'ses_1', seq: null, issueItemVersionId: null };
  const items: Item[] = [
    { ...base, id: 1, kind: 'user_message', text: FIRST_MESSAGE, delivery: 'delivered' },
    { ...base, id: 2, kind: 'user_message', text: command, delivery },
    { ...base, id: 3, kind: 'user_message', text: AFTER, delivery: 'delivered' },
  ];
  const issue = {
    id: 'iss_1',
    title: 'ctx',
    status: 'running',
    createdAt: '2026-10-27T02:08:00.000Z',
    session: { id: 'ses_1', source: 'start' },
  };
  const server = {
    projects: async () => [{ id: 'prj_1' }],
    issuesOf: async () => [issue],
    items: async () => fixtureItems(items, events),
    sessionRecord: async () => fixtureRecord(events),
    preview: async () => FIRST_MESSAGE,
    issueItems: async () => [],
  };
  return server as unknown as Api;
}

async function check(sent: string, record: unknown[], delivery: 'delivered' | 'failed' = 'delivered') {
  writeRecord(record);
  const report = await checkTranscripts(serverWith(sent, delivery), { agent: 'claude', claudeDirs: [claudeDir] });
  return { ...report, text: report.lines.join('\n'), failed: report.lines.filter((line) => line.startsWith('FAIL')) };
}

describe('check-transcripts: a slash command the user sent', () => {
  it('finds /compact in the command-name Claude Code recorded instead of the text', async () => {
    const report = await check('/compact', compacted(commandEntry('compact', '')));
    expect(report.failed).toEqual([]);
    expect(report.text).toContain('OK   时间线上显示已送达的消息，claude 都原样收到了');
    expect(report.text).toContain('由 command-name、command-args 还原）：["/compact"]');
  });

  it('puts the args back after the name: /compact 保留 X', async () => {
    const report = await check('/compact 保留 X', compacted(commandEntry('compact', '保留 X')));
    expect(report.failed).toEqual([]);
    expect(report.text).toContain('由 command-name、command-args 还原）：["/compact 保留 X"]');
  });

  it('still compares a plain text word for word: "compact" is not /compact', async () => {
    const report = await check('/compact', [{ type: 'user', message: { role: 'user', content: 'compact' } }]);
    expect(report.failed).toEqual(['FAIL 时间线上显示已送达的消息，claude 都原样收到了']);
    expect(report.text).toContain('claude 的记录里没有：["/compact"]');
  });

  it('does not let a text through because it starts with /: a command claude never got fails', async () => {
    const report = await check('/compact', []);
    expect(report.failed).toEqual(['FAIL 时间线上显示已送达的消息，claude 都原样收到了']);
    expect(report.text).toContain('claude 的记录里没有：["/compact"]');
  });

  it('compares the args word for word: /compact 保留 X is not /compact 保留 Y', async () => {
    const report = await check('/compact 保留 X', compacted(commandEntry('compact', '保留 Y')));
    expect(report.failed).toEqual(['FAIL 时间线上显示已送达的消息，claude 都原样收到了']);
    expect(report.text).toContain('claude 的记录里没有：["/compact 保留 X"]');
  });

  it('takes only a text that is the whole of the tags as a command, not one that quotes them', async () => {
    const quoted = `看看这条：${commandEntry('compact', '')}`;
    const report = await check('/compact', [{ type: 'user', message: { role: 'user', content: quoted } }]);
    expect(report.failed).toEqual(['FAIL 时间线上显示已送达的消息，claude 都原样收到了']);
  });

  it('takes the tags as a command only when the message names the same command', async () => {
    const other = commandEntry('compact', '').replace('<command-message>compact<', '<command-message>clear<');
    const report = await check('/compact', compacted(other));
    expect(report.failed).toEqual(['FAIL 时间线上显示已送达的消息，claude 都原样收到了']);
  });

  it('counts the command against a message the timeline says was not delivered', async () => {
    const report = await check('/compact', compacted(commandEntry('compact', '')), 'failed');
    expect(report.failed).toEqual(['FAIL 时间线上显示未送达的消息，claude 确实没有收到']);
    expect(report.text).toContain('claude 的记录里有：["/compact"]');
  });
});

// After /clear claude goes on in a session of its own (KI-93): its record begins with the caveat and
// the command, as Claude Code 2.1.321 wrote it (tmp/2026-11-13-ki93/work/transcripts-summary.txt).
describe('check-transcripts: /clear', () => {
  it('reads the record of the id claude went on with, without taking its first message for the session\'s first', async () => {
    const cleared = 'af8228fb-0000-4000-8000-000000000002';
    writeEntries(CLAUDE_SESSION, [userMessage(FIRST_MESSAGE), answer('READY')]);
    writeEntries(cleared, [
      { type: 'user', message: { role: 'user', content: CAVEAT }, isMeta: true },
      { type: 'user', message: { role: 'user', content: commandEntry('clear', '') } },
      userMessage(AFTER),
      answer('DONE'),
    ]);
    const events: TimelineFixture[] = [
      fixtureStart(1, CLAUDE_SESSION),
      { seq: 4, kind: 'context_cleared', nativeId: cleared },
    ];

    const report = await checkTranscripts(serverWith('/clear', 'delivered', events), { agent: 'claude', claudeDirs: [claudeDir] });

    expect(report.lines.filter((line) => line.startsWith('FAIL'))).toEqual([]);
    expect(report.lines.join('\n')).toContain(`${CLAUDE_SESSION}（开始） → ${cleared}（清空后）`);
  });
});

// Skill expansion writes command-message before command-name (Reporter verification, 2.1.311).
function skillEntry(name: string, args: string): unknown[] {
  return [{ type: 'user', message: { role: 'user', content:
    `<command-message>${name}</command-message>\n<command-name>/${name}</command-name>\n<command-args>${args}</command-args>` } }];
}

describe('check-transcripts: manually invoked skills', () => {
  it.each(['', '仅说明这个 skill 的用途，不执行任何命令，不创建 tab 或 Agent，不修改文件。', '第一行\n  第二行 <>& "引用"'])('recognizes complete skill args: %j', async (args) => {
    const sent = args === '' ? '/herdr' : `/herdr ${args}`;
    const report = await check(sent, skillEntry('herdr', args));
    expect(report.failed).toEqual([]);
    expect(report.text).toContain(`由 command-name、command-args 还原）：${JSON.stringify([sent])}`);
  });

  it.each(['仅说明用途', '完整参数被改写'])('rejects missing or changed args: %s', async (args) => {
    const report = await check('/herdr 仅说明用途，不执行命令', skillEntry('herdr', args));
    expect(report.failed).toEqual(['FAIL 时间线上显示已送达的消息，claude 都原样收到了']);
  });

  it.each([
    '<command-message>other</command-message>\n<command-name>/herdr</command-name>\n<command-args></command-args>',
    '引用：<command-message>herdr</command-message>\n<command-name>/herdr</command-name>\n<command-args></command-args>',
    '<command-message>herdr</command-message>\n<command-name>/herdr</command-name>',
  ])('rejects mismatched, quoted or incomplete tags: %s', async (content) => {
    const report = await check('/herdr', [{ type: 'user', message: { role: 'user', content } }]);
    expect(report.failed).toEqual(['FAIL 时间线上显示已送达的消息，claude 都原样收到了']);
  });

  it('detects a skill command marked undelivered', async () => {
    const report = await check('/herdr 用途', skillEntry('herdr', '用途'), 'failed');
    expect(report.failed).toEqual(['FAIL 时间线上显示未送达的消息，claude 确实没有收到']);
  });
});
