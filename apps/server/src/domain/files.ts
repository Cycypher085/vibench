// The file layer (kb/plans/2026-11-10-submission-model/file-layer.md): every stored file, a submission's, an
// artifact's or an attachment's, is a row of files with an id of its own. A file has no type: what
// points at it says what it is, an attachment, an item version or a submission
// (submission_files, with its role). A file goes once nothing points at it any more
// (deleteUnreferencedFiles), whatever deleted what pointed at it.
import type { FileRef } from '@vibench/http';
import { and, eq, inArray, notExists, sql } from 'drizzle-orm';
import { posix } from 'node:path';
import type { Tx } from '../db/client.ts';
import { files, issueAttachments, issueItemVersions, issueItems, submissionFiles } from '../db/schema.ts';
import { newId } from '../ids.ts';
import type { SubmittedFile } from './issue-sessions/submissions.ts';

/** The largest submitted file the server keeps the bytes of; a larger one only its device has. */
export const STORED_FILE_BYTES = 1024 * 1024;

/**
 * What a session can submit, by extension in any case, and the type it is kept and served as: the
 * type the upload claims is not looked at. HTML and SVG are served in an opaque-origin sandbox. The
 * command line checks the same first (apps/cli/src/report-form.ts).
 */
export const FILE_TYPES: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.txt': 'text/plain',
  '.log': 'text/plain',
  '.md': 'text/markdown',
  '.json': 'application/json',
  '.pdf': 'application/pdf',
  '.html': 'text/html',
  '.svg': 'image/svg+xml',
  '.csv': 'text/csv',
};
/** Read as text (fileText): the report's, a plan's or a log's. */
const TEXT_TYPES = new Set(['text/plain', 'text/markdown', 'application/json', 'text/csv']);

/** A file to keep, as it was submitted or attached. */
export interface NewFile {
  /** As it was submitted: an artifact's, where a later file of the same name is its next version. */
  name: string;
  /** Where a submitted file was on its device, absolute; null for an attachment. Only shown. */
  path: string | null;
  mime: string;
  size: number;
  /** null for a submitted file over STORED_FILE_BYTES: only its device has it. */
  bytes: Uint8Array | null;
  sha256: string;
  modifiedAt: string | null;
  deviceId: string | null;
  /** An attachment's image size in pixels, as the uploading browser measured it. */
  width?: number | null;
  height?: number | null;
}

/** A kept file with its bytes: what downloading it gives. */
export interface StoredFile {
  /** Where it was on its device; null for an attachment. */
  path: string | null;
  /** As it was submitted or attached. */
  name: string;
  mime: string;
  size: number;
  bytes: Uint8Array | null;
  sha256: string;
  modifiedAt: string | null;
  deviceId: string | null;
}

/** How a submitted file is kept: the type by its extension, the bytes only up to STORED_FILE_BYTES. */
export function newFile(file: SubmittedFile, deviceId: string): NewFile {
  const bytes = file.size <= STORED_FILE_BYTES ? file.bytes : null;
  return { ...file, deviceId, mime: FILE_TYPES[posix.extname(file.path).toLowerCase()] ?? 'application/octet-stream', bytes };
}

/** Keeps a file of the issue; something has to point at it in the same transaction. Returns its id. */
export function insertFile(tx: Tx, issueId: string, file: NewFile, timestamp: string): string {
  const id = newId('fil');
  tx.insert(files)
    .values({
      id,
      issueId,
      name: file.name,
      mime: file.mime,
      size: file.size,
      sha256: file.sha256,
      bytes: file.bytes === null ? null : Buffer.from(file.bytes),
      deviceId: file.deviceId,
      path: file.path,
      modifiedAt: file.modifiedAt,
      width: file.width ?? null,
      height: file.height ?? null,
      createdAt: timestamp,
    })
    .run();
  return id;
}

/**
 * The files as the web sees them, in the order of the ids, without their bytes. artifact: the
 * artifact version that points at the same file, when one does.
 */
export function fileRefs(tx: Tx, fileIds: string[]): FileRef[] {
  if (fileIds.length === 0) return [];
  const rows = tx
    .select({
      id: files.id,
      name: files.name,
      mime: files.mime,
      size: files.size,
      stored: sql<boolean>`${files.bytes} IS NOT NULL`.mapWith(Boolean),
      deviceId: files.deviceId,
      path: files.path,
      itemId: issueItems.id,
      version: issueItemVersions.version,
    })
    .from(files)
    .leftJoin(issueItemVersions, eq(issueItemVersions.fileId, files.id))
    .leftJoin(issueItems, and(eq(issueItems.id, issueItemVersions.issueItemId), eq(issueItems.type, 'artifact')))
    .where(inArray(files.id, fileIds))
    .all();
  return fileIds.map((id) => {
    const { itemId, version, ...row } = rows.find((r) => r.id === id)!;
    return { ...row, artifact: itemId === null || version === null ? null : { itemId, version } };
  });
}

/**
 * A text file's text exactly as it was submitted, a BOM kept: a report, read for prompts and the
 * command line. null when the server does not keep its bytes, or it is not a text file.
 */
export function fileText(tx: Tx, fileId: string): string | null {
  const file = tx.select({ mime: files.mime, bytes: files.bytes }).from(files).where(eq(files.id, fileId)).get();
  if (!file || file.bytes === null || !TEXT_TYPES.has(file.mime)) return null;
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(file.bytes);
}

/**
 * Deletes only files without an attachment, version or submission. verification:remove (cli/verification-remove.ts) lists the same rows
 * in its preview and deletes them itself.
 */
export function deleteUnreferencedFiles(tx: Tx, issueId: string): void {
  const attachment = tx.select({ id: issueAttachments.id }).from(issueAttachments).where(eq(issueAttachments.fileId, files.id));
  const version = tx.select({ id: issueItemVersions.id }).from(issueItemVersions).where(eq(issueItemVersions.fileId, files.id));
  const submission = tx
    .select({ id: submissionFiles.submissionId })
    .from(submissionFiles)
    .where(eq(submissionFiles.fileId, files.id));
  tx.delete(files)
    .where(and(eq(files.issueId, issueId), notExists(attachment), notExists(version), notExists(submission)))
    .run();
}
