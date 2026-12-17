// The start of a file read only so far (a text artifact, M3「验收记录」): what the API client reads
// of one, and what the pretend server cuts. Apart, so that the client needs nothing else of lib.

/**
 * The text of a file's first `limit` bytes exactly as written (a byte order mark kept), and whether
 * more follows. A character the limit cuts in two is left out.
 */
export function textOpening(bytes: Uint8Array, limit: number): { text: string; cut: boolean } {
  const cut = bytes.length > limit;
  // Streaming, the decoder holds back the bytes of a character not finished yet.
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(cut ? bytes.subarray(0, limit) : bytes, {
    stream: cut,
  });
  return { text, cut };
}
