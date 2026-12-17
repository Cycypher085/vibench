import { MAX_FRAME_BYTES } from '@vibench/protocol';
import { AppError } from '../errors.ts';

/**
 * The most a request body may carry (security review #3). Without a login only the login, pairing and
 * passkey routes read a body, and theirs are a few KiB (a WebAuthn response carries no attestation).
 * With one, the largest thing the Web sends is text the user wrote for an agent, which has to fit in
 * one Dispatcher frame to reach it anyway. A device channel grants upload credit to the same caps
 * (`HttpTunnel`), so no handler is ever handed more than its cap and one byte.
 */
export const BODY_LIMITS = { anonymous: 64 * 1024, authenticated: MAX_FRAME_BYTES } as const;

/**
 * The body as text, read a chunk at a time and never past `limit`: a declared length over it is a 413
 * before anything is read, a body that runs over it is a 413 at the first byte too many. What is left
 * is not read and not cancelled, so a device channel still delivers the 413 before ending the upload.
 */
export async function readBodyText(request: Request, limit: number): Promise<string> {
  return new TextDecoder().decode(await readBodyBytes(request, limit));
}

/** The body's bytes, read the same way as readBodyText. */
export async function readBodyBytes(request: Request, limit: number): Promise<Buffer> {
  const declared = request.headers.get('content-length');
  if (declared !== null && Number(declared) > limit) throw tooLarge();
  if (!request.body) return Buffer.alloc(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      reader.releaseLock();
      throw tooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

function tooLarge(): AppError {
  return new AppError(413, 'request_too_large', '请求内容超过上限');
}
