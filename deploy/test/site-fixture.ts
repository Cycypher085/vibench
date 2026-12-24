// The website's publishing (landing-design/publish/ci/) without Cloudflare: a repository with what the scripts read of
// ours, the stand-in for Cloudflare's API and, behind it, a website that serves what the live version has. Wrangler is
// a small program that asks the API for the same two changes; landing-design/publish/test/rehearse-deploy.ts does it
// with the real one.
import { execFile, execFileSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join, resolve } from 'node:path';
import { fakeCloudflare } from '../../landing-design/publish/test/fake-cloudflare.ts';
import { scratch, write } from './release-fixture.ts';

type T = { after(fn: () => void): void };
const root = resolve(import.meta.dirname, '../..');
const publish = 'landing-design/publish';
const read = (file: string) => readFileSync(join(root, publish, file), 'utf8');
const routes: string[] = JSON.parse(read('wrangler.jsonc')).assets.run_worker_first;

/** Takes the arguments of publish.ts and writes down what Wrangler does. */
const WRANGLER = `#!${process.execPath}
const { appendFileSync, readFileSync } = require('node:fs');
const args = process.argv.slice(2);
const after = (name) => args[args.indexOf(name) + 1];
const { CLOUDFLARE_API_BASE_URL: base, CLOUDFLARE_ACCOUNT_ID: account, WRANGLER_OUTPUT_FILE_PATH: output } = process.env;
const post = async (path, body) =>
  (await (await fetch(base + '/accounts/' + account + '/workers/scripts/vibench-site/' + path, { method: 'POST', body })).json()).result;
(async () => {
  if (args[1] === 'upload') {
    const config = JSON.parse(readFileSync(after('--config'), 'utf8'));
    const form = new FormData();
    form.set('metadata', JSON.stringify({
      annotations: { 'workers/message': after('--message') },
      bindings: Object.entries(config.vars).map(([name, text]) => ({ name, text, type: 'plain_text' })),
      keep_bindings: ['secret_text'],
      assets: { config: { run_worker_first: config.assets.run_worker_first } },
    }));
    const { id } = await post('versions', form);
    appendFileSync(output, JSON.stringify({ type: 'version-upload', version_id: id }) + '\\n');
  } else {
    await post('deployments', JSON.stringify({ versions: [{ version_id: args[2].split('@')[0], percentage: 100 }] }));
    appendFileSync(output, JSON.stringify({ type: 'version-deploy' }) + '\\n');
  }
})();
`;
let wrangler: string | undefined;
/** Written once: macOS checks each new program it runs. */
function fakeWrangler(): string {
  if (wrangler) return wrangler;
  wrangler = join(scratch({ after: (fn) => void process.on('exit', fn) }, 'site-wrangler-'), 'wrangler');
  writeFileSync(wrangler, WRANGLER);
  chmodSync(wrangler, 0o755);
  return wrangler;
}

const home = (version: string) =>
  `<meta property="og:image" content="https://vibench.dev/og.png">
<meta property="og:site_name" content="Vibench">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="https://vibench.dev/og.png">
<a href="https://github.com/reorx/vibench/releases">${version}</a>`;

/** The head of a PNG, which is all anyone looks at. */
export function picture(width: number, height: number): Buffer {
  const bytes = Buffer.alloc(32);
  bytes.write('\x89PNG\r\n\x1a\n', 'latin1');
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

export function writePages(dist: string, version = '1.1.0') {
  mkdirSync(join(dist, 'docs'), { recursive: true });
  writeFileSync(join(dist, 'index.html'), home(version));
  writeFileSync(join(dist, '404.html'), 'nothing here');
  writeFileSync(join(dist, 'survey.html'), 'survey');
  writeFileSync(join(dist, 'docs/index.html'), 'documents');
  writeFileSync(join(dist, 'docs/install.html'), 'install ' + version);
  writeFileSync(join(dist, 'og.png'), picture(1200, 630));
  writeFileSync(join(dist, '_headers'), '/*\n  X: y\n');
  writeFileSync(join(dist, '_redirects'), '/install.sh https://app.vibench.dev/install.sh 302\n');
}

export interface Served {
  /** The folder of the pages. */
  dist: string;
  /** The addresses the Worker has before the pages. */
  routes: string[];
  /** What /survey/capacity says. */
  capacity: string;
}

/** The way Cloudflare serves the folder of `now()`: the Worker's addresses, the redirects, the pages without `.html`. */
export async function website(t: T, now: () => Served) {
  const server = createServer((request, response) => {
    const { dist, routes: own, capacity } = now();
    const { pathname: path } = new URL(request.url!, 'http://localhost');
    const answer = (status: number, body: string | Buffer = '', headers = {}) =>
      response.writeHead(status, headers).end(body);
    if (own.includes(path)) return request.method === 'POST' ? answer(200, capacity) : answer(405);
    const redirect = readFileSync(join(dist, '_redirects'), 'utf8')
      .split('\n')
      .map((line) => line.split(' '))
      .find(([from]) => from === path);
    if (redirect) return answer(Number(redirect[2]), '', { location: redirect[1] });
    const file = path.endsWith('/')
      ? path + 'index.html'
      : [path, path + '.html'].find((p) => existsSync(join(dist, p)));
    if (file && existsSync(join(dist, file))) return answer(200, readFileSync(join(dist, file)));
    answer(404, readFileSync(join(dist, '404.html')));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** The website is served from the first commit of a repository of its own, published by the workflow. */
export async function siteWorld(t: T) {
  const dir = scratch(t, 'site-deploy-');
  const repo = join(dir, 'repo');
  mkdirSync(repo);
  const git = (...args: string[]) =>
    execFileSync('git', args, {
      cwd: repo,
      env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' },
      encoding: 'utf8',
    }).trim();
  const commit = (path: string, content: string) => {
    write(repo, path, content);
    git('add', '-A');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', path);
    return git('rev-parse', 'HEAD');
  };
  git('init', '-qb', 'master', '--template=');
  write(repo, publish + '/wrangler.jsonc', read('wrangler.jsonc'));
  write(repo, 'landing-design/survey/form.json', '{"version":7}');
  cpSync(join(root, publish, 'worker/migrations'), join(repo, publish, 'worker/migrations'), { recursive: true });
  const first = commit(publish + '/worker/index.ts', 'first');

  const cloudflare = await fakeCloudflare({ message: `worker=${first} pages=${first}`, routes });
  t.after(() => cloudflare.close());
  /** What a build left: the pages, the bundle and the configuration. */
  const built = (name: string, version?: string) => {
    const out = join(dir, name);
    writePages(join(out, 'dist'), version);
    write(out, 'worker/index.js', '// ' + name);
    write(out, 'wrangler.jsonc', read('wrangler.jsonc'));
    return out;
  };
  /** What a version serves other than `live`, which is what a build of the same pages has. */
  const serves = new Map<string, () => Partial<Served>>();
  const live: Served = { dist: join(built('live'), 'dist'), routes, capacity: '{"state":"open"}' };
  const origin = await website(t, () => ({ ...live, ...serves.get(cloudflare.now())?.() }));

  const env: Record<string, string> = {
    ...cloudflare.env,
    PATH: process.env.PATH!,
    HOME: dir,
    SITE_ORIGIN: origin,
    WRANGLER: fakeWrangler(),
    READBACK_SECONDS: '0',
    GITHUB_STEP_SUMMARY: join(dir, 'summary.md'),
  };
  /** Runs a script of ci/ in the repository. */
  const run = (script: string, args: string[] = [], extra: Record<string, string> = {}) =>
    new Promise<{ status: number; stderr: string; result: Record<string, any> }>((done) =>
      execFile(
        process.execPath,
        [join(root, publish, 'ci', script), ...args],
        { cwd: repo, env: { ...env, ...extra } },
        (error, stdout, stderr) =>
          done({ status: error ? Number(error.code) : 0, stderr, result: stdout[0] === '{' ? JSON.parse(stdout) : {} }),
      ),
    );
  return {
    dir,
    git,
    commit,
    first,
    cloudflare,
    built,
    serves,
    live,
    run,
    /** plan.ts as a push starts it, or with `inputs` a person. */
    plan: (inputs?: { ACTION: string; COMMIT?: string; TARGET?: string; VERSION?: string }) =>
      run('plan.ts', [], {
        GITHUB_EVENT_NAME: inputs ? 'workflow_dispatch' : 'push',
        GITHUB_SHA: git('rev-parse', 'HEAD'),
        ...inputs,
      }),
    summary: () => readFileSync(join(dir, 'summary.md'), 'utf8'),
  };
}
