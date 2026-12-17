import { createHash } from 'node:crypto';
import type { Stats } from 'node:fs';
import { open, type FileHandle } from 'node:fs/promises';

/** How much of the file is read at a time, for the hash and for the body. */
const CHUNK = 256 * 1024;

/**
 * A binary handed out to a device (the dispatcher, the command line): read from its file as it is sent, not held
 * in memory (64 MB each; on Bun a request's copy stayed in the Server's RSS). X-Vibench-Sha256 is of the file as it
 * was opened for the hash; the body is read later, from the same file, and is cut short with an error if the file
 * is no longer that one (replaced, rewritten), so a client's checksum fails rather than passing other bytes. An
 * installed version's binaries are not rewritten in place; a checkout's may be by a build.
 *
 * A HEAD gets the same headers and no body. A body is never left holding its file: Bun closes a file handle it
 * collects open with an uncaught error, which exited the Server after a HEAD (rl-p5-dl2).
 */
export async function binaryResponse(
  path: string,
  headers: Record<string, string>,
  method = 'GET',
): Promise<Response> {
  const { sha256, stats } = await hashFile(path);
  return new Response(method === 'HEAD' ? null : fileStream(path, stats), {
    headers: { ...headers, 'Content-Length': String(stats.size), 'X-Vibench-Sha256': sha256 },
  });
}

async function hashFile(path: string): Promise<{ sha256: string; stats: Stats }> {
  const handle = await open(path, 'r');
  try {
    const stats = await handle.stat();
    const hash = createHash('sha256');
    const buffer = Buffer.allocUnsafe(CHUNK);
    for (let position = 0; position < stats.size; ) {
      const { bytesRead } = await handle.read(buffer, 0, CHUNK, position);
      if (bytesRead === 0) break;
      hash.update(buffer.subarray(0, bytesRead));
      position += bytesRead;
    }
    return { sha256: hash.digest('hex'), stats };
  } finally {
    await handle.close();
  }
}

function sameFile(a: Stats, b: Stats): boolean {
  return a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeMs === b.mtimeMs;
}

interface OpenFile {
  handle?: FileHandle;
}

/** A body dropped part-way, neither read to the end nor cancelled, has its file closed when it is collected. */
const dropped = new FinalizationRegistry<OpenFile>((file) => void file.handle?.close().catch(() => undefined));

/**
 * The file's bytes, opened when first read, closed at the end, on an error or on cancel. highWaterMark 0: Bun
 * pulls a stream once as soon as a Response is made from it, and Hono makes the GET response for a HEAD and drops it.
 */
function fileStream(path: string, expected: Stats): ReadableStream<Uint8Array> {
  const file: OpenFile = {};
  let position = 0;
  const finish = async () => {
    const handle = file.handle;
    file.handle = undefined;
    dropped.unregister(file);
    await handle?.close();
  };
  const next = async (controller: ReadableStreamDefaultController<Uint8Array>) => {
    if (position >= expected.size) {
      await finish();
      return controller.close();
    }
    if (!file.handle) {
      file.handle = await open(path, 'r');
      dropped.register(stream, file, file);
      if (!sameFile(await file.handle.stat(), expected)) {
        await finish();
        return controller.error(new Error(`${path} changed after its checksum was taken`));
      }
    }
    const buffer = Buffer.allocUnsafe(Math.min(CHUNK, expected.size - position));
    const { bytesRead } = await file.handle.read(buffer, 0, buffer.length, position);
    if (bytesRead === 0) {
      await finish();
      return controller.error(new Error(`${path} got shorter while it was being sent`));
    }
    position += bytesRead;
    controller.enqueue(buffer.subarray(0, bytesRead));
  };
  const stream: ReadableStream<Uint8Array> = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        try {
          await next(controller);
        } catch (error) {
          await finish();
          throw error;
        }
      },
      cancel: finish,
    },
    { highWaterMark: 0 },
  );
  return stream;
}
