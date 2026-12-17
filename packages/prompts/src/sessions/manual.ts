import type { Message } from './message.ts';

// The first message of a session the user added (新建会话): what they left in the box, sent exactly as
// written, whatever template drafted it (sessions/drafts.ts). Not the server's words, so no origin.

export interface ManualInput {
  kind: 'manual';
  text: string;
}

export function composeManual(input: ManualInput): Message {
  return { text: input.text, images: [], origin: null };
}
