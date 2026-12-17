import { GOAL_SCOPE } from './template.ts';

/** The first message of a planning initial session without plan mode, and the draft of the planning template. */
export const PLANNING_PROMPT_DEFAULT = [
  'This is a planning session. Read the code and clarify the requirements; do not change project code or configuration.',
  GOAL_SCOPE,
  'Write the plan as a Markdown file in the working directory. Follow the project convention if it has one; otherwise use tmp/.',
  'When the plan is ready, end your turn and include its file path in your reply.',
  '', '{{issueDescription}}', '', '{{extraRequirements}}',
].join('\n');

/** What a saved planning prompt must have. */
export const PLANNING_REQUIRED = ['issueDescription'];
