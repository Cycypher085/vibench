// Codex's view moved to @vibench/sessions (kb/plans/coordinator/adapter-move.md); here it gets the words a
// declined request is shown and answered with, which are @vibench/prompts' (requests.ts).
import { codexDeriveView } from '@vibench/sessions/codex';
import { declined } from './requests.ts';

export { fileTraces } from '@vibench/sessions/codex';
export const deriveView = codexDeriveView(declined);
