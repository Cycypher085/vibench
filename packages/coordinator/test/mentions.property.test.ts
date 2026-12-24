import { describe, expect, it } from '@vibench/test-kit';
import { mentionedPaths, mentionsDevicePath } from '../src/files/mentions.ts';
import { artifactRelativePath, insideFileDirectory, resolvePath } from '../src/files/paths.ts';
import { fc } from './support/property.ts';

// kb/plans/coordinator/artifacts.md「回复里提到的文件」: the paths a Worker's reply mentions, before they
// are looked up on the device. Examples of each rule, then any text: what comes out is a normalized
// absolute path, never a URL, at most the limit, the same for the same text.

const at = { cwd: '/work/app', home: '/Users/me', limit: 20 };

describe('resolvePath', () => {
  it('checks directory boundaries after folding parent segments', () => {
    expect(insideFileDirectory('/work/app/a.md', '../apple/x')).toBe(false);
    expect(insideFileDirectory('/work/app/a.md', 'img/../x')).toBe(true);
    fc.assert(
      fc.property(fc.array(fc.constantFrom('..', '.', 'app', 'apple', 'sub')), (parts) => {
        const ref = [...parts, '..', 'x'].join('/');
        const target = new URL(ref, 'file:///work/app/sub/spec.md').pathname;
        expect(artifactRelativePath('/work/app/a.md', '/work/app/sub/spec.md', ref)).toBe(
          target.startsWith('/work/app/') ? target.slice('/work/app/'.length) : null,
        );
        expect(insideFileDirectory('/work/app/a.md', ref)).toBe(
          new URL(ref, 'file:///work/app/a.md').pathname.startsWith('/work/app/'),
        );
      }),
      { seed: 1209 },
    );
  });
  it('absolute, relative to the directory, from home; . and .. and repeated slashes folded', () => {
    expect(resolvePath('/a//b/./c/../d.md', at)).toBe('/a/b/d.md');
    expect(resolvePath('docs/plan.md', at)).toBe('/work/app/docs/plan.md');
    expect(resolvePath('./x/../y.txt', at)).toBe('/work/app/y.txt');
    expect(resolvePath('../other/z.ts', at)).toBe('/work/other/z.ts');
    expect(resolvePath('~/notes/a.md', at)).toBe('/Users/me/notes/a.md');
    expect(resolvePath('/../../etc/hosts', at)).toBe('/etc/hosts');
    expect(resolvePath('dir/', at)).toBe('/work/app/dir');
  });

  it('~/ without a home is not a path; nor is the root alone or nothing', () => {
    expect(resolvePath('~/a.md', { cwd: '/w' })).toBeNull();
    expect(resolvePath('/', at)).toBeNull();
    expect(resolvePath('', at)).toBeNull();
    expect(resolvePath('~user/a.md', at)).toBe('/work/app/~user/a.md');
  });
});

describe('mentionedPaths', () => {
  it('takes inline code, link targets and words that look like paths', () => {
    expect(
      mentionedPaths(
        'Wrote `reports/out file.html` and [the plan](docs/plan.md "title"); see /tmp/shot.png, ./a/b.txt and ../c.diff.',
        at,
      ),
    ).toEqual([
      '/work/app/reports/out file.html',
      '/work/app/docs/plan.md',
      '/tmp/shot.png',
      '/work/app/a/b.txt',
      '/work/c.diff',
    ]);
  });

  it('a word needs a leading /, ~/, ./ or ../, or a / with an extension at the end; inline code or a link may name a file alone', () => {
    expect(mentionedPaths('Wrote `report.html` and [plan](plan.md); e.g. notes.md', at)).toEqual([
      '/work/app/report.html',
      '/work/app/plan.md',
    ]);
    expect(mentionedPaths('src/index.ts and/or 1/2 and src/dir and plain.md', at)).toEqual(['/work/app/src/index.ts']);
    expect(mentionedPaths('see ~/x.md and /opt/tool', at)).toEqual(['/Users/me/x.md', '/opt/tool']);
  });

  it('strips trailing punctuation, paired brackets and quotes, and :line or :line:col', () => {
    expect(mentionedPaths('(src/a.ts:12) "src/b.ts:3:4", 「src/c.md」。 src/d.ts:', at)).toEqual([
      '/work/app/src/a.ts',
      '/work/app/src/b.ts',
      '/work/app/src/c.md',
      '/work/app/src/d.ts',
    ]);
  });

  it('URLs are not paths; words with spaces only inside inline code', () => {
    expect(mentionedPaths('https://example.com/a.html and file:///tmp/x.md and [x](http://h/a.md)', at)).toEqual([]);
    expect(mentionedPaths('`cat src/a.ts`', at)).toEqual(['/work/app/cat src/a.ts', '/work/app/src/a.ts']);
  });

  it('without a home, ~/ is skipped; duplicates once; at most the limit', () => {
    expect(mentionedPaths('~/a.md /b.md /b.md ./b/../b.md', { cwd: '/', limit: 20 })).toEqual(['/b.md']);
    const many = Array.from({ length: 30 }, (_, i) => `/f${i}.md`).join(' ');
    expect(mentionedPaths(many, { ...at, limit: 20 })).toHaveLength(20);
  });

  const pieces = fc.constantFrom(
    '/',
    '~/',
    './',
    '../',
    '//',
    'a',
    'b.md',
    '.',
    '..',
    ' ',
    '\n',
    '`',
    '[',
    ']',
    '(',
    ')',
    ':',
    ':12',
    '://',
    'http',
    '"',
    "'",
    '。',
    '、',
    '「',
    '」',
    'é',
    '😀',
    '\t',
    ',',
    '.ts',
    'x/y',
  );
  const text = fc.oneof(
    fc.string({ maxLength: 80 }),
    fc.array(pieces, { maxLength: 40 }).map((parts) => parts.join('')),
  );

  it('any text: normalized absolute paths, no URL, within the limit, the same each time', () => {
    fc.assert(
      fc.property(text, fc.integer({ min: 0, max: 5 }), fc.boolean(), (input, limit, withHome) => {
        const options = { cwd: '/w/d', limit, ...(withHome ? { home: '/h' } : {}) };
        const out = mentionedPaths(input, options);
        expect(out.length).toBeLessThanOrEqual(limit);
        expect(new Set(out).size).toBe(out.length);
        expect(mentionedPaths(input, options)).toEqual(out);
        for (const path of out) {
          expect(path.startsWith('/')).toBe(true);
          expect(path).not.toBe('/');
          expect(path.endsWith('/')).toBe(false);
          expect(path.includes('://')).toBe(false);
          for (const segment of path.slice(1).split('/')) expect(['', '.', '..']).not.toContain(segment);
        }
      }),
    );
  });
});

describe('mentionsDevicePath', () => {
  const roots = ['/work/app', '/Users/me'];

  it('finds absolute paths in the directories and under ~/, glued to Chinese text or punctuation too', () => {
    for (const text of [
      'Is /Users/me/shots/ fine?',
      '截图在/Users/me/shots/a.png，可以吗?',
      '登录页(/work/app/tmp/a.png)可以吗?',
      '截图:`/work/app/a b.png`',
      '看 [图](/Users/me/a.png)',
      '在 ~/shots/a.png',
      'Compare /Users/me/文档/a.png',
    ])
      expect(mentionsDevicePath(text, roots)).toBe(true);
  });

  it('leaves URLs, routes, relative paths and other directories alone', () => {
    for (const text of [
      'Keep /api/coordinators/:id or /login?',
      'See https://example.com/Users/me/a.png and http://localhost:4620/work/app/a.png',
      'https://example.com/?from=/Users/me/a.png',
      'file:///Users/me/a.png',
      'Split src/a.ts and ./work/app/b.ts?',
      '/Users/merlin/a.png or /work/apple/b.png',
      'On/off, 1/2, and/or ~ 3',
      '',
    ])
      expect(mentionsDevicePath(text, roots)).toBe(false);
  });

  it('any path in a directory is found whatever stands before it, unless it is part of a URL', () => {
    const segment = fc.stringMatching(/^[A-Za-z0-9_\u4e00-\u9fa5][A-Za-z0-9_.\u4e00-\u9fa5-]{0,8}$/);
    const path = fc
      .tuple(fc.constantFrom(...roots, '~'), fc.array(segment, { minLength: 1, maxLength: 3 }))
      .map(([root, parts]) => [root, ...parts].join('/'));
    const before = fc.constantFrom('', ' ', '在', '：', ':', '(', '（', '「', '`', '"', '\n', '，');
    fc.assert(
      fc.property(before, path, (lead, found) => {
        expect(mentionsDevicePath('Look' + lead.padStart(1, ' ') + found, roots)).toBe(true);
        expect(mentionsDevicePath('Look https://example.com' + found.replace('~', ''), roots)).toBe(false);
      }),
    );
  });
});
