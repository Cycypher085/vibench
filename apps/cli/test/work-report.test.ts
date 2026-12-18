import { afterEach, beforeEach, expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { run, sessionEnv, tempDir } from './support/run.ts';

let dir: ReturnType<typeof tempDir>;
let server: ReturnType<typeof Bun.serve>;
let requests: string[];
let failure: string | undefined;
let out: string;
const cmd = (...args: string[]) =>
  run(
    ['work-report', ...args],
    {
      ...sessionEnv(server.url.origin),
      VIBENCH_BROWSER: dir.path + '/browser',
    },
    process.env.TEST_REPORT_BINARY,
  );
const save = (...args: string[]) => cmd('export', '--out', out, ...args);
beforeEach(() => {
  dir = tempDir('report-');
  out = dir.path + '/out #1';
  mkdirSync(out);
  requests = [];
  failure = undefined;
  server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch(req) {
      const url = new URL(req.url);
      requests.push(url.pathname + url.search);
      if (failure === 'empty') return new Response('', { status: 404 });
      if (url.pathname === '/api/coordinators')
        return Response.json({
          coordinators: [
            { id: 'old', createdAt: '2026-01-01' },
            { id: 'recent', createdAt: '2026-01-02' },
          ],
        });
      if (failure)
        return Response.json(
          { error: { code: failure, message: '接口不存在' } },
          { status: failure === 'not_found' ? 404 : 403 },
        );
      const internal = url.search === '?internal=1';
      return Response.json({
        internal,
        title: '报告',
        fileBase: internal ? '报告（含内部标题）' : '报告',
        html: url.search === '?html=0' ? null : '<html>ok</html>',
        summary: { workers: 2, messages: 3, answerSubmissions: 2 },
        titles: internal ? null : { tasks: 3, released: 1, unconfirmed: 1, hidden: 1, pending: 0, missing: 0 },
        commits: { state: 'unavailable', reason: '设备离线' },
        reviewUrl: 'https://example.org/review',
      });
    },
  });
});
afterEach(() => {
  server.stop(true);
  dir.remove();
});

function browser(blank = false) {
  writeFileSync(
    dir.path + '/browser',
    `#!/bin/sh
for arg do
  case "$arg" in --user-data-dir=*) echo "\${arg#*=}" >> "$0.log";; esac
done
case "$*" in *--dump-dom*#card=wide*|*--dump-dom*#card=tall*) ;; *) exit 1;; esac
echo '<img id="report-png" src="data:image/png;base64,${blank ? '' : 'iVBORw0KGgoAAAANSUhEUgAABkAAAAOECAYAAAD/'}">'
`,
    { mode: 0o755 },
  );
}

for (const internal of [false, true])
  test('导出三件，只有显式参数才请求内部标题 ' + internal, async () => {
    browser();
    const r = await save(...(internal ? ['--with-internal-titles'] : []));
    expect(r.code).toBe(0);
    expect(requests).toEqual(['/api/coordinators/current/work-report/export' + (internal ? '?internal=1' : '')]);
    const names = readdirSync(out);
    expect(names.length).toBe(3);
    for (const name of names) expect(name.includes('含内部标题')).toBe(internal);
    for (const word of internal
      ? ['没有打码', '用户明确说过']
      : ['还没有确认过', '隐藏了', 'https://example.org/review'])
      expect(r.stdout).toContain(word);
    expect(r.stdout).toContain('设备离线');
    const profiles = (await Bun.file(dir.path + '/browser.log').text()).trim().split('\n');
    expect(new Set(profiles).size).toBe(2);
    for (const path of profiles) expect(existsSync(path)).toBe(false);
  });

test('缺浏览器、主动跳过、页面没画完都只写网页', async () => {
  const r = await save();
  expect(r.code).toBe(0);
  expect(r.stdout).toContain('没有找到');
  browser(true);
  expect(JSON.parse((await save('--no-images', '--json')).stdout).images).toBe('skipped');
  expect(existsSync(dir.path + '/browser.log')).toBe(false);
  expect((await save()).stdout).toContain('两张图没有生成');
  expect(readdirSync(out)).toEqual(['报告.html']);
});
test('客户端先列最近的 Coordinator，指定后读摘要', async () => {
  const url = server.url.origin;
  writeFileSync(dir.path + '/credentials.json', JSON.stringify({ [url]: { token: 'reader' } }));
  const client = (...args: string[]) =>
    run(
      ['work-report', ...args],
      { VIBENCH_CONFIG_DIR: dir.path, VIBENCH_SERVER: url },
      process.env.TEST_REPORT_BINARY,
    );
  expect(JSON.parse((await client('--json')).stdout).coordinators[0].id).toBe('recent');
  expect((await client('--coordinator', 'recent')).stdout).toContain('人介入 5 次');
  expect(requests).toEqual(['/api/coordinators', '/api/coordinators/recent/work-report/export?html=0']);
});

test('目录不可写不导出', async () => {
  chmodSync(out, 0o500);
  const r = await save();
  expect(r.code).toBe(1);
  expect(r.stderr).toContain(out);
  expect(readdirSync(out)).toEqual([]);
});
test('会话不能指定 ID，旧 Worker 必须重开，摘要不取网页', async () => {
  expect((await cmd('--coordinator', 'abc')).code).toBe(2);
  expect(
    (await run(['work-report'], { VIBENCH_DEVICE_HOME: dir.path }, process.env.TEST_REPORT_BINARY)).stderr,
  ).toContain('让 Coordinator 另开一个 Worker 来出');
  expect(requests).toEqual([]);
  const result = JSON.parse((await cmd('--json')).stdout);
  expect('html' in result).toBe(false);
  expect(requests).toEqual(['/api/coordinators/current/work-report/export?html=0']);
});
test('旧接口和 Worker 读 Issue 各有提示', async () => {
  failure = 'empty';
  expect((await cmd()).stderr).toContain('Server 版本较旧');
  failure = 'not_found';
  expect((await cmd()).stderr).toContain('Server 版本较旧');
  failure = 'coordinator_worker_use_issue_tools';
  expect((await run(['issues'], sessionEnv(server.url.origin), process.env.TEST_REPORT_BINARY)).stderr).toContain(
    '这是 Coordinator 的会话，读写 Issue 用 Issue 工具',
  );
});
