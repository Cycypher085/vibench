import { composePrompt, type Delivered } from '../blocks/attachments.ts';

// Artifacts (kb/plans/coordinator/artifacts.md, D276) and the user's attachments to the Router (9b):
// submit_artifact's description, what it returns and why it refuses; the user's words with the
// placeholders of their attachments replaced by the paths on the device.

export const submitArtifactText =
  'Submit one file for the user to open as an Artifact. Changed source code is not an Artifact. The file is copied as it is now; submitting the same path again adds a version to the same Artifact, even across Workers. Include the version even for the first submission (A5-1). Refer to it by the returned ID in your reply.';

export const artifactParam: Record<'path' | 'title', string> = {
  path: 'Absolute path of the file, or relative to your working directory.',
  title: 'Short title for the user.',
};

export const artifactSubmitted = (id: string, previous?: string) =>
  id + (previous ? '. Updates ' + previous : '') + '. Refer to it by this ID in your reply.';

export type ArtifactRefusal =
  | {
      kind:
        | 'path_not_found'
        | 'not_a_file'
        | 'changed'
        | 'unreachable'
        | 'timeout'
        | 'unreadable'
        | 'home_unknown'
        | 'unavailable';
    }
  | { kind: 'too_large'; maxBytes: number };

export function artifactRefusalText(refusal: ArtifactRefusal): string {
  switch (refusal.kind) {
    case 'path_not_found':
      return 'No file at this path. Check the path and submit again.';
    case 'not_a_file':
      return 'This path is not a regular file. Submit one file at a time.';
    case 'too_large':
      return 'The file is larger than ' + refusal.maxBytes / (1024 * 1024) + ' MiB. Submit a smaller file.';
    case 'changed':
      return 'The file kept changing while it was read. Submit it again once it is written.';
    case 'unreachable':
    case 'timeout':
      // Not "in a while": that brings retries one after another, each waiting up to 30 s, and scheduled ones (rl-att-mcp).
      return 'The file could not be read back from the device. Try once more at most; if it fails again, say so in your reply. Do not schedule a retry.';
    case 'unreadable':
      return 'The file could not be read. Check that it is readable and submit again.';
    case 'home_unknown':
      return 'Use an absolute path instead of ~/.';
    case 'unavailable':
      return 'Artifacts are not available in this Coordinator.';
  }
}

/** One attachment as the device has it: the shape of the sessions package's delivery. */
export type DeliveredAttachment = Omit<Delivered, 'native'>;

/**
 * The user's words as sent to an agent (9b): each `![[name]]` of an attachment becomes `[Image: path]` or
 * `[File: path]`, those not mentioned are listed after the words. Nothing else of the words changes.
 */
export function renderWithAttachments(text: string, delivered: readonly DeliveredAttachment[]): string {
  return composePrompt({ description: text, attachments: delivered.map((file) => ({ ...file, native: false })) }).text;
}
