import { describe, expect, it } from '@vibench/test-kit';
import { answerText } from '../src/blocks/answers.ts';
import { CLAUDE_DETACHED_ANSWER_INTRO, CLAUDE_DETACHED_REVISION_INTRO, REJECTED_WITH_REASON, permissionRejection } from '../src/blocks/claude-replies.ts';
import { CODEX_DETACHED_ANSWER_INTRO, CODEX_DETACHED_REVISION_INTRO } from '../src/blocks/codex-replies.ts';
import { composeRevision } from '../src/blocks/plan-review.ts';
import { CONTINUE_PROMPT, USAGE_LIMIT_CONTINUE_PROMPT } from '../src/blocks/resume.ts';
import { composeReply } from '../src/index.ts';

// What the server sends while a session goes on: which words, by agent and by whether the agent
// still waits for its request. The formats themselves are tested in answers, plan-review and originals.

const QUESTIONS = [
  { id: '0', question: '用什么？', labels: ['A', 'B, C'], multiSelect: true },
  { id: '1', question: '缩进？', labels: ['2', '4'], multiSelect: false },
];
const ANSWERS = { answers: [{ question: '0', labels: ['A', 'B, C'], custom: '都要' }], comment: '先这样' };
const LISTED = 'Questions asked:\n- "用什么？"\n  Answer: A, "B, C", 都要\n- "缩进？"\n  (No answer provided)';
const REVIEW = { annotations: [{ quote: '第二段', start: 9, end: 12, comment: '改' }, { quote: '第一段', start: 0, end: 3, comment: '删' }], comment: '整体' };

describe('回答提问', () => {
  it('Claude：在等时，整体想法和各题拼成驳回理由；不在等时，开头一句说明再接上', () => {
    expect(composeReply({ kind: 'answers', agent: 'claude', detached: false, questions: QUESTIONS, answers: ANSWERS })).toBe(`${REJECTED_WITH_REASON}\n先这样\n\n${LISTED}`);
    expect(composeReply({ kind: 'answers', agent: 'claude', detached: true, questions: QUESTIONS, answers: ANSWERS })).toBe(`${CLAUDE_DETACHED_ANSWER_INTRO}\n先这样\n\n${LISTED}`);
    expect(composeReply({ kind: 'answers', agent: 'claude', detached: true, questions: QUESTIONS, answers: { answers: ANSWERS.answers } })).toBe(`${CLAUDE_DETACHED_ANSWER_INTRO}\n\n${LISTED}`);
  });

  it('Codex：整体想法和各题；不在等时开头一句说明，换一行接上', () => {
    expect(composeReply({ kind: 'answers', agent: 'codex', detached: false, questions: QUESTIONS, answers: ANSWERS })).toBe(`先这样\n\n${LISTED}`);
    expect(composeReply({ kind: 'answers', agent: 'codex', detached: true, questions: QUESTIONS, answers: { answers: ANSWERS.answers } })).toBe(`${CODEX_DETACHED_ANSWER_INTRO}\n\n${LISTED}`);
  });

  it('一题的答案：Agent 自己的回答格式里用', () => {
    expect(composeReply({ kind: 'answer', question: QUESTIONS[0]!, answer: ANSWERS.answers[0]! })).toBe(answerText(QUESTIONS[0]!, ANSWERS.answers[0]!));
    expect(composeReply({ kind: 'answer', question: QUESTIONS[1]!, answer: { labels: ['4'] } })).toBe('4');
  });
});

describe('发回 plan', () => {
  const body = composeRevision(REVIEW);

  it('批注按位置排在整体意见后面', () => {
    expect(body).toBe('整体\n\n> 第一段\n删\n\n> 第二段\n改');
  });

  it.each(['claude', 'codex'] as const)('%s：在等的、Reporter 交的都只有批注；不在等的原生请求开头加一句说明', (agent) => {
    for (const native of [true, false]) expect(composeReply({ kind: 'revision', agent, native, detached: false, review: REVIEW })).toBe(body);
    expect(composeReply({ kind: 'revision', agent, native: false, detached: true, review: REVIEW })).toBe(body);
    const intro = agent === 'claude' ? `${CLAUDE_DETACHED_REVISION_INTRO}\n\n` : `${CODEX_DETACHED_REVISION_INTRO}\n`;
    expect(composeReply({ kind: 'revision', agent, native: true, detached: true, review: REVIEW })).toBe(intro + body);
  });
});

describe('其余的代发文字', () => {
  it('拒绝权限请求：终端的原话，说了理由时理由接在后面', () => {
    expect(composeReply({ kind: 'permission_denied' })).toBe(permissionRejection(undefined));
    expect(composeReply({ kind: 'permission_denied', reason: ' 换个目录 ' })).toBe(permissionRejection(' 换个目录 '));
  });

  it('Codex 的请求被拒绝时各自的原因', () => {
    expect(composeReply({ kind: 'declined', agent: 'codex', why: { kind: 'unsupported_request', name: 'x/y' } })).toBe('暂不支持 Codex 请求：x/y');
    expect(['question_format', 'secret_question', 'option_format', 'duplicate_question_id'].map((kind) =>
      composeReply({ kind: 'declined', agent: 'codex', why: { kind } as never }))).toEqual([
      'Codex 提问格式无法识别', '暂不支持秘密提问；已取消，请不要在普通消息中提交秘密答案', 'Codex 选项格式无法识别', 'Codex 题目 ID 重复',
    ]);
  });

  it('继续：重启后恢复是 Continue.，额度重置后是 Claude Code 自己那句', () => {
    expect(composeReply({ kind: 'continue' })).toBe(CONTINUE_PROMPT);
    expect(composeReply({ kind: 'usage_limit_continue' })).toBe(USAGE_LIMIT_CONTINUE_PROMPT);
  });

  it('后台任务超时：等了多久、停了哪些（每条一行，原样），再让 Agent 看看现状、尽快结束这个回合', () => {
    expect(composeReply({ kind: 'background_timeout', minutes: 20, tasks: ['pnpm test:hosted', ' sleep 600 '] })).toBe(
      'These background tasks were still running 20 minutes after your turn ended, so Vibench stopped them:\n' +
      '- pnpm test:hosted\n' +
      '-  sleep 600 \n' +
      'Check the current state, then end this turn soon.',
    );
    expect(composeReply({ kind: 'background_timeout', minutes: 1, tasks: ['sleep 600'] })).toBe(
      'These background tasks were still running 1 minute after your turn ended, so Vibench stopped them:\n- sleep 600\nCheck the current state, then end this turn soon.',
    );
  });
});

it('回答提问的逐字快照', async () => {
  const message = composeReply({ kind: 'answers', agent: 'claude', detached: false, questions: QUESTIONS, answers: ANSWERS });
  await expect(message).toMatchFileSnapshot('messages/answer.txt');
});

it('发回 plan的逐字快照', async () => {
  const message = composeReply({ kind: 'revision', agent: 'claude', native: true, detached: false, review: REVIEW });
  await expect(message).toMatchFileSnapshot('messages/revision.txt');
});
