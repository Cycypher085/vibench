import type { HerdrStateMessage } from '@vibench/protocol';

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('invalid herdr snapshot object');
  return value as Record<string, unknown>;
}
function text(value: unknown): string {
  if (typeof value !== 'string') throw new TypeError('invalid herdr snapshot string');
  return value;
}
function id(value: unknown): string {
  const result = text(value);
  if (!result) throw new TypeError('empty herdr snapshot id');
  return result;
}
function integer(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) throw new TypeError('invalid herdr snapshot integer');
  return value;
}
function rows(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) throw new TypeError('invalid herdr snapshot array');
  return value.map(object);
}

/** Copies only the fields we consume. Unknown agent kinds and states remain untouched. */
export function normalize(response: unknown): Pick<HerdrStateMessage, 'workspaces' | 'tabs' | 'agents'> {
  const snapshot = object(object(response).snapshot);
  const sizes = new Map<string, { cols: number; rows: number }>();
  if (Array.isArray(snapshot.layouts)) for (const layout of snapshot.layouts) {
    if (!Array.isArray(layout?.panes)) continue;
    for (const pane of layout.panes) {
      const rect = pane?.rect;
      if (typeof pane?.pane_id === 'string' && Number.isSafeInteger(rect?.width) && rect.width > 1 && Number.isSafeInteger(rect?.height) && rect.height > 0)
        sizes.set(pane.pane_id, { cols: rect.width - 1, rows: rect.height });
    }
  }
  return {
    workspaces: rows(snapshot.workspaces).map((w) => ({ id: id(w.workspace_id), number: integer(w.number), label: text(w.label) }))
      .sort((a, b) => a.number - b.number),
    tabs: rows(snapshot.tabs).map((t) => ({ id: id(t.tab_id), workspaceId: id(t.workspace_id), label: text(t.label) })),
    agents: rows(snapshot.agents).map((a) => ({
      ...(sizes.has(a.pane_id as string) && { size: sizes.get(a.pane_id as string)! }),
      paneId: id(a.pane_id), workspaceId: id(a.workspace_id), tabId: id(a.tab_id),
      agent: text(a.agent), status: text(a.agent_status),
      ...(a.name != null && { name: text(a.name) }),
      ...(a.terminal_title_stripped != null && { title: text(a.terminal_title_stripped) }),
      ...(a.cwd != null && { cwd: text(a.cwd) }),
      ...(a.state_change_seq != null && { stateChangeSeq: integer(a.state_change_seq) }),
      ...(a.completion_seq != null && { completionSeq: integer(a.completion_seq) }),
    })),
  };
}
