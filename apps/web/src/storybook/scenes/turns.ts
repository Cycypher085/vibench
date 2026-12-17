import type { World } from '../fake-server.ts';
import { ago, issue, session, Timeline, world } from '../fixtures.ts';
import { bash, longTurn, opened, scene } from './timeline.ts';

// A session from before claude runs through its turns: at work, done, messages on their way or
// lost, interrupting, and what the web has to cope with (kinds it does not know, a long history,
// long content).

// ---- before claude runs ----

export function draft(): World {
  return world({
    issues: [
      issue({
        updatedAt: ago(300),
        run: {
          status: 'draft',
          session: null,
          extraRequirements: '  测试全部通过，不改动已有的接口  ',
        },
      }),
    ],
  });
}

// ---- claude at work ----

export function working(): World {
  const t = longTurn(opened(new Timeline({ startedAgo: 120 })), ['users', 'sessions', 'projects']).tool(
    'Bash',
    'pnpm test test/issues.test.ts',
    'running',
    bash('pnpm test test/issues.test.ts'),
  );
  return scene({ run: { session: session({ busy: true, lastSeq: t.lastSeq }) } }, t);
}
