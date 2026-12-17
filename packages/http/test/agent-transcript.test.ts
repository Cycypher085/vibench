import { describe, expectTypeOf, it } from '@vibench/test-kit';
import type { AgentMessage, AgentSessionDetail, AgentTurn, AgentUserMessage } from '../src/index.ts';

// What `vibench session <n>` shows of the last turn and `vibench session <n> --transcript` of the whole
// conversation (Issue #104). A turn begins with a message sent to
// the agent; the fields are optional because a server from before them does not send them.

describe('session recall HTTP contract', () => {
  it('names the message sent to the agent', () => {
    expectTypeOf<AgentUserMessage>().toEqualTypeOf<Extract<AgentMessage, { kind: 'user_message' }>>();
  });

  it('gives a session its number of turns and its last turn, both optional for older servers', () => {
    expectTypeOf<AgentSessionDetail['turns']>().toEqualTypeOf<number | undefined>();
    expectTypeOf<AgentSessionDetail['lastTurn']>().toEqualTypeOf<
      { index: number; message: AgentUserMessage; reply: { text: string; at: string } | null } | null | undefined
    >();
  });

  it('gives a whole conversation as turns, each with its messages in order', () => {
    expectTypeOf<AgentTurn>().toEqualTypeOf<{ index: number; messages: AgentMessage[] }>();
  });
});
