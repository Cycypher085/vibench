import { fixtureItems, fixtureRecord, fixtureStart } from './support/session-record.ts';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Api } from '../src/api.ts';
import { readCodexTranscript } from '../src/codex-transcript.ts';
import { checkTranscripts } from '../src/transcript-check.ts';
import { imagesOf, textOf, type TranscriptEntry, userTexts } from '../src/transcript.ts';
import type { Item } from '../src/types.ts';

// An issue with attachments (kb/plans/2026-11-04-issue-attachments.md): the first message is the
// description with each placeholder replaced by the file's path on the device, the attachments it does
// not refer to listed at the end, and the images sent with it as image blocks before its text. The
// preview shows the placeholders as written, so check-transcripts holds claude's first message to the
// timeline's first message, which is what the server sent. No claude runs here: the server is a
// stand-in and the record is written by the test.

const CLAUDE_SESSION = '0b1c2d3e-0000-4000-8000-0000000000a1';
const CODEX_THREAD = '01a1a76b-0000-7000-8000-0000000000b2';
const DESCRIPTION = '照 ![[shot.png]] 改，日志见 ![[server.log]]。![[foo]] 不是附件。';
const ROOT = '/Users/me/.vibench/attachments/iss_1';
const SENT = `照 [Image #1: ${ROOT}/ii_1/shot.png] 改，日志见 [File: ${ROOT}/ii_2/server.log]。![[foo]] 不是附件。`;
const IMAGE = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgo=' } };

let claudeDir: string;

beforeEach(() => {
  claudeDir = mkdtempSync(join(tmpdir(), 'vibench-transcript-attachments-'));
});

afterEach(() => {
  rmSync(claudeDir, { recursive: true, force: true });
});

function writeRecord(content: unknown): void {
  const entries = [
    { type: 'user', message: { role: 'user', content }, permissionMode: 'bypassPermissions' },
    {
      type: 'assistant',
      message: { role: 'assistant', model: 'claude-sonnet-5', content: [{ type: 'text', text: '好' }] },
    },
  ];
  const project = join(claudeDir, 'projects', '-tmp-demo');
  mkdirSync(project, { recursive: true });
  writeFileSync(join(project, `${CLAUDE_SESSION}.jsonl`), entries.map((entry) => JSON.stringify(entry)).join('\n'));
}

function serverWith(
  sent: string,
  attachments = [
    { id: 'ii_1', name: 'shot.png' },
    { id: 'ii_2', name: 'server.log' },
  ],
  agent: 'claude' | 'codex' = 'claude',
): Api {
  const items: Item[] = [
    {
      sessionId: 'ses_1',
      seq: null,
      issueItemVersionId: null,
      id: 1,
      kind: 'user_message',
      text: sent,
      delivery: 'delivered',
    },
  ];
  const issue = {
    id: 'iss_1',
    title: '附件',
    status: 'running',
    description: DESCRIPTION,
    attachments,
    createdAt: '2026-11-04T10:00:00.000Z',
    session: { id: 'ses_1', source: 'start', agent },
  };
  const server = {
    projects: async () => [{ id: 'prj_1' }],
    issuesOf: async () => [issue],
    items: async () => fixtureItems(items, [fixtureStart(1, agent === 'codex' ? CODEX_THREAD : CLAUDE_SESSION)]),
    sessionRecord: async () => fixtureRecord([fixtureStart(1, agent === 'codex' ? CODEX_THREAD : CLAUDE_SESSION)]),
    // The preview shows the placeholders as written.
    preview: async () => DESCRIPTION,
    issueItems: async () => [],
  };
  return server as unknown as Api;
}

async function check(server: Api) {
  const report = await checkTranscripts(server, { agent: 'claude', claudeDirs: [claudeDir] });
  return { text: report.lines.join('\n'), failed: report.lines.filter((line) => line.startsWith('FAIL')) };
}

it('a message with images: its text is its text blocks, the images counted apart', () => {
  const entry: TranscriptEntry = {
    type: 'user',
    message: { role: 'user', content: [IMAGE, IMAGE, { type: 'text', text: SENT }] },
  };
  expect(textOf(entry)).toBe(SENT);
  expect(imagesOf(entry)).toBe(2);
  expect(userTexts([entry])).toEqual([SENT]);
  // Still not a message: a tool result, or images without any text.
  const result = { type: 'tool_result', tool_use_id: 'toolu_1', content: 'ok' };
  expect(textOf({ type: 'user', message: { role: 'user', content: [result] } })).toBeUndefined();
  expect(textOf({ type: 'user', message: { role: 'user', content: [IMAGE] } })).toBeUndefined();
  expect(imagesOf({ type: 'user', message: { role: 'user', content: SENT } })).toBe(0);
});

it('an issue with attachments: claude got the timeline first message, the placeholders replaced by paths', async () => {
  writeRecord([IMAGE, { type: 'text', text: SENT }]);
  const report = await check(serverWith(SENT));
  expect(report.failed, report.text).toEqual([]);
  expect(report.text).toContain('时间线上的第一条消息');
});

it('an issue with attachments: claude got something else, it fails', async () => {
  writeRecord([IMAGE, { type: 'text', text: DESCRIPTION }]);
  const report = await check(serverWith(SENT));
  expect(report.failed.join('\n')).toContain('收到的第一条消息');
});

it('an issue with attachments: a placeholder of an attachment left in what was sent fails', async () => {
  writeRecord([IMAGE, { type: 'text', text: DESCRIPTION }]);
  const report = await check(serverWith(DESCRIPTION));
  expect(report.failed).toContain('FAIL 会话 ses_1 第一条消息里附件的占位符都换成了路径');
  expect(report.text).toContain('没有换的：![[shot.png]]、![[server.log]]');
});

it('an issue without attachments: the preview, as before', async () => {
  writeRecord(DESCRIPTION);
  const report = await check(serverWith(DESCRIPTION, []));
  expect(report.failed, report.text).toEqual([]);
  expect(report.text).toContain('Server 的预览');
});

// Codex 0.166.0 records each localImage sent after the text as three parts, all marked as the user's: the
// image tag with its path, the image, and the closing tag (walkthrough W4 of the attachments plan).
const TAG = `<image name=[Image #1] path="${ROOT}/ii_1/shot.png">`;
const PICTURE = { type: 'input_image', image_url: 'data:image/png;base64,iVBORw0KGgo=', detail: 'high' };

function writeCodexRecord(content: unknown[], kinds: string[]): string {
  const rows = [
    { type: 'session_meta', payload: { id: CODEX_THREAD } },
    {
      type: 'response_item',
      payload: {
        type: 'message',
        role: 'user',
        content: [{ type: 'input_text', text: '<environment_context>ignored</environment_context>' }],
        internal_chat_message_metadata_passthrough: { content_item_kinds: ['environments.environment_context'] },
      },
    },
    {
      type: 'response_item',
      payload: {
        type: 'message',
        role: 'user',
        content,
        internal_chat_message_metadata_passthrough: { content_item_kinds: kinds },
      },
    },
  ];
  const path = join(claudeDir, 'sessions/2026/11/05', `rollout-2026-11-05T00-36-14-${CODEX_THREAD}.jsonl`);
  mkdirSync(join(claudeDir, 'sessions/2026/11/05'), { recursive: true });
  writeFileSync(path, rows.map((row) => JSON.stringify(row)).join('\n'));
  return path;
}

const text = (value: string) => ({ type: 'input_text', text: value });
const WITH_IMAGE = [text(SENT), text(TAG), PICTURE, text('</image>')];
const WITH_IMAGE_KINDS = ['user.text', 'user.text', 'user.image', 'user.text'];

it('Codex: the images sent with a message, each between its tags, are not its text', () => {
  const second = `<image name=[Image #2] path="${ROOT}/ii_3/other.png">`;
  const path = writeCodexRecord(
    [...WITH_IMAGE, text(second), PICTURE, text('</image>')],
    [...WITH_IMAGE_KINDS, 'user.text', 'user.image', 'user.text'],
  );
  expect(readCodexTranscript(path).texts).toEqual([SENT]);
});

it('Codex: an image not between its tags, or kinds that do not match the parts, fail', () => {
  expect(() => readCodexTranscript(writeCodexRecord([text(SENT), PICTURE], ['user.text', 'user.image']))).toThrow(
    '无法识别 Codex 用户输入里的图片',
  );
  expect(() =>
    readCodexTranscript(writeCodexRecord([text(SENT), text('<image>'), PICTURE, text('</image>')], WITH_IMAGE_KINDS)),
  ).toThrow('无法识别 Codex 用户输入里的图片');
  expect(() => readCodexTranscript(writeCodexRecord(WITH_IMAGE, ['user.text', 'user.image']))).toThrow(
    '无法识别 Codex 用户输入里的图片',
  );
});

it('an issue with attachments on Codex: it got the timeline first message, the images apart', async () => {
  writeCodexRecord(WITH_IMAGE, WITH_IMAGE_KINDS);
  const report = await checkTranscripts(serverWith(SENT, undefined, 'codex'), {
    agent: 'codex',
    codexHome: claudeDir,
    claudeDirs: [],
  });
  const text = report.lines.join('\n');
  expect(report.lines.filter((line) => line.startsWith('FAIL')), text).toEqual([]);
  expect(text).toContain('codex 会话 01a1a76b-0000-7000-8000-0000000000b2 收到的第一条消息与时间线上的第一条消息');
});
