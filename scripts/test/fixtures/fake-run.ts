// Runs scripts/test-run.ts's main() with the steps, root and lock from FAKE_PLAN, for scripts/test/test-run.test.ts.
// FAKE_PLAN.results (by step label) stands in for running the steps: each prints its output and ends as given at
// once, so a time limit is reached without waiting for it. FAKE_PLAN.scope stands in for pnpm ls.
import { failureLines, main, packageProgress, type Step, type StepResult } from '../../test-run.ts';

type Result = { output: string; code?: number | null; timedOut?: boolean };

const plan = JSON.parse(process.env.FAKE_PLAN ?? '{}');
const results: Record<string, Result> | undefined = plan.results;

async function fakeStep(step: Step, opts: { limitMs: number; onOutput?: (chunk: string) => void }): Promise<StepResult> {
  const result = results![step.label];
  if (!result) throw new Error(`no result for the step ${step.label}`);
  const output = `fake step: limit ${Math.round(opts.limitMs / 1000)}s\n${result.output}`;
  opts.onOutput?.(output);
  const progress = packageProgress(output);
  return {
    code: result.code ?? null,
    signal: null,
    ms: 1000,
    timedOut: result.timedOut ?? false,
    aborted: false,
    tail: output.split('\n').filter(Boolean).slice(-15),
    failures: failureLines(output),
    ...(progress.length && { progress }),
  };
}

process.exitCode = await main(plan.command, {
  root: plan.root,
  groups: plan.groups,
  lockDir: plan.lock ?? null,
  pollMs: plan.pollMs,
  extra: plan.extra,
  ...(results && { runStep: fakeStep }),
  ...('scope' in plan && { pnpmScope: () => plan.scope }),
});
