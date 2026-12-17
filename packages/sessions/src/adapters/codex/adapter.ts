import type { ViewAdapter } from '../interface.ts';
import { readQuota } from './quota.ts';
import type { DeclinedText } from './requests.ts';
import { codexDeriveView } from './view.ts';

/** declined: the words a request Vibench cannot answer is declined with (the server's are @vibench/prompts'). */
export function codexViewAdapter({ declined }: { declined: DeclinedText }): ViewAdapter {
  return { agent: 'codex', deriveView: codexDeriveView(declined), readQuota };
}
