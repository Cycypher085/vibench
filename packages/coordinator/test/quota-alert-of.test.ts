import { describe, expect, it } from '@vibench/test-kit';
import { type AlertsInForce, quotaAlertOf, quotaLeft, sevenDay } from '../src/clocks/quota-alert.ts';
import type { AgentQuotaWindow } from '../src/host.ts';
import type { QuotaAlertRule } from '../src/preference/schema.ts';
import { fc } from './support/property.ts';

// Which quota alerts are due and which are over (kb/plans/2026-12-23-quota-alert.md, acceptance criteria 2 to 6): the
// rule alone. Through the whole package: quota-alert.test.ts.

const HOUR = 3_600_000;
const T0 = Date.parse('2026-12-01T10:00:00.000Z');
const at = (hours: number) => new Date(T0 + hours * HOUR).toISOString();
const RESET = at(48);

const quota = (window: string, usedPercent: number | null, more: Partial<AgentQuotaWindow> = {}): AgentQuotaWindow => ({
  agent: 'claude',
  window,
  usedPercent,
  resetsAt: RESET,
  exhausted: usedPercent !== null && usedPercent >= 100,
  ...more,
});
const rule = (below: number, agent: QuotaAlertRule['agent'] = 'claude'): QuotaAlertRule => ({
  agent,
  below,
  instructions: `${agent} ${below}`,
});
const inForce = (...keys: string[]): AlertsInForce =>
  Object.fromEntries(keys.map((key, i) => [key, { at: at(-1), seq: i + 1, resetsAt: RESET }]));

describe('which quotas are looked at', () => {
  it.each([
    ['claude', 'seven_day', true],
    ['claude', 'seven_day_opus', true],
    ['claude', 'seven_day_overage_included', true],
    ['claude', 'five_hour', false],
    ['claude', 'seven_days', false],
    ['codex', 'codex:10080', true],
    ['codex', 'gpt-6-spark:10080', true],
    ['codex', 'codex:300', false],
    ['codex', 'codex:100800', false],
    ['codex', '10080', false],
    ['agy', 'gemini-weekly', true],
    ['agy', 'gemini-5h', false],
    ['agy', 'seven_day', false],
  ] as const)('%s %s: %s', (agent, window, looked) => expect(sevenDay(agent, window)).toBe(looked));
});

describe('what is left, as the quota panel says it (quotaView in apps/web/src/lib/devices.ts)', () => {
  it.each([
    ['nothing used', quota('seven_day', 0), 100],
    ['rounded up', quota('seven_day', 95.5), 4],
    ['rounded down', quota('seven_day', 95.4), 5],
    ['never 0 while some is left', quota('seven_day', 99.9), 1],
    ['used up', quota('seven_day', 100), 0],
    ['refused, whatever was used', quota('seven_day', 40, { exhausted: true }), 0],
    ['refused, use unknown', quota('seven_day', null, { exhausted: true }), 0],
    ['not known', quota('seven_day', null), null],
    ['past its reset', quota('seven_day', 96, { resetsAt: at(0) }), null],
    ['used up, past its reset', quota('seven_day', 100, { resetsAt: at(-1) }), null],
    ['no reset known', quota('seven_day', 96, { resetsAt: null }), 4],
  ])('%s', (_, window, left) => expect(quotaLeft(window, T0)).toBe(left));
});

describe('which alerts are due', () => {
  const raised = (rules: QuotaAlertRule[], quotas: AgentQuotaWindow[], alerted: AlertsInForce = {}) =>
    quotaAlertOf(rules, quotas, alerted, at(0)).raise.map(({ below, window, left }) => [below, window, left]);

  it('one when what is left is below the line, not at it', () => {
    expect(raised([rule(5)], [quota('seven_day', 94)])).toEqual([]);
    expect(raised([rule(5)], [quota('seven_day', 95)])).toEqual([]);
    expect(quotaAlertOf([rule(5)], [quota('seven_day', 96)], {}, at(0))).toEqual({
      raise: [{ agent: 'claude', window: 'seven_day', left: 4, below: 5, resetsAt: RESET, instructions: 'claude 5' }],
      recover: [],
      forget: [],
    });
  });

  it('once for a quota until it recovers, for each line and each quota of its own', () => {
    const rules = [rule(20), rule(5)];
    expect(raised(rules, [quota('seven_day', 82)])).toEqual([[20, 'seven_day', 18]]);
    expect(raised(rules, [quota('seven_day', 96)], inForce('claude/20/seven_day'))).toEqual([[5, 'seven_day', 4]]);
    const both = inForce('claude/20/seven_day', 'claude/5/seven_day');
    expect(raised(rules, [quota('seven_day', 98)], both)).toEqual([]);
    expect(raised([rule(5)], [quota('seven_day', 98), quota('seven_day_opus', 97)], both)).toEqual([
      [5, 'seven_day_opus', 3],
    ]);
  });

  it('none for the 5 hours, for another agent, for what is not known or past its reset', () => {
    expect(
      raised(
        [rule(5)],
        [
          quota('five_hour', 99),
          quota('codex:10080', 99, { agent: 'codex' }),
          quota('seven_day', null),
          quota('seven_day_opus', 99, { resetsAt: at(0) }),
        ],
      ),
    ).toEqual([]);
  });
});

describe('which alerts are over', () => {
  const over = (rules: QuotaAlertRule[], quotas: AgentQuotaWindow[], alerted: AlertsInForce, hours = 0) => {
    const { recover, forget } = quotaAlertOf(rules, quotas, alerted, at(hours));
    return { recover, forget };
  };
  const alerted = inForce('claude/5/seven_day');
  const recovered = [{ agent: 'claude', window: 'seven_day', below: 5, alertSeq: 1 }];

  it('at its reset, reported or not', () => {
    expect(over([rule(5)], [quota('seven_day', 97)], alerted, 47.9)).toEqual({ recover: [], forget: [] });
    expect(over([rule(5)], [quota('seven_day', 97)], alerted, 48)).toEqual({ recover: recovered, forget: [] });
    expect(over([rule(5)], [], alerted, 48)).toEqual({ recover: recovered, forget: [] });
  });

  it('when what is left is back at the line, not while it is not known', () => {
    expect(over([rule(5)], [quota('seven_day', 95)], alerted)).toEqual({ recover: recovered, forget: [] });
    expect(over([rule(5)], [quota('seven_day', null)], alerted)).toEqual({ recover: [], forget: [] });
    expect(over([rule(5)], [], alerted)).toEqual({ recover: [], forget: [] });
  });

  it('is forgotten without a word when its rule is gone', () => {
    const gone = { recover: [], forget: ['claude/5/seven_day'] };
    expect(over([rule(6), rule(5, 'codex')], [quota('seven_day', 0)], alerted, 48)).toEqual(gone);
    expect(over([], [], alerted)).toEqual(gone);
  });

  it('is not raised again in the same look: below the line right after its reset, the next one does', () => {
    const next = [quota('seven_day', 99, { resetsAt: at(300) })];
    expect(quotaAlertOf([rule(5)], next, alerted, at(48))).toEqual({ raise: [], recover: recovered, forget: [] });
    expect(quotaAlertOf([rule(5)], next, {}, at(48)).raise).toHaveLength(1);
  });

  it('reads back a quota’s name whatever is in it', () => {
    const window = 'a/7/b:10080';
    const { recover } = quotaAlertOf([rule(5, 'codex')], [], inForce(`codex/5/${window}`), RESET);
    expect(recover).toEqual([{ agent: 'codex', window, below: 5, alertSeq: 1 }]);
  });
});

describe('any rules, any reports, any passing of time (property, fixed seed)', () => {
  const WINDOWS = {
    claude: ['five_hour', 'seven_day', 'seven_day_opus'],
    codex: ['codex:300', 'codex:10080'],
    agy: ['gemini-5h', 'gemini-weekly'],
  } as const;
  const agents = fc.constantFrom('claude', 'codex', 'agy' as const);
  // Few lines and few percentages near them, so that they are crossed often.
  const rules = fc.uniqueArray(
    fc.record({ agent: agents, below: fc.constantFrom(1, 5, 20, 99), instructions: fc.constant('ok') }),
    { selector: ({ agent, below }) => `${agent} ${below}`, maxLength: 6 },
  );
  const report = agents.chain((agent) =>
    fc.record({
      agent: fc.constant(agent),
      window: fc.constantFrom(...WINDOWS[agent]),
      usedPercent: fc.option(fc.constantFrom(0, 1, 60, 79.6, 80, 82, 95, 95.6, 99.9, 100)),
      exhausted: fc.boolean(),
      resetsIn: fc.option(fc.integer({ min: -2, max: 30 })),
    }),
  );
  /** Hours that pass, then what the device reports, replacing what it had of that quota. */
  const steps = fc.array(
    fc.record({ hours: fc.integer({ min: 0, max: 12 }), reports: fc.array(report, { maxLength: 3 }) }),
    {
      maxLength: 25,
    },
  );

  it('a line alerts at most once between two recoveries, each recovery follows its alert, and each is right', () => {
    fc.assert(
      fc.property(rules, steps, (rules, steps) => {
        let hours = 0;
        let seq = 0;
        let alerted: AlertsInForce = {};
        const quotas = new Map<string, AgentQuotaWindow>();
        const told = new Map<string, number>();
        for (const step of steps) {
          hours += step.hours;
          for (const { resetsIn, ...each } of step.reports)
            quotas.set(each.window, { ...each, resetsAt: resetsIn === null ? null : at(hours + resetsIn) });
          const now = at(hours);
          const { raise, recover, forget } = quotaAlertOf(rules, [...quotas.values()], alerted, now);
          expect(forget).toEqual([]);

          const next = { ...alerted };
          for (const { agent, window, below, alertSeq } of recover) {
            const key = `${agent}/${below}/${window}`;
            expect(told.get(key)).toBe(alertSeq);
            told.delete(key);
            const left = quotaLeft(quotas.get(window)!, Date.parse(now));
            const { resetsAt } = alerted[key]!;
            expect((left !== null && left >= below) || (resetsAt !== null && resetsAt <= now)).toBe(true);
            delete next[key];
          }
          for (const { agent, window, below, left, resetsAt } of raise) {
            const key = `${agent}/${below}/${window}`;
            expect(told.has(key)).toBe(false);
            expect(key in alerted).toBe(false);
            expect(window).toMatch(/^seven_day|:10080$|weekly$/);
            const quota = quotas.get(window)!;
            expect(resetsAt === null || resetsAt > now).toBe(true);
            expect(left).toBe(quotaLeft(quota, Date.parse(now)) as number);
            expect(left).toBeLessThan(below);
            told.set(key, ++seq);
            next[key] = { at: now, seq, resetsAt };
          }
          alerted = next;

          // Whatever is below a line now has been told.
          for (const { agent, below } of rules)
            for (const quota of quotas.values()) {
              const left = quotaLeft(quota, Date.parse(now));
              const key = `${agent}/${below}/${quota.window}`;
              if (quota.agent !== agent || !sevenDay(agent, quota.window) || left === null || left >= below) continue;
              expect(told.has(key) || recover.some((r) => `${r.agent}/${r.below}/${r.window}` === key)).toBe(true);
            }
        }
      }),
    );
  });
});
