import { describe, expect, it } from '@vibench/test-kit';
import { READ_COMMANDS } from '../src/blocks/cli-usage.ts';
import { DESIGN_FILES, PLANNING_PLAN_FILE, PLAN_RULE, reportUsage } from '../src/blocks/report-usage.ts';

// The Reporter's notes after the report command (kb/plans/2026-11-12-agent-prompts-package/reporter-plan-rule.md): a
// purpose note, then the one plan rule every session that may submit a plan gets. The texts are the
// exported constants; only short anchors of the rule are written out here. Which session gets which
// hint is the server's (reporterValues), tested there.
describe('回报用法里交 plan 的说明', () => {
  const CLI = '/bin/vibench';
  const COMMAND_END = '[--title <title>] [--session-title <title>]';
  const between = (notes: string | null) => `${COMMAND_END}\n\n${notes === null ? '' : `${notes}\n\n`}Only if you need a read command not named above`;

  it('PLAN_RULE 一条写全六项：写好或改好、等审阅、没改代码、不交成产物、讨论提问没写完不交、development 为 none', () => {
    for (const anchor of ['wrote or revised a Markdown plan', 'ready for the user to review', 'without changing project code', 'never with --artifact', 'no --plan', 'development is then none'])
      expect(PLAN_RULE).toContain(anchor);
    for (const note of [DESIGN_FILES, PLANNING_PLAN_FILE]) expect(note).not.toContain('--plan');
  });

  it('能交 plan：用途补充在前、同一条规则在后，接在命令后、查用法的提示前', () => {
    for (const [purpose, notes] of [
      [null, PLAN_RULE],
      ['planning', `${PLANNING_PLAN_FILE} ${PLAN_RULE}`],
      ['design', `${DESIGN_FILES} ${PLAN_RULE}`],
    ] as const) {
      const usage = reportUsage(CLI, 'start', { purpose, plan: true });
      expect(usage).toContain(' [--plan <path>] ');
      expect(usage).toContain(between(notes));
    }
  });

  it('只在能交 plan 时列出实际可用的例外目录，接在 PLAN_RULE 后', () => {
    for (const planRoots of [[], ['/home/issues/i'], ['/home/issues/i', '/Users/me/.claude/plans']]) {
      const usage = reportUsage(CLI, 'manual', { purpose: null, plan: true, planRoots });
      expect(usage).toContain(between(PLAN_RULE + (planRoots.length ? ` The plan file may also be in ${planRoots.join(' or ')}; nowhere else outside the working directory.` : '')));
      expect(reportUsage(CLI, 'execute', { purpose: null, plan: false, planRoots })).not.toContain('The plan file may also');
    }
  });

  it('不能交 plan：没有规则和 --plan；设计会话只剩设计稿那句', () => {
    expect(reportUsage(CLI, 'start', { purpose: 'design', plan: false })).toContain(between(DESIGN_FILES));
    for (const purpose of [null, 'planning'] as const)
      expect(reportUsage(CLI, 'start', { purpose, plan: false })).toContain(between(null));
    for (const source of ['start', 'execute', 'manual', 'review', 'verification', 'merge']) {
      const usage = reportUsage(CLI, source);
      expect(usage).toContain(between(null));
      expect(usage).not.toContain('[--plan <path>]');
    }
  });
});

describe('回报用法里的命令行', () => {
  it('结尾只在需要其他读命令时指向用法和完整帮助', () => {
    const usage = reportUsage('/bin/vibench', 'start', { purpose: null, plan: false });
    expect(usage.endsWith('Only if you need a read command not named above, run `/bin/vibench skill` for usage or `/bin/vibench --help` for every command and option.')).toBe(true);
    for (const { usage: command } of READ_COMMANDS) expect(usage).not.toContain(`/bin/vibench ${command} —`);
    expect(usage).not.toContain('comment --issue');
  });
});
