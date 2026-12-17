import type { PromptVariable } from '@vibench/http';
import type { PromptValues } from '../render.ts';
import { GOAL_SCOPE } from './template.ts';

/** How far verification goes: the four rules of the default verification prompt. */
const VERIFICATION_RULE_1 = "The user confirmed that plan, including how to verify the work: do what its verification section says, at the scope it gives.";
const VERIFICATION_RULE_2 = "Project docs it points to tell you how to do a step, not how much to do";
const VERIFICATION_RULE_3 = "Without a plan or a verification section, choose the checks yourself: what this issue changed, plus a few checks of other features the change touches (shared components, data or flows) to catch regressions.";
const VERIFICATION_RULE_4 = "Do a full walkthrough only when the user asks for one in the issue description, the additional acceptance requirements or the plan.";

/**
 * The first message of a verification session (Agent 验证, verification.ts): it takes over once the
 * session that asked for verification has ended its turn, checks the work against the issue's
 * description, plan and additional requirements without changing it, and submits its verdict, report and evidence with the
 * command line. One of the texts the server puts together (AGENTS.md 用户写的内容原样发送); the
 * timeline marks it as the server's (origin verification). Lines are not wrapped, as for the merge prompt.
 */
export const VERIFICATION_PROMPT_DEFAULT = [
  'You are the verification session of Vibench issue {{issueId}}: {{issueTitle}}',
  'This is verification #{{verificationNumber}}. Work in `{{workdir}}`. The work session was {{requesterName}} ({{requesterTitle}}).',
  'Its transcript: {{requesterTranscript}}', 'Its summary: {{requesterSummary}}', 'Its latest report: {{requesterReport}}',
  "The verdict rests on the issue description, additional acceptance requirements, and the verification section of the latest plan. Read the full plan with `vibench plan show` and its annotations with `vibench plan`, using the full command path in your system instructions. Latest plan: {{planVersion}}. " + VERIFICATION_RULE_1 + " " + VERIFICATION_RULE_2 + ". " + VERIFICATION_RULE_3 + " " + VERIFICATION_RULE_4,
  GOAL_SCOPE,
  '1. Inspect the work session’s last replies, summary, screenshots, logs and reports. Reuse evidence that covers the check and matches the final code, including tests run on it; check for yourself only what has no evidence, is not covered or does not match. Rely only on evidence you have inspected; say in the report which checks reuse the work session’s evidence.',
  '2. Judge only user-visible behavior. Builds, restarts, restoring the environment, archiving screenshots and committing are operational steps: record failures in the report, but they do not change the verdict.',
  '3. Checks you cannot perform, including a person speaking into a microphone, a physical device or account login, need user confirmation. Mark them needs_user, not fail. Fail only for a check that was not met; pass when all are met.',
  '4. State at the top of the report the commit you verified (`git rev-parse --short HEAD`) and whether the working directory had uncommitted changes. Then list every check, its source (description, requirements or plan), met / not met / needs_user, its evidence and what you observed. List separately every test this issue\'s changes deleted, skipped or loosened and every change to test configuration, each with whether its reason holds; this list alone does not change the verdict. Finish with Other findings. Problems outside the agreed scope do not fail verification; add relevant problems to the project known-issues list when it has one.',
  '5. Keep the report and key screenshots together in a directory under the project tmp/ that will not be committed or cleaned up before the issue ends. Do everything in this session; do not open new terminal tabs or start other agents. Except for the known-issues list, do not change code or commit.',
  'End with the full evidence directory path and the verdict (pass, fail or needs_user), listing each item needing confirmation. Do not upload files yourself; Vibench will collect them.',
  'Issue description:', '{{issueDescription}}', 'Additional acceptance requirements:', '{{extraRequirements}}', 'Code Review report:', '{{reviewReport}}',
].join('\n');

export const VERIFICATION_VARIABLES: PromptVariable[] = [
  { name: 'planVersion', description: 'plan 最新一版是第几版，没有时为 None.' },
  { name: 'issueId', description: 'Issue 的 ID' },
  { name: 'issueNumber', description: 'Issue 在项目内的序号，从 1 开始' },
  { name: 'issueTitle', description: 'Issue 的标题' },
  { name: 'issueDescription', description: 'Issue 的描述，原样代入' },
  { name: 'extraRequirements', description: 'Issue 的额外验收要求，原样代入' },
  { name: 'requesterReport', description: '发起会话最近一次生效回报的结论，没有时为 None.' },
  { name: 'requesterName', description: '申请验证的那条会话的 name' },
  { name: 'requesterTitle', description: '申请验证的那条会话的 title；没有 title 时是它的 Goal（前 100 个字符，一行），也没有 Goal 时是它第一条消息的首个非空行' },
  { name: 'requesterTranscript', description: '申请验证的那条会话的记录文件路径，没有时为空' },
  {
    name: 'requesterSummary',
    description: '申请验证的那条会话的总结文件路径；还没找到时是一句说明：Vibench 正在找，找到后用 vibench 命令行的 session 命令查看',
  },
  { name: 'workdir', description: '工作目录：申请验证的会话在这里运行，验证会话也在这里' },
  { name: 'reviewReport', description: '申请会话是 Code Review 时，它交的报告原文；否则为空' },
  { name: 'verificationNumber', description: '这是 Issue 的第几次验证，从 1 开始' },
];

/** What the preview shows when no issue is chosen. */
export const VERIFICATION_SAMPLE: PromptValues = {
  planVersion: 'version 2',
  issueId: 'iss_01EXAMPLE',
  issueNumber: '12',
  issueTitle: '给项目加上登录接口',
  issueDescription: '在 /api/auth 下加一个用户名和密码登录的接口。',
  extraRequirements: '登录成功返回 token，用户名或密码不对返回 401。',
  requesterReport: '开发完成。',
  requesterName: 'execution',
  requesterTitle: '登录接口的实现计划',
  requesterTranscript: '/Users/me/.claude/projects/-Users-me-Code-demo/8b41d07a.jsonl',
  requesterSummary: '/Users/me/Code/demo/kb/sessions/2026-10-24-login.md',
  workdir: '/Users/me/Code/demo',
  verificationNumber: '1',
  reviewReport: '',
};
