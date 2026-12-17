import type { MessageOrigin, PromptSegment } from '@vibench/http';
import type { SessionImage } from '@vibench/protocol';

/**
 * The first message of a session: its text, the images that go along natively (in the order of their
 * numbers, only an initial session's attachments), and who made it when the user did not write it as
 * it stands (null: the user's own words, or the Reporter's prompt, which no timeline shows).
 */
export interface Message {
  text: string;
  images: SessionImage[];
  origin: MessageOrigin | null;
  /** The text in pieces, where it is a prompt filled in once (sessions that dialogs preview and drafts); joined they are the text. */
  segments?: PromptSegment[];
  /** Only where the user can change the text before it is sent (merge, rebase): whether what they sent differs from the rendered prompt. */
  edited?: boolean;
}
