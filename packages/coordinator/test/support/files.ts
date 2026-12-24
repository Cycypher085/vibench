import type {
  CoordinatorFiles,
  DeliverableFile,
  DeliveredFile,
  DeviceFiles,
  FileError,
  FilesResult,
} from '../../src/index.ts';

// The device's files and the host's bytes, for the package's tests. FakeDeviceFiles answers like the
// sessions package's deliverFiles, statFile and readFile; a kind of call can be held and let go, or made
// to answer an error, one call at a time.

const sha256 = async (bytes: Uint8Array) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

const RETRYABLE = new Set([
  'dispatcher_offline',
  'dispatcher_disconnected',
  'command_timeout',
  'shutting_down',
  'unreachable',
  'timeout',
]);
const fileError = (code: string, file?: string): FileError => ({
  code,
  retryable: RETRYABLE.has(code),
  message: code,
  ...(file ? { file } : {}),
});

type Kind = 'deliver' | 'stat' | 'read';

export class FakeDeviceFiles implements DeviceFiles {
  /** Files on the device: path → bytes; a directory is a path in dirs. */
  readonly disk = new Map<string, Uint8Array>();
  readonly dirs = new Set<string>();
  /** When a file last changed; any other: after everything the tests' clock comes to. */
  readonly modified = new Map<string, string>();
  readonly calls: { kind: Kind; path?: string; scope?: string; files?: string[]; deadlineMs?: number }[] = [];
  /** What the next calls of a kind answer, first in first out, instead of the disk. */
  private readonly errors: Record<Kind, string[]> = { deliver: [], stat: [], read: [] };
  private readonly held = new Set<Kind>();
  private readonly waiting: { kind: Kind; go: () => void }[] = [];
  private delivered = 0;

  write(path: string, text: string): void {
    this.disk.set(path, new TextEncoder().encode(text));
  }
  fail(kind: Kind, ...codes: string[]): void {
    this.errors[kind].push(...codes);
  }
  hold(kind: Kind): void {
    this.held.add(kind);
  }
  /** Lets the held calls of a kind go on (and new ones not wait). */
  release(kind: Kind): void {
    this.held.delete(kind);
    for (const w of this.waiting.filter((w) => w.kind === kind)) {
      this.waiting.splice(this.waiting.indexOf(w), 1);
      w.go();
    }
  }
  /** The deadline each read was given, in order. */
  deadlines(): number[] {
    return this.calls.filter((c) => c.kind === 'read').map((c) => c.deadlineMs!);
  }
  count(kind: Kind): number {
    return this.calls.filter((c) => c.kind === kind).length;
  }

  /** The next calls of a kind throw instead of answering (a device-files implementation that breaks). */
  private readonly throws: Record<Kind, number> = { deliver: 0, stat: 0, read: 0 };
  throwNext(kind: Kind, times = 1): void {
    this.throws[kind] += times;
  }

  private async gate(kind: Kind): Promise<string | undefined> {
    if (this.throws[kind] > 0) {
      this.throws[kind]--;
      throw new Error(`${kind} broke`);
    }
    if (this.held.has(kind)) await new Promise<void>((go) => this.waiting.push({ kind, go }));
    return this.errors[kind].shift();
  }

  async deliverFiles(
    _deviceId: string,
    scope: string,
    files: DeliverableFile[],
  ): Promise<FilesResult<DeliveredFile[]>> {
    this.calls.push({ kind: 'deliver', scope, files: files.map((f) => f.id) });
    const code = await this.gate('deliver');
    if (code) return { ok: false, error: fileError(code, files[0]?.name) };
    for (const file of files) await file.read();
    this.delivered += files.length;
    return {
      ok: true,
      value: files.map((f) => ({
        itemId: f.id,
        name: f.name,
        mime: f.mime,
        size: f.size,
        path: `/att/${scope}/${f.id}/${f.name}`,
        native: false,
      })),
    };
  }

  async statFile(_deviceId: string, path: string): Promise<FilesResult<{ size: number; modifiedAt: string }>> {
    this.calls.push({ kind: 'stat', path });
    const code = await this.gate('stat');
    if (code) return { ok: false, error: fileError(code) };
    const bytes = this.disk.get(path);
    if (bytes) return { ok: true, value: { size: bytes.length, modifiedAt: this.modified.get(path) ?? '2026-12-08T00:00:00.000Z' } };
    return { ok: false, error: fileError(this.dirs.has(path) ? 'not_a_file' : 'path_not_found') };
  }

  async readFile(
    _deviceId: string,
    path: string,
    options: { maxBytes: number; deadlineMs: number },
  ): Promise<FilesResult<{ bytes: Uint8Array; size: number; sha256: string; modifiedAt: string }>> {
    this.calls.push({ kind: 'read', path, deadlineMs: options.deadlineMs });
    const code = await this.gate('read');
    if (code) return { ok: false, error: fileError(code) };
    const bytes = this.disk.get(path);
    if (!bytes) return { ok: false, error: fileError(this.dirs.has(path) ? 'not_a_file' : 'path_not_found') };
    if (bytes.length > options.maxBytes) return { ok: false, error: fileError('too_large') };
    return {
      ok: true,
      value: { bytes, size: bytes.length, sha256: await sha256(bytes), modifiedAt: this.modified.get(path) ?? '2026-12-08T00:00:00.000Z' },
    };
  }
}

/** The host's bytes: in memory, by id. */
export class FakeFiles implements CoordinatorFiles {
  readonly stored = new Map<string, { coordinatorId: string; name: string; mime: string; bytes: Uint8Array }>();
  /** The next put throws (a host that cannot write). */
  broken = false;
  private next = 0;

  put(_tx: unknown, coordinatorId: string, file: { name: string; bytes: Uint8Array; mime?: string }) {
    if (this.broken) throw new Error('cannot keep the bytes');
    const id = `cfl_${++this.next}`;
    const mime =
      file.mime ??
      (file.name.endsWith('.html') ? 'text/html' : file.name.endsWith('.png') ? 'image/png' : 'text/plain');
    this.stored.set(id, { coordinatorId, name: file.name, mime, bytes: file.bytes });
    return { id, mime };
  }
  read(coordinatorId: string, fileId: string): Uint8Array | undefined {
    const file = this.stored.get(fileId);
    return file?.coordinatorId === coordinatorId ? file.bytes : undefined;
  }
  /** Bytes as an upload left them: the host moves these into its table when the user's words take them. */
  keep(coordinatorId: string, name: string, text: string) {
    const bytes = new TextEncoder().encode(text);
    const { id, mime } = this.put(null, coordinatorId, { name, bytes });
    return { fileId: id, name, mime, size: bytes.length, sha256: '0'.repeat(64), width: null, height: null };
  }
}
