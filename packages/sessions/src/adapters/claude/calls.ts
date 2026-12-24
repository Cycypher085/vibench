import type { CallReader } from '../interface.ts';
import { fileTraces } from './view.ts';

export const claudeCallReader: CallReader = {
  fileTraces,
  opens: ['Read'],
  // Task: Agent's name before 2.1; SendMessage goes on with one.
  delegates: ['Agent', 'Task', 'Workflow', 'SendMessage', 'Skill'],
  // ExitPlanMode answers with the plan.
  writes: ['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'ExitPlanMode'],
  picture: '[image]',
  /** A skill is claude's own work, unless it runs in an Agent of its own: then the call has that one's answer. */
  delegated: (name, result) => name !== 'Skill' || !result.startsWith('Launching skill'),
  /** Read numbers the lines, in the middle of a sentence that goes on in the next. */
  output: (name, result) => (name === 'Read' ? result.replace(/^ *\d+[\t→]/gm, '') : result),
};
