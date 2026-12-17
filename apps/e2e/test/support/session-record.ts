import type { Item, SessionRecord } from '../../src/types.ts';

type Start = { kind: 'session_started'; seq: number; nativeId: string; transcriptPath?: string };
type Clear = { kind: 'context_cleared'; seq: number; nativeId: string };
type Request = { kind: 'request'; requestId: string; toolUseId: string };

export type TimelineFixture = Start | Clear | Request;

export function fixtureStart(seq: number, nativeId: string, transcriptPath?: string): Start {
  return { kind: 'session_started', seq, nativeId, ...(transcriptPath === undefined ? {} : { transcriptPath }) };
}

export function fixtureItems(items: readonly object[] | undefined, details: TimelineFixture[] = []): Item[] {
  const timeline = [...(items ?? [])] as Item[];
  let previous: string | undefined;
  for (const entry of details) {
    if (entry.kind === 'request') {
      const index = timeline.findIndex((item) => item.kind === 'request' && item.requestId === entry.requestId);
      const item = timeline[index];
      if (item?.kind === 'request' && item.toolUseId === undefined) timeline[index] = { ...item, toolUseId: entry.toolUseId };
      continue;
    }
    const { kind, seq, nativeId } = entry;
    const existing = timeline.find((item) => item.kind === kind && item.seq === seq);
    const base = { id: -seq, seq, issueItemVersionId: null, sessionId: timeline[0]?.sessionId ?? '', createdAt: '', updatedAt: '' };
    const item = kind === 'session_started' ? { ...base, kind, resumed: previous === nativeId } : { ...base, kind };
    if (existing === undefined) {
      const index = timeline.findIndex((row) => row.seq !== null && row.seq > seq);
      if (index < 0) timeline.push(item);
      else timeline.splice(index, 0, item);
    }
    previous = nativeId;
  }
  return timeline;
}

export function fixtureRecord(details: TimelineFixture[] = []): SessionRecord | undefined {
  const starts = details.filter((entry): entry is Start => entry.kind === 'session_started');
  const latest = details.findLast((entry) => entry.kind !== 'request');
  if (latest === undefined) return undefined;
  return {
    agentSessionId: latest.nativeId,
    transcriptPath: latest.kind === 'session_started' ? (latest.transcriptPath ?? null) : null,
    starts: starts.map((entry) => entry.nativeId),
    launch: {},
  };
}
