import type { ItemDetail } from '@/lib/api/types.ts';
import { fixtureWaiting, type World } from '../fake-server.ts';
import { ago, issue, LOGIN_TASK, REPO, session, Timeline, world } from '../fixtures.ts';
import type { IssueChanges } from '../issue-changes.ts';

// What the scenes share: the details of tool calls, the turns claude goes through, how a scene's
// issue and session go on the pretend server, and the session after a restart of the dispatcher.

export const read = (path: string, text: string): ItemDetail => ({
  input: { file_path: path },
  result: { text, truncated: false },
});
export const bash = (command: string, text?: string): ItemDetail => ({
  input: { command, description: 'Run the tests' },
  ...(text === undefined ? {} : { result: { text, truncated: false } }),
});

const AUTH_TS =
  '1\timport { hash, verify } from "./password";\n2\n3\texport async function checkPassword(user, password) {\n4\t  return verify(user.passwordHash, password);\n5\t}\n';

/** The start of every turn below: the first message and claude getting ready. */
export function opened(t = new Timeline()): Timeline {
  return t.user(LOGIN_TASK).started();
}

/** Text, tool calls that ran and finished, and a markdown summary. */
export function normalTurn(t: Timeline): Timeline {
  return t
    .text('我先看一下项目里现有的登录相关代码。')
    .tool('Glob', 'src/**/*.ts', 'done', {
      input: { pattern: 'src/**/*.ts' },
      result: { text: 'src/main.ts\nsrc/auth.ts\nsrc/routes/users.ts', truncated: false },
    })
    .tool('Read', `${REPO}/src/auth.ts`, 'done', read(`${REPO}/src/auth.ts`, AUTH_TS))
    .text(
      '现有的 `auth.ts` 只做了密码校验，还没有会话。我打算这样做：\n\n1. 在 `src/auth.ts` 里加 `createSession()`\n2. 新增 `POST /login` 路由\n3. 补上测试',
    )
    .tool('Edit', `${REPO}/src/auth.ts`, 'done', {
      input: {
        file_path: `${REPO}/src/auth.ts`,
        old_string: 'export async function checkPassword',
        new_string: 'export async function createSession(user) {\n  // …\n}\n\nexport async function checkPassword',
      },
      result: { text: `The file ${REPO}/src/auth.ts has been updated.`, truncated: false },
    })
    .tool(
      'Bash',
      'pnpm test',
      'done',
      bash(
        'pnpm test',
        ' ✓ test/auth.test.ts (12 tests) 48ms\n\n Test Files  1 passed (1)\n      Tests  12 passed (12)',
      ),
    )
    .text(
      '## 完成\n\n- 新增 `createSession()`，登录成功后写入 HttpOnly cookie\n- `POST /login` 返回 `{ user }`\n- 测试全部通过（12 个）\n\n| 文件 | 改动 |\n|---|---|\n| `src/auth.ts` | +24 −3 |\n| `src/routes/login.ts` | 新文件 |',
    )
    .turnEnd('completed', { durationMs: 14_630, numTurns: 6 });
}

/** A turn that goes module by module; `running` leaves the last call running. */
export function longTurn(t: Timeline, modules: string[]): Timeline {
  t.text('这个任务比较大，我一个模块一个模块地改。');
  for (const name of modules) {
    t.tool(
      'Read',
      `${REPO}/src/routes/${name}.ts`,
      'done',
      read(`${REPO}/src/routes/${name}.ts`, `// ${name}.ts\nexport const router = new Router();\n`),
    )
      .tool(
        'Bash',
        `pnpm test test/${name}.test.ts`,
        'done',
        bash(`pnpm test test/${name}.test.ts`, ` ✓ test/${name}.test.ts (4 tests)`),
      )
      .text(`\`${name}\` 模块改完了。`);
  }
  return t;
}

export function scene(issueFields: IssueChanges, t: Timeline, extra: Partial<World> = {}): World {
  const held = issueFields.run?.session === undefined ? session() : issueFields.run.session;
  if (held) Object.assign(held, fixtureWaiting(held, t.world.items[held.id] ?? []));
  return world({
    issues: [issue({ ...issueFields, run: { ...issueFields.run, session: held } })],
    ...t.world,
    ...extra,
  });
}

export const BOARD_TASK =
  '给项目页加一个看板：Issue 按列排开，可以拖动。\n列是 Backlog、To Do、In Progress、Reviewing，Issue 进入待验收后自动进 Reviewing。';

// ---- the dispatcher restarted ----

/** How a session a restart of the dispatcher went through stands: resumed by the server since, unless said otherwise. */
export interface RestartState {
  /** false: the session is still interrupted (the server did not resume it, or has not yet). */
  resumed?: boolean;
  /**
   * The server kept the session paused (暂停连接) as it does now when claude was not at work: no
   * resume, the interruption says so, and the user's next answer, review or message resumes it.
   */
  paused?: boolean;
  /** With paused: no restart, the server released the process after the session idled an hour (空闲释放), or the user did. */
  pausedBy?: 'idle' | 'manual';
}

/** The interruption the restart left: paused when the server kept the session paused. */
export function restartLine(t: Timeline, { resumed = true, paused = false, pausedBy }: RestartState): Timeline {
  t.interrupted(paused ? { reason: 'paused', ...(pausedBy && { pausedBy }), ...(pausedBy === 'idle' && { idleMinutes: 60 }) } : {});
  if (resumed && !paused) t.pause(2).started({ resumed: true });
  return t;
}

/** The session after the restart: running and waiting for the user, still interrupted, or paused. */
export function afterRestart(t: Timeline, resumed: boolean, fields: Parameters<typeof session>[0] = {}) {
  if (resumed && !fields.paused) return session({ lastSeq: t.lastSeq, ...fields });
  return session({
    status: 'interrupted',
    canResume: true,
    endReason: 'shutdown',
    lastSeq: t.lastSeq,
    endedAt: ago(20),
    ...fields,
  });
}
