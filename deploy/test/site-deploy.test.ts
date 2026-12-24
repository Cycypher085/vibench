// The scripts of .github/workflows/site-deploy.yml (landing-design/publish/ci/, landing-design/publish/README.md
// 「自动发布」), each run as the workflow runs it, in the world of site-fixture.ts.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { bindingProblems, declared, messageFor, originOf, varsOf } from '../../landing-design/publish/ci/state.ts';
import { DECLARED } from '../../landing-design/publish/test/fake-cloudflare.ts';
import { siteWorld, type Served } from './site-fixture.ts';

type World = Awaited<ReturnType<typeof siteWorld>>;
type Inputs = Parameters<World['plan']>[0];
const WORKER = 'landing-design/publish/worker/index.ts';
const FORM = 'landing-design/survey/form.json';
const CONFIG = 'landing-design/publish/wrangler.jsonc';
const PAGE = 'landing-design/site/index.html';
const MIGRATION = 'landing-design/publish/worker/migrations/9999_more.sql';

/** What Cloudflare was asked to change. */
const changes = (f: World) =>
  f.cloudflare.calls.filter((call) => !call.startsWith('GET ') && !call.endsWith('/query'));

async function planned(f: World, inputs?: Inputs) {
  const { status, stderr, result } = await f.plan(inputs);
  assert.equal(status, 0, stderr);
  return result;
}

describe('plan.ts', { concurrency: 4 }, () => {
  test('a push publishes the Worker’s code and leaves the pages', async (t) => {
    const f = await siteWorld(t);
    f.commit(PAGE, 'not to be seen yet');
    const pushed = f.commit(WORKER, 'second');
    const live = f.cloudflare.live;
    assert.deepEqual(await planned(f), { mode: 'worker', worker: pushed, pages: f.first, live });
    assert.deepEqual(await planned(f, { ACTION: 'worker' }), { mode: 'worker', worker: pushed, pages: f.first, live });
    assert.deepEqual(await planned(f, { ACTION: 'all', COMMIT: 'master', VERSION: '1.1.0' }), {
      mode: 'all',
      worker: pushed,
      pages: pushed,
      live,
    });
    assert.deepEqual(changes(f), []);
  });

  test('what is served already is not published again', async (t) => {
    const f = await siteWorld(t);
    assert.equal((await planned(f)).mode, 'none');
    assert.match(f.summary(), /线上已经是这些内容，不用发布/);
    assert.equal((await planned(f, { ACTION: 'all', COMMIT: f.first })).mode, 'none');
    f.commit(PAGE, 'only a page');
    assert.equal((await planned(f)).mode, 'none', 'the same code');
    assert.equal((await planned(f, { ACTION: 'all', COMMIT: 'HEAD' })).mode, 'all', 'the pages are of another commit');
  });

  test('check and rollback name the version they are about', async (t) => {
    const f = await siteWorld(t);
    const { live } = f.cloudflare;
    assert.deepEqual(await planned(f, { ACTION: 'check' }), { mode: 'check', worker: f.first, pages: f.first, live });
    assert.match((await f.plan({ ACTION: 'rollback' })).stderr, /没有上一个版本/);
    assert.match((await f.plan({ ACTION: 'rollback', TARGET: live })).stderr, /线上已经是/);

    const other = { ...f.cloudflare.versions[0], id: '00000000-0000-4000-8000-000000000001' };
    f.cloudflare.versions.push(other);
    f.cloudflare.deployments.unshift([{ version_id: other.id, percentage: 100 }]);
    const back = { mode: 'rollback', live: other.id, target: live };
    assert.deepEqual(await planned(f, { ACTION: 'rollback' }), back);
    assert.deepEqual(await planned(f, { ACTION: 'rollback', TARGET: live }), back);
    // A version from before a variable was changed would bring its old value back.
    f.cloudflare.versions[0] = { ...f.cloudflare.versions[0], bindings: other.bindings.slice(1) };
    assert.match((await f.plan({ ACTION: 'rollback' })).stderr, /不发布\n- 变量 ACCESS_KEY_VERSION/);
  });

  const publishes: Inputs[] = [undefined, { ACTION: 'all', COMMIT: 'HEAD' }];
  const refusals: [string, (f: World) => void, RegExp, Inputs[]][] = [
    [
      'a variable that is not as declared',
      (f) => (f.cloudflare.versions[0].bindings.find(({ name }) => name === 'MAIL_DAILY_LIMIT')!.text = '100'),
      /变量 MAIL_DAILY_LIMIT：声明 "8"，实际 "100"/,
      [...publishes, { ACTION: 'check' }],
    ],
    [
      'a migration that is not applied',
      (f) => f.commit(MIGRATION, 'SELECT 1;'),
      /D1 迁移 9999_more\.sql 线上还没应用/,
      publishes,
    ],
    ['another form than the pages have', (f) => f.commit(FORM, '{"version":8}'), /问卷.*手动触发 all/, [undefined]],
    [
      'code that does not have what is served',
      (f) => {
        f.git('switch', '-qc', 'other');
        const other = f.commit(WORKER, 'published from another branch');
        f.git('switch', '-q', 'master');
        f.commit(WORKER, 'second');
        f.cloudflare.versions[0].annotations['workers/message'] = `worker=${other} pages=${f.first}`;
      },
      /没有它，发出去会把 Worker 换回旧的/,
      publishes,
    ],
    [
      'pages of a commit nobody wrote down',
      (f) => {
        f.commit(WORKER, 'second');
        f.cloudflare.versions[0].annotations = { 'workers/message': 'by hand' };
      },
      /没有写来自哪个提交/,
      [undefined, { ACTION: 'check' }],
    ],
    ['another schedule', (f) => (f.cloudflare.crons = []), /定时任务：线上是 （没有）/, publishes],
    [
      'two versions that share the traffic',
      (f) =>
        f.cloudflare.deployments.unshift([
          { version_id: f.cloudflare.live, percentage: 90 },
          { version_id: 'x', percentage: 10 },
        ]),
      /没有全部给一个版本/,
      publishes,
    ],
    ['a token that may not read the database', (f) => (f.cloudflare.refuse = '/d1/'), /拒绝了 d1.*10000/, publishes],
  ];
  for (const [name, change, reason, runs] of refusals)
    test('refuses ' + name, async (t) => {
      const f = await siteWorld(t);
      change(f);
      for (const inputs of runs) {
        const { status, stderr, result } = await f.plan(inputs);
        assert.equal(status, 1, JSON.stringify(inputs));
        assert.match(stderr, reason);
        assert.deepEqual(result, {});
      }
      assert.deepEqual(changes(f), []);
    });

  test('all of a commit goes out with its form, and over pages nobody wrote down', async (t) => {
    const f = await siteWorld(t);
    const pushed = f.commit(FORM, '{"version":8}');
    f.cloudflare.versions[0].annotations = {};
    assert.equal((await planned(f, { ACTION: 'all', COMMIT: pushed })).mode, 'all');
  });

  test('every reason is named at once', async (t) => {
    const f = await siteWorld(t);
    f.commit(FORM, '{"version":8}');
    f.commit(MIGRATION, 'SELECT 1;');
    f.cloudflare.crons = [];
    f.cloudflare.versions[0].bindings.pop();
    const { stderr } = await f.plan();
    const reasons = [/密钥 RESEND_API_KEY：声明了，实际没有/, /定时任务/, /9999_more/, /问卷/];
    for (const reason of reasons) assert.match(stderr, reason);
    for (const reason of [/^## 没有发布$/m, ...reasons]) assert.match(f.summary(), reason);
  });

  test('what a person typed has to make sense', async (t) => {
    const f = await siteWorld(t);
    assert.match((await f.plan({ ACTION: 'all' })).stderr, /commit/);
    assert.match((await f.plan({ ACTION: 'all', COMMIT: 'nowhere' })).stderr, /没有提交 nowhere，先推送/);
    assert.match((await f.plan({ ACTION: 'worker', VERSION: '1.1.0' })).stderr, /version 只和 all/);
    assert.match((await f.plan({ ACTION: 'more' })).stderr, /不认识的操作 more/);
    assert.deepEqual(
      f.cloudflare.calls.filter((call) => call.startsWith('POST') && !call.endsWith('/query')),
      [],
    );
  });
});

describe('publish.ts and readback.ts', { concurrency: 4 }, () => {
  /** Uploads `dir` as the workflow does, as the code of `worker` with the pages of the first commit. */
  const upload = (f: World, dir: string, worker = f.first) =>
    f.run('publish.ts', ['upload', dir], { WORKER: worker, PAGES: f.first, LIVE: f.cloudflare.live });
  const serve = (f: World, id: string) => f.run('publish.ts', ['serve', id]);

  test('a version has the declared variables, the secrets and its commits, and is served', async (t) => {
    const f = await siteWorld(t);
    const dir = f.built('new', '1.2.0');
    const worker = f.commit(WORKER, 'second');
    assert.equal((await f.run('readback.ts', ['pages', f.built('same')])).status, 0);
    const { result, stderr } = await upload(f, dir, worker);
    assert.deepEqual(result, { version: result.version, previous: f.cloudflare.live }, stderr);
    const made = f.cloudflare.versions.at(-1)!;
    assert.deepEqual(originOf(made), { worker, pages: f.first });
    assert.deepEqual(bindingProblems(made, DECLARED), []);
    f.serves.set(result.version, () => ({ dist: join(dir, 'dist') }));

    assert.equal((await serve(f, result.version)).result.changed, true);
    assert.equal((await serve(f, result.version)).result.changed, false);
    assert.equal(f.cloudflare.deployments.length, 2, 'served once');
    const back = await f.run('readback.ts', ['all', dir, result.version]);
    assert.equal(back.status, 0, back.stderr);
    assert.match(
      f.summary(),
      /官网回读通过[\s\S]*业务优先路由 \d+ 条.*容量接口 open[\s\S]*\| 公开状态 \| public \| public \|/,
    );
    assert.equal((await f.run('readback.ts', ['version', result.version])).status, 0);
    assert.equal((await planned(f, { ACTION: 'rollback' })).target, f.cloudflare.live);
  });

  test('waits for a version that is not everywhere yet', async (t) => {
    const f = await siteWorld(t);
    const dir = f.built('new', '1.2.0');
    const { result } = await upload(f, dir);
    let asked = 0;
    f.serves.set(result.version, () => (asked++ < 5 ? {} : { dist: join(dir, 'dist') }));
    await serve(f, result.version);
    const back = await f.run('readback.ts', ['all', dir, result.version], { READBACK_SECONDS: '60', READBACK_PAUSE: '0.1' });
    assert.equal(back.status, 0, back.stderr);
    assert.match(back.stderr, /秒后再看/);
  });

  // The new version serves what `live` has; `change` is what is wrong with it.
  const failures: [string, (f: World, dir: string) => Partial<Served> | void, RegExp][] = [
    [
      'a page that is not the one built',
      (_, dir) => writeFileSync(join(dir, 'dist/survey.html'), 'more'),
      /\/survey：和拼出的 survey\.html 不同/,
    ],
    [
      'a redirect to elsewhere',
      (_, dir) => writeFileSync(join(dir, 'dist/_redirects'), '/install.sh https://a.example/ 302\n'),
      /\/install\.sh：HTTP 302/,
    ],
    ['a route the pages took over', (f) => ({ routes: f.live.routes.slice(1) }), /业务路由 .*HTTP 404/],
    ['a capacity that cannot be read', () => ({ capacity: '{"error":"x"}' }), /容量接口：HTTP 200/],
    [
      'another limit of the relay',
      (f) => f.cloudflare.db.exec('UPDATE capacity_state SET hostlimit=1'),
      /中转上限：发布前 300，发布后 1/,
    ],
  ];
  for (const [name, change, reason] of failures)
    test('finds ' + name + ', and the version before can be served again', async (t) => {
      const f = await siteWorld(t);
      const dir = f.built('new');
      const { version: id, previous } = (await upload(f, dir)).result;
      assert.equal(f.cloudflare.now(), previous, 'an upload gets no traffic');
      await serve(f, id);
      const wrong = change(f, dir) ?? {};
      f.serves.set(id, () => wrong);
      const { status, stderr } = await f.run('readback.ts', ['all', dir, id]);
      assert.equal(status, 1);
      assert.match(stderr, reason);
      assert.match(f.summary(), /官网回读没有通过/);
      assert.equal((await serve(f, previous)).status, 0);
      assert.equal(f.cloudflare.now(), f.cloudflare.live);
    });

  test('nothing is served of an upload that is not right', async (t) => {
    const f = await siteWorld(t);
    f.cloudflare.tamper = (version) => version.bindings.pop();
    const { status, stderr } = await upload(f, f.built('new'));
    assert.equal(status, 1);
    assert.match(stderr, /没有切流量\n- 密钥 RESEND_API_KEY/);
    assert.equal(f.cloudflare.deployments.length, 1);
  });

  test('nothing is uploaded when someone else published meanwhile, or when the pages are not the recorded ones', async (t) => {
    const f = await siteWorld(t);
    const { status, stderr } = await f.run('publish.ts', ['upload', f.built('new')], {
      WORKER: f.first,
      PAGES: f.first,
      LIVE: '00000000-0000-4000-8000-000000000009',
    });
    assert.equal(status, 1);
    assert.match(stderr, /构建期间.*没有上传/);
    const pages = await f.run('readback.ts', ['pages', f.built('other', '1.2.0')]);
    assert.equal(pages.status, 1);
    assert.match(pages.stderr, /不是记下的那个提交/);
    assert.deepEqual(changes(f), []);
  });
});

test('the declaration: every difference in either direction is a line, and never a secret’s value', () => {
  const bindings = [
    ...Object.entries(varsOf(DECLARED)).map(([name, text]) => ({ name, text, type: 'plain_text' })),
    ...DECLARED.secrets.map((name) => ({ name, type: 'secret_text' })),
    { name: 'DB', type: 'd1' },
  ];
  const problems = (change: (bindings: { name: string; type: string; text?: string }[]) => unknown) => {
    const own = structuredClone(bindings);
    change(own);
    return bindingProblems({ id: 'x', bindings: own }, DECLARED);
  };
  assert.deepEqual(
    problems(() => {}),
    [],
  );
  for (const { name, type } of bindings.filter(({ type }) => type !== 'd1')) {
    const gone = problems((own) =>
      own.splice(
        own.findIndex((binding) => binding.name === name),
        1,
      ),
    );
    assert.equal(gone.length, 1, name);
    assert.match(gone[0], new RegExp(`${name}：`));
    if (type !== 'plain_text') continue;
    assert.equal(problems((own) => (own.find((binding) => binding.name === name)!.text += ' ')).length, 1, name);
  }
  assert.match(
    problems((own) => own.push({ name: 'ACCESS_CODE_FORMAT', type: 'plain_text', text: 'typeid' }))[0],
    /声明 （没有），实际 "typeid"/,
  );
  assert.match(problems((own) => own.push({ name: 'NEW_KEY', type: 'secret_text' }))[0], /实际有，没有声明/);
  assert.throws(() => declared(''), /SITE_BINDINGS/);
  assert.throws(() => declared('{"vars":{}}'), /secrets/);
});

test('the record of the commits is read back as it was written, and nothing else is one', () => {
  const origin = { worker: 'a'.repeat(40), pages: '0'.repeat(40) };
  const version = (message: string) => ({ id: 'x', bindings: [], annotations: { 'workers/message': message } });
  assert.deepEqual(originOf(version(messageFor(origin))), origin);
  for (const message of ['', 'T252', messageFor(origin) + ' ', messageFor({ ...origin, pages: 'master' })])
    assert.equal(originOf(version(message)), undefined, message);
});
