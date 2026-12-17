// attachment.stat / attachment.write (protocol v12): copies of the server's files at
// <attachment_root>/<scope>/<itemId>/<name>. The server keeps the originals and decides what to
// deliver; these copies are not business data, nothing here records or cleans them up.
import { appendFileSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import type { CommandPayload, ResultPayload } from '@vibench/protocol';
import { CommandError } from '../errors.ts';

type Ref = CommandPayload<'attachment.stat'>;

/** Protocol parsing checks each segment already; this makes sure the joined path stays inside the root. */
function attachmentPath(root: string, { scope, itemId, name }: Ref): string {
  const base = resolve(root);
  for (const segment of [scope, itemId, name])
    if (!segment || segment === '.' || segment === '..' || /[/\u0000]/.test(segment))
      throw new CommandError('invalid_command', `not a single path segment: ${JSON.stringify(segment)}`);
  const path = join(base, scope, itemId, name);
  if (!path.startsWith(base + sep)) throw new CommandError('invalid_command', 'attachment path leaves attachment_root');
  return path;
}

async function sha256(path: string): Promise<string> {
  const hasher = new Bun.CryptoHasher('sha256');
  for await (const chunk of Bun.file(path).stream()) hasher.update(chunk);
  return hasher.digest('hex');
}

export async function attachmentStat(payload: Ref, root: string): Promise<ResultPayload<'attachment.stat'>> {
  const path = attachmentPath(root, payload);
  const stat = statSync(path, { throwIfNoEntry: false });
  const present = !!stat?.isFile() && stat.size === payload.size && (await sha256(path)) === payload.sha256;
  return { path, present };
}

export async function attachmentWrite(
  payload: CommandPayload<'attachment.write'>,
  root: string,
): Promise<ResultPayload<'attachment.write'>> {
  const path = attachmentPath(root, payload);
  const part = `${path}.part`;
  const bytes = Buffer.from(payload.base64, 'base64');
  if (payload.offset === 0) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(part, bytes);
  } else {
    const written = statSync(part, { throwIfNoEntry: false })?.size ?? 0;
    if (written !== payload.offset)
      throw new CommandError('invalid_command', `chunk at ${payload.offset} does not continue the ${written} bytes written so far`);
    appendFileSync(part, bytes);
  }
  if (payload.offset + bytes.length < payload.size) return { path, complete: false };
  if (statSync(part).size !== payload.size || (await sha256(part)) !== payload.sha256) {
    rmSync(part, { force: true });
    throw new CommandError('checksum_mismatch', 'the written file does not match the sha256 and size it was sent with');
  }
  renameSync(part, path);
  return { path, complete: true };
}
