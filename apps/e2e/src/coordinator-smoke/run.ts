import { sleep } from '../wait.ts';

export type FailureKind = 'model' | 'product' | 'environment' | 'unverified' | 'script';

export class SmokeFailure extends Error {
  readonly kind: FailureKind;

  constructor(kind: FailureKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

export function requireEvidence(value: unknown, kind: FailureKind, message: string): asserts value {
  if (!value) throw new SmokeFailure(kind, message);
}

export async function readPages<T>(
  read: (after: number) => Promise<{ rows: T[]; more: boolean }>,
  cursor: (row: T) => number,
): Promise<T[]> {
  const all: T[] = [];
  let after = 0;
  while (true) {
    const { rows, more } = await read(after);
    all.push(...rows);
    if (!more) return all;
    const last = rows.at(-1);
    requireEvidence(last && cursor(last) > after, 'product', `分页游标没有前进（after=${after}）`);
    after = cursor(last);
  }
}

export async function waitForEvidence<T>(
  what: string,
  ms: number,
  read: () => Promise<T | undefined>,
  { now = Date.now, pause = sleep }: { now?: () => number; pause?: (ms: number) => Promise<void> } = {},
): Promise<T> {
  const deadline = now() + ms;
  while (now() < deadline) {
    const value = await read();
    if (value !== undefined && now() <= deadline) return value;
    const remaining = deadline - now();
    if (remaining > 0) await pause(Math.min(1000, remaining));
  }
  throw new SmokeFailure('unverified', what);
}

type Failure = { kind: FailureKind; message: string };
type Status = 'passed' | 'failed' | 'skipped';
type Cleanup = { clean: boolean; error?: string; [key: string]: unknown };
type Progress = {
  name: string;
  status: Status;
  ms: number;
  file: string;
  references?: string;
  failure?: Failure;
};

export interface SmokeReport {
  ok: boolean;
  ms: number;
  steps: Progress[];
  failure?: Failure;
  cleanup?: Cleanup;
}

function failure(error: unknown): Failure {
  return {
    kind: error instanceof SmokeFailure ? error.kind : 'script',
    message: error instanceof Error ? error.message : String(error),
  };
}

interface SmokeRun {
  start: () => Promise<void>;
  steps: { name: string; run: (file: string) => Promise<string | void> }[];
  cleanup: () => Promise<Cleanup>;
  save: (report: SmokeReport) => void;
  print: (line: string) => void;
  now?: () => number;
}

export async function runSmoke({ start, steps, cleanup, save, print, now = Date.now }: SmokeRun): Promise<SmokeReport> {
  const started = now();
  const report: SmokeReport = {
    ok: false,
    ms: 0,
    steps: steps.map(({ name }, i) => ({ name, status: 'skipped', ms: 0, file: `0${i + 1}.json` })),
  };
  const printStep = (step: Progress, i: number) => {
    const status = { passed: '通过', failed: '失败', skipped: '未执行' }[step.status];
    print(
      `${i + 1}. ${step.name}  ${status}  ${(step.ms / 1000).toFixed(1)}s` +
        (step.status === 'skipped' ? '' : `  ${step.file}`) +
        (step.references ? `  ${step.references}` : '') +
        (step.failure ? `  [${step.failure.kind}] ${step.failure.message}` : ''),
    );
  };
  try {
    await start();
    for (const [i, step] of steps.entries()) {
      const progress = report.steps[i]!;
      const began = now();
      try {
        const references = await step.run(progress.file);
        if (references) progress.references = references;
        progress.status = 'passed';
      } catch (error) {
        progress.status = 'failed';
        progress.failure = failure(error);
        report.failure = progress.failure;
      } finally {
        progress.ms = now() - began;
        printStep(progress, i);
        save(report);
      }
      if (report.failure) break;
    }
  } catch (error) {
    report.failure ??= failure(error);
  } finally {
    try {
      report.cleanup = await cleanup();
    } catch (error) {
      report.cleanup = { clean: false, error: failure(error).message };
    }
    report.ms = now() - started;
    report.ok = !report.failure && report.cleanup.clean && report.steps.every((step) => step.status === 'passed');
    report.steps.forEach((step, i) => {
      if (step.status === 'skipped') printStep(step, i);
    });
    save(report);
  }
  return report;
}
