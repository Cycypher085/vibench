import { describe, expect, it } from 'vitest';
import { freshCredential, pairLinkIn, versionStop } from '../src/live-browser-parts.ts';

describe('pairLinkIn', () => {
  const link = 'https://app.vibench.dev/#offer=eyJmb3JtYXQiOjF9-_x';

  it('takes the link out of what pair-link prints around it', () => {
    expect(pairLinkIn(`配对链接（15 分钟内有效）：\n  ${link}\n▄▄▄▄▄\n`)).toBe(link);
  });

  it('takes the localhost link of the stack', () => {
    expect(pairLinkIn('http://localhost:51234/#offer=abc\n')).toBe('http://localhost:51234/#offer=abc');
  });

  it('fails without repeating the output, which may hold a token', () => {
    expect(() => pairLinkIn('中转资格已被撤销 secret-token')).toThrow(/^没有在输出里找到配对链接$/);
  });
});

describe('freshCredential', () => {
  const saved = { credentialId: 'id', privateKey: 'key', signCount: 3 };

  it('counts from the clock, so a later run is always ahead of what the host last saw', () => {
    const first = freshCredential(saved, 1_800_000_000_000);
    const later = freshCredential(saved, 1_800_000_060_000);
    expect(first.signCount).toBe(1_800_000_000);
    expect(later.signCount).toBeGreaterThan(first.signCount);
    expect(later.privateKey).toBe('key');
  });
});

describe('versionStop', () => {
  // What the hosted page showed on 2026-12-18: app.vibench.dev behind a host that runs nightly.
  const page = [
    '网页还没有新版本',
    '',
    '主机比这个网页新，但网站上还没有对应的新网页，可能还在发布。有了之后会自动刷新一次，也可以稍后重新检查。',
    '',
    '网页 API 132 · 隧道 1 · 构建 f8ce4a7de0ee',
    '主机 API 143 · 隧道 1 · 构建 615033004bd3',
    '重新检查',
    'VIBENCH',
    '暂时不能使用',
    '',
    '网页和主机的版本对不上，上面写着差在哪里、该做什么。在 Mac 上仍然可以照常直接打开 Vibench。',
    '',
    '网页 构建 f8ce4a7de0ee · API 132 · 隧道 1',
  ].join('\n');

  it('says which site stopped and quotes the banner with both versions', () => {
    const said = versionStop('https://app.vibench.dev', page);
    expect(said).toContain('https://app.vibench.dev 停用了');
    expect(said).toContain('网页还没有新版本');
    expect(said).toContain('网页 API 132 · 隧道 1 · 构建 f8ce4a7de0ee');
    expect(said).toContain('主机 API 143 · 隧道 1 · 构建 615033004bd3');
    expect(said.split('\n')).not.toContain('  重新检查');
    expect(said).not.toContain('VIBENCH');
    expect(said).toContain('kb/docs/live-browser.md');
  });

  it('still says the site stopped when the banner is missing', () => {
    expect(versionStop('https://nightly.vibench.dev', '暂时不能使用\n网页和主机的版本对不上')).toContain(
      'https://nightly.vibench.dev 停用了',
    );
  });
});
