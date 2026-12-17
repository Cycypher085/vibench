// Issue attachments: files the user put into a draft's description (`![[name]]`).
// They change only with the draft, like the description. The rules for names and placeholders,
// and the limits, are in @vibench/connection/attachments.

/** An attachment of an issue, oldest first in `Issue.attachments`. */
export interface IssueAttachment {
  /** ii_…, preserved from the original item. */
  id: string;
  /** fil_…: the file is GET /api/issues/:issueId/files/:fileId. */
  fileId: string;
  /** Unique among the issue's attachments; `![[name]]` in the description refers to it. */
  name: string;
  /** What the server took the file for: an image by its first bytes, anything else by its extension. */
  mime: string;
  /** In bytes. */
  size: number;
  /** Pixels, measured by the browser that uploaded an image; null when it could not, and for other files. */
  width: number | null;
  height: number | null;
  createdAt: string;
}

/**
 * POST /api/attachments answers with `{ upload: AttachmentUpload }` (201): the bytes are held for 24
 * hours and become an attachment when an issue is saved with this id in `IssueInput.attachments`.
 */
export interface AttachmentUpload {
  /** upl_… */
  id: string;
  /** The name as the server made it safe (attachmentName), which may differ from the one sent. */
  name: string;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
}
