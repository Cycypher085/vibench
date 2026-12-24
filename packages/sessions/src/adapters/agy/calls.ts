import type { CallReader } from '../interface.ts';
import { fileTraces } from './view.ts';

export const agyCallReader: CallReader = {
  fileTraces,
  opens: ['read_file'],
  delegates: ['invoke_subagent', 'define_subagent'],
  writes: ['edit_file', 'write_file'],
  picture: '[image]',
  /** read_file numbers the lines. */
  output: (name, result) => (name === 'read_file' ? result.replace(/^\d+: /gm, '') : result),
};
