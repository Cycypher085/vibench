import { ATTACHMENT_CHUNK_MAX, ATTACHMENT_IMAGE_MIMES, FS_READ_BYTES_MAX } from '@vibench/protocol';
import { DEFAULTS } from './host.ts';
import type { RunnerError, RunnerResult, SessionRunner } from './runner.ts';

// Files between the host and a device (kb/plans/coordinator/coordinator-interactions.md 「会话包的
// deliverFiles」, artifacts.md 「会话包：statFile、readFile」): put a group of files under the device's
// attachment root, ask what a file there is, read one whole. They touch no session and no table: the
// only things they need are a runner, whether the sessions are closed and the time, so that a session's
// proxy can use them as well. Every result is a value, none throws.

/** Conservative limits shared by hosts composing native image inputs. */
export const NATIVE_IMAGE_MAX_BYTES = 3.75 * 1024 * 1024;
export const NATIVE_IMAGE_MAX_PIXELS = 8000;

export function isNativeImage(file: {
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
}): boolean {
  return (
    (ATTACHMENT_IMAGE_MIMES as readonly string[]).includes(file.mime) &&
    file.size <= NATIVE_IMAGE_MAX_BYTES &&
    file.width !== null &&
    file.height !== null &&
    file.width <= NATIVE_IMAGE_MAX_PIXELS &&
    file.height <= NATIVE_IMAGE_MAX_PIXELS
  );
}

/** What the functions here need of a runner. */
export type DeviceFileRunner = Pick<
  SessionRunner,
  'statAttachment' | 'writeAttachment' | 'statPath' | 'readBytes' | 'online'
>;

export interface FilesEnv {
  runner: DeviceFileRunner;
  /** True once the sessions are closed: a delivery on its way sends nothing more. */
  isClosed(): boolean;
  /** For the deadline of a read. */
  now(): Date;
}

export interface FileError {
  /** The runner's code, or one of this module's: invalid_files, conflict, closed, read_failed, size_mismatch, unreachable, timeout, unreadable, too_large, changed. */
  code: string;
  /** Whether trying again later can work: the device was not there, or did not answer in time. */
  retryable: boolean;
  message: string;
  /** The file (its name) a group failed at. */
  file?: string;
  detail?: string;
}

export type FilesResult<T> = { ok: true; value: T } | { ok: false; error: FileError };

/** A file to put on a device. */
export interface DeliverFile {
  /** The file's own id: one path segment, the directory it goes in. */
  id: string;
  /** One path segment. */
  name: string;
  mime: string;
  size: number;
  /** Lower-case hex. */
  sha256: string;
  /** Called only when the device does not have the file; must give exactly `size` bytes. */
  read(): Uint8Array | Promise<Uint8Array>;
}

/** Where a file is on the device: the same shape as the server's `Delivered` (@vibench/prompts), declared here so the package does not import it. */
export interface DeliveredFile {
  itemId: string;
  name: string;
  mime: string;
  size: number;
  path: string;
  /** Always false: session.send carries no native images, a placeholder becomes the path. */
  native: false;
}

/** Longest a segment is: the device also writes `<name>.part`, and file systems count bytes (the protocol counts characters up to 255). */
const SEGMENT_MAX_BYTES = 240;
const WAIT_OUT = new Set(['dispatcher_offline', 'dispatcher_disconnected', 'command_timeout', 'shutting_down']);
const encoder = new TextEncoder();

const fileError = (code: string, message: string, extra: Partial<FileError> = {}): FileError => ({
  code,
  retryable: WAIT_OUT.has(code),
  message,
  ...extra,
});
const failure = (error: FileError): { ok: false; error: FileError } => ({ ok: false, error });
const closedError = () => failure({ code: 'closed', retryable: true, message: 'the sessions were closed' });

/** The runner's error as ours: its code, and whether it is one to wait out. */
function fromRunner(error: RunnerError): FileError {
  return fileError(error.code, error.message, error.detail === undefined ? {} : { detail: error.detail });
}

/** One path segment: not empty, not `.` or `..`, no `/` or NUL, at most 240 bytes of UTF-8. */
export function isPathSegment(value: string): boolean {
  return (
    value !== '' &&
    value !== '.' &&
    value !== '..' &&
    !value.includes('/') &&
    !value.includes('\u0000') &&
    encoder.encode(value).length <= SEGMENT_MAX_BYTES
  );
}

// --- deliverFiles -------------------------------------------------------------------------------

/** Deliveries running now, by runner (the runner is what is shared), then `<device>/<scope>/<file id>`. */
const running = new WeakMap<
  object,
  Map<string, { env: FilesEnv; file: DeliverFile; result: Promise<FilesResult<string>> }>
>();

/**
 * Puts the files under `<attachment root>/<scope>/<file id>/<name>` on the device, those it does not have
 * with this size and sha256 already. All or nothing for the answer: the first that fails fails the group
 * (error.file is its name), but the ones done stay on the device and are not sent again. Not a session's
 * business: it is not held back while Claude is paused.
 */
export async function deliverFiles(
  env: FilesEnv,
  deviceId: string,
  scope: string,
  files: DeliverFile[],
): Promise<FilesResult<DeliveredFile[]>> {
  const invalid = checkGroup(scope, files);
  if (invalid) return failure(invalid);
  if (files.length === 0) return { ok: true, value: [] };
  if (env.isClosed()) return closedError();
  if (!env.runner.online(deviceId)) return failure(fileError('dispatcher_offline', 'the device is offline'));
  const delivered: DeliveredFile[] = [];
  for (const file of files) {
    const path = await deliverShared(env, deviceId, scope, file);
    if (!path.ok) return failure({ ...path.error, file: file.name });
    delivered.push({
      itemId: file.id,
      name: file.name,
      mime: file.mime,
      size: file.size,
      path: path.value,
      native: false,
    });
  }
  return { ok: true, value: delivered };
}

/** Why the group cannot go out at all, nothing sent. */
function checkGroup(scope: string, files: DeliverFile[]): FileError | undefined {
  const invalid = (message: string, file?: string) =>
    fileError('invalid_files', message, file === undefined ? {} : { file });
  if (!isPathSegment(scope)) return invalid(`the scope is not one path segment: ${JSON.stringify(scope)}`);
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const file of files) {
    if (!isPathSegment(file.id))
      return invalid(`the file id is not one path segment: ${JSON.stringify(file.id)}`, file.name);
    if (!isPathSegment(file.name))
      return invalid(`the file name is not one path segment: ${JSON.stringify(file.name)}`, file.name);
    if (!Number.isInteger(file.size) || file.size < 0)
      return invalid('the size is not a whole number of bytes', file.name);
    if (file.size > DEFAULTS.fileMaxBytes) return invalid(`the file is over ${DEFAULTS.fileMaxBytes} bytes`, file.name);
    if (!/^[a-f0-9]{64}$/.test(file.sha256)) return invalid('the sha256 is not 64 lower-case hex digits', file.name);
    if (ids.has(file.id)) return invalid(`two files have the id ${file.id}`, file.name);
    if (names.has(file.name)) return invalid(`two files have the name ${file.name}`, file.name);
    ids.add(file.id);
    names.add(file.name);
  }
  return undefined;
}

/** One file's delivery, shared with another call for the same (device, scope, file id) that is running; a different file under that id is refused. */
function deliverShared(
  env: FilesEnv,
  deviceId: string,
  scope: string,
  file: DeliverFile,
): Promise<FilesResult<string>> {
  let byKey = running.get(env.runner);
  if (!byKey) {
    byKey = new Map();
    running.set(env.runner, byKey);
  }
  const key = `${deviceId}\n${scope}\n${file.id}`;
  // A delivery of an instance that was closed since ends in `closed`: a new instance on the runner starts its own.
  const other = byKey.get(key);
  if (other && !(other.env !== env && other.env.isClosed())) {
    const same = other.file.name === file.name && other.file.size === file.size && other.file.sha256 === file.sha256;
    if (same) return other.result;
    return Promise.resolve(
      failure(fileError('conflict', `file ${file.id} is being delivered with another name, size or sha256`)),
    );
  }
  const entry = {
    env,
    file,
    result: deliverOne(env, deviceId, scope, file)
      .catch((error: unknown) => failure(fileError('internal_error', 'the delivery failed', { detail: String(error) })))
      .finally(() => {
        if (byKey.get(key) === entry) byKey.delete(key);
      }),
  };
  byKey.set(key, entry);
  return entry.result;
}

/** The path of the file on the device, once it is there. */
async function deliverOne(
  env: FilesEnv,
  deviceId: string,
  scope: string,
  file: DeliverFile,
): Promise<FilesResult<string>> {
  const ref = { scope, itemId: file.id, name: file.name, sha256: file.sha256, size: file.size };
  const done = (path: string): FilesResult<string> => (env.isClosed() ? closedError() : { ok: true, value: path });
  const stat = await env.runner.statAttachment(deviceId, ref);
  if (!stat.ok) return failure(fromRunner(stat.error));
  if (stat.value.present) return done(stat.value.path);
  if (env.isClosed()) return closedError();

  let bytes: Uint8Array;
  try {
    bytes = await file.read();
  } catch (error) {
    return failure(fileError('read_failed', 'the bytes of the file could not be read', { detail: String(error) }));
  }
  if (bytes.length !== file.size)
    return failure(fileError('size_mismatch', `the file is ${bytes.length} bytes, it was said to be ${file.size}`));

  // A chunk from offset 0 drops what an earlier try left. An empty file is one chunk of no bytes.
  for (let offset = 0; ; offset += ATTACHMENT_CHUNK_MAX) {
    if (env.isClosed()) return closedError();
    const chunk = bytes.subarray(offset, offset + ATTACHMENT_CHUNK_MAX);
    const written = await env.runner.writeAttachment(deviceId, { ...ref, offset, bytes: chunk });
    if (!written.ok) return failure(fromRunner(written.error));
    if (written.value.complete) return done(written.value.path);
    if (offset + chunk.length >= file.size)
      return failure(
        fileError('agent_protocol_error', 'the last chunk was written but the device did not complete the file'),
      );
  }
}

// --- statFile, readFile -------------------------------------------------------------------------

/** The error of a read command as the caller is told of it. */
function readError(error: RunnerError): FileError {
  switch (error.code) {
    case 'path_not_found':
    case 'not_a_file':
      return fileError(error.code, error.message);
    case 'dispatcher_offline':
    case 'dispatcher_disconnected':
    case 'shutting_down':
      return {
        code: 'unreachable',
        retryable: true,
        message: error.message,
        detail: `${error.code}: ${error.message}`,
      };
    case 'command_timeout':
      return { code: 'timeout', retryable: true, message: error.message };
    default:
      return {
        code: 'unreadable',
        retryable: false,
        message: error.message,
        detail: `${error.code}: ${error.message}`,
      };
  }
}

const unreachable = () =>
  failure({ code: 'unreachable', retryable: true, message: 'the device is offline' });

/** The size and modification time of a file on the device (no hash: a big file is not read for that). */
export async function statFile(
  env: FilesEnv,
  deviceId: string,
  path: string,
  options: { timeoutMs?: number } = {},
): Promise<FilesResult<{ size: number; modifiedAt: string }>> {
  if (env.isClosed()) return closedError();
  if (!env.runner.online(deviceId)) return unreachable();
  const stat = await env.runner.statPath(deviceId, { path }, options.timeoutMs);
  if (env.isClosed()) return closedError();
  if (!stat.ok) return failure(readError(stat.error));
  return { ok: true, value: { size: stat.value.size, modifiedAt: stat.value.modifiedAt } };
}

export interface FileRead {
  bytes: Uint8Array;
  size: number;
  /** Lower-case hex of the bytes. */
  sha256: string;
  modifiedAt: string;
}

/**
 * A whole file of at most `maxBytes`, read in chunks and checked: the size and time must not move while
 * it is read, and the sha256 the device reports afterwards must be the one of the bytes. When they do not,
 * once more from the start, then `changed`. `deadlineMs` is for all of it; each command gets what is left.
 */
export async function readFile(
  env: FilesEnv,
  deviceId: string,
  path: string,
  options: { maxBytes: number; deadlineMs: number },
): Promise<FilesResult<FileRead>> {
  if (env.isClosed()) return closedError();
  if (!env.runner.online(deviceId)) return unreachable();
  const deadline = env.now().getTime() + options.deadlineMs;
  const budget = <T>(call: (timeoutMs: number) => Promise<RunnerResult<T>>) => within(env, deadline, call);
  let result = await readOnce(env, deviceId, path, options.maxBytes, budget);
  if (!result.ok && result.error.code === 'changed')
    result = await readOnce(env, deviceId, path, options.maxBytes, budget);
  return result;
}

type Budget = <T>(call: (timeoutMs: number) => Promise<RunnerResult<T>>) => Promise<FilesResult<T>>;

/** A command given what is left of the deadline; nothing sent when there is none or the sessions closed. */
async function within<T>(
  env: FilesEnv,
  deadline: number,
  call: (timeoutMs: number) => Promise<RunnerResult<T>>,
): Promise<FilesResult<T>> {
  if (env.isClosed()) return closedError();
  const left = deadline - env.now().getTime();
  if (left <= 0) return failure({ code: 'timeout', retryable: true, message: 'the deadline passed' });
  const result = await call(left);
  if (env.isClosed()) return closedError();
  return result.ok ? result : failure(readError(result.error));
}

async function readOnce(
  env: FilesEnv,
  deviceId: string,
  path: string,
  maxBytes: number,
  budget: Budget,
): Promise<FilesResult<FileRead>> {
  const changed = () =>
    failure({ code: 'changed', retryable: false, message: `${path} changed while it was read` });
  const first = await budget((timeoutMs) => env.runner.statPath(deviceId, { path }, timeoutMs));
  if (!first.ok) return first;
  const { size, modifiedAt } = first.value;
  if (size > maxBytes)
    return failure({ code: 'too_large', retryable: false, message: `${path} is ${size} bytes, over ${maxBytes}` });

  const bytes = new Uint8Array(size);
  for (let offset = 0; offset < size; ) {
    const length = Math.min(FS_READ_BYTES_MAX, size - offset);
    const chunk = await budget((timeoutMs) => env.runner.readBytes(deviceId, { path, offset, length }, timeoutMs));
    if (!chunk.ok) return chunk;
    const got = chunk.value;
    if (got.size !== size || got.modifiedAt !== modifiedAt || got.bytes.length === 0 || got.bytes.length > length)
      return changed();
    bytes.set(got.bytes, offset);
    offset += got.bytes.length;
  }

  const sha256 = await sha256Hex(bytes);
  // Now that the size is known to be fine, the device may hash: the same file, or it changed after the read.
  const last = await budget((timeoutMs) => env.runner.statPath(deviceId, { path, hash: true }, timeoutMs));
  if (!last.ok) return last;
  if (last.value.size !== size || last.value.modifiedAt !== modifiedAt || last.value.sha256 !== sha256)
    return changed();
  return { ok: true, value: { bytes, size, sha256, modifiedAt } };
}

async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
