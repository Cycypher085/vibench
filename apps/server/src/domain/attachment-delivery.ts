// Delivering an issue's attachments to the device a session runs on (protocol v12): a copy each
// under the dispatcher's attachment_root, checked by size and sha256, written in chunks only when it
// is not there yet. The server keeps the originals; the copies are what the agent reads.
import { ATTACHMENT_CHUNK_MAX, type ProtocolError } from '@vibench/protocol';
import { and, eq } from 'drizzle-orm';
import { devices, files } from '../db/schema.ts';
import { AppError } from '../errors.ts';
import type { Db } from '../db/client.ts';
import type { DispatcherGateway } from '../gateway/gateway.ts';
import { attachmentFiles } from './issues/attachments.ts';
import { isNativeImage } from '@vibench/sessions';
import type { Delivered } from '@vibench/prompts';

/** An attachment as it is on the device now: what composePrompt of @vibench/prompts writes the placeholders with. */
export type { Delivered };

/** A command of the delivery failed: the dispatcher's error, as it came. */
export class AttachmentDeliveryError extends Error {
  readonly attachment: string;
  readonly error: ProtocolError;
  constructor(attachment: string, error: ProtocolError) {
    super(`${attachment}: ${error.message}`);
    this.attachment = attachment;
    this.error = error;
  }
}

/**
 * Each delivery of one attachment to one device, while it runs: a session start and `vibench issue`
 * asking at once share it instead of writing the same `.part` file twice.
 */
const running = new WeakMap<DispatcherGateway, Map<string, Promise<string>>>();

/** Every attachment of the issue on the device, oldest first. Throws AttachmentDeliveryError at the first that fails. */
export async function deliverAttachments(db: Db, gateway: DispatcherGateway, deviceId: string, issueId: string): Promise<Delivered[]> {
  const delivered: Delivered[] = [];
  for (const file of attachmentFiles(db, issueId)) {
    const path = await deliverFile(db, gateway, deviceId, issueId, file.fileId, file.id);
    delivered.push({ itemId: file.id, name: file.name, mime: file.mime, size: file.size, path, native: isNativeImage(file) });
  }
  return delivered;
}

/** Like deliverAttachments, but each attachment on its own: its path, or why it could not be delivered. */
export async function deliverEach(db: Db, gateway: DispatcherGateway, deviceId: string | null, issueId: string) {
  const results = [];
  for (const file of attachmentFiles(db, issueId)) {
    const outcome = await deliverFile(db, gateway, deviceId, issueId, file.fileId, file.id).then(
      (path) => ({ path, error: null }),
      (error: unknown) => ({ path: null, error: error instanceof AttachmentDeliveryError ? error.error.detail ?? error.error.message : String(error) }),
    );
    results.push({ name: file.name, mime: file.mime, size: file.size, ...outcome });
  }
  return results;
}

/**
 * One file of the issue on the device, for the read commands (a submission's, an artifact's): under
 * its own id (`<attachment_root>/<scope>/<fileId>/<name>`, the scope an Issue's id). An attachment keeps its original ii_ id as the
 * key, where earlier sessions found it (apps/cli/AGENTS.md).
 */
export function deliverFile(db: Db, gateway: DispatcherGateway, deviceId: string | null, issueId: string, fileId: string, keyId = fileId): Promise<string> {
  if (deviceId === null) return Promise.reject(new Error('没有在线的本机设备'));
  const byKey = running.get(gateway) ?? new Map<string, Promise<string>>();
  running.set(gateway, byKey);
  const key = `${deviceId}/${issueId}/${keyId}`;
  const pending = byKey.get(key) ?? deliver(db, gateway, deviceId, issueId, fileId, keyId).finally(() => byKey.delete(key));
  byKey.set(key, pending);
  return pending;
}

async function deliver(db: Db, gateway: DispatcherGateway, deviceId: string, issueId: string, fileId: string, keyId: string): Promise<string> {
  const file = db.select({ name: files.name, path: files.path, mime: files.mime,
    size: files.size, sha256: files.sha256, bytes: files.bytes, deviceId: files.deviceId })
    .from(files).where(and(eq(files.id, fileId), eq(files.issueId, issueId))).get();
  if (!file) throw new AppError(404, 'not_found', '文件不存在');
  const name = file.name;
  if (file.bytes === null) {
    if (file.deviceId !== deviceId) {
      const device = file.deviceId ? db.select().from(devices).where(eq(devices.id, file.deviceId)).get() : null;
      throw new Error(`只有 ${device?.name ?? file.deviceId ?? '原设备'} 上有这个文件`);
    }
    if (!file.path) throw new Error('文件已经改了或不在了');
    const stat = await gateway.sendCommand(deviceId, 'fs.stat', { path: file.path, hash: true });
    if (!stat.ok) {
      if (stat.error.code === 'device_offline') throw new AttachmentDeliveryError(name, stat.error);
      throw new Error('文件已经改了或不在了');
    }
    if (stat.payload.size !== file.size || stat.payload.sha256 !== file.sha256) throw new Error('文件已经改了或不在了');
    return file.path;
  }
  const ref = { scope: issueId, itemId: keyId, name, sha256: file.sha256, size: file.size };
  const stat = await gateway.sendCommand(deviceId, 'attachment.stat', ref);
  if (!stat.ok) throw new AttachmentDeliveryError(name, stat.error);
  if (stat.payload.present) return stat.payload.path;
  const bytes = file.bytes;
  for (let offset = 0; ; offset += ATTACHMENT_CHUNK_MAX) {
    const chunk = bytes.subarray(offset, offset + ATTACHMENT_CHUNK_MAX);
    const written = await gateway.sendCommand(deviceId, 'attachment.write', { ...ref, offset, base64: chunk.toString('base64') });
    if (!written.ok) throw new AttachmentDeliveryError(name, written.error);
    if (written.payload.complete) return written.payload.path;
    if (offset + chunk.length >= file.size)
      throw new AttachmentDeliveryError(name, { code: 'agent_protocol_error', message: 'the last chunk was written but the dispatcher did not complete the file' });
  }
}
