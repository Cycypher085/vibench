import { describe, expect, it } from 'vitest';
import { freshCredential, pairLinkIn } from '../src/live-browser-parts.ts';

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
