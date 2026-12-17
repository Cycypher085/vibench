import type { ViewAdapter } from '../interface.ts';
import { readQuota } from './quota.ts';
import { deriveView } from './view.ts';

export const agyViewAdapter: ViewAdapter = { agent: 'agy', readQuota, deriveView };
