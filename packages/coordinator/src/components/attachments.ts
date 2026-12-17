import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Tx } from '../host.ts';
import { type AttachmentRow, crdAttachments } from '../schema.ts';

// The attachments of the user's words (9b): their records, in the order they were given. The bytes are
// the host's; the path is filled once the file is on the device.

export function attachmentRows(tx: Tx, coordinatorId: string, seqs: number[]): AttachmentRow[] {
  if (!seqs.length) return [];
  return tx
    .select()
    .from(crdAttachments)
    .where(and(eq(crdAttachments.coordinatorId, coordinatorId), inArray(crdAttachments.entry, seqs)))
    .orderBy(asc(crdAttachments.entry), asc(crdAttachments.position))
    .all();
}
