import type { PromptKey, PromptVariable } from '@vibench/http';
import { VERIFICATION_PROMPT_DEFAULT, VERIFICATION_SAMPLE, VERIFICATION_VARIABLES } from './defaults/verification.ts';
import { DESIGN_PROMPT_DEFAULT, DESIGN_REQUIRED, DESIGN_SAMPLE, DESIGN_VARIABLES } from './defaults/design.ts';
import { EXECUTE_PROMPT_DEFAULT, EXECUTE_REQUIRED, EXECUTE_SAMPLE, EXECUTE_VARIABLES } from './defaults/execute.ts';
import { MERGE_PROMPT_DEFAULT, MERGE_SAMPLE, MERGE_VARIABLES } from './defaults/merge.ts';
import { PLANNING_PROMPT_DEFAULT, PLANNING_REQUIRED } from './defaults/planning.ts';
import { REBASE_PROMPT_DEFAULT, REBASE_SAMPLE, REBASE_VARIABLES } from './defaults/rebase.ts';
import { REPORTER_PROMPT_DEFAULT, REPORTER_SAMPLE, REPORTER_VARIABLES } from './defaults/reporter.ts';
import { REVIEW_PROMPT_DEFAULT, REVIEW_SAMPLE, REVIEW_VARIABLES } from './defaults/review.ts';
import { REWORK_PROMPT_DEFAULT } from './defaults/rework.ts';
import { SESSION_NOTE_DEFAULT, SESSION_NOTE_SAMPLE, SESSION_NOTE_VARIABLES } from './defaults/session-note.ts';
import { TEMPLATE_SAMPLE, TEMPLATE_VARIABLES } from './defaults/template.ts';
import type { PromptValues } from './render.ts';

// The prompts the user can change on the prompts page (kb/docs/server-api.md "提示词"), as they are
// before the user changes them. What an issue's values are is the server's: it reads them from its
// data (prompts.ts there); the Storybook fake server reads its own.

/** A prompt as the prompts page shows it before the user changes it. */
export interface PromptDefault {
  title: string;
  purpose: string;
  content: string;
  variables: PromptVariable[];
  /** What the preview renders with when no issue is chosen. */
  sample: PromptValues;
  /** The variables a saved text must have. */
  required: string[];
}

/** Every prompt, in the order the prompts page lists them. */
export const CATALOG: Record<PromptKey, PromptDefault> = {
  planning: {
    title: '规划',
    purpose: 'plan mode 关闭时规划会话的第一条消息。',
    content: PLANNING_PROMPT_DEFAULT,
    variables: TEMPLATE_VARIABLES,
    sample: TEMPLATE_SAMPLE,
    required: PLANNING_REQUIRED,
  },
  design: {
    title: '设计',
    purpose: '设计会话的第一条消息；新建会话的「设计」模板也用它起草。',
    content: DESIGN_PROMPT_DEFAULT,
    variables: DESIGN_VARIABLES,
    sample: DESIGN_SAMPLE,
    required: DESIGN_REQUIRED,
  },
  execute: {
    title: '执行',
    purpose: '执行 plan 的会话的第一条消息。',
    content: EXECUTE_PROMPT_DEFAULT,
    variables: EXECUTE_VARIABLES,
    sample: EXECUTE_SAMPLE,
    required: EXECUTE_REQUIRED,
  },
  merge: {
    title: '合并',
    purpose: '在 To Merge 点 Merge 或 worktree 卡片上点「合并」时，新开的合并会话的第一条消息。改动只影响之后新开的合并会话。',
    content: MERGE_PROMPT_DEFAULT,
    variables: MERGE_VARIABLES,
    sample: MERGE_SAMPLE,
    required: [],
  },
  rebase: {
    title: 'Rebase',
    purpose: '在 worktree 卡片上点「Rebase」时，新开的 rebase 会话的第一条消息：把任务分支 rebase 到目标分支上，之后在 worktree 里接着做。改动只影响之后新开的 rebase 会话。',
    content: REBASE_PROMPT_DEFAULT,
    variables: REBASE_VARIABLES,
    sample: REBASE_SAMPLE,
    required: [],
  },
  session_note: {
    title: '会话说明',
    purpose: '每条新开的会话都在系统说明里带着它，不是第一条消息，时间线上看不到：属于哪个 Issue、是第几条会话、前面的会话和它们的记录文件，以及 vibench 命令行的用法。改动只影响之后新开的会话，已经开过的会话保留当时的原文。',
    content: SESSION_NOTE_DEFAULT,
    variables: SESSION_NOTE_VARIABLES,
    sample: SESSION_NOTE_SAMPLE,
    required: [],
  },
  rework: {
    title: '返工',
    purpose: '内置的会话模板：在 Issue 的会话列表里点「新建会话」时选「返工」，按这个 Issue 填好变量，作为第一条消息的草稿，可以再改。新会话默认的 name 是 rework。改动只影响之后新建的会话。',
    content: REWORK_PROMPT_DEFAULT,
    variables: TEMPLATE_VARIABLES,
    sample: TEMPLATE_SAMPLE,
    required: [],
  },
  reporter: {
    title: 'Reporter',
    purpose: '主会话正常回合结束后整理事实、总结、证据和产物；Reporter 只回报，Vibench 决定下一步。改动只影响之后的回报。',
    content: REPORTER_PROMPT_DEFAULT,
    variables: REPORTER_VARIABLES,
    sample: REPORTER_SAMPLE,
    required: [],
  },
  review: {
    title: 'Code Review',
    purpose: 'Reporter 回报开发完成后，Vibench 按 Issue 当前设置开启 Code Review。这是新会话的第一条消息，时间线上标为系统生成。改动只影响之后开的会话。',
    content: REVIEW_PROMPT_DEFAULT,
    variables: REVIEW_VARIABLES,
    sample: REVIEW_SAMPLE,
    required: [],
  },
  verification: {
    title: '验证',
    purpose: 'Reporter 回报开发完成但尚未验证时，Vibench 按当前设置开启验证会话。检查结果写进报告，由 Reporter 回报；做不到的项列为待你确认。',
    content: VERIFICATION_PROMPT_DEFAULT,
    variables: VERIFICATION_VARIABLES,
    sample: VERIFICATION_SAMPLE,
    required: [],
  },
};
