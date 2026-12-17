import { expect, it } from '@vibench/test-kit';
import { contentPreview } from '../src/domain/coordinator-preview.ts';

it('keeps bounded UTF-8 JSON previews shaped like the original content', () => {
  const limit = 64 * 1024;
  const size = (value: unknown) => Buffer.byteLength(JSON.stringify(value));
  let seed = 909;
  for (let i = 0; i < 30; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const unit = ['x', '文', '🪵', '"', '\n', '\u0000'][seed % 6]!;
    const length = i % 3 === 0 ? 200 + (seed % 500) : 65508 + (seed % 10);
    const text = unit.repeat(unit === 'x' ? length : Math.ceil(length / size(unit)));
    const content = { args: text, tool: 'check', result: { text, refs: ['#1', '#2'] } };
    const preview = contentPreview(content);
    if (size(content) <= limit) {
      expect(preview).toBeUndefined();
      continue;
    }
    expect(size(preview)).toBeLessThanOrEqual(limit);
    expect(typeof preview?.args).toBe('string');
    expect(preview?.tool).toBe('check');
    const result = preview?.result as { text: string; refs: string[] } | undefined;
    expect(typeof result?.text).toBe('string');
    expect(result?.refs).toEqual(['#1', '#2']);
    const args = preview!.args as string;
    expect(args.isWellFormed()).toBe(true);
    expect(text.startsWith(args)).toBe(true);
  }
});
