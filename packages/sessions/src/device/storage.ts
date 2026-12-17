import type { AgentId } from '@vibench/protocol';

export interface DeviceStorage {
  bytes: number;
  freeBytes: number;
  sessions: Array<{
    id: string;
    agent: AgentId;
    agentSessionId: string | null;
    transcriptPath: string | null;
    eventBytes: number;
    itemBytes: number;
  }>;
}

// The host runs this single read on a separate connection. Count UTF-8 payload bytes for
// attribution, not characters. Indexes and unused space belong to the store as a whole.
export async function deviceStorage(read: (sql: string) => Promise<DeviceStorage>): Promise<DeviceStorage> {
  return read(`SELECT page_count * page_size AS bytes, freelist_count * page_size AS freeBytes,
    (SELECT json_group_array(json_object(
      'id', id, 'agent', agent, 'agentSessionId', agent_session_id, 'transcriptPath', transcript_path,
      'eventBytes', coalesce((SELECT sum(octet_length(payload)) FROM as_events WHERE session_id=s.id),0),
      'itemBytes', coalesce((SELECT sum(octet_length(data)+coalesce(octet_length(detail),0)) FROM as_items WHERE session_id=s.id),0)
    )) FROM as_sessions s) AS sessions
    FROM pragma_page_count, pragma_page_size, pragma_freelist_count`);
}
