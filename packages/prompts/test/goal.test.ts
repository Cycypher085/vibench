import { describe, expect, it } from '@vibench/test-kit';
import type { IssueFacts, TemplateFacts } from '../src/blocks/facts.ts';
import { templateValues } from '../src/blocks/facts.ts';
import type { Requester } from '../src/blocks/requester.ts';
import { requesterValues } from '../src/blocks/requester.ts';
import { DESIGN_PROMPT_DEFAULT } from '../src/defaults/design.ts';
import { PLANNING_PROMPT_DEFAULT } from '../src/defaults/planning.ts';
import { REPORTER_PROMPT_DEFAULT, REPORTER_SAMPLE, REPORTER_VARIABLES } from '../src/defaults/reporter.ts';
import { REVIEW_PROMPT_DEFAULT } from '../src/defaults/review.ts';
import { REWORK_PROMPT_DEFAULT } from '../src/defaults/rework.ts';
import { REVIEW_VARIABLES } from '../src/defaults/review.ts';
import { SESSION_NOTE_VARIABLES } from '../src/defaults/session-note.ts';
import { GOAL_SCOPE, TEMPLATE_VARIABLES } from '../src/defaults/template.ts';
import { VERIFICATION_PROMPT_DEFAULT, VERIFICATION_VARIABLES } from '../src/defaults/verification.ts';
import { type ReportedSession, type SessionNoteInput, composeLaunch, composeSessionNote, shownTitle } from '../src/index.ts';
import { NONE } from '../src/render.ts';

// The session's Goal (kb/plans/2026-11-21-session-goals-and-issue-materials.md「内置提示词的措辞」「存储、
// 命名与读取」): the five built-in prompts say once that a closing `Goal:` paragraph sets the scope, the
// rework prompt reads its problems from the Goal, a session without a title is shown by its Goal, and the
// Reporter writes the title from the Goal.

const lines = (text: string) => text.split('\n');
const after = (text: string, line: string) => lines(text)[lines(text).indexOf(line) + 1];

describe('内置提示词里说明 Goal 决定范围的那句话', () => {
  it('逐字是计划里的那句，五段各出现一次', () => {
    expect(GOAL_SCOPE).toBe(
      'If this message ends with a paragraph starting with `Goal:`, the user wrote it for this session and it sets the scope: do what it asks, no more. The issue description, plan and earlier materials are then background.',
    );
    for (const text of [PLANNING_PROMPT_DEFAULT, DESIGN_PROMPT_DEFAULT, REWORK_PROMPT_DEFAULT, VERIFICATION_PROMPT_DEFAULT, REVIEW_PROMPT_DEFAULT])
      expect(lines(text).filter(line => line === GOAL_SCOPE)).toHaveLength(1);
  });

  it('规划、设计、返工放在第一行之后；设计的在 {{pageFormat}} 之前，2–3 个方案留作默认', () => {
    for (const text of [PLANNING_PROMPT_DEFAULT, DESIGN_PROMPT_DEFAULT, REWORK_PROMPT_DEFAULT]) expect(lines(text)[1]).toBe(GOAL_SCOPE);
    expect(after(DESIGN_PROMPT_DEFAULT, GOAL_SCOPE)).toBe('{{pageFormat}}');
    expect(lines(DESIGN_PROMPT_DEFAULT)[0]).toContain('Produce 2–3 comparable design alternatives');
  });

  it('验证放在四条范围规则那一行之后、第 1 步之前；Code Review 放在第 1 步之前', () => {
    const verification = lines(VERIFICATION_PROMPT_DEFAULT);
    const rules = verification.findIndex(line => line.startsWith('The verdict rests on'));
    expect(verification[rules + 1]).toBe(GOAL_SCOPE);
    expect(verification[rules + 2]).toMatch(/^1\. /);
    expect(after(REVIEW_PROMPT_DEFAULT, GOAL_SCOPE)).toMatch(/^1\. Read the issue description/);
  });
});

describe('返工提示词从 Goal 读要改什么', () => {
  it('第 2 步改成读消息末尾的 goal，Goal 没点明问题时自己判断', () => {
    expect(lines(REWORK_PROMPT_DEFAULT).find(line => line.startsWith('2. '))).toBe(
      "2. Read the goal at the end of this message, and the report of the latest verification below, if there is one. Where the goal does not name the problems, work them out yourself from the latest verification (`vibench submission verification`: its verdict, conclusion, items left for the user to confirm, report and evidence) and the Reporter's conclusion on {{mainSessionName}} (`vibench session <n>`).",
    );
  });

  it('去掉结尾的空行和 Problems:，以最近一次验证的报告结尾', () => {
    expect(REWORK_PROMPT_DEFAULT).not.toContain('Problems:');
    expect(REWORK_PROMPT_DEFAULT.endsWith('The report of the latest verification, if there is one:\n{{lastVerificationReport}}')).toBe(true);
  });
});

describe('会话没有 Title 时显示 Goal', () => {
  const session = (title: string | null, goal: string | null | undefined, prompt = '\n首条消息第一行\n第二行') => ({ title, goal, prompt });

  it('顺序是 Title、Goal、首条消息首个非空行', () => {
    expect(shownTitle(session('T', '目标'))).toBe('T');
    expect(shownTitle(session(null, '目标'))).toBe('目标');
    expect(shownTitle(session(null, null))).toBe('首条消息第一行');
    expect(shownTitle(session(null, undefined))).toBe('首条消息第一行');
  });

  it('Goal 取前 100 个字符（按码点），超出加 …，换行显示成空格，首尾空白不显示', () => {
    const hundred = '目'.repeat(99) + '😀';
    expect(shownTitle(session(null, hundred))).toBe(hundred);
    expect(shownTitle(session(null, `${hundred}多`))).toBe(`${hundred}…`);
    expect(shownTitle(session(null, '  只改手机端\r\n筛选\n\n两种布局\u2028完\n'))).toBe('只改手机端 筛选  两种布局 完');
  });

  // R2-02: the first message is cut into lines by the same line breaks as the Goal.
  it('没有 Goal 时，首条消息按同样的换行切行：CRLF、LF、单独的 CR、U+2028、U+2029；空白行跳过', () => {
    for (const separator of ['\r\n', '\n', '\r', '\u2028', '\u2029']) {
      expect(shownTitle(session(null, null, `首行${separator}下段`)), JSON.stringify(separator)).toBe('首行');
      expect(shownTitle(session(null, null, ` \t${separator}  首行  ${separator}下段`)), JSON.stringify(separator)).toBe('首行');
    }
    expect(shownTitle(session(null, '   ', '\r\r 首行\u2029下段'))).toBe('首行');
  });

  // R2-03: what the prompts page says these variables are is what they are.
  it('提示词页的变量说明给出同样的回退顺序', () => {
    const description = (list: { name: string; description: string }[], name: string) => list.find((each) => each.name === name)!.description;
    for (const text of [
      description(SESSION_NOTE_VARIABLES, 'sessionTitle'),
      description(TEMPLATE_VARIABLES, 'mainSessionTitle'),
      description(VERIFICATION_VARIABLES, 'requesterTitle'),
      description(REVIEW_VARIABLES, 'requesterTitle'),
    ]) {
      expect(text).toMatch(/Goal.*首个非空行/);
      expect(text).not.toContain('第一行');
    }
  });
});

const ISSUE: IssueFacts = { id: 'iss_1', number: 7, title: '登录', description: '描述', extraRequirements: null };
const LONG_GOAL = `把手机端筛选改成单选\n给我看两种布局，${'细'.repeat(120)}`;

describe('Goal 进各处的标题', () => {
  const note: SessionNoteInput = {
    issue: { id: 'iss_1', number: 7, title: '登录' },
    project: { name: 'shop' },
    session: { name: 'design-1', title: null, goal: '只设计手机筛选器', prompt: '模板正文\n\nGoal: 只设计手机筛选器', deviceId: 'dev_a' },
    earlier: [
      { name: 'design', title: null, goal: LONG_GOAL, prompt: '设计\n', transcriptPath: '/t/1.jsonl', deviceId: 'dev_a' },
      { name: 'rework', title: 'T', goal: '目标', prompt: '', transcriptPath: '/t/2.jsonl', deviceId: 'dev_a' },
    ],
    cli: null,
    usage: {},
  };

  it('会话说明：自己的 title 和「前面的会话」都按 Goal 回退，长的、带换行的 Goal 仍是每条一行', () => {
    const text = composeSessionNote({ ...note, template: '{{sessionTitle}}\n{{previousSessions}}' });
    expect(lines(text)).toEqual([
      '只设计手机筛选器',
      `session #1 design — ${shownTitle({ title: null, goal: LONG_GOAL, prompt: '' })} — /t/1.jsonl`,
      'session #2 rework — T — /t/2.jsonl',
    ]);
    expect(lines(text)[1]).toContain('把手机端筛选改成单选 给我看两种布局');
    expect(lines(text)[1]).toContain('…');
  });

  it('模板变量 mainSessionTitle、验证和 Code Review 的 requesterTitle', () => {
    const facts: TemplateFacts = {
      issue: ISSUE, planVersion: null, projectPath: '/p', lastVerificationReport: null, reworkNumber: 1,
      main: { name: 'design', title: null, goal: '只设计手机筛选器', prompt: '模板\n', transcriptPath: null, cwd: '/w' },
    };
    expect(templateValues(facts).mainSessionTitle).toBe('只设计手机筛选器');
    const requester: Requester = { ...facts.main!, report: null, summaryPath: null, index: 2, cli: null };
    expect(requesterValues(requester).requesterTitle).toBe('只设计手机筛选器');
  });
});

describe('Reporter 依据 Goal 写 Title', () => {
  const SESSION: ReportedSession = {
    name: 'design-1', title: null, goal: null, prompt: '模板\n\nGoal: 只设计手机筛选器', transcriptPath: '/t.jsonl', cwd: '/w',
    source: 'manual', purpose: 'design', canSubmitPlan: true,
    turn: { messages: [], replies: [], tools: [], toolCount: 0, timeWindow: null, transcript: { session: 2, turn: 1 } },
  };
  const reporter = (session: ReportedSession, template?: string) =>
    composeLaunch({ message: { kind: 'reporter', issue: ISSUE, planVersion: null, session, projectPath: '/p', cli: '/h/vibench', ...(template && { template }) } }).text;

  it('Session: 那一行之后是 Session goal: {{sessionGoal}}；讲 --session-title 的那一行在 If true 之前加一句', () => {
    expect(after(REPORTER_PROMPT_DEFAULT, 'Session: {{sessionKind}} — {{sessionName}} — {{sessionTitle}}')).toBe('Session goal: {{sessionGoal}}');
    const titleLine = lines(REPORTER_PROMPT_DEFAULT).find(line => line.startsWith('Has a saved session title:'))!;
    const sentence = 'When the session goal is not None., write the title from the goal instead: keep what the user is after, shorter and clearer than the goal.';
    expect(titleLine).toContain(`even when no summary file exists. ${sentence} If true, omit --session-title`);
    expect(titleLine).toContain('at most 80 characters, in the language of the session replies');
  });

  it('sessionGoal 是完整的 Goal，没有时是 None.', () => {
    expect(reporter({ ...SESSION, goal: LONG_GOAL }, '{{sessionGoal}}|{{hasSessionTitle}}')).toBe(`${LONG_GOAL}|false`);
    expect(reporter(SESSION, '{{sessionGoal}}|{{sessionTitle}}')).toBe(`${NONE}|模板`);
    expect(reporter({ ...SESSION, goal: undefined }, '{{sessionGoal}}')).toBe(NONE);
    expect(reporter({ ...SESSION, goal: '目标' }, '{{sessionTitle}}')).toBe('目标');
  });

  it('提示词页：变量表有 sessionGoal，示例值有一个 Goal', () => {
    expect(REPORTER_VARIABLES.find(variable => variable.name === 'sessionGoal')?.description).toContain('Goal');
    expect(REPORTER_SAMPLE.sessionGoal).toBeTypeOf('string');
    expect(REPORTER_SAMPLE.sessionGoal).not.toBe(NONE);
  });
});
