import { RELAY_SUBPROTOCOL } from '@vibench/connection/relay';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { type AddressInfo, type Socket, connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import WebSocket, { WebSocketServer } from 'ws';
import { E2E_DIR } from '../src/run.ts';
import { RecordingProxy } from '../src/tunnel/proxy.ts';
import { chooseCoordinators, waitForTurn } from '../src/ui-bench/data.ts';
import type { Opened } from '../src/ui-bench/measure.ts';
import { type BenchReport, printReport } from '../src/ui-bench/report.ts';
import { tunnelRequests } from '../src/ui-bench/side.ts';
import { lane, slowLink } from '../src/ui-bench/slow-link.ts';

let directory: string;
beforeEach(() => (directory = mkdtempSync(join(tmpdir(), 'vibench-ui-bench-test-'))));
afterEach(() => {
  vi.useRealTimers();
  rmSync(directory, { recursive: true, force: true });
});

describe('慢速链路', () => {
  it('对任何一串发送都成立：按发出的顺序到，到的时间是排队、按带宽发完、再加单程延迟', async () => {
    vi.useFakeTimers();
    let state = 20261222;
    const next = (max: number) => {
      state = (Math.imul(state, 1103515245) + 12345) >>> 0;
      return (state >>> 8) % max;
    };
    for (let run = 0; run < 50; run++) {
      const [delayMs, rate] = [next(300), 1 + next(2_000_000)];
      const send = lane(rate, delayMs);
      const start = performance.now();
      const due: number[] = [];
      const arrived: { n: number; at: number }[] = [];
      let free = 0;
      for (let n = 0; n < 40; n++) {
        await vi.advanceTimersByTimeAsync(next(3) ? 0 : next(200));
        const bytes = next(100_000);
        free = Math.max(free, performance.now() - start) + (bytes / rate) * 1000;
        due.push(free + delayMs);
        send(bytes, () => arrived.push({ n, at: performance.now() - start }));
      }
      await vi.advanceTimersByTimeAsync(due.at(-1)! + 10);
      expect(arrived.map(({ n }) => n)).toEqual(due.map((_, n) => n));
      for (const { n, at } of arrived) {
        expect(at).toBeGreaterThanOrEqual(due[n]! - 0.01);
        expect(at).toBeLessThan(due[n]! + 2);
      }
    }
  });

  it('经过它的内容一个字节不差，一头说完另一头也结束', async () => {
    const echo = createServer({ allowHalfOpen: true }, (socket: Socket) => void socket.pipe(socket)).listen(0, '127.0.0.1');
    await once(echo, 'listening');
    const link = await slowLink((echo.address() as AddressInfo).port, { delayMs: 5, down: 1e8, up: 1e8 });
    const socket = connect(Number(new URL(link.url).port), '127.0.0.1');
    // As a browser does: no login, then CONNECT to an address.
    socket.write(Buffer.from([5, 1, 0]));
    expect([...((await once(socket, 'data')) as [Buffer])[0]]).toEqual([5, 0]);
    socket.write(Buffer.from([5, 1, 0, 1, 127, 0, 0, 1, 0, 80]));
    expect(((await once(socket, 'data')) as [Buffer])[0]).toHaveLength(10);
    const sent = Buffer.from(Array.from({ length: 300_000 }, (_, i) => (i * 7) % 251));
    socket.end(sent);
    const got: Buffer[] = [];
    for await (const chunk of socket) got.push(chunk as Buffer);
    expect(Buffer.concat(got).equals(sent)).toBe(true);
    await link.close();
    echo.close();
  });
});

it('中转记录代理：设了单程延迟，连上多一个来回，去和回各晚这么久，先后不变', async () => {
  const relay = new WebSocketServer({ port: 0, host: '127.0.0.1', handleProtocols: () => RELAY_SUBPROTOCOL });
  await once(relay, 'listening');
  const reached: number[] = [];
  relay.on('connection', (socket) =>
    socket.on('message', (data, binary) => {
      reached.push(performance.now());
      socket.send(data, { binary });
    }),
  );
  const proxy = new RecordingProxy();
  proxy.delayMs = 100;
  const url = await proxy.start(`ws://127.0.0.1:${(relay.address() as AddressInfo).port}/ws`);
  const opening = performance.now();
  const socket = new WebSocket(url, RELAY_SUBPROTOCOL);
  await once(socket, 'open');
  expect(performance.now() - opening).toBeGreaterThanOrEqual(199);
  const got: string[] = [];
  const back: number[] = [];
  const asked = performance.now();
  const sent = ['{"kind":"device"}', '1', '2', '3'];
  for (const text of sent) socket.send(text);
  await new Promise<void>((done) =>
    socket.on('message', (data) => {
      back.push(performance.now());
      if (got.push(String(data)) === sent.length) done();
    }),
  );
  for (const [n, at] of reached.entries()) {
    expect(at - asked).toBeGreaterThanOrEqual(99);
    expect(back[n]! - at).toBeGreaterThanOrEqual(99);
  }
  expect(got).toEqual(sent);
  await proxy.close();
  relay.close();
});

it('隧道里的请求从 Server 的日志里读：按到达的先后；推送通道、不是接口的和读到一半的行不要', () => {
  const line = (second: string, access: string, bytes: number) =>
    JSON.stringify({ ts: `2026-12-22T07:00:${second}Z`, level: 'info', message: 'tunnel', access, handleMs: 3, bytes });
  const log = [
    '3Z","message":"tunnel","access":"GET /api/half 200 1ms"}',
    line('01.500', 'GET /api/coordinators/:id 200 900ms', 5000),
    line('01.700', 'GET /api/version 200 1200ms', 60),
    line('01.800', 'GET (no route) 404 1ms', 0),
    line('01.900', 'GET /api/stream 200 60000ms', 4000),
    JSON.stringify({ ts: '2026-12-22T07:00:02.000Z', level: 'info', message: 'web', access: 'GET /api/x 200 1ms' }),
    line('02.000', 'GET /api/projects - 10ms', 0),
  ].join('\n');
  const start = Date.parse('2026-12-22T07:00:00Z');
  expect(tunnelRequests(log).map(({ path, status, at, end, wire }) => [path, status, at - start, end! - start, wire])).toEqual([
    ['/api/version', 200, 500, 1700, 60],
    ['/api/coordinators/:id', 200, 600, 1500, 5000],
    ['/api/projects', 0, 1990, 2000, 0],
  ]);
});

describe('选 Coordinator', () => {
  function database(rows: { id: string; title: string; status?: string; workers: number; batches?: number }[]): string {
    const path = join(directory, 'some.sqlite');
    const db = new DatabaseSync(path);
    db.exec(`CREATE TABLE crd_coordinators (id TEXT, title TEXT, status TEXT);
      CREATE TABLE crd_workers (coordinator_id TEXT); CREATE TABLE crd_entries (coordinator_id TEXT);
      CREATE TABLE crd_batches (coordinator_id TEXT);`);
    for (const { id, title, status = 'open', workers, batches = 1 } of rows) {
      db.prepare('INSERT INTO crd_coordinators VALUES (?, ?, ?)').run(id, title, status);
      for (let n = 0; n < workers; n++) db.prepare('INSERT INTO crd_workers VALUES (?)').run(id);
      for (let n = 0; n < batches; n++) db.prepare('INSERT INTO crd_batches VALUES (?)').run(id);
    }
    db.close();
    return path;
  }

  it('在打开的、首页上认得出来的里面，取 Worker 最多的和最少的', () => {
    const path = database([
      { id: 'closed', title: '关了的', status: 'closed', workers: 90 },
      { id: 'same-1', title: '重名', workers: 80 },
      { id: 'same-2', title: '重名', workers: 1 },
      { id: 'untitled', title: ' ', workers: 70 },
      { id: 'never-ran', title: '还没开始', workers: 0, batches: 0 },
      { id: 'middle', title: '中', workers: 5 },
      { id: 'big', title: '大', workers: 9 },
      { id: 'small', title: '小', workers: 2 },
    ]);
    expect(chooseCoordinators(path).map(({ label, id }) => [label, id])).toEqual([
      ['big', 'big'],
      ['small', 'small'],
    ]);
  });

  it('只有一个就只有大的；一个都没有时说出来', () => {
    expect(chooseCoordinators(database([{ id: 'one', title: '一', workers: 1 }]))).toHaveLength(1);
    rmSync(join(directory, 'some.sqlite'));
    expect(() => chooseCoordinators(database([]))).toThrow('没有打开的');
  });
});

it('一次只有一个测量：后来的等前一个放手，只说一次在等', async () => {
  vi.useFakeTimers();
  const path = join(directory, 'lock');
  const release = await waitForTurn(() => {}, path);
  const said: string[] = [];
  let got: (() => void) | undefined;
  void waitForTurn((line) => said.push(line), path).then((mine) => (got = mine));
  await vi.advanceTimersByTimeAsync(5_000);
  expect(got).toBeUndefined();
  expect(said).toHaveLength(1);
  release();
  await vi.advanceTimersByTimeAsync(1_000);
  expect(got).toBeDefined();
  got!();
});

it('带用户数据的一次运行被强行结束，它的进程和目录都不留，日志目录里也没有它', async () => {
  const kept = join(E2E_DIR, 'tmp');
  const before = existsSync(kept) ? readdirSync(kept) : [];
  const run = join(E2E_DIR, 'src', 'run.ts');
  const source = `import { writeFileSync } from 'node:fs';
    import { Run, childEnv } from ${JSON.stringify(run)};
    const run = new Run({ prefix: 'vibench-ui-bench-test-', keepNothing: true });
    writeFileSync(run.root + '/server.sqlite', 'private');
    const child = run.spawn('server', '/bin/sleep', ['600'], childEnv({}));
    console.log(JSON.stringify({ root: run.root, logDir: run.logDir, pid: child.pid }));
    setInterval(() => {}, 1000);`;
  const bench = spawn(process.execPath, ['--input-type=module-typescript', '-e', source], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  onTestFinished(() => void bench.kill('SIGKILL'));
  const [line] = (await once(bench.stdout, 'data')) as [Buffer];
  const { root, logDir, pid } = JSON.parse(String(line)) as { root: string; logDir: string; pid: number };
  expect(logDir.startsWith(root)).toBe(true);
  bench.kill('SIGKILL');
  await vi.waitFor(() => expect(existsSync(root)).toBe(false), { timeout: 20_000, interval: 100 });
  expect(() => process.kill(pid, 0)).toThrow();
  expect(existsSync(kept) ? readdirSync(kept) : []).toEqual(before);
});

it('对比的表：两边的中位数和相差的百分比；只有一次请求的先后，没有别的', () => {
  const opened = (contentMs: number): Opened => ({
    contentMs,
    paintMs: 90,
    cpuMs: 50,
    longTasks: 0,
    longMs: 0,
    longestMs: 0,
    elementsShown: 10,
    elements: 20,
    apiRequests: 1,
    apiBytes: 2048,
    apiWireBytes: 1024,
    fileBytes: 0,
  });
  const request = { method: 'GET', path: '/api/coordinators/:crd', status: 200, at: 5, firstByte: 6, end: 9, body: 2048, wire: 1024 };
  const side = (times: number[]) => ({
    opened: [{ page: 'home', cache: 'again' as const, runs: times.map(opened), requests: [request] }],
    visited: [],
    typed: [],
  });
  const report: BenchReport = {
    at: '2026-12-22T00:00:00.000Z',
    compare: 'abc123',
    delayMs: 150,
    coordinators: [{ label: 'big', workers: 3, entries: 4 }],
    groups: [
      { group: 'desk', runs: 3, tookMs: 1000, corePercent: 40, sides: { old: side([900, 200, 210]), new: side([105, 100, 700]) } },
    ],
  };
  const text = printReport(report);
  expect(text).toMatch(/再次打开首页：内容出现 +210 ms +105 ms +-50%/);
  expect(text).toMatch(/40% 的一个核：太忙/);
  // Rows of nothing but zeros are left out.
  expect(text).not.toContain('页面文件');
});
