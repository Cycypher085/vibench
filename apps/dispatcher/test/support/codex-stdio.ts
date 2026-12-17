// A real pipe producer: no transport framing or JSON parser is reused here.
import { writeSync } from 'node:fs';

export function outputFrame(index: number) {
  return { method: 'item/completed', params: { item: {
    type: 'commandExecution', id: `command-${index}`,
    aggregatedOutput: `${'中文😀\\n\r\n'.repeat(6000)}before\u2028middle\u2029after-${index}`,
  } } };
}

if (import.meta.main) {
  const mode = process.argv[2];
  if (mode === 'fragmented') {
    const bytes = Buffer.from(JSON.stringify(outputFrame(0)) + '\r\n');
    const split = bytes.indexOf(Buffer.from('😀')) + 1;
    for (const part of [bytes.subarray(0, split), bytes.subarray(split, split + 1), bytes.subarray(split + 1, -1), bytes.subarray(-1)]) {
      writeSync(1, part);
      await Bun.sleep(15);
    }
  } else if (mode === 'burst') {
    // Multiple commands complete in the same tick, multiplexed on one stdout.
    await Promise.all(Array.from({ length: 12 }, (_, i) => Bun.sleep(i % 3).then(() => {
      writeSync(1, JSON.stringify(outputFrame(i)) + '\n');
    })));
  } else if (mode === 'truncated') {
    writeSync(1, '{"method":"secret-content');
    process.exit(0);
  } else {
    writeSync(1, JSON.stringify(outputFrame(0)) + '\n');
  }
  writeSync(1, '{"id":1,"result":{"ok":true}}\n');
  // Keep the process alive until the transport explicitly disposes it.
  setInterval(() => {}, 1000);
}
