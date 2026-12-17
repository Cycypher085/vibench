import type { PromptVariable } from '@vibench/http';
import type { PromptValues } from '../render.ts';

// The variables of every session template (kb/docs/server-api.md "会话模板"): the rework prompt's,
// the user's own templates', and the planning and design prompts', which draft sessions too.

/**
 * The sentence the five built-in prompts that draft a session (planning, design, rework, verification,
 * Code Review) each say once, word for word: the Goal paragraph the new-session form puts at the end
 * of the first message sets the scope. A first message without one (an initial session, an automatic
 * verification or Code Review) is not changed by it.
 */
export const GOAL_SCOPE = 'If this message ends with a paragraph starting with `Goal:`, the user wrote it for this session and it sets the scope: do what it asks, no more. The issue description, plan and earlier materials are then background.';

/** The variables of every session template: the rework prompt's and the user's own (templateValues). */
export const TEMPLATE_VARIABLES: PromptVariable[] = [
  { name: 'issueId', description: 'Issue 的 ID' },
  { name: 'issueNumber', description: 'Issue 在项目内的序号，从 1 开始' },
  { name: 'issueTitle', description: 'Issue 的标题' },
  { name: 'issueDescription', description: 'Issue 的描述，原样代入' },
  { name: 'extraRequirements', description: 'Issue 的额外验收要求，没有时为空' },
  { name: 'planVersion', description: 'Issue 的 plan 最新一版是第几版，没有 plan 时为空' },
  { name: 'mainSessionName', description: '主会话的 name：新会话接替的那条，没有时为空' },
  { name: 'mainSessionTitle', description: '主会话的 title；没有 title 时是它的 Goal（前 100 个字符，一行），也没有 Goal 时是它第一条消息的首个非空行' },
  { name: 'mainTranscript', description: '主会话的记录文件路径，没有时为空' },
  { name: 'workdir', description: '主会话的工作目录，新会话也在这里运行；worktree Issue 是 worktree 的路径' },
  { name: 'projectPath', description: '项目目录' },
  { name: 'lastVerificationReport', description: '最近一次 Agent 验证交上的报告原文，还没有验证交过结论时为空' },
  { name: 'reworkNumber', description: '这是 Issue 的第几次返工：用返工模板开的会话数，加上正要开的这一条，从 1 开始' },
];

/** What a preview fills them with when no issue is chosen. */
export const TEMPLATE_SAMPLE: PromptValues = {
  issueId: 'iss_01EXAMPLE',
  issueNumber: '12',
  issueTitle: '给项目加上登录接口',
  issueDescription: '在 /api/auth 下加一个用户名和密码登录的接口。',
  extraRequirements: '登录成功返回 token，用户名或密码不对返回 401。',
  planVersion: 'version 2',
  mainSessionName: 'execution',
  mainSessionTitle: '登录接口的实现计划',
  mainTranscript: '/Users/me/.claude/projects/-Users-me-Code-demo/8b41d07a.jsonl',
  workdir: '/Users/me/Code/demo',
  projectPath: '/Users/me/Code/demo',
  lastVerificationReport: '验证没通过：用户名或密码不对时返回的是 500，不是 401。',
  reworkNumber: '1',
};
