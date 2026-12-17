import type { ViewAdapter } from '../interface.ts';
import { readQuota } from './quota.ts';
import { deriveView } from './view.ts';

export const claudeViewAdapter: ViewAdapter = { agent: 'claude', deriveView, readQuota };
