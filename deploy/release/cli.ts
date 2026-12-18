// pnpm release build | verify (kb/docs/deployment.md「安装版」「构建发布包」).
//   build [--ref COMMIT] [--version X.Y.Z] [--channel local|nightly] [--out DIR] [--test-break server-start]
//         signs the two binaries with VIBENCH_CODESIGN_IDENTITY when it is set
//   verify <tar> [--release <release.json>]
// Progress goes to standard error, one JSON line of result to standard output.
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const USAGE =
  'usage: pnpm release build [--ref COMMIT] [--version X.Y.Z] [--channel local|nightly] [--out DIR] [--test-break server-start]\n' +
  '       pnpm release verify <tar> [--release <release.json>]\n' +
  '       pnpm release stable X.Y.Z [--ref BRANCH] [--dry-run] [--yes]\n' +
  '       pnpm release withdraw X.Y.Z --yes';

/** A path the user typed, from where they typed it (pnpm runs root scripts in the root). */
const fromUser = (path: string) => resolve(process.env.INIT_CWD ?? process.cwd(), path);

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2).filter((arg) => arg !== '--'),
    allowPositionals: true,
    options: {
      ref: { type: 'string' },
      version: { type: 'string' },
      channel: { type: 'string' },
      out: { type: 'string' },
      'test-break': { type: 'string' },
      release: { type: 'string' },
      'dry-run': { type: 'boolean' },
      yes: { type: 'boolean' },
    },
  });
  const [command, ...rest] = positionals;
  if (command === 'stable' || command === 'withdraw') {
    const allowed = command === 'stable' ? ['ref', 'dry-run', 'yes'] : ['yes'];
    if (
      rest.length !== 1 ||
      Object.keys(values).some((key) => !allowed.includes(key)) ||
      (command === 'withdraw' && !values.yes) ||
      values.ref === ''
    )
      throw Error(USAGE);
    const { stable } = await import('./stable.ts');
    await stable(command, rest[0]!, values.ref, !!values['dry-run'], !!values.yes);
    return;
  }
  if (values.yes !== undefined || values['dry-run'] !== undefined) throw Error(USAGE);
  const codesign = process.env.VIBENCH_CODESIGN || undefined;
  if (command === 'build' && rest.length === 0 && values.release === undefined) {
    const { buildRelease } = await import('./build.ts');
    const { realSteps } = await import('./steps.ts');
    const started = Date.now();
    const result = await buildRelease(
      {
        repo,
        ref: values.ref ?? 'HEAD',
        version: values.version,
        channel: values.channel as 'local' | 'nightly' | undefined,
        out: values.out ? fromUser(values.out) : join(repo, 'tmp/releases/vibench'),
        testBreak: values['test-break'] as 'server-start' | undefined,
        signIdentity: process.env.VIBENCH_CODESIGN_IDENTITY || undefined,
        codesign,
        log: (line) => console.error(`[release ${Math.round((Date.now() - started) / 1000)}s] ${line}`),
      },
      realSteps(),
    );
    console.log(JSON.stringify(result));
    return;
  }
  if (command === 'verify' && rest.length === 1 && Object.keys(values).every((key) => key === 'release')) {
    const { verifyRelease } = await import('./verify.ts');
    const release = values.release ? fromUser(values.release) : undefined;
    console.log(JSON.stringify(verifyRelease(fromUser(rest[0]!), { release, codesign })));
    return;
  }
  console.error(USAGE);
  process.exitCode = 2;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
