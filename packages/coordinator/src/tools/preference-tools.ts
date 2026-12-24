import { ROUTER_AGENTS } from '../preference/router-agents.ts';
import {
  preferenceFields,
  initialDescription,
  initialInstructions,
  preferenceResult,
  setDescription,
} from '@vibench/prompts';
import { z } from 'zod';
import type { Ctx } from '../context.ts';
import { effectivePreference } from '../preference/effective.ts';
import { patchSchema } from '../preference/schema.ts';
import { changePreference, inspectPreference, PreferenceError, type Inspection } from '../preference/runtime.ts';
import { ToolRejection, type ToolDef } from './table.ts';

const args = patchSchema
  .extend({
    reload: z.literal(true).optional().describe(preferenceFields.reload),
    guidelines: patchSchema.shape.guidelines.describe(preferenceFields.guidelines),
    router: patchSchema.shape.router.unwrap().strict().optional().describe(preferenceFields.router),
    worker: patchSchema.shape.worker.unwrap().strict().optional().describe(preferenceFields.worker),
    roles: z
      .array(patchSchema.shape.roles.unwrap().element.strict())
      .max(30)
      .optional()
      .describe(preferenceFields.roles),
  })
  .strict()
  .refine(
    (a) =>
      a.reload
        ? Object.keys(a).length === 1
        : a.guidelines !== undefined ||
          !!a.roles?.length ||
          !!a.worker?.models ||
          Object.keys(a.router ?? {}).length > 0,
    '请单独传 reload:true 或至少一项配置',
  );
export function preferenceTools(ctx: Ctx): ToolDef[] {
  const initial: ToolDef = {
    name: 'initial_instructions',
    description: initialDescription,
    args: z.strictObject({}),
    sideEffect: false,
    async prepare({ coordinator: c }) {
      return { ok: true, value: await inspectPreference(ctx, c, c.defaults.router.provider, 'known') };
    },
    handler(_tx, _context, _args, value) {
      const data = value as Inspection;
      return { text: initialInstructions(effectivePreference(data.files, data), data.catalog, ROUTER_AGENTS) };
    },
  };
  const set: ToolDef<z.infer<typeof args>> = {
    name: 'set_preference',
    description: setDescription,
    args,
    sideEffect: true,
    async prepare({ coordinator: c }, a) {
      const value = a.reload ? await inspectPreference(ctx, c, c.defaults.router.provider, 'live') : undefined;
      return { ok: true, value };
    },
    handler(tx, { coordinator }, a, value) {
      try {
        const { preference, dropped } = changePreference(ctx, tx, coordinator.id, value as Inspection | undefined, a);
        return { text: preferenceResult(preference, dropped, Object.keys(a)) };
      } catch (error) {
        if (error instanceof PreferenceError) throw new ToolRejection(error.message);
        throw error;
      }
    },
  };
  return [initial, set as ToolDef];
}
