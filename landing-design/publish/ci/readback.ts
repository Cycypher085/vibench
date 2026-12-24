// node landing-design/publish/ci/readback.ts pages DIR      the website serves the pages in DIR/dist now
// node landing-design/publish/ci/readback.ts all DIR ID     version ID has all the traffic, with the pages of DIR/dist and
//                                                          everything around them as it was
// node landing-design/publish/ci/readback.ts version ID     the same without the pages, for a version that was not built
// For .github/workflows/site-deploy.yml. Changes nothing. A new version takes some seconds to reach every place, so what
// is not right is asked again for up to two minutes. Writes what it found on the run's page.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { runScript, summarize } from '../../../deploy/release/outputs.ts';
import { served, version as readVersion } from './cloudflare.ts';
import { capacity, checkShare, ORIGIN, pageProblems, workerProblems } from './site.ts';
import {
  bindingProblems,
  cronProblems,
  declared,
  facts,
  factsProblems,
  factsTable,
  type Config,
  type Facts,
} from './state.ts';

const { READBACK_SECONDS = 120, READBACK_PAUSE = 15 } = process.env;
const patience = Number(READBACK_SECONDS) * 1000;
/** Four a minute: /survey/capacity answers five. */
const pause = Number(READBACK_PAUSE) * 1000;

/** Asks until there is nothing wrong or it is late, and returns what is wrong then. */
async function settled(check: () => Promise<string[]>): Promise<string[]> {
  const end = Date.now() + patience;
  for (;;) {
    const problems = await check();
    if (!problems.length || Date.now() + pause > end) return problems;
    console.error(`还有 ${problems.length} 项不对，${pause / 1000} 秒后再看。第一项：${problems[0]}`);
    await sleep(pause);
  }
}

const read = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8'));
/** wrangler.jsonc of the checkout this script is in: a version from before does not have another database. */
const own = resolve(import.meta.dirname, '../wrangler.jsonc');

async function servedProblems(id: string): Promise<string[]> {
  const [now] = await served();
  return now === id ? [] : [`线上的版本是 ${now}，不是 ${id}`];
}

async function around(id: string, config: Config) {
  const now = await readVersion(id);
  const routes = now.assets?.config?.run_worker_first ?? [];
  let state = '没有读到';
  const problems = await settled(async () => {
    const found = [...(await servedProblems(id)), ...(await workerProblems(routes)), ...(await checkShare())];
    try {
      state = await capacity();
    } catch (error) {
      found.push('容量接口：' + (error as Error).message);
    }
    return found;
  });
  problems.push(...bindingProblems(now, declared()), ...(await cronProblems(config)));
  return { problems, state, routes: routes.length };
}

function page(id: string, problems: string[], lines: string[], table = ''): string {
  const title = problems.length ? '官网回读没有通过' : '官网回读通过';
  const list = [`线上版本 \`${id}\``, ...lines].map((line) => '- ' + line).join('\n');
  const wrong = problems.map((problem) => '- ' + problem).join('\n');
  return [`## ${title}`, list, wrong && '### 不对的\n\n' + wrong, table].filter(Boolean).join('\n\n') + '\n';
}

function finish(id: string, problems: string[], lines: string[], table?: string) {
  summarize(page(id, problems, lines, table));
  if (problems.length) throw Error('回读没有通过\n' + problems.map((problem) => '- ' + problem).join('\n'));
  return { version: id };
}

const commands: Record<string, (first: string, second: string) => Promise<object>> = {
  async pages(dir) {
    const problems = await settled(() => pageProblems(join(dir, 'dist')));
    if (problems.length)
      throw Error(
        `${ORIGIN} 现在的页面不是记下的那个提交拼出来的，没有发布\n` +
          problems.map((problem) => '- ' + problem).join('\n'),
      );
    return { pages: 'same' };
  },

  async all(dir, id) {
    const config = read<Config>(join(dir, 'wrangler.jsonc'));
    const pages = await settled(() => pageProblems(join(dir, 'dist')));
    const { problems, state, routes } = await around(id, config);
    const after = await facts(config);
    // There is none when nothing was published.
    const file = join(dir, 'before.json');
    const before = existsSync(file) ? read<Facts>(file) : after;
    return finish(
      id,
      [...pages, ...problems, ...factsProblems(before, after)],
      [
        pages.length ? '页面和拼出的不一致' : '首页、文档、调查页、分享图和跳转都和拼出的逐字节一致',
        `业务优先路由 ${routes} 条，定时任务 ${config.triggers.crons.join('、')}，容量接口 ${state}`,
      ],
      factsTable(before, after),
    );
  },

  async version(id) {
    const { problems, state, routes } = await around(id, read<Config>(own));
    return finish(id, problems, [`业务优先路由 ${routes} 条，容量接口 ${state}`, '页面没有逐字节核对']);
  },
};

if (import.meta.main)
  await runScript(() => {
    const [name, first, second] = process.argv.slice(2);
    if (!Object.hasOwn(commands, name) || !first || (name === 'all') !== !!second)
      throw Error('用法：readback.ts pages DIR | all DIR VERSION_ID | version VERSION_ID');
    return commands[name](first, second);
  });
