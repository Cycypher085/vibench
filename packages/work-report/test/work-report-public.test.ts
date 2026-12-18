import { expect, it } from '@vibench/test-kit';
import type { CoordinatorWorkReportResponse, ReportLabel } from '@vibench/http';
import { toPublicReport, serializePublicReport } from '../src/public.ts';

const at = '2026-12-17T10:00:00Z';
const later = '2026-12-17T10:01:30Z';
function sample(secret: string) {
  const extra = { future: secret };
  const worker = secret + 'name';
  const role = secret + 'role';
  const label: ReportLabel = {
    subject: 'task:1',
    source: secret,
    text: '公开任务',
    hidden: false,
    allowed: false,
    check: false,
    by: 'agent',
    confirmedText: null,
    updatedAt: at,
  };
  const data: CoordinatorWorkReportResponse = {
    report: {
      ...extra,
      title: secret,
      createdAt: at,
      endedAt: null,
      asOf: later,
      workers: [
        {
          ...extra,
          name: worker,
          role,
          agent: 'codex',
          open: [{ ...extra, from: at, to: null }],
          spans: [{ ...extra, from: at, to: later, tasks: [1] }],
        },
      ],
      tasks: [
        {
          ...extra,
          n: 1,
          title: secret,
          createdAt: at,
          moves: [{ ...extra, at, status: 'doing' }],
          assigned: [{ ...extra, at, worker }],
        },
      ],
      questions: [{ ...extra, n: 2, group: 1, worker, askedAt: at, closedAt: later, status: 'answered' }],
      artifacts: [{ ...extra, n: 3, title: secret, version: 2, worker, at }],
      you: [{ ...extra, kind: 'answer', at: later, worker }],
    },
    checkNames: [secret],
    rewrite: null,
    labels: [
      label,
      { ...label, subject: 'coordinator', text: '公开报告' },
      { ...label, subject: `role:${role}`, source: role, text: '开发' },
    ],
  };
  const commit = { ...extra, at, worker: null, tasks: [1], code: true, title: secret, sha: secret };
  return { data, commits: { state: 'ready' as const, commits: [commit], elsewhere: 98765 } };
}

it('命令行只放出确认过的当前标题，全部确认后与网页一致', () => {
  let seed = 20261218;
  for (let i = 0; i < 100; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const secret = 'private_' + seed;
    const { data, commits } = sample(secret);
    for (let n = 2; n <= 1 + ((seed >>> 16) % 7); n++) {
      const title = secret + '_task_' + n;
      data.report.tasks.push({ ...data.report.tasks[0]!, n, title });
      data.labels.push({ ...data.labels[0]!, subject: `task:${n}`, source: title });
    }
    const options = { confirmedOnly: true };
    const expected: string[] = [];
    for (const [n, label] of data.labels.entries()) {
      label.text = 'marker' + n + '_' + seed;
      if (seed & (1 << n)) {
        label.confirmedText = label.text;
        expected.push(label.text);
      }
    }
    const json = serializePublicReport(toPublicReport(data, commits, 'UTC', options));
    expect(json).not.toContain(secret);
    expect(json.match(/marker\d+_\d+/g)?.sort() ?? []).toEqual(expected);
    for (const label of data.labels) label.confirmedText = label.text;
    expect(toPublicReport(data, commits, 'UTC', options)).toEqual(toPublicReport(data, commits, 'UTC'));
  }
});

it('改标题、改原文、新增、隐藏、待检查都不能沿用确认', () => {
  for (const change of [null, { text: '更改' }, { source: '旧' }, { hidden: true }, { check: true }]) {
    const { data, commits } = sample('内部');
    const label = data.labels[0]!;
    data.labels = change ? [{ ...label, confirmedText: label.text, ...change }] : [];
    const out = toPublicReport(data, commits, 'UTC', { confirmedOnly: true });
    expect(out.report.tasks[0]!.title).toBe('未公开的任务');
  }
});

it('任意私有文字和新增字段均不进入公开数据', () => {
  let seed = 20261218;
  for (let i = 0; i < 100; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const secret = 'private_' + seed.toString(36);
    const { data, commits } = sample(secret);
    const out = toPublicReport(data, commits, 'UTC');
    expect(serializePublicReport(out)).not.toContain(secret);
    const unavailable = toPublicReport(data, { state: 'unavailable', reason: secret });
    expect(serializePublicReport(unavailable)).not.toContain(secret);
    expect(unavailable.commits).toEqual({ state: 'none' });
    expect(out.report).toMatchObject({
      title: '公开报告',
      workers: [{ name: 'w1', role: '开发', agent: 'codex' }],
      tasks: [{ title: '公开任务', assigned: [{ at: out.report.createdAt, worker: 'w1' }] }],
      you: [{ worker: 'w1' }],
    });
    expect(out.report.questions).toEqual([
      { n: 2, group: 1, status: 'answered', worker: 'w1', askedAt: out.report.createdAt, closedAt: out.report.asOf },
    ]);
    expect(out.report.artifacts).toEqual([{ n: 3, title: '', worker: 'w1', at: out.report.createdAt, version: 2 }]);
    expect(out.commits).toEqual({
      state: 'ready',
      elsewhere: 0,
      commits: [{ at: out.report.createdAt, code: true, worker: null, title: null, tasks: [1] }],
    });
  }
});

it('缺少、隐藏、原文变动或未放行只保留占位和过程', () => {
  for (const change of [null, { hidden: true }, { source: '旧' }, { text: '/Users/me' }, { check: true }]) {
    const { data } = sample('内部');
    data.labels = change ? [{ ...data.labels[0]!, ...change }] : [];
    const report = toPublicReport(data, { state: 'unavailable', reason: '内部' });
    expect(report.report.tasks[0]).toMatchObject({ title: '未公开的任务', createdAt: report.report.createdAt });
    expect(serializePublicReport(report)).not.toContain('内部');
  }
});

it('内联 JSON 不结束脚本，解析后原样还原', () => {
  const { data, commits } = sample('内部');
  const text = '</script>\u2028\u2029';
  data.labels = [{ ...data.labels[0]!, text, allowed: true }];
  const json = serializePublicReport(toPublicReport(data, commits));
  expect(json).not.toMatch(/[<\u2028\u2029]/);
  expect(JSON.parse(json).report.tasks[0].title).toBe(text);
});

it('跨夏令时切换仍按开始时的偏移平移，保留原时长', () => {
  const { data } = sample('内部');
  data.report.createdAt = '2026-03-08T06:30:00Z';
  data.report.asOf = '2026-03-08T07:30:00Z';
  const { report } = toPublicReport(data, { state: 'none' }, 'America/New_York');
  expect(report.createdAt).toBe('2026-03-08T01:30:00.000Z');
  expect(report.asOf).toBe('2026-03-08T02:30:00.000Z');
});
