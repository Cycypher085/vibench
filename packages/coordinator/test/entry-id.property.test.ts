import { expect, it } from '@vibench/test-kit';
import { entryId, entrySeq } from '../src/entry-id.ts';
import { fc } from './support/property.ts';

it('round trips exactly the canonical positive safe entry numbers', () => {
  fc.assert(
    fc.property(fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }), (seq) => {
      expect(entryId(seq)).toBe('E:' + seq);
      expect(entrySeq(entryId(seq))).toBe(seq);
      expect(entrySeq('E:0' + seq)).toBeUndefined();
      expect(entrySeq('#' + seq)).toBeUndefined();
    }),
  );
  for (const bad of ['', 'E:', 'E:0', 'E:-1', 'E:1.0', 'E:1e2', 'E:9007199254740992', 'E:1\n'])
    expect(entrySeq(bad)).toBeUndefined();
});
