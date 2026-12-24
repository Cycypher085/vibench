// node landing-design/publish/ci/publish.ts upload DIR   uploads what build.sh left in DIR as a new version, which gets
//                                                       no traffic, and checks it. Results: version, previous
// node landing-design/publish/ci/publish.ts serve ID     gives a version all the traffic; also the way back
// For .github/workflows/site-deploy.yml. `upload` reads what plan.ts decided from WORKER, PAGES and LIVE, and
// SITE_BINDINGS. Wrangler does both changes: neither touches the domain, the cron triggers, a secret or the database.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runScript } from '../../../deploy/release/outputs.ts';
import { served, version, WORKER } from './cloudflare.ts';
import { bindingProblems, declared, facts, messageFor, varsOf, type Config } from './state.ts';

const installed = resolve(import.meta.dirname, '../node_modules/.bin/wrangler');

/** Runs Wrangler and returns what it wrote down of the given type, one line of JSON. */
function wrangler(type: string, ...args: string[]): Record<string, unknown> {
  const scratch = mkdtempSync(join(tmpdir(), 'site-wrangler-'));
  const output = join(scratch, 'output.ndjson');
  try {
    execFileSync(process.env.WRANGLER ?? installed, args, {
      stdio: ['ignore', 2, 2],
      env: { ...process.env, CI: '1', WRANGLER_OUTPUT_FILE_PATH: output, WRANGLER_SEND_METRICS: 'false' },
    });
    const lines = existsSync(output) ? readFileSync(output, 'utf8').split('\n').filter(Boolean) : [];
    const found = lines.map((line) => JSON.parse(line)).find((line) => line.type === type);
    if (!found) throw Error(`Wrangler 没有写下 ${type}，不知道结果`);
    return found;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** The same routes, whatever their order. */
const routes = (list: string[] = []) => [...list].sort().join('\n');

async function upload(dir: string) {
  const { WORKER: worker, PAGES: pages, LIVE: previous } = process.env;
  if (!worker || !pages || !previous) throw Error('缺少 WORKER、PAGES 或 LIVE');
  const wanted = declared();
  const config: Config = JSON.parse(readFileSync(join(dir, 'wrangler.jsonc'), 'utf8'));
  const [now] = await served();
  if (now !== previous) throw Error(`线上的版本在构建期间从 ${previous} 换成了 ${now}，没有上传。重跑整个 workflow`);

  // For readback.ts, which compares.
  writeFileSync(join(dir, 'before.json'), JSON.stringify(await facts(config)));
  const file = join(dir, 'wrangler.publish.json');
  writeFileSync(
    file,
    JSON.stringify({
      ...config,
      main: 'worker/index.js',
      vars: varsOf(wanted),
      assets: { ...config.assets, directory: './dist' },
    }),
  );
  const message = messageFor({ worker, pages });
  const made = wrangler('version-upload', 'versions', 'upload', '--config', file, '--no-bundle', '--message', message);
  const id = String(made.version_id);

  const uploaded = await version(id);
  const problems = bindingProblems(uploaded, wanted);
  if (routes(uploaded.assets?.config?.run_worker_first) !== routes(config.assets.run_worker_first))
    problems.push('业务优先路由和 wrangler.jsonc 不同');
  if (uploaded.annotations?.['workers/message'] !== message) problems.push('版本说明里没有记下来源提交');
  if (problems.length)
    throw Error(`上传的版本 ${id} 不对，没有切流量\n` + problems.map((problem) => '- ' + problem).join('\n'));
  return { version: id, previous };
}

async function serve(id: string) {
  const [before] = await served();
  if (before === id) return { version: id, changed: false };
  wrangler('version-deploy', 'versions', 'deploy', id + '@100%', '--name', WORKER, '--yes');
  const [now] = await served();
  if (now !== id) throw Error(`切完流量后线上是 ${now}，不是 ${id}`);
  return { version: id, changed: true };
}

const commands: Record<string, (argument: string) => Promise<object>> = { upload, serve };

if (import.meta.main)
  await runScript(() => {
    const [name, argument] = process.argv.slice(2);
    if (!Object.hasOwn(commands, name) || !argument) throw Error('用法：publish.ts upload DIR | serve VERSION_ID');
    return commands[name](argument);
  });
