import type { ApiClient } from '@/lib/api/client.ts';
import type { Stage } from './stage.ts';

/** The push channel's one call: what an open connection pushes the timelines of (Stage keeps the connections). */
export function streamCalls(stage: Stage): Pick<ApiClient, 'changeStreamSessions'> {
  return {
    changeStreamSessions: (streamId, sessionIds) =>
      stage.answer('changeStreamSessions', () => stage.changeStreamSessions(streamId, sessionIds)),
  };
}
