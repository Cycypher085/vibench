// Issue attachments (kb/plans/2026-11-04-issue-attachments.md): the files of a draft's description.
// Uploads are held for a day. Saving a draft binds them in issue_attachments.
// Names and limits follow @vibench/connection/attachments.
import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import type { AttachmentUpload, IssueAttachment } from '@vibench/http';
import { ATTACHMENT_IMAGE_MIMES } from '@vibench/protocol';
import { ATTACHMENT_MAX_BYTES, ATTACHMENTS_PER_ISSUE, attachmentName } from '@vibench/connection/attachments';
import { and, eq, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import type { Tx } from '../../db/client.ts';
import { attachmentUploads, files, issueAttachments } from '../../db/schema.ts';
import { AppError } from '../../errors.ts';
import { newId } from '../../ids.ts';
import { deleteUnreferencedFiles, FILE_TYPES, insertFile } from '../files.ts';

/** How long an upload waits for the issue it was made for to be saved. */
export const UPLOAD_HELD_MS = 24 * 60 * 60 * 1000;

// Allow two issues' worth of filenames, or one issue filled with maximum-size files.
export const STAGED_MAX_COUNT = 2 * ATTACHMENTS_PER_ISSUE;
export const STAGED_MAX_BYTES = ATTACHMENTS_PER_ISSUE * ATTACHMENT_MAX_BYTES;

export interface UploadInput {
  ownerId: string;
  /** As the browser named the file; made safe here. */
  name: string;
  bytes: Buffer;
  /** Measured by the browser; kept for images only. */
  width: number | null;
  height: number | null;
}

export interface UploadAccess {
  ownerId: string;
  /** Only the original Issue forms accepted uploads before API 62 recorded their owner. */
  allowLegacyUnowned?: true;
}

/** An attachment with what checking a copy of it needs. */
export interface AttachmentFile extends IssueAttachment {
  sha256: string;
}

/** Holds the bytes until an issue is saved with the id; uploads older than a day are dropped first. */
export function stageUpload(tx: Tx, input: UploadInput, now: Date): AttachmentUpload {
  tx.delete(attachmentUploads)
    .where(lt(attachmentUploads.createdAt, heldSince(now)))
    .run();
  const usage = tx.select({
    count: sql<number>`count(*)`,
    bytes: sql<number>`coalesce(sum(${attachmentUploads.size}), 0)`,
  }).from(attachmentUploads).where(eq(attachmentUploads.ownerId, input.ownerId)).get()!;
  if (usage.count >= STAGED_MAX_COUNT || usage.bytes + input.bytes.length > STAGED_MAX_BYTES) {
    throw new AppError(429, 'upload_limit',
      `暂存附件最多 ${STAGED_MAX_COUNT} 个、共 ${STAGED_MAX_BYTES / 1024 / 1024} MiB。保存 Issue 绑定附件后可继续上传，未绑定的附件暂存 24 小时。`);
  }
  const name = attachmentName(input.name);
  const mime = attachmentMime(name, input.bytes);
  const image = isImageMime(mime);
  const row = {
    id: newId('upl'),
    ownerId: input.ownerId,
    name,
    mime,
    size: input.bytes.length,
    sha256: createHash('sha256').update(input.bytes).digest('hex'),
    bytes: input.bytes,
    width: image ? input.width : null,
    height: image ? input.height : null,
    createdAt: now.toISOString(),
  };
  tx.insert(attachmentUploads).values(row).run();
  return { id: row.id, name, mime, size: row.size, width: row.width, height: row.height };
}

/**
 * Makes `ids` the issue's complete list of attachments: its own (ii_…) stay, uploads (upl_…) become
 * new ones after them in the order given, and the rest are deleted with their files.
 * Refused as a whole (409 attachments_invalid) when an id is unknown, expired or another issue's, or
 * names clash, or there would be too many. The names before and after, oldest first.
 */
export function bindAttachments(
  tx: Tx,
  issueId: string,
  ids: string[],
  now: Date,
  access: UploadAccess,
): { before: string[]; after: string[]; changed: boolean } {
  const existing = attachmentsOf(tx, [issueId]).get(issueId) ?? [];
  const before = existing.map((attachment) => attachment.name);
  if (new Set(ids).size !== ids.length) throw invalid('同一个附件出现了两次');
  if (ids.length > ATTACHMENTS_PER_ISSUE) throw invalid(`一个 Issue 最多 ${ATTACHMENTS_PER_ISSUE} 个附件`);
  const kept = existing.filter((attachment) => ids.includes(attachment.id));
  const uploadIds = ids.filter((id) => !kept.some((attachment) => attachment.id === id));
  for (const id of uploadIds)
    if (!id.startsWith('upl_')) throw invalid(id.startsWith('ii_') ? '附件不属于这个 Issue' : `不认识的附件：${id}`);
  const uploads = stagedUploads(tx, uploadIds, now, access);
  const after = [...kept.map((attachment) => attachment.name), ...uploads.map((upload) => upload.name)];
  const clash = after.find((name, index) => after.indexOf(name) !== index);
  if (clash !== undefined) throw invalid(`附件重名：${clash}`);

  const removed = existing.filter(attachment => !kept.includes(attachment)).map(attachment => attachment.id);
  if (removed.length) {
    tx.delete(issueAttachments).where(inArray(issueAttachments.id, removed)).run();
    deleteUnreferencedFiles(tx, issueId);
  }
  const timestamp = now.toISOString();
  for (const upload of uploads) {
    const fileId = insertFile(
      tx,
      issueId,
      {
        name: upload.name,
        path: null,
        mime: upload.mime,
        size: upload.size,
        sha256: upload.sha256,
        bytes: upload.bytes,
        deviceId: null,
        modifiedAt: null,
        width: upload.width,
        height: upload.height,
      },
      timestamp,
    );
    tx.insert(issueAttachments)
      .values({ id: newId('ii'), issueId, name: upload.name, fileId, createdAt: timestamp })
      .run();
  }
  consumeUploads(tx, uploadIds);
  return { before, after, changed: removed.length > 0 || uploads.length > 0 };
}

function attachmentRows(tx: Tx, issueIds: string[]) {
  if (!issueIds.length) return [];
  return tx.select({
    issueId: issueAttachments.issueId,
    id: issueAttachments.id,
    fileId: issueAttachments.fileId,
    name: issueAttachments.name,
    mime: files.mime,
    size: files.size,
    sha256: files.sha256,
    width: files.width,
    height: files.height,
    createdAt: issueAttachments.createdAt,
  })
    .from(issueAttachments)
    .innerJoin(files, eq(files.id, issueAttachments.fileId))
    .where(inArray(issueAttachments.issueId, issueIds))
    .orderBy(issueAttachments.createdAt, sql`${issueAttachments}.rowid`)
    .all();
}

/** The attachments of each issue, oldest first, in one read. */
export function attachmentsOf(tx: Tx, issueIds: string[]): Map<string, IssueAttachment[]> {
  const result = new Map<string, IssueAttachment[]>();
  for (const { issueId, sha256: _sha256, ...attachment } of attachmentRows(tx, issueIds)) {
    const group = result.get(issueId) ?? [];
    group.push(attachment);
    result.set(issueId, group);
  }
  return result;
}

/** The issue's attachments with their checksums, oldest first. */
export function attachmentFiles(tx: Tx, issueId: string): AttachmentFile[] {
  return attachmentRows(tx, [issueId]).map(({ issueId: _issueId, ...row }) => row);
}

function isImageMime(mime: string): mime is (typeof ATTACHMENT_IMAGE_MIMES)[number] {
  return (ATTACHMENT_IMAGE_MIMES as readonly string[]).includes(mime);
}

/**
 * PNG, JPEG, GIF and WebP by their first bytes: Claude refuses a whole request whose image is not
 * what its media type says. Anything else by its extension, where an image extension on bytes that
 * are not that image is taken for an unknown file.
 */
export function attachmentMime(name: string, bytes: Buffer): string {
  const sniffed = sniffImage(bytes);
  if (sniffed) return sniffed;
  const byExtension = FILE_TYPES[posix.extname(name).toLowerCase()];
  return byExtension === undefined || isImageMime(byExtension) ? 'application/octet-stream' : byExtension;
}

function sniffImage(bytes: Buffer): string | null {
  const starts = (prefix: number[], at = 0) => prefix.every((byte, index) => bytes[at + index] === byte);
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (starts([0xff, 0xd8, 0xff])) return 'image/jpeg';
  const ascii = (start: number, end: number) => bytes.subarray(start, end).toString('latin1');
  if (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a') return 'image/gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export function stagedUploads(tx: Tx, ids: readonly string[], now: Date, access: UploadAccess) {
  if (!ids.length) return [];
  const found = tx.select().from(attachmentUploads).where(and(
    inArray(attachmentUploads.id, [...ids]), gte(attachmentUploads.createdAt, heldSince(now)),
    or(eq(attachmentUploads.ownerId, access.ownerId), access.allowLegacyUnowned ? isNull(attachmentUploads.ownerId) : undefined),
  )).all();
  if (found.length !== ids.length) throw invalid('有附件的上传已过期或不存在，请重新添加');
  return ids.map(id => found.find(row => row.id === id)!);
}

export function consumeUploads(tx: Tx, ids: readonly string[]) {
  if (ids.length) tx.delete(attachmentUploads).where(inArray(attachmentUploads.id, [...ids])).run();
}

function heldSince(now: Date): string {
  return new Date(now.getTime() - UPLOAD_HELD_MS).toISOString();
}

function invalid(message: string): AppError {
  return new AppError(409, 'attachments_invalid', message);
}
