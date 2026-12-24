// pnpm release watch X.Y.Z | RUN (kb/docs/deployment.md「自动发布」): waits for a run of the release workflow until it
// needs a person. GitHub cancels a job after a quarter of an hour when it finds no machine for it, mostly an Apple
// Silicon one, and ends the run as failed. That alone is started again here. A job that failed, or was cancelled for
// any other reason, ends the watch, and so does the approval, which is the maintainer's.
import { spawnSync } from 'node:child_process';
import { recorded } from './ci/report.ts';
import { findTag, isStable, repository } from './published.ts';
import { look, lookLong, run as sh, settled } from './shell.ts';

const WORKFLOW = '.github/workflows/release.yml';
/** It passes also when the programs it tries do not, and says so in a warning that begins with this. */
const INTEL_JOB = 'device programs (Intel Mac)';
const INTEL_NOTE = 'Intel Mac';
/** For one start of the command. On 2026-12-22 one job got its machine only at the ninth try. */
export const most = 10;

export interface Job {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  html_url: string;
  started_at: string;
  /** What GitHub says about it, of a job that did not end well, and the warnings of the one for Intel Macs. */
  notes: string[];
}

export interface Run {
  id: number;
  attempt: number;
  status: string;
  conclusion: string | null;
  url: string;
  jobs: Job[];
}

export type State =
  | { now: 'running' | 'approval' | 'finished' }
  /** Nothing else is wrong with the run. */
  | { now: 'no machine'; jobs: Job[] }
  /** The jobs to blame. None when it is the run itself. */
  | { now: 'failed'; jobs: Job[] };

const endedBadly = ({ conclusion }: Job) => !!conclusion && !['success', 'skipped', 'neutral'].includes(conclusion);

/** GitHub's own words: a job that somebody cancelled while it waited for a machine is the same in everything else. */
const noMachine = ({ conclusion, notes }: Job) =>
  conclusion === 'cancelled' && notes.some((note) => note.includes('was not acquired by Runner'));

export function stateOf({ status, conclusion, jobs }: Run): State {
  const bad = jobs.filter((job) => endedBadly(job) && !recorded(job));
  const failed = bad.filter((job) => job.conclusion !== 'cancelled');
  if (failed.length) return { now: 'failed', jobs: failed };
  if (status !== 'completed') return { now: jobs.some((job) => job.status === 'waiting') ? 'approval' : 'running' };
  if (conclusion === 'success') return { now: 'finished' };
  const others = bad.filter((job) => !noMachine(job));
  if (conclusion === 'cancelled' || others.length || !bad.length) return { now: 'failed', jobs: others };
  return { now: 'no machine', jobs: bad };
}

export interface WatchSteps {
  /** The run that the tag of a version started. */
  find(version: string): number;
  read(id: number): Run;
  /** The jobs of an attempt before the last one, without their notes. */
  earlier(id: number, attempt: number): Job[];
  /** Returns when the next attempt is there. */
  rerun(run: Run): void;
  pause(): void;
}

const runPath = (id: number) => `repos/${repository}/actions/runs/${id}`;
const jobsAt = (path: string): Job[] => JSON.parse(lookLong('gh', 'api', path + '/jobs?per_page=100')).jobs;

function notesOf({ id }: Job, level = 'failure'): string[] {
  const notes: { annotation_level: string; message: string }[] = JSON.parse(
    lookLong('gh', 'api', `repos/${repository}/check-runs/${id}/annotations`),
  );
  return notes.filter((note) => note.annotation_level === level).map((note) => note.message);
}

function readRun(id: number) {
  const run = JSON.parse(lookLong('gh', 'api', runPath(id)));
  if (!run.path.startsWith(WORKFLOW)) throw Error(`${id} 是 ${run.path} 的运行，这条命令只等 ${WORKFLOW} 的`);
  return run;
}

const realSteps: WatchSteps = {
  find(version) {
    const tag = 'v' + version;
    const commit = findTag(tag);
    if (!commit) throw Error(`${repository} 没有标签 ${tag}，先运行 pnpm release tag ${version}`);
    const path = `repos/${repository}/actions/workflows/release.yml/runs?event=push&head_sha=${commit}&per_page=100`;
    // Newest first. The run comes some seconds after the tag.
    return settled(() => {
      const { workflow_runs: runs } = JSON.parse(look('gh', 'api', path));
      const run = runs.find((each: { head_branch: string }) => each.head_branch === tag);
      if (!run) throw Error(`找不到 ${tag} 的发布运行，看 https://github.com/${repository}/actions`);
      return run.id;
    });
  },
  read(id) {
    const { run_attempt: attempt, status, conclusion, html_url: url } = readRun(id);
    // What GitHub shows can be some seconds behind, and the reasons of this end decide what happens next.
    if (conclusion && conclusion !== 'success') sh('sleep', '10');
    const notes = (job: Job) => {
      if (endedBadly(job)) return recorded(job) ? [] : notesOf(job);
      return job.name === INTEL_JOB && job.conclusion ? notesOf(job, 'warning') : [];
    };
    const jobs = jobsAt(runPath(id)).map((job) => ({ ...job, notes: notes(job) }));
    return { id, attempt, status, conclusion, url, jobs };
  },
  earlier: (id, attempt) => jobsAt(`${runPath(id)}/attempts/${attempt}`),
  rerun({ id, attempt }) {
    // Whether it was made is seen on the run: the answer may be lost on the way.
    spawnSync('gh', ['run', 'rerun', String(id), '--repo', repository, '--failed'], { stdio: ['ignore', 2, 2] });
    settled(() => {
      if (readRun(id).run_attempt === attempt) throw Error('GitHub 没有开始重跑，看 gh 上面打印的原因');
    });
  },
  pause: () => void sh('sleep', '30'),
};

/** What the approver has to know about the programs for an Intel Mac. */
function tellIntel({ jobs }: Run): void {
  for (const { notes, html_url } of jobs.filter((job) => job.name === INTEL_JOB && job.conclusion === 'success'))
    for (const note of notes.filter((each) => each.startsWith(INTEL_NOTE))) console.error(`${note} ${html_url}`);
}

const names = (jobs: Job[]) => jobs.map((job) => job.name).join('、');

/** The jobs nothing waits for that failed, in every attempt: the run's page shows only the last result of each. */
function tellRecorded({ id, attempt, jobs }: Run, steps: WatchSteps): void {
  const attempts = Array.from({ length: attempt - 1 }, (_, index) => steps.earlier(id, index + 1));
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const [index, all] of [...attempts, jobs].entries())
    for (const job of all.filter((each) => recorded(each) && endedBadly(each))) {
      // An attempt also has the jobs of the one before that it did not run again.
      const key = job.name + job.started_at;
      if (!seen.has(key)) lines.push(`- 第 ${index + 1} 次运行 ${job.name} ${job.html_url}`);
      seen.add(key);
    }
  if (lines.length)
    console.error('只记录、不拦发布的检查没有全过，批准前看日志里有没有 SQLiteError：\n' + lines.join('\n'));
  const open = jobs.filter((job) => recorded(job) && !job.conclusion);
  if (open.length) console.error('还没跑完，不拦发布：' + names(open));
}

function reasonFor({ url, conclusion }: Run, jobs: Job[]): string {
  const lines = jobs.map((job) => {
    const why = job.conclusion === 'cancelled' ? '被取消，' + (job.notes[0] ?? 'GitHub 没有写原因') : job.conclusion;
    return `- ${job.name}：${why} ${job.html_url}`;
  });
  return [`这次运行没有通过（${conclusion ?? '还在跑别的任务'}），没有自动重跑：${url}`, ...lines].join('\n');
}

export function watch(target: string, steps = realSteps) {
  if (!isStable(target) && !/^\d+$/.test(target)) throw Error('需要 X.Y.Z 版本号，或者运行 ID');
  const id = isStable(target) ? steps.find(target) : Number(target);
  console.error(`等 https://github.com/${repository}/actions/runs/${id}`);
  for (let reruns = 0; ; ) {
    const run = steps.read(id);
    const state = stateOf(run);
    if (state.now === 'running') {
      steps.pause();
      continue;
    }
    if (state.now === 'no machine' && reruns < most) {
      console.error(`第 ${run.attempt} 次运行没分到机器，重跑：${names(state.jobs)}`);
      steps.rerun(run);
      reruns++;
      continue;
    }
    tellRecorded(run, steps);
    tellIntel(run);
    if (state.now === 'failed') throw Error(reasonFor(run, state.jobs));
    if (state.now === 'no machine')
      throw Error(`重跑了 ${most} 次，还是没分到机器：${names(state.jobs)}。过一阵再运行同一条命令，它会接着重跑`);
    if (state.now === 'approval')
      console.error(`停下了，等用户批准：把 ${run.url} 发给用户，看完页面下方的摘要再点 Review deployments`);
    else console.error(`全部通过，摘要里有下一步：${run.url}`);
    return { run: id, state: state.now, reruns, url: run.url };
  }
}
