import { fc } from '../../../packages/connection/test/support/property.ts';
import { describe, expect, it } from 'vitest';
import { mergeRestarts, restartWords } from '../src/lib/coordinator-restart.ts';
import { systemWords, systemWraps, type ThreadEntry, threadView, withGaps } from '../src/lib/coordinator-thread.ts';
import { blockSummary, systemEvent, userSays } from '../src/storybook/coordinator/build.ts';

const at = (second: number) => new Date(Date.UTC(2026, 11, 17, 1, 20, second)).toISOString();

const stopped = (
  seq: number,
  second: number,
  name: string,
  reason: 'lost' | 'failed' | 'halted' = 'lost',
  inBatch: number | null = 1,
) =>
  systemEvent(
    seq,
    at(second),
    {
      event: 'ended',
      reason,
      error: { nativeReason: 'shutdown', exitCode: 0 },
      failed: [],
      handed: ['E:1'],
      resendHanded: true,
      returnsOnMessage: reason === 'failed',
      workerSession: `as_${name}`,
    },
    inBatch,
    [name, 'E:1'],
  );

const back = (seq: number, second: number, name: string, lostTasks = 0, inBatch: number | null = 1) =>
  systemEvent(seq, at(second), { event: 'recovered', lostTasks, workerSession: `as_${name}` }, inBatch, [name]);

/** The rows as the page reads them: a merged line by its words, any other by its number. */
const read = (rows: readonly ThreadEntry[]) =>
  mergeRestarts(rows).map((row) => (row.kind === 'restart' ? restartWords(row.entries) : row.seq));

describe('系统消息写出是哪个 Worker', () => {
  it('停了、恢复了、丢了后台任务', () => {
    expect(systemWords(stopped(1, 0, 'overview-slim'))).toBe('overview-slim 的进程停了');
    expect(systemWords(back(2, 1, 'overview-slim'))).toBe('overview-slim 的进程停过，已恢复');
    expect(systemWords(back(2, 1, 'overview-slim', 2))).toBe('overview-slim 的进程停过，已恢复，丢了 2 个后台任务');
  });

  it('Worker 会话的其他记录也写名字，取的是名字不是引用的条目', () => {
    const workerSession = 'as_a';
    const words = (content: Parameters<typeof systemEvent>[2]) =>
      systemWords(systemEvent(1, at(0), content, 1, ['guide', 'E:7']));
    expect(words({ event: 'start_failed', error: {} as never, sessionUnusable: true, workerSession })).toBe(
      'guide 没有启动起来',
    );
    expect(words({ event: 'resumed', wait: 'usage_limit', workerSession })).toBe('guide 不用等了，接着做');
    expect(words({ event: 'input_unknown', automatic: false, error: null, workerSession })).toBe(
      'guide 有一条不确定送没送到',
    );
  });

  it('Router 自己停下说 Coordinator', () => {
    const lost = systemEvent(1, at(0), { event: 'router_stopped', reason: { code: 'session_lost' } as never });
    expect(systemWords(lost)).toBe('Coordinator 停下了');
    expect(systemWords(lost, true)).toBe('Coordinator 停下了 · Coordinator 的进程没了 · 已重试');
    expect(read([back(2, 1, 'a'), lost, back(3, 2, 'b')])).toEqual([2, 1, 3]);
  });

  it('这几种行折行，名字不会被省略号截掉', () => {
    expect(systemWraps(stopped(1, 0, 'a'))).toBe(true);
    expect(systemWraps(back(1, 0, 'a'))).toBe(true);
  });
});

describe('同一次重启的合成一条', () => {
  it('截图里的那一批：一条停了、四条恢复', () => {
    const rows = [
      stopped(2059, 5, 'overview-slim'),
      back(2060, 16, 'tunnel-compression'),
      back(2061, 18, 'overview-slim'),
      back(2062, 19, 'worker-page-paging'),
      back(2063, 19, 'release-slimming-background'),
    ];
    expect(read(rows)).toEqual([
      '4 个 Worker 的进程停过，已恢复：overview-slim、tunnel-compression、worker-page-paging、release-slimming-background',
    ]);
  });

  it('丢了后台任务的在名字后面写数量', () => {
    expect(read([back(1, 0, 'a'), back(2, 1, 'b', 3), back(3, 2, 'c')])).toEqual([
      '3 个 Worker 的进程停过，已恢复：a、b（丢了 3 个后台任务）、c',
    ]);
  });

  it('停了没恢复的另写，不算进已恢复', () => {
    expect(read([stopped(1, 0, 'a'), stopped(2, 0, 'b'), back(3, 9, 'a'), back(4, 10, 'c')])).toEqual([
      '2 个 Worker 的进程停过，已恢复：a、c；b 的进程停了',
    ]);
    expect(read([stopped(1, 0, 'a'), stopped(2, 0, 'b')])).toEqual(['2 个 Worker 的进程停了：a、b']);
  });

  it('只有一个 Worker 时停了和恢复也合成一条', () => {
    expect(read([stopped(1, 0, 'a'), back(2, 9, 'a', 1)])).toEqual(['a 的进程停过，已恢复，丢了 1 个后台任务']);
  });

  it('单独一条不合；同一个 Worker 又停一次、隔得久、自己出错退出的都不并进来', () => {
    expect(read([back(1, 0, 'a')])).toEqual([1]);
    expect(read([stopped(1, 0, 'a'), back(2, 5, 'a'), stopped(3, 20, 'a'), back(4, 25, 'a')])).toEqual([
      'a 的进程停过，已恢复',
      'a 的进程停过，已恢复',
    ]);
    expect(read([back(1, 0, 'a'), back(2, 61, 'b')])).toEqual([1, 2]);
    expect(read([stopped(1, 0, 'a', 'failed'), back(2, 1, 'b'), back(3, 2, 'c')])).toEqual([
      1,
      '2 个 Worker 的进程停过，已恢复：b、c',
    ]);
  });

  it('只读了开头的留着自己一行，那里有「显示全文」', () => {
    expect(read([{ ...stopped(1, 0, 'a'), truncated: true }, back(2, 1, 'a')])).toEqual([1, 2]);
  });

  it('块里和排着的都合；别的消息或没读到的一段隔开就不跨过去合', () => {
    const rows = (entries: ThreadEntry[], gaps: number[] = []) =>
      withGaps(threadView(entries, [blockSummary(1, 'done')]), gaps).flatMap((piece) =>
        'rows' in piece
          ? piece.rows.map((row) =>
              'seq' in row ? row.seq : row.kind === 'gap' ? 'gap' : row.entries.map((e) => e.seq),
            )
          : [],
      );
    expect(rows([back(1, 0, 'a'), back(2, 1, 'b'), userSays(3, at(2), '好', 1), back(4, 3, 'c')])).toEqual([
      [1, 2],
      3,
      4,
    ]);
    const queued = [1, 2, 5, 6].map((seq) => back(seq, seq, `w${seq}`, 0, null));
    expect(rows(queued)).toEqual([[1, 2, 5, 6]]);
    expect(rows(queued, [2])).toEqual([[1, 2], 'gap', [5, 6]]);
  });

  it('任意一串记录：一条不少、次序不变，写成已恢复的都有恢复记录', () => {
    const step = fc.record({
      kind: fc.constantFrom('stopped', 'crashed', 'back', 'said'),
      name: fc.constantFrom('a', 'b', 'c'),
      wait: fc.constantFrom(0, 5, 59, 61, 600),
      lost: fc.integer({ min: 0, max: 2 }),
    });
    fc.assert(
      fc.property(fc.array(step, { maxLength: 12 }), (steps) => {
        let second = 0;
        const entries = steps.map(({ kind, name, wait, lost }, index): ThreadEntry => {
          second += wait;
          if (kind === 'said') return userSays(index + 1, at(second), '话', 1);
          if (kind === 'back') return back(index + 1, second, name, lost);
          return stopped(index + 1, second, name, kind === 'crashed' ? 'failed' : 'lost');
        });
        const rows = mergeRestarts(entries);
        expect(rows.flatMap((row) => (row.kind === 'restart' ? row.entries : [row]))).toEqual(entries);
        for (const row of rows) {
          if (row.kind !== 'restart') continue;
          expect(row.entries.length).toBeGreaterThan(1);
          const recovered = row.entries.filter((e) => e.kind === 'system.event' && e.content.event === 'recovered');
          const names = new Set(row.entries.map((e) => e.links[0]!));
          const said = restartWords(row.entries);
          for (const name of names) {
            expect(said).toContain(name);
            const claimed = said.split('；').some((part) => part.includes('已恢复') && part.includes(name));
            expect(claimed).toBe(recovered.some((e) => e.links[0] === name));
          }
        }
      }),
      { seed: 87, numRuns: 500 },
    );
  });
});
