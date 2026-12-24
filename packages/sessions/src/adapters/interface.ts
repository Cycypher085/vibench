import type { AgentId } from '@vibench/protocol';
import type { SessionEvent } from '../runner.ts';
import type { DerivedView, ViewContext } from '../items.ts';

// The half of an agent's adapter that reads: an event into items and flags (deriveView), the agent's
// quota (readQuota). Moved from the server's agents/interface.ts (kb/plans/coordinator/adapter-move.md),
// whose AgentAdapter extends it with answering the agent.

export interface QuotaObservation {
  window: string;
  status: string | null;
  usedPercent: number | null;
  resetsAt: string | null;
}
/**
 * What a tool call says about the files a session worked on: the paths it wrote or edited, the text of
 * each command it ran, where a path may appear, and the files it opened for the Agent to look at.
 */
export interface FileTraces {
  paths: string[];
  commands: string[];
  opened: string[];
}
/** What an agent's stored tool calls say of what it saw (seen.ts), by the names it gives its tools. */
export interface CallReader {
  fileTraces(name: string, input: Record<string, unknown>): FileTraces;
  /** The tools whose calls open a file (fileTraces gives which). */
  readonly opens: readonly string[];
  /** The tools that may hand work to other Agents, whose own calls are in no item. */
  readonly delegates: readonly string[];
  /** The tools that answer with what the Agent wrote itself. */
  readonly writes: readonly string[];
  /** Stands in a result's text for a picture that was in it. */
  readonly picture: string;
  /** Of a delegates call: false when its result shows that the Agent does the work itself. Without it, true. */
  delegated?(name: string, result: string): boolean;
  /** What of a result's text the tool put out; without it, all of it. */
  output?(name: string, result: string): string;
}
export interface ViewAdapter {
  readQuota?(event: SessionEvent): QuotaObservation[];
  readonly agent: AgentId;
  deriveView(event: SessionEvent, context: ViewContext): DerivedView;
}

/** A piece of a turn's final reply: claude's result text; a Codex agentMessage, final when it is the final_answer. */
export interface ReplyPiece {
  text: string;
  final: boolean;
}

/**
 * What the sessions package reads from an agent's native messages besides the items
 * (kb/plans/coordinator/sessions-package.md「每条输入有自己的 ID」「回复全文」「MCP」).
 */
export interface TurnReader {
  /** Server of a stored tool_call item (with detail), absent for built-in tools. */
  mcpServer?(item: Record<string, unknown>): string | undefined;
  /**
   * mentioned: the input ids (session.send inputId) the message carries, proof the harness took
   * them. handled: the inputs a turn's end lists as handled by that turn; absent when the message
   * lists none, which is not an empty list. inHistory: mentioned ids this message proves entered the history.
   */
  inputIds(event: SessionEvent): { mentioned: string[]; inHistory: string[]; handled?: string[] };
  /** The piece of the turn's reply the event brings; agentSessionId: Codex's thread, others' messages are skipped. */
  reply(event: SessionEvent, agentSessionId?: string | null): ReplyPiece | undefined;
  /** session.started's MCP servers and whether each is connected; undefined when the agent cannot tell. */
  mcpServers(event: SessionEvent): { name: string; status: string }[] | undefined;
}
