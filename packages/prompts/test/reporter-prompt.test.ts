import { describe, expect, it } from '@vibench/test-kit';
import type { IssueFacts } from '../src/blocks/facts.ts';
import { DESIGN_FILES, PLANNING_PLAN_FILE, PLAN_RULE, reportUsage } from '../src/blocks/report-usage.ts';
import { LOCATOR_REPLY_CHARS, NO_REPLIES, NO_TOOL_CALLS } from '../src/blocks/reporter.ts';
import { REPORTER_SAMPLE } from '../src/defaults/reporter.ts';
import { type ReportedSession, composeLaunch } from '../src/index.ts';
import { NONE } from '../src/render.ts';

// The Reporter's prompt: the session reported on and its completed turn, the report command for that
// kind of session, and what a preview shows without a session or a command line.

const ISSUE: IssueFacts = { id: 'iss_1', number: 7, title: '登录', description: '描述', extraRequirements: null };
const SESSION: ReportedSession = {
  name: 'default',
  title: null,
  prompt: '第一行\n第二行',
  transcriptPath: '/t.jsonl',
  cwd: '/w',
  source: 'start',
  purpose: null,
  canSubmitPlan: true,
  turn: {
    messages: ['一', '二'],
    replies: [],
    tools: [],
    toolCount: 0,
    timeWindow: { from: '2026-11-20T00:00:00Z', to: '2026-11-20T00:01:00Z' },
    transcript: { session: 2, turn: 3 },
  },
};
const CLI = '/h/.vibench/bin/vibench';
const reporter = (session: ReportedSession | null, extra: { cli?: string | null; template?: string } = {}) =>
  composeLaunch({ message: { kind: 'reporter', issue: ISSUE, planVersion: null, session, projectPath: '/p', cli: CLI, ...extra } });

describe('Reporter 的提示词', () => {
  it('没有 origin，也没有系统说明', () => {
    expect(reporter(SESSION)).toMatchObject({ origin: null, images: [], sessionNote: null, systemAppend: undefined });
  });

  it('会话类型的叫法看 source 和 purpose', () => {
    const kind = (source: ReportedSession['source'], purpose: ReportedSession['purpose'] = null) =>
      reporter({ ...SESSION, source, purpose }, { template: '{{sessionKind}}' }).text;
    expect([kind('review'), kind('verification'), kind('merge'), kind('start', 'planning'), kind('manual', 'design'), kind('execute')])
      .toEqual(['Code Review session', 'verification session', 'merge session', 'planning session', 'design session', 'working session']);
  });

  it('回报命令按会话：能交 plan 的带 --plan 和规则，规划、设计各加补充', () => {
    const usage = (session: Partial<ReportedSession>) => reporter({ ...SESSION, ...session }, { template: '{{reportUsage}}' }).text;
    expect(usage({})).toBe(reportUsage(CLI, 'start', { purpose: null, plan: true }));
    expect(usage({})).toContain(PLAN_RULE);
    expect(usage({ purpose: 'planning' })).toContain(`${PLANNING_PLAN_FILE} ${PLAN_RULE}`);
    expect(usage({ purpose: 'design' })).toContain(`${DESIGN_FILES} ${PLAN_RULE}`);
    expect(usage({ source: 'execute', canSubmitPlan: false })).toBe(reportUsage(CLI, 'execute', { purpose: null, plan: false }));
    expect(usage({ source: 'execute', canSubmitPlan: false })).not.toContain('--plan');
  });

  it('这一回合：用户消息隔一个空行，只给最后三条回复和最后四十次工具调用；没有时各写一句', () => {
    const replies = ['r1', 'r2', 'r3', 'r4'];
    const tools = Array.from({ length: 42 }, (_, index) => ({ name: `T${index}`, summary: index % 2 ? `s${index}` : '' }));
    const template = '{{turnMessages}}|{{lastReplies}}|{{recentTools}}';
    const text = reporter({ ...SESSION, turn: { ...SESSION.turn, replies, tools, toolCount: 96 } }, { template }).text;
    const [messages, shown, called] = text.split('|');
    expect(messages).toBe('一\n\n二');
    expect(shown).toBe('<reply>\nr2\n</reply>\n<reply>\nr3\n</reply>\n<reply>\nr4\n</reply>');
    expect(called!.split('\n')[0]).toContain('last 40 of 96');
    expect(called!.split('\n')[0]).toContain(CLI + ' session 2 --transcript --turns 3- --tools');
    expect(called!.split('\n').slice(1)).toEqual(
      tools.slice(2).map((tool) => (tool.summary ? `${tool.name} ${tool.summary}` : tool.name)),
    );
    expect(reporter(SESSION, { template }).text).toBe(`一\n\n二|${NO_REPLIES}|${NO_TOOL_CALLS}`);
  });

  it('做事会话列出时间、提交、未提交文件和省略项；其他来源留空', () => {
    const changes = {
      commits: [
        {
          commit: '1234567890',
          subject: 'fix',
          committedAt: '2026-11-20T00:00:30.000Z',
          files: [{ status: 'M', path: 'x.ts' }],
          moreFiles: 4,
        },
      ],
      moreCommits: 2,
      uncommitted: [{ status: '??', path: 'notes.md' }],
      moreUncommitted: 3,
    };
    const render = (source: ReportedSession['source']) =>
      composeLaunch({
        message: {
          kind: 'reporter',
          template: '{{turnChanges}}',
          issue: ISSUE,
          planVersion: null,
          session: { ...SESSION, source },
          changes,
          projectPath: '/p',
          cli: CLI,
        },
      }).text;
    for (const piece of [
      '00:00:00Z',
      '00:01:00Z',
      '1234567',
      '00:00:30Z',
      'fix',
      'M x.ts',
      '4 more files',
      '2 more commits',
      '?? notes.md',
      '3 more files',
    ])
      expect(render('start')).toContain(piece);
    for (const source of ['review', 'verification', 'merge'] as const) expect(render(source)).toBe('');
  });

  it('太长的回复只留结尾，按字符（不拆开 emoji）截，前面加省略号', () => {
    const long = 'prefix' + '🙂'.repeat(LOCATOR_REPLY_CHARS);
    const exact = '🙂'.repeat(LOCATOR_REPLY_CHARS);
    const text = reporter(
      { ...SESSION, turn: { ...SESSION.turn, replies: [long, exact] } },
      { template: '{{lastReplies}}' },
    ).text;
    expect(text).toBe(`<reply>\n…${exact}\n</reply>\n<reply>\n${exact}\n</reply>`);
  });

  it('标题、额外要求、plan：没有 title 时取第一行并说没有；没有的写 None.', () => {
    const template = '{{sessionTitle}}|{{hasSessionTitle}}|{{extraRequirements}}|{{planVersion}}|{{firstMessage}}';
    expect(reporter(SESSION, { template }).text).toBe(`第一行|false|${NONE}|${NONE}|第一行\n第二行`);
    expect(reporter({ ...SESSION, title: 'T' }, { template }).text).toBe(`T|true|${NONE}|${NONE}|第一行\n第二行`);
  });

  it('预览：设备用不了命令行时写 ~/.vibench/bin/vibench；没有会话时用示例的会话，在项目目录里', () => {
    expect(reporter(SESSION, { cli: null, template: '{{cli}}' }).text).toBe('~/.vibench/bin/vibench');
    const template = '{{issueId}}|{{issueNumber}}|{{extraRequirements}}|{{cwd}}|{{sessionName}}|{{cli}}|{{planVersion}}';
    expect(reporter(null, { template }).text)
      .toBe(`iss_1|7|${NONE}|/p|${REPORTER_SAMPLE.sessionName}|${REPORTER_SAMPLE.cli}|${REPORTER_SAMPLE.planVersion}`);
  });
});
