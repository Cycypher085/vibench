import { z } from 'zod';
import type { AgentChoice } from '../types.ts';

export const MAX_BYTES = 64 * 1024;
const models = z.array(z.string()).optional();
const router = z.object({
  models,
  read_project: z.boolean().optional(),
  notify: z.boolean().optional(),
  context_limit: z.number().int().min(1000).max(10_000_000).optional(),
  worker_messages: z.boolean().optional(),
});
const worker = z.object({ models });
const limited = (max: number) => z.string().refine((s) => [...s].length <= max, '最多 ' + max + ' 字');
const role = z.object({
  name: z
    .string()
    .regex(/^[a-z][a-z0-9-]{0,31}$/)
    .refine((s) => !['router', 'default', 'user', 'system'].includes(s), '保留名称'),
  description: limited(500).refine((s) => s.trim().length > 0, '说明不能为空'),
  instructions: limited(2000).optional(),
  models,
  read_only: z.boolean().optional(),
  can_write_tasks: z.boolean().optional(),
  independent_check: z.boolean().optional(),
  full_context: z.boolean().optional(),
});
export const preferenceSchema = z.object({
  router: router.optional(),
  worker: worker.optional(),
  roles: z.array(role).max(30).optional(),
  guidelines: limited(8000).optional(),
});
export const patchSchema = preferenceSchema.extend({
  router: router.omit({ context_limit: true }).optional(),
  roles: z
    .array(role.partial({ description: true }))
    .max(30)
    .optional(),
});
export const fields = {
  root: { ...preferenceSchema.shape, coordinator: router.optional() },
  router: router.shape,
  worker: worker.shape,
  role: role.shape,
};
export type Config = z.infer<typeof preferenceSchema>;
export type Patch = z.infer<typeof patchSchema>;
export interface PreferredModel {
  text: string;
  choice: AgentChoice | null;
  problem:
    | 'unknown_model'
    | 'ambiguous_model'
    | 'unsupported_effort'
    | 'agent_unavailable'
    | 'catalog_unknown'
    | 'claude_only' // stored snapshots
    | 'router_unsupported'
    | null;
}
export interface RolePreference {
  name: string;
  description: string;
  instructions: string;
  /** Empty means follow the Worker default. Keep unavailable entries to distinguish an exhausted list. */
  models: PreferredModel[];
  readOnly: boolean;
  canWriteTasks: boolean;
  independentCheck: boolean;
  fullContext: boolean;
}
export interface PreferenceFile {
  scope: 'project' | 'global';
  path: string;
  state: 'ok' | 'invalid' | 'missing' | 'unreadable';
  problems: string[];
}
export interface Preference {
  source: PreferenceFile['scope'] | 'builtin';
  files: PreferenceFile[];
  appliedAt: string;
  overrides: { path: string; by: 'start' | 'session' | 'user' }[];
  router: { models: PreferredModel[]; readProject: boolean; notify: boolean; workerMessages: boolean; contextLimit: number | null };
  worker: { models: PreferredModel[] };
  roles: RolePreference[];
  guidelines: string;
}
