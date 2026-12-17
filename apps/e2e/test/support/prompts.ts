import { CATALOG } from '@vibench/prompts';
import type { PromptView } from '../../src/types.ts';

/** GET /api/prompts of an account that never changed its execute prompt: what check-transcripts reads. */
export function defaultPrompts(): PromptView[] {
  return [{ key: 'execute', content: CATALOG.execute.content, customized: false, updatedAt: null }];
}
