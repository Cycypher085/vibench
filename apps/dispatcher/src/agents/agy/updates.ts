// What of agy's session/update goes into the session's events. Every reported message is a row of the device
// store, so the pieces of one text become one message, and what nothing reads is left out.
import type { JsonObject } from '@vibench/protocol';
import { lineChanges } from './line-changes.ts';

/** The longest text of a tool's input or output that is kept. */
const MAX_TOOL_TEXT = 64 * 1024;

/** agy tells of an upstream error it retries in the text itself, a line of its own. */
const RETRY_LINE = /^⚠ API error \(attempt.*(?:\n|$)/gm;

export class UpdateFilter {
  private text = '';
  private messageId?: string;
  /** The last text reported since clearLastText: a turn's reply, or the reason agy could not go on. */
  lastText?: string;

  constructor(
    private readonly report: (update: JsonObject) => void,
    /** A line agy wrote about an upstream error that it retries; not part of the reply. */
    private readonly retrying: (line: string) => void,
  ) {}

  take(update: JsonObject): void {
    switch (update.sessionUpdate) {
      case 'agent_message_chunk': {
        const content = update.content as JsonObject | undefined;
        if (content?.type !== 'text' || typeof content.text !== 'string') return this.pass(update);
        const id = typeof update.messageId === 'string' ? update.messageId : undefined;
        if (id !== this.messageId) this.flush();
        this.messageId = id;
        this.text += content.text;
        return;
      }
      case 'tool_call':
        return this.pass(toolUpdate(update));
      case 'tool_call_update':
        if (update.status === 'completed' || update.status === 'failed') this.pass(toolUpdate(update));
        return;
      case 'usage_update':
        return this.pass(update);
      // Thoughts, the list of commands, the title and the settings: nothing reads them.
    }
  }

  /** The text so far is whole: another message follows, or the turn is over. */
  flush(): void {
    const text = this.text.replace(RETRY_LINE, (line) => {
      this.retrying(line.trim());
      return '';
    });
    const messageId = this.messageId;
    this.text = '';
    this.messageId = undefined;
    if (!text.trim()) return;
    this.lastText = text;
    this.report({
      sessionUpdate: 'agent_message_chunk',
      content: { type: 'text', text },
      ...(messageId !== undefined && { messageId }),
    });
  }

  private pass(update: JsonObject): void {
    this.flush();
    this.report(update);
  }
}

/** args is agy's copy of rawInput; a diff carries both whole files, of which the number of changed lines is kept. */
function toolUpdate({ args, ...update }: JsonObject): JsonObject {
  const cut = { any: false };
  const raw = (update.rawInput ?? args) as JsonObject | undefined;
  const meta = raw?.ArtifactMetadata as JsonObject | undefined;
  const plan = update.name === 'write_file' && meta?.UserFacing === true && meta.RequestFeedback === true;
  const kept = shorten(
    {
      ...update,
      ...(raw !== undefined && { rawInput: plan ? { ...raw, Content: '' } : raw }),
      ...(Array.isArray(update.content) && { content: update.content.map(withoutTexts) }),
    },
    cut,
  ) as JsonObject;
  if (plan && raw) (kept.rawInput as JsonObject).Content = raw.Content;
  return cut.any ? { ...kept, truncated: true } : kept;
}

function withoutTexts(entry: JsonObject): JsonObject {
  if (entry?.type !== 'diff') return entry;
  const { oldText, newText, ...diff } = entry;
  return { ...diff, ...lineChanges(textOf(oldText), textOf(newText)) };
}

function shorten(value: unknown, cut: { any: boolean }): unknown {
  if (typeof value === 'string') {
    if (value.length <= MAX_TOOL_TEXT) return value;
    cut.any = true;
    return value.slice(0, MAX_TOOL_TEXT).replace(/[\uD800-\uDBFF]$/, '');
  }
  if (Array.isArray(value)) return value.map((entry) => shorten(entry, cut));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, shorten(entry, cut)]));
}

const textOf = (value: unknown) => (typeof value === 'string' ? value : '');
