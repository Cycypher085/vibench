import { FINISH_REPORT, TRANSCRIPT_SENTENCE } from '../blocks/execution.ts';
import type { PromptValues } from '../render.ts';
import { TEMPLATE_SAMPLE } from './template.ts';

/** The first message of the session that executes a plan (blocks/execution.ts). */
export const EXECUTE_PROMPT_DEFAULT = 'Implement the following plan:\n\n{{plan}}{{planTranscriptNote}}\n\n' + FINISH_REPORT;

export const EXECUTE_VARIABLES = ['plan', 'planTranscriptNote', 'planTranscript', 'issueId', 'issueNumber', 'issueTitle']
  .map(name => ({ name, description: name === 'planTranscriptNote' ? '有记录路径时包含前导空行、说明和路径，否则为空' : name }));

/** What the preview shows when no issue is chosen. */
export const EXECUTE_SAMPLE: PromptValues = { ...TEMPLATE_SAMPLE, plan: '# Plan\nImplement the login endpoint.', planTranscript: '/tmp/planning.jsonl', planTranscriptNote: '\n\n' + TRANSCRIPT_SENTENCE + '/tmp/planning.jsonl' };

/** What a saved execute prompt must have. */
export const EXECUTE_REQUIRED = ['plan'];
