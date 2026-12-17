import type { QueryKey } from '@tanstack/react-query';
import { api } from '@/app/runtime.ts';
import type { FileRef, FileState } from '@/lib/api/types.ts';
import { queryKeys } from '@/lib/query-keys.ts';

// Where the viewer (FileViewer.tsx's SourceDialog) reads a file from. An issue's files and a
// Coordinator's are stored and served the same way under different addresses; the viewer knows only
// this.

/** A file as the viewer shows it. */
export interface ViewedFile {
  name: string;
  mime: string;
  size: number;
  /** The server keeps its bytes; false when its device is asked first (an issue's bigger files only). */
  stored: boolean;
  path: string | null;
  /** Which version of its artifact an issue's file is. */
  version?: number;
}

export interface FileSource {
  /** Tells one file of the group from another. */
  key: string;
  file: ViewedFile;
  /** The bytes as submitted: an image's `src`, a download, what the hosted page reads. */
  url: string;
  /** An HTML file as a page (`?view=page`). */
  pageUrl: string;
  textKey: QueryKey;
  readText: (limit: number) => Promise<{ text: string; cut: boolean }>;
  /** How it stands on its device now; without it the file is shown as it was submitted, nothing asked. */
  state?: { key: QueryKey; read: () => Promise<FileState> };
  /** Markdown is typeset and a diff coloured. An issue's files are shown as they are written. */
  rich?: boolean;
  /** When its content was cleared (a Coordinator's Artifact): nothing is read, and there is nothing to download. */
  clearedAt?: string | null;
}

/** An issue's file: the addresses and the cache keys its tiles and previews read by. */
export function issueSource(issueId: string, file: FileRef): FileSource {
  return {
    key: file.id,
    file: {
      name: file.name,
      mime: file.mime,
      size: file.size,
      stored: file.stored,
      path: file.path,
      version: file.artifact?.version,
    },
    url: api.fileUrl(issueId, file.id),
    pageUrl: api.pageUrl(issueId, file.id),
    textKey: queryKeys.fileText(issueId, file.id),
    readText: (limit) => api.readFileText(issueId, file.id, limit),
    state: file.stored
      ? undefined
      : { key: queryKeys.fileState(issueId, file.id), read: () => api.fileState(issueId, file.id) },
  };
}

/** A Coordinator's stored file, an Artifact's snapshot or an attachment: its bytes are the server's, its device never asked. */
export function coordinatorSource(
  coordinatorId: string,
  file: { fileId: string; name: string; mime: string; size: number; path?: string; clearedAt?: string | null },
): FileSource {
  return {
    key: file.fileId,
    file: { name: file.name, mime: file.mime, size: file.size, stored: true, path: file.path ?? null },
    url: api.coordinatorFileUrl(coordinatorId, file.fileId),
    pageUrl: api.coordinatorPageUrl(coordinatorId, file.fileId),
    textKey: queryKeys.coordinatorFileText(coordinatorId, file.fileId),
    readText: (limit) => api.readCoordinatorFileText(coordinatorId, file.fileId, limit),
    rich: true,
    clearedAt: file.clearedAt,
  };
}
