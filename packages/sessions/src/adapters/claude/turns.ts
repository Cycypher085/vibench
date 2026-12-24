import type { SessionEvent } from '../../runner.ts';
import type { TurnReader } from '../interface.ts';

// What the sessions package reads from claude's messages besides the items. An input's id is the
// uuid claude gives the input (session.send inputId): command_lifecycle carries it as command_uuid,
// the echo of the input as uuid, the turn's messages as user_message_uuid(s). A result lists the
// inputs its turn handled in user_message_uuids (kb/docs/claude-code-behavior.md B2, N8, N9); the SDK
// leaves the field out of a result that failed delivery, one made up after a crash, and the turn claude
// opens itself after a background task (measured, p3 record background). When that turn is empty, view.ts
// makes no turn's end of it (D7): the inputs waiting then are left to the turn that lists them.

type Json = Record<string, unknown>;

export const claudeTurnReader: TurnReader = {
  mcpServer({ name }) {
    return typeof name === 'string' ? /^mcp__(.+?)__/.exec(name)?.[1] : undefined;
  },
  inputIds(event) {
    if (event.name !== 'session.message') return { mentioned: [], inHistory: [] };
    const message = event.payload.message;
    const mentioned = new Set<string>();
    if (message.type === 'command_lifecycle' && typeof message.command_uuid === 'string')
      mentioned.add(message.command_uuid);
    // The SDK marks input echoes with isReplay. Tool results and interrupt notices also have user UUIDs.
    const inHistory: string[] = [];
    if (message.type === 'user' && typeof message.uuid === 'string') {
      mentioned.add(message.uuid);
      if (message.isReplay === true) inHistory.push(message.uuid);
    }
    if (typeof message.user_message_uuid === 'string') mentioned.add(message.user_message_uuid);
    for (const id of strings(message.user_message_uuids)) mentioned.add(id);
    const handled =
      message.type === 'result' && Array.isArray(message.user_message_uuids)
        ? strings(message.user_message_uuids)
        : undefined;
    return { mentioned: [...mentioned], inHistory, ...(handled ? { handled } : {}) };
  },
  reply(event) {
    if (event.name !== 'session.message') return undefined;
    const message: Json = event.payload.message;
    if (message.type !== 'result' || typeof message.result !== 'string') return undefined;
    return { text: message.result, final: true };
  },
  mcpServers(event: SessionEvent) {
    return event.name === 'session.started' ? event.payload.mcpServers : undefined;
  },
};

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
}
