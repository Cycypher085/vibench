import { expect, it } from 'vitest';
import { retryWords } from '../src/lib/retrying.ts';

// What a session says while its agent tries the model again (kb/plans/2026-12-22-codex-reconnect/index.md
// 「按原因写三种话」).

it.each([
  ['unreachable', '连不上 ChatGPT，正在重连', '正在重连'],
  ['overloaded', '模型满载，正在重试', '正在重试'],
  ['error', 'ChatGPT 出错，正在重试', '正在重试'],
])('%s：长的写原因，短的只写在做什么', (cause, long, short) => {
  expect(retryWords({ cause })).toEqual({ long, short });
});

it('以后 Server 多出来的原因，按出错说，不说连不上', () => {
  for (const cause of ['quota', '', 'constructor'])
    expect(retryWords({ cause })).toEqual(retryWords({ cause: 'error' }));
});
