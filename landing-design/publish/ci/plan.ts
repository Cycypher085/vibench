// The first job of .github/workflows/site-deploy.yml: decides in seconds what the run publishes and refuses what must
// not go out, before anything is built. Needs a checkout with the whole history and no dependency. Reads the event and
// ACTION, COMMIT, VERSION, TARGET (the inputs of a run started by hand) and SITE_BINDINGS. Its result:
//   mode     worker    the Worker's code of a commit, with the pages that are served now
//            all       the Worker's code and the pages of one commit
//            check     nothing: what is served now is compared with the commits it is from
//            rollback  a version Cloudflare still has
//            none      this is served already
//   worker   the commit of the Worker's code
//   pages    the commit of the pages
//   live     the version that is served now, to go back to
//   target   the version `rollback` serves
import { execFileSync } from 'node:child_process';
import { runScript, summarize } from '../../../deploy/release/outputs.ts';
import { served, version } from './cloudflare.ts';
import {
  appliedMigrations,
  bindingProblems,
  cronProblems,
  declared,
  originOf,
  type Config,
  type Origin,
} from './state.ts';

const FORM = 'landing-design/survey/form.json';
const CONFIG = 'landing-design/publish/wrangler.jsonc';
const MIGRATIONS = 'landing-design/publish/worker/migrations';
/** All the Worker is built from, but for its one package. */
const CODE = ['landing-design/publish/worker', CONFIG, FORM];

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const short = (commit: string) => commit.slice(0, 9);

function gitSays(...args: string[]): boolean {
  try {
    git(...args);
    return true;
  } catch {
    return false;
  }
}

/** The commit a person named, which can be a branch or the start of a hash. */
function commitOf(name: string): string {
  if (!gitSays('rev-parse', '--verify', '--quiet', name + '^{commit}'))
    throw Error(`私有仓库里没有提交 ${name}，先推送`);
  return git('rev-parse', name + '^{commit}');
}

const same = (a: string, b: string, ...paths: string[]) => gitSays('diff', '--quiet', a, b, '--', ...paths);
const configAt = (commit: string): Config => JSON.parse(git('show', `${commit}:${CONFIG}`));

/** The database never goes on by itself: a person applies a migration first and starts the run again. */
async function migrationProblems(commit: string): Promise<string[]> {
  const applied = await appliedMigrations(configAt(commit));
  const waiting = git('ls-tree', '--name-only', `${commit}:${MIGRATIONS}`)
    .split('\n')
    .filter((name) => name.endsWith('.sql') && !applied.includes(name));
  return waiting.map((name) => `D1 迁移 ${name} 线上还没应用。先由人按 README「有新的 D1 迁移」做完，再重新触发`);
}

/** Someone may have published newer code than this commit has, from another branch or by a push meanwhile. */
const goesBack = (live: Origin, commit: string) =>
  !same(live.worker, commit, ...CODE) && !gitSays('merge-base', '--is-ancestor', live.worker, commit)
    ? [
        `线上的 Worker 代码来自 ${short(live.worker)}，提交 ${short(commit)} 里没有它，发出去会把 Worker 换回旧的。` +
          '先把线上的代码并进来，要退回旧版用 rollback',
      ]
    : [];

/** The Worker checks an answer against the form the page showed. */
const formProblems = (origin: Origin) =>
  same(origin.pages, origin.worker, FORM)
    ? []
    : [
        `问卷 ${FORM} 和线上页面的不同（${short(origin.pages)} 与 ${short(origin.worker)}），不能只发 Worker。` +
          '手动触发 all，指定要发的提交',
      ];

function stop(problems: string[]) {
  if (problems.length) throw Error('不发布\n' + problems.map((problem) => '- ' + problem).join('\n'));
}

async function rollback(now: string[], target: string | undefined) {
  const wanted = target || now.find((id) => id !== now[0]);
  if (!wanted) throw Error('没有上一个版本，用 target 写明版本 ID');
  if (wanted === now[0]) throw Error('线上已经是 ' + wanted);
  stop(bindingProblems(await version(wanted), declared()));
  return { mode: 'rollback', live: now[0], target: wanted };
}

/** What a run started by hand asked for, or a push. */
function request() {
  const { GITHUB_EVENT_NAME: event, GITHUB_SHA: head, ACTION, COMMIT: commit, VERSION, TARGET: target } = process.env;
  const action = event === 'push' ? 'worker' : (ACTION ?? '');
  if (!['worker', 'all', 'check', 'rollback'].includes(action)) throw Error('不认识的操作 ' + action);
  if (action === 'all' && !commit) throw Error('all 要用 commit 写明发哪个提交');
  if (VERSION && action !== 'all') throw Error('version 只和 all 一起用');
  return { action, commit: commit || head!, target };
}

async function plan() {
  const { action, commit: name, target } = request();
  const now = await served();
  if (action === 'rollback') return rollback(now, target);
  const live = await version(now[0]);
  const problems = bindingProblems(live, declared());
  const from = originOf(live);
  // Whoever publishes all of a commit does not need to know what was there before.
  if (!from && action !== 'all')
    stop([...problems, `线上的版本 ${live.id} 没有写来自哪个提交，见 README「手工发布」。手动触发 all 之后就有了`]);
  if (action === 'check') {
    stop(problems);
    return { mode: 'check', ...from!, live: live.id };
  }

  const commit = commitOf(name);
  const origin = { worker: commit, pages: action === 'all' ? commit : from!.pages };
  const done = !!from && same(from.worker, commit, ...CODE) && from.pages === origin.pages;
  problems.push(...(await cronProblems(configAt(commit))), ...(await migrationProblems(commit)));
  if (from) problems.push(...goesBack(from, commit));
  problems.push(...formProblems(origin));
  stop(problems);
  return { mode: done ? 'none' : action, ...origin, live: live.id };
}

const said: Record<string, string> = {
  worker: '只发 Worker 代码，页面不变',
  all: '发这个提交的页面和 Worker 代码',
  check: '只核对，不发布',
  rollback: '退回旧版本',
  none: '线上已经是这些内容，不用发布',
};

/** The decision, or why there is none, is on the run's page: nobody has to look for it in the log. */
async function told() {
  try {
    const { mode, ...rest } = await plan();
    const lines = Object.entries(rest).map(([name, value]) => `- ${name} \`${value}\``);
    summarize([`## ${said[mode]}`, lines.join('\n')].join('\n\n') + '\n');
    return { mode, ...rest };
  } catch (error) {
    summarize('## 没有发布\n\n' + (error as Error).message.replace(/^不发布\n/, '') + '\n');
    throw error;
  }
}

if (import.meta.main) await runScript(told);
