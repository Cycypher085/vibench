import type { PromptVariable } from '@vibench/http';
import { DESIGN_PAGE_FORMAT_SKILL } from '../blocks/design-page.ts';
import type { PromptValues } from '../render.ts';
import { GOAL_SCOPE, TEMPLATE_SAMPLE, TEMPLATE_VARIABLES } from './template.ts';

/**
 * Every design initial session's first message, with the design skills or without: {{pageFormat}} is
 * what differs. Its 2–3 alternatives are what a Goal that says no number gets.
 */
export const DESIGN_PROMPT_DEFAULT = [
  'This is a design session. Produce 2–3 comparable design alternatives for this issue. Do not change project code or configuration.',
  GOAL_SCOPE,
  '{{pageFormat}}',
  'Save the files under tmp/ in the working directory. When the designs are ready, end your turn and list the files in your reply.',
  '', '{{issueDescription}}', '', '{{extraRequirements}}',
].join('\n');

export const DESIGN_VARIABLES: PromptVariable[] = [
  { name: 'pageFormat', description: '页面怎么写，Vibench 按会话代入：带设计 skill 时是一句话，用 artifact-design 写页面、不发布；不带 skill 或用 Codex 时是页面规范的正文。内容不在这里改，不想要就删掉变量自己写' },
  ...TEMPLATE_VARIABLES,
];

/** What the preview shows when no issue is chosen. */
export const DESIGN_SAMPLE: PromptValues = { ...TEMPLATE_SAMPLE, pageFormat: DESIGN_PAGE_FORMAT_SKILL };

/** What a saved design prompt must have. */
export const DESIGN_REQUIRED = ['issueDescription'];
