// deploy_all.sh runs the release commit's copy in that commit's worktree, or this checkout's copy there when the
// commit predates this file: the checks run in the current directory.
import { groupsFor, HOSTED_SUITES, main } from './test-run.ts';

const steps = process.argv.slice(2).map((suite) => {
  if (!Object.hasOwn(HOSTED_SUITES, suite)) throw new Error(`未知托管测试：${suite}`);
  return HOSTED_SUITES[suite as keyof typeof HOSTED_SUITES];
});
if (!steps.length) throw new Error('需要指定要运行的托管测试');
const [hosted] = groupsFor('hosted')!;
process.exitCode = await main('hosted', { root: process.cwd(), groups: [{ ...hosted, steps }] });
