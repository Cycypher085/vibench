import type { World } from '../fake-server.ts';
import { ago, session } from '../fixtures.ts';
import { normalTurn, opened, scene } from './timeline.ts';

/** turns: what went on before the session ended. */
export function ended(turns = normalTurn(opened())): World {
  const t = turns.ended('exited', { exitCode: 0 });
  return scene(
    {
      run: {
        session: session({
          status: 'ended',
          canResume: true,
          exitCode: 0,
          endReason: 'exited',
          lastSeq: t.lastSeq,
          endedAt: ago(5),
        }),
      },
    },
    t,
  );
}
