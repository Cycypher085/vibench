import type { Plan } from '@vibench/http';
/** The plan of an ExitPlanMode input, undefined when it has none. */
export function readPlan(input: Record<string, unknown>): Plan | undefined {
  if (typeof input.plan !== 'string') return undefined;
  return typeof input.planFilePath === 'string'
    ? { plan: input.plan, planFilePath: input.planFilePath }
    : { plan: input.plan };
}
