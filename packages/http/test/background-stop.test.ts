import { describe, expectTypeOf, it } from '@vibench/test-kit';
import type { AttentionReason, Session } from '../src/index.ts';

// A session whose background tasks the server stopped after the time limit
// (kb/plans/2026-11-19-background-stop-not-attention.md): a fact of the session, not a reason to wait.

describe('background stop HTTP contract', () => {
  it('gives when, after how many minutes and which tasks, null when there is none', () => {
    expectTypeOf<Session['backgroundStop']>().toEqualTypeOf<{
      at: string;
      minutes: number | null;
      tasks: { taskId: string; description: string }[];
    } | null>();
  });

  it('is no attention reason', () => {
    expectTypeOf<'background_stopped'>().not.toExtend<AttentionReason>();
  });
});
