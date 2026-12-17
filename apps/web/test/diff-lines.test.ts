import { describe, expect, it } from 'vitest';
import { fc } from '../../../packages/connection/test/support/property.ts';
import { diffLines } from '../src/lib/diff-lines.ts';

// A diff in the viewer, line by line: which lines are added, removed, a hunk's head or the file's.

describe('diff 的各行', () => {
  it('文件头、区块头、加的行、删的行、其余的各是一种', () => {
    const text = [
      'diff --git a/src/a.ts b/src/a.ts',
      'index 1f2e3d4..5a6b7c8 100644',
      '--- a/src/a.ts',
      '+++ b/src/a.ts',
      '@@ -1,3 +1,3 @@',
      ' const a = 1;',
      '-const b = 2;',
      '+const b = 3;',
      '',
    ].join('\n');
    expect(diffLines(text).map((line) => line.kind)).toEqual([
      'meta',
      'meta',
      'meta',
      'meta',
      'hunk',
      'plain',
      'del',
      'add',
      'plain',
    ]);
  });

  it('任何文字：各行接回去等于原文', () => {
    const line = fc.oneof(
      fc.string(),
      fc.constantFrom('+a', '-b', '@@ -1 +1 @@', '--- a/x', '+++ b/x', 'diff --git', ''),
    );
    fc.assert(
      fc.property(
        fc.array(line).map((lines) => lines.join('\n')),
        (text) => {
          expect(
            diffLines(text)
              .map((each) => each.text)
              .join('\n'),
          ).toBe(text);
        },
      ),
    );
  });
});
