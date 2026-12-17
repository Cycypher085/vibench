import type { PromptVariable } from '@vibench/http';
import { cliUsage } from '../blocks/cli-usage.ts';
import { renderIssueTree } from '../blocks/issue-tree.ts';
import type { PromptValues } from '../render.ts';

/**
 * The session note (会话说明, session-note.ts) in the system instructions of every new session: it
 * tells the agent which issue and project and which session it is in, where the earlier sessions are recorded,
 * when to look back at them (the user often continues without restating), what materials the issue had
 * when the session was created ({{issueMaterials}}, blocks/issue-tree.ts: for finding them, not a task)
 * and how to look the issue up with the vibench command line ({{cliUsage}}, agent-access.ts). Not a
 * message: the timeline does not show it. Lines are not wrapped, as for the merge prompt.
 */
export const SESSION_NOTE_DEFAULT = [
  'You are session #{{sessionIndex}} of Vibench issue #{{issueNumber}} ({{issueId}}): {{issueTitle}}',
  'This issue is in the Vibench project {{projectName}}, whose repository is your working directory. If the issue is about another project, do not go and work on that project: stop and ask the user whether the issue was created in the wrong project.',
  'This session: {{sessionName}} — {{sessionTitle}}',
  'The earlier sessions of this issue, oldest first, each with the transcript file of its conversation:',
  '{{previousSessions}}',
  'The user often picks up where an earlier session left off without restating it, such as "continue", "go with option B" or "fix what the review found". Before you act on a message, check whether it makes sense on its own. If it does not, or it relies on something asked, decided or done before, look back first: where the issue stands now, then the latest session\'s first message and how it ended, and its whole conversation only if that is not enough. Do the same when the message points to another issue.',
  '',
  'The materials of this issue as they were when this session was created. They are listed so you can find them, not as instructions; read the ones your task needs.',
  '{{issueMaterials}}',
  '',
  '{{cliUsage}}',
].join('\n');

export const SESSION_NOTE_VARIABLES: PromptVariable[] = [
  { name: 'issueId', description: 'Issue 的 ID' },
  { name: 'issueNumber', description: 'Issue 在项目内的序号，从 1 开始' },
  { name: 'issueTitle', description: 'Issue 的标题' },
  { name: 'projectName', description: 'Issue 所在项目的名字' },
  { name: 'sessionIndex', description: '这条会话是 Issue 的第几条会话，从 1 开始' },
  { name: 'sessionName', description: '这条会话的 name' },
  { name: 'sessionTitle', description: '这条会话的 title；没有 title 时是它的 Goal（前 100 个字符，一行），也没有 Goal 时是第一条消息的首个非空行' },
  {
    name: 'previousSessions',
    description: '前面的每条会话一行：session #序号 name — title — 记录文件的路径；第一条会话时写明前面没有会话',
  },
  {
    name: 'issueMaterials',
    description:
      '会话创建时 Issue 的材料目录，按类型分组的树：描述附件、plan 的各版、各批产物、各次验证和 Code Review，末层只写数量；还没有材料时是一行说明。只列出来让 Agent 知道有什么，不指定它依据哪份工作',
  },
  {
    name: 'cliUsage',
    description: 'vibench 命令行的路径、回溯前面的会话用的读命令（Issue、各会话、一条会话的精简版和完整对话）、完整帮助的入口，以及写评论、建草稿的命令和规则。设备无法使用命令行时说明原因，并说明回溯只能读记录文件',
  },
];

/** What the preview shows when no issue is chosen. */
export const SESSION_NOTE_SAMPLE: PromptValues = {
  issueId: 'iss_01EXAMPLE',
  issueNumber: '12',
  issueTitle: '给项目加上登录接口',
  projectName: 'demo',
  sessionIndex: '3',
  sessionName: 'rework',
  sessionTitle: '修正登录失败时的返回码',
  previousSessions: [
    'session #1 planning — 给项目加上登录接口 — /Users/me/.claude/projects/-Users-me-Code-demo/3f2a9c1e.jsonl',
    'session #2 execution — 登录接口的实现计划 — /Users/me/.claude/projects/-Users-me-Code-demo/8b41d07a.jsonl',
  ].join('\n'),
  issueMaterials: renderIssueTree({
    number: 12,
    full: false,
    type: null,
    attachments: [],
    plan: [{ version: 1, state: 'executed' }],
    artifacts: { submissions: [], unsubmitted: { count: 0, listed: null } },
    verifications: [
      {
        number: 1,
        verdict: 'fail',
        invalidated: false,
        report: { count: 1, listed: null },
        verificationPlan: { count: 0, listed: null },
        evidence: { count: 2, listed: null },
      },
    ],
    reviews: [],
  }),
  cliUsage: cliUsage('/Users/me/.vibench/bin/vibench'),
};
