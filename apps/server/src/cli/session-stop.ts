import { resolve } from 'node:path';
import { stopSession } from './stop-session.ts';

try {
  const [sessionId, ...flags] = process.argv.slice(2);
  if (!sessionId || sessionId.startsWith('-') || (flags.length && (flags.length !== 2 || flags[0] !== '--db' || !flags[1] || flags[1].startsWith('-'))))
    throw new Error('用法：pnpm session:stop <sessionId> [--db <路径>]');
  const path = resolve(flags[1] ?? process.env.VIBENCH_DB_PATH ?? 'data/dev.sqlite');
  await stopSession(sessionId, path);
  console.log(`已停止会话 ${sessionId}；保留历史和 Issue。`);
} catch (error) {
  console.error('session:stop: ' + (error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
}
