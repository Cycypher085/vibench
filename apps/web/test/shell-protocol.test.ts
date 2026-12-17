import { describe, expect, it } from 'vitest';
import { isShellAsk, readShellReady, SHELL_ASK, SHELL_READY } from '../src/lib/shell-protocol.ts';

// What the hosted page's service worker and the page say about the offline shell
// (kb/plans/2026-11-05-hosted-offline-shell.md): which build the worker serves, every file of it kept.

describe('外壳的消息', () => {
  it('worker 说它服务哪个构建：只认这个形状，别的消息（下载、通知）不算', () => {
    expect(readShellReady({ type: SHELL_READY, build: 'abc' })).toBe('abc');
    for (const other of [
      { type: SHELL_READY },
      { type: SHELL_READY, build: '' },
      { type: SHELL_READY, build: 1 },
      { type: 'vibench:notice', entry: '/' },
      { type: 'registered' },
      'vibench:shell-ready',
      null,
    ]) {
      expect(readShellReady(other)).toBeUndefined();
    }
  });

  it('页面问 worker 的构建', () => {
    expect(isShellAsk({ type: SHELL_ASK })).toBe(true);
    expect(isShellAsk({ type: 'download', id: 'dl_1' })).toBe(false);
    expect(isShellAsk(undefined)).toBe(false);
  });
});
