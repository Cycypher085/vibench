import { ApiError } from './api/client.ts';
import type { FileRef, FileState } from './api/types.ts';

/**
 * Reading the file answered that there is none: what submitted it was deleted (its batch of
 * artifacts, its session, the plan's version naming it). Any other failure is a fault.
 */
export function fileDeleted(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404 && error.code === 'not_found';
}

/** The Artifact's content was cleared while the page was open (`clearedAt` tells it before anything is read). */
export function fileCleared(error: unknown): boolean {
  return error instanceof ApiError && error.status === 410 && error.code === 'artifact_cleared';
}

// A stored file (kb/docs/server-api.md「文件」): an artifact, evidence, a report or an attachment,
// as the file grid and the viewer show it. A file has no type of its own: what it is in a
// submission is its role, and the page looks at it by its mime alone.

/**
 * How a file is looked at, by its type (the server takes the type from the file's extension): an
 * image, an SVG too, is a thumbnail that opens large; a text, a log, a CSV or a diff (a type only a
 * Coordinator's files have) is read on the page; an
 * HTML page opens in a frame of its own, its scripts kept away from Vibench; a PDF opens in a new
 * tab; anything else can only be downloaded.
 */
export function fileKind(mime: string): 'image' | 'text' | 'page' | 'pdf' | 'other' {
  const type = mime.split(';')[0]!.trim();
  if (['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml'].includes(type)) return 'image';
  if (['text/plain', 'text/markdown', 'application/json', 'text/csv', 'text/x-diff'].includes(type)) return 'text';
  if (type === 'text/html') return 'page';
  return type === 'application/pdf' ? 'pdf' : 'other';
}

/**
 * How a submitted file can be looked at now. One stored when submitted (up to 1 MB) is shown as it
 * was then, whatever the device has. One that was not is read from its device at its path: while
 * the state is read, `reading`; there unchanged, `shown`; changed since, `changed` (what is shown is
 * what it is now); `gone`; its device `offline`; or `unreadable`, as is a state the web does not know.
 */
export function fileStanding(
  file: Pick<FileRef, 'stored'>,
  state: FileState | undefined,
): 'reading' | 'shown' | 'changed' | 'gone' | 'offline' | 'unreadable' {
  if (file.stored) return 'shown';
  if (!state) return 'reading';
  switch (state.state) {
    case 'stored':
    case 'same':
      return 'shown';
    case 'changed':
    case 'gone':
    case 'offline':
    case 'unreadable':
      return state.state;
    default:
      return 'unreadable';
  }
}

/** A file's size, by 1024 as the server's limits count it: one decimal below ten. */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const [value, unit] = bytes < 1024 * 1024 ? [bytes / 1024, 'KB'] : [bytes / (1024 * 1024), 'MB'];
  const shown = value < 10 ? Math.round(value * 10) / 10 : Math.round(value);
  return `${shown} ${unit}`;
}

/** How much of a text file (a report, a log) is read and shown on the page: its first megabyte. */
export const TEXT_LIMIT = 1024 * 1024;
