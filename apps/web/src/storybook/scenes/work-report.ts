import type {
  CoordinatorWorkReport,
  CoordinatorWorkReportCommits,
  CoordinatorWorkReportResponse,
  ReportLabel,
  ReportRewrite,
  ReportSubject,
} from '@vibench/http';
import { titleLength } from '@vibench/work-report/check.ts';
import type { WorkReportScene } from '../fake-server/work-reports.ts';
import optimizeData from '../data/work-report-optimize.json';
import releaseData from '../data/work-report-release.json';

// The work report's stories, from the two records the design was drawn from (kb/plans/2026-12-17-work-report/
// mockups/): their titles and names made up, their times, spans, counts and commits real.
//   release   one day, 31 Workers, 81 commits of which 55 changed code, 8 not known whose
//   optimize  three days, 150 Workers and 111 Tasks, 230 commits of which 179 changed code, 13 not known whose
// The generator is tmp/2026-12-18-work-report-page/make_scenes.py (outside the repository).

interface Data {
  report: CoordinatorWorkReport;
  commits: CoordinatorWorkReportCommits;
  publicTitles: Record<string, string | null>;
}
const release = releaseData as unknown as Data;
const optimize = optimizeData as unknown as Data;

export const REPORT_RELEASE = 'crd-release';
export const REPORT_OPTIMIZE = 'crd-optimize';
export const REPORT_EMPTY = 'crd-empty';

function response(report: CoordinatorWorkReport): CoordinatorWorkReportResponse {
  return { report: structuredClone(report), labels: [], rewrite: null, checkNames: [] };
}

export function workReportScene(
  which: 'release' | 'optimize',
  commits?: CoordinatorWorkReportCommits,
  commitsNext?: CoordinatorWorkReportCommits[],
): WorkReportScene {
  const data = which === 'release' ? release : optimize;
  return {
    response: response(data.report),
    commits: structuredClone(commits ?? data.commits),
    ...(commitsNext ? { commitsNext: structuredClone(commitsNext) } : {}),
  };
}

/** The commits as read when nothing was off. */
export const readyCommits = (which: 'release' | 'optimize') => (which === 'release' ? release : optimize).commits;

/** A Coordinator that has not opened a Worker yet. */
export function emptyReportScene(): WorkReportScene {
  const at = release.report.createdAt;
  return {
    response: response({
      title: '刚开的 Coordinator',
      createdAt: at,
      endedAt: null,
      asOf: at,
      workers: [],
      tasks: [],
      questions: [],
      artifacts: [],
      you: [],
    }),
    commits: { state: 'none' },
  };
}

/**
 * The public version of the one-day record, as the public data has it: titles replaced by their public ones
 * (or 「未公开的任务」), Workers by codes, roles by a public name. Only for drawing; the real conversion is
 * lib/work-report/public.ts.
 */
export function publicRelease(): { report: CoordinatorWorkReport; commits: CoordinatorWorkReportCommits } {
  const src = release.report;
  const code = new Map(src.workers.map((w, i) => [w.name, `w${i + 1}`]));
  const ROLE: Record<string, string> = {
    plan: '规划',
    design: '设计',
    develop: '开发',
    execute: '开发',
    review: '审查',
    verify: '验证',
  };
  const report: CoordinatorWorkReport = {
    ...structuredClone(src),
    title: 'Vibench 第一次小范围发布',
    workers: src.workers.map((w) => ({
      ...structuredClone(w),
      name: code.get(w.name)!,
      role: w.role ? (ROLE[w.role] ?? '开发') : null,
    })),
    tasks: src.tasks.map((t) => ({
      ...structuredClone(t),
      title: release.publicTitles[`task:${t.n}`] ?? '未公开的任务',
      assigned: t.assigned.map((a) => ({ ...a, worker: code.get(a.worker) ?? a.worker })),
    })),
    questions: src.questions.map((q) => ({ ...q, worker: q.worker && (code.get(q.worker) ?? null) })),
    artifacts: src.artifacts.map((a) => ({ ...a, title: '', worker: code.get(a.worker) ?? a.worker })),
    you: src.you.map((y) => ({ ...y, worker: y.worker && (code.get(y.worker) ?? null) })),
  };
  const commits =
    release.commits.state === 'ready'
      ? {
          state: 'ready' as const,
          elsewhere: 0,
          commits: release.commits.commits.map((c) => ({
            ...c,
            title: null,
            worker: c.worker && (code.get(c.worker) ?? null),
          })),
        }
      : release.commits;
  return { report, commits };
}

const ROLES: Record<string, string> = {
  plan: '规划',
  design: '设计',
  review: '审查',
  'ui-develop': '界面开发',
  develop: '开发',
  chore: '杂务',
  'core-develop': '核心开发',
};
const REWRITTEN_AT = '2026-12-17T09:00:40.000Z';

/** A public title as the rewrite would leave it: the design's, cut at the first comma or bracket when over 24. */
function shortTitle(text: string) {
  if (titleLength(text) <= 24) return text;
  const head = text.split(/[，（(：]/)[0]!.trim();
  return titleLength(head) <= 24 ? head : [...head].slice(0, 20).join('');
}
function label(
  subject: ReportSubject,
  source: string,
  text: string | null,
  extra: Partial<ReportLabel> = {},
): ReportLabel {
  return {
    subject,
    source,
    text,
    confirmedText: null,
    hidden: false,
    check: false,
    allowed: false,
    by: 'agent',
    updatedAt: REWRITTEN_AT,
    ...extra,
  };
}
/** Every title of the one-day record with the public one the rewrite gave it. */
function rewrittenLabels(report: CoordinatorWorkReport): ReportLabel[] {
  const labels = [label('coordinator', report.title, 'Vibench 第一次小范围发布')];
  for (const t of report.tasks) {
    const text = release.publicTitles[`task:${t.n}`];
    if (text) labels.push(label(`task:${t.n}`, t.title, shortTitle(text)));
  }
  for (const role of new Set(report.workers.map((w) => w.role)))
    if (role) labels.push(label(`role:${role}`, role, ROLES[role] ?? '开发'));
  return labels;
}

/**
 * 准备公开 on the one-day record, as the design has it (design-notes.md「5. 自己看的和公开的」):
 *   groups   the rewrite stopped halfway: T26 has a web address, T33 and T34 asked to be looked at, T29 hidden by
 *            the user, T31, T35 and T36 not rewritten
 *   done     every title through, nothing in the way of the export
 *   fresh    nothing rewritten yet: coming in starts it
 *   running  20 of 44 written so far
 *   failed   not one came back
 */
/**
 * 准备公开's states. `confirmed`: everything in 「可以放出」 confirmed for the command line. `changed`: confirmed
 * once, then one title rewritten and two Tasks new since — those three the command line does not put out.
 */
export function publishScene(
  kind: 'groups' | 'done' | 'fresh' | 'running' | 'failed' | 'confirmed' | 'changed',
): WorkReportScene {
  const scene = workReportScene('release');
  const { response } = scene;
  const all = rewrittenLabels(response.report);
  response.checkNames = ['Mac mini'];
  const started = (state: ReportRewrite['state'], error: string | null = null): ReportRewrite => ({
    state,
    asked: state === 'partial' ? 2 : 0,
    error,
    startedAt: '2026-12-17T09:00:00.000Z',
  });
  const ready = kind === 'done' || kind === 'confirmed' || kind === 'changed';
  if (kind === 'groups' || ready) {
    response.labels = all.map((l) => {
      if (ready) return l.subject === 'task:26' ? { ...l, text: '首次发布整站' } : l;
      if (l.subject === 'task:26') return { ...l, text: '首次发布 vibench.dev 整站' };
      if (l.subject === 'task:33' || l.subject === 'task:34') return { ...l, check: true };
      return l;
    });
    // Those the rewrite left out, hidden by the user.
    if (ready)
      for (const t of response.report.tasks)
        if (!response.labels.some((l) => l.subject === `task:${t.n}`))
          response.labels.push(label(`task:${t.n}`, t.title, null, { hidden: true, by: 'user' }));
    if (kind === 'groups') {
      response.labels.push(label('task:29', release.report.tasks.find((t) => t.n === 29)!.title, null, { hidden: true, by: 'user' }));
      response.rewrite = started('partial');
    }
    if (kind === 'confirmed' || kind === 'changed')
      for (const l of response.labels) if (!l.hidden) l.confirmedText = l.text;
    if (kind === 'changed') {
      const shown = response.labels.filter((l) => !l.hidden && l.subject.startsWith('task:'));
      const [edited, ...fresh] = shown.slice(-3);
      // Confirmed under an earlier wording.
      edited!.confirmedText = edited!.text!.slice(0, -2);
      for (const l of fresh) l.confirmedText = null;
    }
  } else if (kind === 'running') {
    response.labels = all.slice(0, 20);
    response.rewrite = started('running');
  } else if (kind === 'failed') {
    response.rewrite = started('failed', 'Claude 的额度用完了，15:20 恢复');
  }
  return scene;
}
