// What a command says to GitHub Actions when it runs as a step of a workflow, and to a person when it does not.
import { appendFileSync } from 'node:fs';

/** The JSON line, and in GitHub Actions one output of the step for each text, number and yes or no in it. */
export function report(result: object): void {
  console.log(JSON.stringify(result));
  const file = process.env.GITHUB_OUTPUT;
  if (!file) return;
  const lines = Object.entries(result)
    .filter(([, value]) => ['string', 'number', 'boolean'].includes(typeof value) && !/[\r\n]/.test(String(value)))
    .map(([name, value]) => `${name}=${value}\n`);
  appendFileSync(file, lines.join(''));
}

/** Markdown for the page of the run, or for standard error without one. */
export function summarize(markdown: string): void {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file) appendFileSync(file, markdown);
  else console.error(markdown);
}

/** Runs a script of the workflow: its result is reported, an error is one line and exit status 1. */
export async function runScript(script: () => object | Promise<object>): Promise<void> {
  try {
    report(await script());
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
