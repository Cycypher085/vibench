import type { TurnReader } from '../interface.ts';

// What the sessions package reads of agy's messages besides the items. The Dispatcher knows which prompts a turn
// was made of and lists them at its end, so which turn handled an input is never inferred. The reply is the last
// text of the turn: agy does not mark one. Its MCP servers' status is not reported: nothing is checked.

export const agyTurnReader: TurnReader = {
  mcpServer({ name, detail }) {
    if (name !== 'call_mcp_tool' || !isRecord(detail) || !isRecord(detail.input)) return undefined;
    return typeof detail.input.ServerName === 'string' ? detail.input.ServerName : undefined;
  },
  inputIds(event) {
    const params = paramsOf(event, 'vibench/turnEnded');
    if (!params || !Array.isArray(params.inputIds)) return { mentioned: [], inHistory: [] };
    const handled = params.inputIds.filter((id): id is string => typeof id === 'string');
    return { mentioned: handled, inHistory: [], handled };
  },
  reply(event) {
    const update = paramsOf(event, 'session/update')?.update;
    if (!isRecord(update) || update.sessionUpdate !== 'agent_message_chunk' || !isRecord(update.content)) return undefined;
    const { text } = update.content;
    return typeof text === 'string' && text ? { text, final: false } : undefined;
  },
  mcpServers() {
    return undefined;
  },
};

function paramsOf(event: Parameters<TurnReader['reply']>[0], method: string): Record<string, unknown> | undefined {
  if (event.name !== 'session.message' || event.payload.message.method !== method) return undefined;
  const { params } = event.payload.message;
  return isRecord(params) ? params : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
