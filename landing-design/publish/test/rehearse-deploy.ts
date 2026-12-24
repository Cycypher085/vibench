// node landing-design/publish/test/rehearse-deploy.ts DIR, with what ci/build.sh left in DIR
//
// The job `publish` of .github/workflows/site-deploy.yml on this machine: the same scripts in the same order and the
// real Wrangler, with fake-cloudflare.ts in place of Cloudflare's API and `wrangler dev --local` as the website. Nothing
// leaves the machine. Takes less than a minute.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { text } from 'node:stream/consumers';
import { setTimeout as sleep } from 'node:timers/promises';
import { messageFor, varsOf, type Config } from '../ci/state.ts';
import { DECLARED, fakeCloudflare } from './fake-cloudflare.ts';

const here = import.meta.dirname;
const started = Date.now();
const say = (line: string) => console.log(`--- ${Math.round((Date.now() - started) / 1000)}s ${line}`);
const built = resolve(process.argv[2] ?? '');
const wrangler = process.env.WRANGLER ?? join(here, '../node_modules/.bin/wrangler');
const dir = mkdtempSync(join(tmpdir(), 'site-rehearsal-'));
cpSync(built, dir, { recursive: true });

const freePort = () =>
  new Promise<number>((done) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      server.close(() => done(port));
    });
  });

const port = await freePort();
const origin = `http://127.0.0.1:${port}`;
const config: Config = JSON.parse(readFileSync(join(dir, 'wrangler.jsonc'), 'utf8'));
const commit = 'a'.repeat(40);
const cloudflare = await fakeCloudflare({
  message: messageFor({ worker: 'b'.repeat(40), pages: commit }),
  routes: config.assets.run_worker_first,
});
const plain = { ...process.env, CI: '1', WRANGLER_HIDE_BANNER: 'true', WRANGLER_SEND_METRICS: 'false' };
const env = { ...plain, ...cloudflare.env, SITE_ORIGIN: origin, WRANGLER: wrangler };

/** One script of the workflow, as a step runs it. Not execFileSync: the stand-in for Cloudflare answers from here. */
async function step(script: string, args: string[], extra: Record<string, string> = {}) {
  say(`${script} ${args.join(' ')}`);
  const child = spawn(process.execPath, [join(here, '../ci', script), ...args], {
    env: { ...env, ...extra },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const [output] = await Promise.all([text(child.stdout), once(child, 'close')]);
  assert.equal(child.exitCode, 0, script + ' failed');
  console.log(output.trim());
  return JSON.parse(output) as Record<string, string>;
}

/** The website: the Worker and the pages that are published, with a database of its own. */
async function website() {
  const file = join(dir, 'wrangler.local.json');
  const own = {
    ...config,
    main: 'worker/index.js',
    no_bundle: true,
    vars: varsOf(DECLARED),
    assets: { ...config.assets, directory: './dist' },
    d1_databases: config.d1_databases.map((entry) => ({ ...entry, migrations_dir: join(here, '../worker/migrations') })),
  };
  writeFileSync(file, JSON.stringify(own));
  const local = ['--local', '--config', file, '--persist-to', join(dir, 'state')];
  say('wrangler dev');
  const quiet = { env: plain, stdio: 'ignore' as const };
  execFileSync(wrangler, ['d1', 'migrations', 'apply', 'DB', ...local], quiet);
  const open = `UPDATE survey_trial_current SET state='stopped',stopped_at=1; UPDATE survey_trial_current SET state='public'`;
  execFileSync(wrangler, ['d1', 'execute', 'DB', ...local, '--command', open], quiet);
  const child = spawn(wrangler, ['dev', ...local, '--port', String(port)], { env: plain, stdio: 'ignore' });
  for (let tries = 0; tries < 60; tries++) {
    if (await fetch(origin).catch(() => undefined)) return child;
    await sleep(500);
  }
  child.kill();
  throw Error('wrangler dev did not start');
}

const site = await website();
try {
  await step('readback.ts', ['pages', dir]);
  const { version, previous } = await step('publish.ts', ['upload', dir], {
    WORKER: commit,
    PAGES: commit,
    LIVE: cloudflare.live,
  });
  assert.equal(previous, cloudflare.live);
  assert.equal(cloudflare.now(), previous, 'an upload gets no traffic');
  await step('publish.ts', ['serve', version]);
  assert.equal(cloudflare.now(), version);
  assert.equal(
    cloudflare.versions.at(-1)!.annotations['workers/message'],
    messageFor({ worker: commit, pages: commit }),
  );
  await step('readback.ts', ['all', dir, version]);
  await step('publish.ts', ['serve', previous]);
  assert.equal(cloudflare.now(), previous);
  await step('readback.ts', ['version', previous]);
  say('everything passed');
} finally {
  site.kill();
  cloudflare.close();
  rmSync(dir, { recursive: true, force: true });
}
