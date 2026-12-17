import { EMPTY_REPORT } from '../src/storybook/report-fixture.ts';
import { describe, expect, it } from 'vitest';
import { indicationOf } from '../src/components/issue-state.tsx';
import {
  availableActions,
  isPaused,
  issueSessions,
  sessionActivity,
  deleteState,
  clearState,
  compactingHint,
  readOnlyNote,
  readOnlyRequestNote,
} from '../src/lib/session-state.ts';
import { endReasonLabel, issueStatusLabel, processLabel, sessionStatusLabel } from '../src/lib/labels.ts';
import { at, issue, session } from './support/items.ts';
import { observation, worktree } from '../src/storybook/fixtures.ts';
import { withChanges } from '../src/storybook/issue-changes.ts';

describe('删除和清空的可用状态', () => {
  it.each([
    ['done', { busy: false }, 'Issue 已结束，重新打开后才能删除'],
    ['running', { id: 'earlier', busy: false }, '只能从最新的会话往回删，先删除后面的会话'],
    ['running', { status: 'starting' }, '会话正在启动，启动好了才能删除'],
    ['running', { busy: true }, 'Agent 正在工作，打断后才能删除'],
    [
      'running',
      { busy: false, usageLimit: { phase: 'waiting', continueAt: at(99) } },
      '额度自动继续中，取消自动继续后才能删除',
    ],
  ] as const)('%s / %j 给出原因', (status, changes, reason) => {
    const main = session({ busy: false });
    expect(deleteState(issue({ run: { status, session: main, sessions: [main] } }), session(changes as any))).toEqual({
      disabled: true,
      reason,
    });
  });
  it('Reporter 整理中不阻止删除空闲主会话，Server 负责停止辅助会话', () => {
    const main = session({ busy: false, report: { ...EMPTY_REPORT, status: 'reporting', at: at(1), conclusion: null, error: null } });
    const held = issue({ run: { session: main, sessions: [main] } });
    expect(deleteState(held, main)).toEqual({ disabled: false });
    expect(clearState(held)).toEqual({ disabled: false });
  });
  it('暂停和手动额度等待可删，清空检查所有会话，不要求每条都是主会话', () => {
    const old = session({ id: 'old', busy: false, paused: true, status: 'interrupted' });
    const main = session({ busy: false, usageLimit: { phase: 'waiting', continueAt: null } as any });
    const held = issue({ run: { session: main, sessions: [old, main] } });
    expect(deleteState(held, main)).toEqual({ disabled: false });
    expect(clearState(held)).toEqual({ disabled: false });
    expect(clearState(withChanges(held, { run: { sessions: [{ ...old, busy: true }, main] } }))).toEqual({
      disabled: true,
      reason: 'Agent 正在工作，打断后才能删除',
    });
  });
});

describe('Issue 页上哪些操作可用', () => {
  it('已完成或取消的 Issue 不允许输入、恢复或打断，即使会话旧快照仍能恢复', () => {
    for (const status of ['done', 'cancelled']) {
      expect(
        availableActions(issue({ run: { status, session: session({ status: 'running', busy: true, canResume: true }) } })),
      ).toEqual({
        start: false,
        retry: false,
        send: false,
        interrupt: false,
        continue: false,
        compact: false,
        cancelAutoContinue: false,
      });
    }
  });
  it('worktree 目录不见了：发消息、恢复、重试、继续都不给，Server 会 409 worktree_missing；打断照常', () => {
    const lost = { workspace: 'worktree', worktree: worktree({ state: 'missing', observation: observation({ exists: false }) }) } as const;
    const working = session({ status: 'running', busy: true });
    expect(availableActions(issue({ run: { ...lost, status: 'running', session: working } }))).toMatchObject({
      send: false,
      interrupt: true,
    });
    const stopped = session({ status: 'failed', busy: false, canResume: true });
    expect(availableActions(issue({ run: { ...lost, status: 'error', session: stopped } }))).toMatchObject({
      retry: false,
      send: false,
    });
    const rebuilding = worktree({ state: 'missing', recycledAt: at(1) });
    const limited = issue({ run: { workspace: 'worktree', worktree: rebuilding, status: 'usage_limited', session: stopped } });
    expect(availableActions(limited)).toMatchObject({ retry: false, continue: false });
  });

  it('草稿只能启动', () => {
    expect(availableActions(issue({ run: { status: 'draft', session: null } }))).toEqual({
      start: true,
      retry: false,
      send: false,
      interrupt: false,
      continue: false,
      compact: false,
      cancelAutoContinue: false,
    });
  });

  it('Agent 正在工作时可以发消息和打断', () => {
    const actions = availableActions(issue({ run: { session: session({ status: 'running', busy: true }) } }));

    expect(actions).toMatchObject({ send: true, interrupt: true, retry: false, start: false });
  });

  it('回合结束后 Issue 仍是运行中：可以发消息，没有可打断的', () => {
    const actions = availableActions(
      issue({ run: { status: 'running', session: session({ status: 'running', busy: false }) } }),
    );

    expect(actions).toMatchObject({ send: true, interrupt: false });
  });

  it('启动中也可以发消息和打断', () => {
    const actions = availableActions(issue({ run: { session: session({ status: 'starting', busy: true }) } }));

    expect(actions).toMatchObject({ send: true, interrupt: true });
  });

  it('已中断、已结束的会话：没有单独的恢复，发一条消息就接着做（带话恢复），以 canResume 为准', () => {
    for (const status of ['interrupted', 'ended']) {
      const actions = availableActions(issue({ run: { session: session({ status, busy: false, canResume: true }) } }));
      expect(actions).toEqual(expect.objectContaining({ send: true, interrupt: false, retry: false }));
      expect(actions).not.toHaveProperty('resume');
    }
    const neverStarted = availableActions(issue({ run: { session: session({ status: 'ended', canResume: false }) } }));
    expect(neverStarted.send).toBe(false);
  });

  it('出错且进程已不在时可以重试；claude 报告过会话 ID 的还可以发消息接着做', () => {
    const failed = session({ status: 'failed', busy: false, canResume: true });
    expect(availableActions(issue({ run: { status: 'error', session: failed } }))).toMatchObject({
      retry: true,
      send: true,
      interrupt: false,
    });

    const failedBeforeReady = session({ status: 'failed', busy: false, canResume: false, agentSessionId: null });
    expect(availableActions(issue({ run: { status: 'error', session: failedBeforeReady } }))).toMatchObject({
      retry: true,
      send: false,
    });
  });

  it('Issue 出错但会话的进程还在（例如 claude 未登录）：可以发消息、可以重试，不能恢复', () => {
    const actions = availableActions(
      issue({ run: { status: 'error', session: session({ status: 'running', busy: false, canResume: false }) } }),
    );

    expect(actions).toMatchObject({ send: true, retry: true, interrupt: false });
  });

  it('Issue 出错、会话还在启动中时也可以重试', () => {
    const actions = availableActions(issue({ run: { status: 'error', session: session({ status: 'starting', busy: true }) } }));

    expect(actions).toMatchObject({ send: true, retry: true });
  });

  it('没有出错的 Issue 不能重试', () => {
    for (const status of ['interrupted', 'ended']) {
      const actions = availableActions(issue({ run: { status: 'running', session: session({ status, canResume: true }) } }));
      expect(actions.retry).toBe(false);
    }
  });

  it('不认识的会话状态：不猜，只看 canResume', () => {
    const actions = availableActions(issue({ run: { session: session({ status: 'paused', busy: true, canResume: false }) } }));

    expect(actions).toEqual({
      start: false,
      retry: false,
      send: false,
      interrupt: false,
      continue: false,
      compact: false,
      cancelAutoContinue: false,
    });
  });
});

describe('等待额度时哪些操作可用（server-api「额度用完之后」）', () => {
  const waiting = {
    phase: 'waiting',
    hitAt: at(0),
    resetsAt: at(3600),
    window: 'five_hour',
    continueAt: at(3660),
    manualReason: null,
  } as const;

  it('进程还在：可以继续、取消自动继续、发消息和从头重试，不能恢复', () => {
    const actions = availableActions(
      issue({ run: { status: 'usage_limited', session: session({ busy: false, usageLimit: waiting }) } }),
    );

    expect(actions).toEqual({
      start: false,
      retry: true,
      send: true,
      interrupt: false,
      continue: true,
      cancelAutoContinue: true,
      compact: false,
    });
  });

  it('进程不在但能恢复（等待中 Dispatcher 重启过）：继续走恢复，仍可取消自动继续', () => {
    const actions = availableActions(
      issue({
        run: {
          status: 'usage_limited',
          session: session({ status: 'interrupted', busy: false, canResume: true, usageLimit: waiting }),
        },
      }),
    );

    expect(actions).toMatchObject({ continue: true, cancelAutoContinue: true, retry: true, send: true });
  });

  it('没有进程也没有可恢复的上下文：不显示继续，只能重试', () => {
    const actions = availableActions(
      issue({
        run: {
          status: 'usage_limited',
          session: session({
            status: 'ended',
            busy: false,
            canResume: false,
            agentSessionId: null,
            usageLimit: waiting,
          }),
        },
      }),
    );

    expect(actions).toMatchObject({ continue: false, retry: true });
  });

  it('只能手动继续时（continueAt 为 null）没有取消自动继续，继续仍可用', () => {
    for (const manualReason of ['beyond_horizon', 'reset_unknown', 'rearm_cap', 'cancelled', 'halted'] as const) {
      const actions = availableActions(
        issue({
          run: {
            status: 'usage_limited',
            session: session({ busy: false, usageLimit: { ...waiting, continueAt: null, manualReason } }),
          },
        }),
      );
      expect(actions).toMatchObject({ continue: true, cancelAutoContinue: false });
    }
  });

  it('正在继续：继续仍显示（按钮另由操作区禁用），没有取消自动继续', () => {
    const actions = availableActions(
      issue({
        run: {
          status: 'usage_limited',
          session: session({ busy: false, usageLimit: { ...waiting, phase: 'continuing' } }),
        },
      }),
    );

    expect(actions).toMatchObject({ continue: true, cancelAutoContinue: false });
  });

  it('Issue 不在等待额度时没有继续和取消，即使会话上还留着等待记录', () => {
    for (const status of ['running', 'error']) {
      const actions = availableActions(issue({ run: { status, session: session({ busy: false, usageLimit: waiting }) } }));
      expect(actions).toMatchObject({ continue: false, cancelAutoContinue: false });
    }
  });

  it('没有等待记录（usageLimit 为 null，例如手动继续已认领）：继续看进程，取消自动继续不出现', () => {
    const actions = availableActions(issue({ run: { status: 'usage_limited', session: session({ busy: false }) } }));

    expect(actions).toMatchObject({ continue: true, cancelAutoContinue: false });
  });
});

describe('Issue 的全部会话', () => {
  it('从旧到新；最新的一条是 Issue 带的那份 session', () => {
    const planning = session({ id: 'ses_plan', status: 'ended', createdAt: '2026-09-30T01:00:00.000Z' });
    const stale = session({ id: 'ses_exec', busy: true, createdAt: '2026-09-30T02:00:00.000Z' });
    const newest = { ...stale, busy: false };

    expect(issueSessions(issue({ run: { session: newest, sessions: [planning, stale] } }))).toEqual([planning, newest]);
  });

  it('只有一条会话：就是 session；没有启动过：一条都没有', () => {
    const only = session();

    expect(issueSessions(issue({ run: { session: only } }))).toEqual([only]);
    expect(issueSessions(issue({ run: { status: 'draft', session: null } }))).toEqual([]);
  });

  it('sessions 里还没有 Issue 带的那条（推送的先后）：接在最后', () => {
    const planning = session({ id: 'ses_plan', createdAt: '2026-09-30T01:00:00.000Z' });
    const execution = session({ id: 'ses_exec', createdAt: '2026-09-30T02:00:00.000Z' });

    expect(issueSessions(issue({ run: { session: execution, sessions: [planning] } })).map((one) => one.id)).toEqual([
      'ses_plan',
      'ses_exec',
    ]);
  });
});

describe('claude 在做什么', () => {
  it('进程在、正在工作', () => {
    expect(sessionActivity(session({ status: 'running', busy: true }))).toBe('working');
  });

  it('进程在、回合结束后在等用户', () => {
    expect(sessionActivity(session({ status: 'running', busy: false }))).toBe('idle');
  });

  it('启动中', () => {
    expect(sessionActivity(session({ status: 'starting', busy: true }))).toBe('starting');
  });

  it('进程不在了', () => {
    for (const status of ['interrupted', 'ended', 'failed']) {
      expect(sessionActivity(session({ status, busy: false }))).toBe('stopped');
    }
  });

  it('不认识的状态', () => {
    expect(sessionActivity(session({ status: 'paused' }))).toBe('unknown');
  });
});

describe('状态的中文名', () => {
  it('认识的状态有中文名', () => {
    expect(issueStatusLabel('draft')).toBe('草稿');
    // Not 进行中, which reads like the In Progress category; whether claude works is the lamp's job.
    expect(issueStatusLabel('running')).toBe('运行中');
    expect(issueStatusLabel('error')).toBe('出错');
    expect(issueStatusLabel('usage_limited')).toBe('等待额度');
    expect(sessionStatusLabel('interrupted')).toBe('已中断');
  });

  it('进程结束的原因有中文说明，包括 Dispatcher 正常退出时结束的进程', () => {
    expect(endReasonLabel('exited')).toBe('进程已退出');
    expect(endReasonLabel('failed')).toBe('进程异常结束');
    expect(endReasonLabel('shutdown')).toBe('Dispatcher 退出时结束了进程');
    expect(endReasonLabel('vanished')).toBe('进程已结束（vanished）');
  });

  it('不认识的状态原样显示', () => {
    expect(issueStatusLabel('archived')).toBe('archived');
    expect(sessionStatusLabel('paused')).toBe('paused');
  });
});

describe('暂停连接：Dispatcher 重启时 Agent 不在工作，Server 不自动恢复，等你的下一次操作', () => {
  const paused = (overrides: Parameters<typeof session>[0] = {}) =>
    session({ status: 'interrupted', busy: false, canResume: true, paused: true, ...overrides });

  it('只有已中断且 Server 标了 paused 的才算；没标的照旧是已中断', () => {
    expect(isPaused(paused())).toBe(true);
    expect(isPaused(session({ status: 'interrupted', busy: false, canResume: true }))).toBe(false);
    expect(isPaused(session({ status: 'running', paused: true }))).toBe(false);
  });

  it('可以直接发消息（发出时先恢复），没有恢复按钮，没有可打断的', () => {
    expect(availableActions(issue({ run: { session: paused() } }))).toMatchObject({
      send: true,
      interrupt: false,
      retry: false,
    });
  });

  it('不能恢复的（claude 没报告过会话 ID）不能发', () => {
    expect(availableActions(issue({ run: { session: paused({ canResume: false }) } }))).toMatchObject({
      send: false,
    });
  });

  it('操作区灯旁写「暂停连接」；其他照旧写进程的状态', () => {
    expect(processLabel(paused())).toBe('暂停连接');
    expect(processLabel(session({ status: 'interrupted', busy: false }))).toBe('进程已中断');
    expect(processLabel(session({ status: 'running' }))).toBe('进程运行中');
  });

  it('灯和那句话：在等你的照旧说在等你什么，是「等你」的灯（ask）；没有在等的请求就是等你回复，空闲的灯（idle）', () => {
    expect(indicationOf(issue({ run: { session: paused({ waitingForUser: 'question' }) } }))).toEqual({
      tone: 'ask',
      working: false,
      text: 'Agent 在等你回答',
    });
    expect(indicationOf(issue({ run: { session: paused({ waitingForUser: 'plan' }) } }))).toEqual({
      tone: 'ask',
      working: false,
      text: 'Agent 在等你审阅',
    });
    expect(indicationOf(issue({ run: { session: paused({ waitingForUser: null }) } }))).toEqual({
      tone: 'idle',
      working: false,
      text: '等你回复',
    });
    expect(indicationOf(issue({ run: { session: session({ status: 'interrupted', busy: false }) } }))).toEqual({
      tone: 'off',
      working: false,
      text: '会话已中断',
    });
  });
});

describe('会话栏显示的是旧会话时：发消息、打断、恢复按它自己算，Issue 级别的动作只给主会话（M1「会话栏」）', () => {
  const main = (overrides: Parameters<typeof session>[0] = {}) =>
    session({ id: 'ses_3', name: 'rework', status: 'running', busy: true, ...overrides });
  const old = (overrides: Parameters<typeof session>[0] = {}) =>
    session({ id: 'ses_1', name: 'planning', status: 'running', busy: false, ...overrides });
  const NOTHING = {
    start: false,
    retry: false,
    send: false,
    interrupt: false,
    continue: false,
    compact: false,
    cancelAutoContinue: false,
  };

  it('不传会话就是主会话，和原来一样', () => {
    const shown = issue({ run: { session: main(), sessions: [old(), main()] } });
    expect(availableActions(shown)).toEqual(availableActions(shown, shown.run.session));
  });

  it('进程还在、空闲的旧会话：可以发消息，主会话在工作不影响它', () => {
    const planning = old();
    expect(availableActions(issue({ run: { session: main(), sessions: [planning, main()] } }), planning)).toEqual({
      ...NOTHING,
      send: true,
      compact: true,
    });
  });

  it('正在工作的旧会话可以打断', () => {
    const planning = old({ busy: true });
    expect(
      availableActions(issue({ run: { session: main({ busy: false }), sessions: [planning, main()] } }), planning),
    ).toMatchObject({ send: true, interrupt: true });
  });

  it('进程不在、能恢复的旧会话：发消息（带话恢复）；暂停连接的也直接发', () => {
    const ended = old({ status: 'ended', busy: false, canResume: true });
    expect(availableActions(issue({ run: { session: main(), sessions: [ended, main()] } }), ended)).toEqual({
      ...NOTHING,
      send: true,
    });
    const paused = old({ status: 'interrupted', busy: false, canResume: true, paused: true });
    expect(availableActions(issue({ run: { session: main(), sessions: [paused, main()] } }), paused)).toEqual({
      ...NOTHING,
      send: true,
      compact: true,
    });
  });

  it('Issue 出错：只有主会话能从头重试，旧会话照常能发', () => {
    const planning = old();
    const failed = main({ status: 'failed', busy: false, canResume: true });
    const errored = issue({ run: { status: 'error', session: failed, sessions: [planning, failed] } });
    expect(availableActions(errored, planning)).toEqual({ ...NOTHING, send: true, compact: true });
    expect(availableActions(errored, failed)).toMatchObject({ retry: true, send: true });
  });

  it('等待额度：继续和取消自动继续只给主会话', () => {
    const waiting = {
      phase: 'waiting',
      hitAt: at(0),
      resetsAt: at(3600),
      window: 'five_hour',
      continueAt: at(3660),
      manualReason: null,
    } as const;
    const limited = main({ busy: false, usageLimit: waiting });
    const planning = old();
    const shown = issue({ run: { status: 'usage_limited', session: limited, sessions: [planning, limited] } });
    expect(availableActions(shown, planning)).toEqual({ ...NOTHING, send: true, compact: true });
    expect(availableActions(shown, limited)).toMatchObject({ continue: true, cancelAutoContinue: true, retry: true });
  });

  it('Issue 已结束：旧会话也什么都不能做', () => {
    const planning = old({ canResume: true });
    expect(
      availableActions(issue({ run: { status: 'done', session: main(), sessions: [planning, main()] } }), planning),
    ).toEqual(NOTHING);
  });

  it('操作区的灯和那句话看这条会话：Issue 出错、等额度说的是主会话，不染到旧会话上', () => {
    const planning = old();
    const failed = main({ status: 'running', busy: false });
    expect(
      indicationOf(issue({ run: { status: 'error', session: failed, sessions: [planning, failed] } }), false, planning),
    ).toEqual({ tone: 'idle', working: false, text: '等你回复' });
    expect(indicationOf(issue({ run: { status: 'error', session: failed, sessions: [planning, failed] } }), false)).toEqual({
      tone: 'fault',
      working: false,
      text: '出错了，进程还在',
    });
    const limited = main({
      busy: false,
      usageLimit: {
        phase: 'waiting',
        hitAt: at(0),
        window: null,
        resetsAt: null,
        continueAt: null,
        manualReason: 'reset_unknown',
      },
    });
    const ended = old({ status: 'ended', busy: false, canResume: true });
    expect(
      indicationOf(issue({ run: { status: 'usage_limited', session: limited, sessions: [ended, limited] } }), false, ended),
    ).toEqual({ tone: 'off', working: false, text: '进程已结束' });
    const working = old({ busy: true });
    expect(indicationOf(issue({ run: { session: main({ busy: false }), sessions: [working, main()] } }), true, working)).toEqual(
      { tone: 'ask', working: false, text: 'Agent 在等你回答' },
    );
  });
});

describe('只读的会话（readOnly 非空）：只能看，什么都不能发；要接着做就新建会话', () => {
  const NONE = { send: false, compact: false, interrupt: false, continue: false, cancelAutoContinue: false };
  it.each(['legacy', 'dead'] as const)('%s：发消息、压缩、打断、恢复、继续都不给，哪怕会话的其他字段说可以', (readOnly) => {
    for (const changes of [
      { status: 'interrupted', paused: true, canResume: true },
      { status: 'ended', canResume: true },
      { status: 'running', busy: true },
      { status: 'running', busy: false },
    ] as const) {
      const held = session({ ...changes, readOnly });
      expect(availableActions(issue({ run: { status: 'running', session: held, sessions: [held] } }))).toMatchObject(NONE);
    }
  });
  it('主会话只读、Issue 出错：从头重试照常给（Server 另开一条新会话）', () => {
    const held = session({ status: 'ended', readOnly: 'legacy' });
    expect(availableActions(issue({ run: { status: 'error', session: held, sessions: [held] } }))).toMatchObject({ ...NONE, retry: true });
  });
  it('状态行写「只能查看」，不再说会话已中断或等你回复', () => {
    const held = session({ status: 'interrupted', paused: false, readOnly: 'legacy' });
    expect(indicationOf(issue({ run: { session: held, sessions: [held] } }))).toEqual({ tone: 'off', working: false, text: '只能查看' });
    const failed = session({ status: 'ended', readOnly: 'dead' });
    expect(indicationOf(issue({ run: { status: 'error', session: failed, sessions: [failed] } }))).toEqual({
      tone: 'fault',
      working: false,
      text: '只能查看',
    });
  });
  it('说明写清为什么只能看、记录还在、下一步点哪里', () => {
    const legacy = session({ status: 'interrupted', readOnly: 'legacy' });
    const dead = session({ status: 'ended', readOnly: 'dead' });
    const running = (held: typeof legacy) => issue({ run: { status: 'running', session: held, sessions: [held] } });
    expect(readOnlyNote(running(legacy), legacy, 'composer')).toBe(
      '这条会话建于 Vibench 升级前，不能再发消息或恢复，记录仍可查看。要接着做，在 Issue 的会话列表点「新建会话」。',
    );
    expect(readOnlyNote(running(dead), dead, 'composer')).toBe(
      '设备上已没有这条会话，不能再发消息或恢复，记录仍可查看。要接着做，在 Issue 的会话列表点「新建会话」。',
    );
    expect(readOnlyNote(issue({ run: { status: 'error', session: legacy, sessions: [legacy] } }), legacy, 'composer')).toMatch(
      /要接着做，点下面的「从头重试」，或在 Issue 的会话列表点「新建会话」。$/,
    );
    expect(readOnlyNote(issue({ run: { status: 'done', session: legacy, sessions: [legacy] } }), legacy, 'composer')).toMatch(
      /要接着做，先重新打开 Issue，再在会话列表点「新建会话」。$/,
    );
    expect(readOnlyNote(running(legacy), legacy, 'task')).toMatch(/记录仍可查看。要接着做，点「新建会话」。$/);
    expect(readOnlyNote(issue({ run: { status: 'error', session: legacy, sessions: [legacy] } }), legacy, 'task')).toMatch(
      /要接着做，点「从头重试」或「新建会话」。$/,
    );
    expect(readOnlyNote(running(session()), session(), 'composer')).toBeUndefined();
  });
  it('还在等的提问和请求：说清为什么不能回答', () => {
    expect(readOnlyRequestNote('dead', 'question')).toBe('设备上已没有这条会话，这个提问不能再回答。');
    expect(readOnlyRequestNote('legacy', 'permission')).toBe('这条会话建于 Vibench 升级前，这个请求不能再允许或拒绝。');
    expect(readOnlyRequestNote('legacy', 'request')).toBe('这条会话建于 Vibench 升级前，这个请求不能再回答。');
    expect(readOnlyRequestNote('archived' as never, 'question')).toBe('这条会话只能查看，这个提问不能再回答。');
    expect(readOnlyRequestNote(null, 'question')).toBeUndefined();
  });
  it('不认识的只读原因照样只读，只是不说原因', () => {
    const held = session({ readOnly: 'archived' as never });
    expect(availableActions(issue({ run: { session: held, sessions: [held] } }))).toMatchObject(NONE);
    expect(readOnlyNote(issue({ run: { session: held, sessions: [held] } }), held, 'composer')).toMatch(/^这条会话不能再发消息或恢复，记录仍可查看。/);
  });
});

describe('手动压缩上下文的那一段：不能发送，草稿留着（spec「和现在不同的行为」第 3 条）', () => {
  it('压缩中：输入框照常在，发送另说原因', () => {
    const held = session({ status: 'running', busy: true, compaction: { since: at(0) } });
    expect(availableActions(issue({ run: { session: held, sessions: [held] } })).send).toBe(true);
    expect(compactingHint(held)).toBe('压缩完成后才能发送，输入的内容会保留。');
    expect(compactingHint(session())).toBeUndefined();
  });
});
