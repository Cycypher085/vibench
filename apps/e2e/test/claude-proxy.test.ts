import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { claudeProxy } from '../src/claude-proxy.ts';

// The Claude proxy of the Dispatchers that pnpm e2e and pnpm stack start (P1, plan D6): the outer
// VIBENCH_CLAUDE_PROXY, else claude_proxy in the dev Dispatcher's ~/.vibench.dev/dispatcher.toml (only
// read), else none. The same rule as apps/dispatcher/test/support/claude-proxy.ts; the dev config here
// is a file of the test.

let dir: string;
let devConfig: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'vibench-e2e-proxy-'));
  mkdirSync(join(dir, '.vibench.dev'));
  devConfig = join(dir, '.vibench.dev', 'dispatcher.toml');
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

it('外层的 VIBENCH_CLAUDE_PROXY 优先，none 也算；不合法的值报错', () => {
  writeFileSync(devConfig, 'claude_proxy = "http://127.0.0.1:7897"\n');
  expect(claudeProxy({ VIBENCH_CLAUDE_PROXY: 'http://proxy.test:8080' }, devConfig)).toBe('http://proxy.test:8080');
  expect(claudeProxy({ VIBENCH_CLAUDE_PROXY: 'none' }, devConfig)).toBe('none');
  expect(() => claudeProxy({ VIBENCH_CLAUDE_PROXY: 'socks5://127.0.0.1:7897' }, devConfig)).toThrow('HTTP or HTTPS');
  expect(() => claudeProxy({ VIBENCH_CLAUDE_PROXY: '127.0.0.1:7897' }, devConfig)).toThrow();
});

it('没有外层的值时读 dev 配置里顶层的 claude_proxy：双引号、单引号、行尾注释，其他键和表不影响', () => {
  writeFileSync(
    devConfig,
    '# 例子：claude_proxy = "http://example.test:1"\nserver_url = "http://127.0.0.1:4620"\nclaude_proxy = "http://127.0.0.1:7897"  # Clash\n\n[extra]\nname = "x"\n',
  );
  expect(claudeProxy({}, devConfig)).toBe('http://127.0.0.1:7897');
  writeFileSync(devConfig, "claude_proxy = 'https://user:pass@proxy.test:8443'\n");
  expect(claudeProxy({}, devConfig)).toBe('https://user:pass@proxy.test:8443');
  writeFileSync(devConfig, 'claude_proxy = "none"\n');
  expect(claudeProxy({}, devConfig)).toBe('none');
});

it('都没有时是 none：dev 配置不存在，或者里面没有 claude_proxy（注释里的不算）', () => {
  expect(claudeProxy({}, devConfig)).toBe('none');
  writeFileSync(devConfig, 'server_url = "http://127.0.0.1:4620"\n# claude_proxy = "http://127.0.0.1:7897"\n');
  expect(claudeProxy({}, devConfig)).toBe('none');
});

it('dev 配置里的 claude_proxy 读不懂或不合法就报错，不悄悄当作 none', () => {
  for (const text of [
    'claude_proxy = 7897\n',
    'claude_proxy = "socks5://127.0.0.1:7897"\n',
    '[table]\nclaude_proxy = "http://127.0.0.1:7897"\n',
    '"claude_proxy" = "http://127.0.0.1:7897"\n',
  ]) {
    writeFileSync(devConfig, text);
    expect(() => claudeProxy({}, devConfig), text).toThrow();
  }
});
