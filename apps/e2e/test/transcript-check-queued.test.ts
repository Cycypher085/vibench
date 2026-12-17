import { fixtureItems, fixtureRecord, fixtureStart } from './support/session-record.ts';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Api } from '../src/api.ts';
import { checkTranscripts } from '../src/transcript-check.ts';
import * as transcript from '../src/transcript.ts';
import type { TranscriptEntry } from '../src/transcript.ts';
import type { Item } from '../src/types.ts';

const SESSION = '3a5552d9-565d-4361-957a-22878698c49d';
const FIRST = '用 AskUserQuestion 问我命名风格，回答后响应追加。';
const APPENDED = '回答完提问后，再回复：收到追加';
const UUID = '90171f48-033b-4f3f-adad-776f0cc0b2e2';
let claudeDir: string;
beforeEach(() => { claudeDir = mkdtempSync(join(tmpdir(), 'vibench-transcript-queued-')); });
afterEach(() => { rmSync(claudeDir, { recursive: true, force: true }); });

function user(text: string, uuid = 'first'): TranscriptEntry {
  return { type: 'user', uuid, message: { role: 'user', content: text }, permissionMode: 'bypassPermissions' } as TranscriptEntry;
}

// Shape and ordering from the 2026-11-05 receipt evidence, Claude Code 2.1.311.
function queued(prompt: unknown = APPENDED, source_uuid: unknown = UUID, commandMode: unknown = 'prompt') {
  return {
    type: 'attachment', isSidechain: false, uuid: 'e302c06a-2a47-4bbf-8e20-94587c53dfcd',
    attachment: { type: 'queued_command', prompt, source_uuid, commandMode,
      delivery_id: 'a9020676-b990-4c2e-b5b9-3f9081ba129e', timestamp: '2026-11-05T14:53:43.558Z' },
    rendered: [{ content: `<system-reminder>\nThe user sent a new message while you were working:\n${prompt}\n\nThis is how Claude Code surfaces messages the user sends mid-turn — within the running turn, often alongside the next tool result, rather than as a separate conversation turn. Address the message above as you continue this turn.\n</system-reminder>` }],
    renderedRole: 'system', version: '2.1.311', entrypoint: 'sdk-ts', sessionId: SESSION,
  };
}

function record(additions: unknown[]): TranscriptEntry[] {
  return [
    user(FIRST),
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'ask', name: 'AskUserQuestion', input: {} }] } },
    { type: 'queue-operation', operation: 'enqueue', content: APPENDED },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'ask', content: 'camelCase' }] } },
    ...additions,
    { type: 'queue-operation', operation: 'remove', content: APPENDED, reason: 'absorbed_mid_turn', commandUuid: UUID },
  ] as TranscriptEntry[];
}

async function check(additions: unknown[], sent = [APPENDED], delivery: 'delivered' | 'failed' = 'delivered') {
  const entries = record(additions);
  const project = join(claudeDir, 'projects', '-tmp-queued');
  mkdirSync(project, { recursive: true });
  writeFileSync(join(project, `${SESSION}.jsonl`), entries.map((entry) => JSON.stringify(entry)).join('\n'));
  const base = { sessionId: 'ses_1', seq: null, issueItemVersionId: null };
  const items: Item[] = [
    { ...base, id: 1, kind: 'user_message', text: FIRST, delivery: 'delivered' },
    ...sent.map((text, index): Item => ({ ...base, id: index + 2, kind: 'user_message', text, delivery })),
  ];
  const api = {
    projects: async () => [{ id: 'prj_1' }],
    issuesOf: async () => [{ id: 'iss_1', title: 'queued', status: 'running', createdAt: '2026-11-05', session: { id: 'ses_1', source: 'start' } }],
    items: async () => fixtureItems(items, [fixtureStart(1, SESSION)]),
    sessionRecord: async () => fixtureRecord([fixtureStart(1, SESSION)]),
    preview: async () => FIRST,
    issueItems: async () => [],
  } as unknown as Api;
  const report = await checkTranscripts(api, { agent: 'claude', claudeDirs: [claudeDir] });
  return { ...report, entries, text: report.lines.join('\n'), failed: report.lines.filter((line) => line.startsWith('FAIL')) };
}

describe('check-transcripts: mid-turn queued inputs', () => {
  it('accepts a delivered mid-turn input and lists its original text separately', async () => {
    const text = `  ${APPENDED}\n\n原样 "引号"  `;
    const report = await check([queued(text)], [text]);
    expect(report.failed).toEqual([]);
    expect(report.text).toContain(`回合中途收到的（queued_command，经 system reminder 交给模型）：${JSON.stringify([text])}`);
  });
  it('counts two identical inputs with different UUIDs twice', async () => {
    expect((await check([queued(), queued(APPENDED, 'second')], [APPENDED, APPENDED])).failed).toEqual([]);
  });
  it('reports a missing occurrence when only one of two identical inputs arrived', async () => {
    const report = await check([queued()], [APPENDED, APPENDED]);
    expect(report.failed).toEqual(['FAIL 时间线上显示已送达的消息，claude 都原样收到了']);
    expect(report.text).toContain(`claude 的记录里没有：${JSON.stringify([APPENDED])}`);
  });
  it('does not count a task notification as a delivered user input', async () => {
    const notification = '<task-notification><task-id>abc</task-id><status>completed</status><summary>done</summary></task-notification>';
    const report = await check([queued(notification, undefined, 'task-notification')], [notification]);
    expect(report.failed).toEqual(['FAIL 时间线上显示已送达的消息，claude 都原样收到了']);
    expect(report.lines.find((line) => line.includes('收到的用户消息：'))).not.toContain('task-notification');
    expect(report.text).not.toContain('回合中途收到的');
  });
  it('rejects a failed delivery that the native mid-turn record received', async () => {
    expect((await check([queued()], [APPENDED], 'failed')).failed).toEqual(['FAIL 时间线上显示未送达的消息，claude 确实没有收到']);
  });
  it.each(['before', 'after'])('counts a user entry and its queued representation once: user %s', async (order) => {
    const plain = user(APPENDED, UUID);
    const report = await check(order === 'before' ? [plain, queued()] : [queued(), plain]);
    expect(report.failed).toEqual([]);
    expect(transcript.userInputs(report.entries)).toEqual([{ text: FIRST, midTurn: false }, { text: APPENDED, midTurn: false }]);
  });
  it.each([
    ['unknown mode', queued(APPENDED, UUID, 'unknown')],
    ['missing mode', { ...queued(), attachment: { ...queued().attachment, commandMode: undefined } }],
    ['non-text prompt', queued([{ type: 'text', text: APPENDED }])],
    ['missing UUID', { ...queued(), attachment: { ...queued().attachment, source_uuid: undefined } }],
    ['empty UUID', queued(APPENDED, '')],
    ['non-string UUID', queued(APPENDED, 123)],
  ])('fails explicitly on an unrecognized queued record: %s', async (_name, entry) => {
    const report = await check([entry]);
    expect(report.failed).toHaveLength(1);
    expect(report.failed[0]).toContain('FAIL 无法核对');
    expect(report.failed[0]).toContain('认不出的 queued_command');
    expect(() => transcript.userTexts(report.entries)).toThrow('认不出的 queued_command');
  });
  it('keeps idle and mid-turn inputs in record order without requiring queue removal', () => {
    const entries = [user(FIRST), queued(), user('随后空闲时发的', 'later')] as TranscriptEntry[];
    expect(transcript.userInputs(entries)).toEqual([{ text: FIRST, midTurn: false }, { text: APPENDED, midTurn: true }, { text: '随后空闲时发的', midTurn: false }]);
    expect(transcript.userTexts(entries)).toEqual([FIRST, APPENDED, '随后空闲时发的']);
    expect(transcript.userMessages(entries)).toEqual([entries[0], entries[2]]);
  });
  it('excludes sidechain attachments, even unknown shapes', async () => {
    const report = await check([{ ...queued(), isSidechain: true }, { ...queued([], '', 'unknown'), isSidechain: true }], []);
    expect(report.failed).toEqual([]);
    expect(transcript.userTexts(report.entries)).toEqual([FIRST]);
  });
  it('does not let sidechain, meta or tool-result UUIDs hide a main input', () => {
    const entries = [
      { ...user('child', UUID), isSidechain: true },
      { ...user('meta', UUID), isMeta: true },
      { type: 'user', uuid: UUID, message: { content: [{ type: 'tool_result', tool_use_id: 'ask', content: 'answer' }] } },
      queued(),
    ] as TranscriptEntry[];
    expect(transcript.userTexts(entries)).toEqual([APPENDED]);
  });
  it('counts repeated queued records with the same input UUID once', () => {
    expect(transcript.userTexts([queued(), queued()] as TranscriptEntry[])).toEqual([APPENDED]);
  });
});
