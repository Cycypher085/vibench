import { describe, expect, it } from 'vitest';
import { fc } from '../../../packages/connection/test/support/property.ts';
import type { PageDevice } from '../src/lib/agent-models.ts';
import { agentUpdate, compareReleases, keepWhileRunning, updateOutcome } from '../src/lib/agent-versions.ts';
import type { AgentEntry, AgentId, AgentModel, AgentVersion, ProtocolError } from '../src/lib/api/types.ts';

const now = new Date(2026, 11, 22, 14, 40);
const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();

const model = (id: string, displayName: string): AgentModel => ({
  id,
  displayName,
  isDefault: false,
  efforts: ['low', 'high'],
  defaultEffort: 'high',
});
const opus = model('claude-opus-5-5', 'Opus 5.5');
const opusNew = model('claude-opus-5-6', 'Opus 5.6');

const entry = (
  version: string | undefined,
  { agent = 'claude', models = [opus], ...rest }: Partial<AgentEntry> & { agent?: AgentId; models?: AgentModel[] } = {},
): AgentEntry => ({
  agent,
  provider: agent === 'claude' ? 'subscription' : null,
  canRunCoordinator: true,
  capabilities: { planMode: true, questions: true, side: true },
  checkedAt: ago(3),
  stale: false,
  inspection: { agent, installed: true, authenticated: true, account: null, models, ...(version ? { version } : {}) },
  ...rest,
});
const release = (change: Partial<AgentVersion> = {}): AgentVersion => ({
  agent: 'claude',
  current: '2.1.347',
  latest: '2.1.354',
  checkedAt: ago(2),
  sessions: 4,
  update: { state: 'idle' },
  ...change,
});
const failed = (code: string, message = '', output = '', detail?: string): AgentVersion['update'] => ({
  state: 'failed',
  at: ago(8),
  output,
  error: { code, message, ...(detail ? { detail } : {}) },
});
const error = (code: string, message = '', detail?: string): { error: ProtocolError } => ({
  error: { code, message, ...(detail ? { detail } : {}) },
});

const devbox: PageDevice = { name: 'Devbox', online: true, lastDisconnectedAt: null };
const mini: PageDevice = { name: 'Mac mini', online: false, lastDisconnectedAt: ago(60) };
const view = (more: Partial<Parameters<typeof agentUpdate>[0]> = {}) =>
  agentUpdate({ agent: 'claude', entries: [entry('2.1.347')], release: release(), device: devbox, now, ...more });

describe('comparing releases', () => {
  it('orders numbers as numbers, and a beta before its release', () => {
    const order = ['0.99.0', '2.1.99', '2.1.347-beta.2', '2.1.347-beta.10', '2.1.347', '2.1.354', '2.2.0', '10.0.0'];
    for (const [i, a] of order.entries())
      for (const [j, b] of order.entries()) expect(Math.sign(compareReleases(a, b))).toBe(Math.sign(i - j));
    // What stands behind + says nothing of which is newer.
    expect(compareReleases('1.6.1+abc', '1.6.1')).toBe(0);
  });

  it('holds for any two: the other way round it is the opposite, and a higher number is newer', () => {
    const numbers = fc.tuple(fc.nat(400), fc.nat(400), fc.nat(400));
    const text = fc
      .tuple(numbers, fc.option(fc.constantFrom('alpha', 'alpha.1', 'beta.2', 'rc-1', '7')))
      .map(([core, pre]) => core.join('.') + (pre === null ? '' : `-${pre}`));
    fc.assert(
      fc.property(text, text, (a, b) => {
        expect(Math.sign(compareReleases(a, b)) + Math.sign(compareReleases(b, a))).toBe(0);
        expect(compareReleases(a, b) === 0).toBe(a === b);
      }),
      { seed: 122211 },
    );
    fc.assert(
      fc.property(numbers, fc.nat(2), fc.integer({ min: 1, max: 99 }), (core, at, by) => {
        const later = core.map((each, i) => (i < at ? each : i === at ? each + by : 0));
        expect(compareReleases(later.join('.'), core.join('.'))).toBeGreaterThan(0);
      }),
      { seed: 122212 },
    );
  });
});

describe('the version of an agent', () => {
  it('offers the newer release, and says what running the update does', () => {
    const { cell, notice, fault } = view();
    expect({ notice, fault }).toEqual({ notice: null, fault: null });
    expect(cell).toEqual({
      version: '2.1.347',
      words: '有新版本 2.1.354',
      tone: 'new',
      since: null,
      update: {
        label: '更新到 2.1.354',
        primary: true,
        title: '把 Claude Code 更新到 2.1.354？',
        text: '会在 Devbox 上运行 `claude update`，从 2.1.347 更新到 2.1.354。',
        sessions: '这台设备上现在有 **4 条 Claude Code 会话**的进程在运行，Vibench 不会停掉它们。',
        note: '更新完成后会自动刷新模型目录，之后按别名开的会话就用新模型。可能要下载几百 MB，最长等 10 分钟。',
        action: '更新到 2.1.354',
      },
    });
    expect(view({ release: release({ sessions: 0 }) }).cell?.update?.sessions).toBe(
      '这台设备上现在没有 Claude Code 会话的进程在运行。',
    );
  });

  it('has nothing to offer when the published one is the same, or older as on a stable channel', () => {
    for (const latest of ['2.1.347', '2.1.301', '2.1.99'])
      expect(view({ release: release({ latest }) }).cell).toMatchObject({
        words: '已是最新',
        tone: 'quiet',
        update: null,
      });
  });

  it('says why the latest is not known, never that there is none, and lets the update run', () => {
    const agy = { agent: 'agy' as const, entries: [entry('1.6.1', { agent: 'agy' })] };
    const read = (fault: { error: ProtocolError }) =>
      view({ ...agy, release: release({ agent: 'agy', current: '1.6.1', latest: null, sessions: 0, ...fault }) }).cell!;
    const unreachable = read(error('agent_latest_unreachable', 'could not read', 'curl: (28) timed out'));
    expect(unreachable).toMatchObject({
      version: '1.6.1',
      words: '查不到最新版本（发布新版本的地址没有正常答复）',
      tone: 'quiet',
      update: {
        label: '运行更新',
        primary: false,
        title: '运行 Antigravity 的更新？',
        text: '查不到最新版本。会在 Devbox 上运行 `agy update`：有新版本就装上，没有就保持 1.6.1。',
        action: '运行更新',
      },
    });
    expect(
      read(error('agent_latest_unsupported', 'agy is installed by Homebrew, which decides its version')).words,
    ).toBe('查不到最新版本（用 Homebrew 装的，版本由它决定）');
    expect(read(error('agent_timeout', 'agy version did not finish within 20 s')).words).toBe(
      '查不到最新版本（Devbox 上的 Antigravity 20 秒内没有答复）',
    );
    // The answer before still knows of a newer one; that it has none is not said on its word.
    const late = error('agent_timeout');
    expect(view({ release: release(late) }).cell?.words).toBe('有新版本 2.1.354');
    expect(view({ release: release({ latest: '2.1.347', ...late }) }).cell?.words).toMatch(/^查不到最新版本/);
  });

  it('leaves one that an app brought to that app, whatever is published', () => {
    const codex = { agent: 'codex' as const, entries: [entry('0.179.0', { agent: 'codex' })] };
    const read = (message: string, more: Partial<AgentVersion> = {}) =>
      view({
        ...codex,
        release: release({
          agent: 'codex',
          current: '0.179.0',
          latest: null,
          ...error('agent_update_unsupported', message),
          ...more,
        }),
      });
    const { cell, fault } = read('codex comes with ChatGPT.app, which updates it');
    expect(cell).toEqual({
      version: '0.179.0',
      words: '随 ChatGPT 应用更新，不能在这里更新',
      tone: 'quiet',
      since: null,
      update: null,
    });
    expect(fault).toBeNull();
    expect(read('codex comes with Chat GPT.app, which updates it').cell?.words).toMatch(/^随 Chat GPT 应用更新/);
    // A device that says it some other way, and one that had a newer release before.
    expect(read('not here', { latest: '0.180.0' }).cell).toMatchObject({
      words: '随所在的应用更新，不能在这里更新',
      update: null,
    });
    // A page from before had the button: refused, and nothing to try again.
    const refused = failed('agent_update_unsupported', 'codex comes with ChatGPT.app, which updates it');
    const after = read('codex comes with ChatGPT.app, which updates it', { update: refused });
    expect(after.cell?.update).toBeNull();
    expect(after.fault).toEqual({
      at: ago(8),
      title: '更新没有成功',
      tail: '（14:32）· 版本和模型目录保持原样。',
      reason: '这份 Codex 是 ChatGPT 应用自带的，要更新就更新 ChatGPT 应用。',
      output: null,
    });
    const unread = { current: null, checkedAt: null, update: failed('agent_update_unsupported', 'not here') };
    expect(read('not here', unread).fault).toMatchObject({
      tail: '（14:32）',
      reason: '这份 Codex 是别的应用自带的，要更新就更新那个应用。',
    });
  });

  it('offers nothing before the versions are read, or when they cannot be', () => {
    expect(view({ release: undefined }).cell).toMatchObject({
      version: '2.1.347',
      words: '正在查最新版本…',
      update: null,
    });
    expect(view({ release: undefined, unread: '没有连上 Vibench 的 Server' }).cell).toMatchObject({
      words: '查不到最新版本（没有连上 Vibench 的 Server）',
      update: null,
    });
  });

  it('says why it cannot be updated: offline, paused, unreadable; nothing of one that is not installed', () => {
    const offline = { current: null, latest: null, checkedAt: null, sessions: 0, ...error('dispatcher_offline') };
    expect(view({ device: mini, release: release(offline) }).cell).toMatchObject({
      version: '2.1.347',
      words: 'Mac mini 离线，查不了最新版本，也不能更新',
      update: null,
    });
    // The push that the device left comes before the versions are read again, or after.
    expect(view({ device: mini }).cell?.update).toBeNull();
    expect(view({ release: release(error('dispatcher_offline')) }).cell?.words).toMatch(/^Devbox 离线/);
    expect(view({ release: release(error('claude_halted')) }).cell).toMatchObject({
      words: 'Claude 保护暂停期间不检查，也不能更新',
      update: null,
    });
    const unknown = release({ current: null, latest: null, checkedAt: null, ...error('internal_error') });
    const broken = entry(undefined, { inspection: null, checkedAt: null, ...error('agent_failed', 'exit 1') });
    expect(view({ entries: [broken], release: unknown }).cell).toMatchObject({
      version: null,
      words: '检查失败，读不到版本',
      update: null,
    });
    // Its models cannot be listed, but it runs: updating may be what helps.
    expect(view({ entries: [broken] }).cell?.update?.label).toBe('更新到 2.1.354');
    const missing = entry(undefined, {
      inspection: { agent: 'claude', installed: false, authenticated: false, account: null, models: [] },
      ...error('agent_not_found'),
    });
    expect(view({ entries: [missing], release: release({ current: null, latest: null }) }).cell).toBeNull();
  });

  it('takes the version from whichever looked last: it may have been updated in a terminal', () => {
    const refreshed = entry('2.1.354', { checkedAt: ago(0) });
    expect(view({ entries: [refreshed] }).cell).toMatchObject({ version: '2.1.354', words: '已是最新' });
    expect(view({ entries: [entry('2.1.340')] }).cell?.version).toBe('2.1.347');
  });

  it('while it is updated shows to what and since when, and offers nothing', () => {
    const running = { state: 'running' as const, startedAt: ago(1) };
    const { cell, notice, fault } = view({ release: release({ update: running }) });
    expect(cell).toEqual({
      version: '2.1.347',
      words: '正在更新到 2.1.354',
      tone: 'running',
      since: running.startedAt,
      update: null,
    });
    expect(notice).toBe(
      '正在 Devbox 上运行 `claude update`。可以离开这个页面，回来仍能看到进度；完成后会自动刷新模型目录。',
    );
    expect(fault).toBeNull();
    expect(view({ release: release({ latest: null, update: running }) }).cell?.words).toBe('正在更新');
    // The Server drops both once the command is done, before the models are read again.
    const held = release({ update: running });
    const dropped = release({ current: null, latest: null, checkedAt: null, sessions: 5, update: running });
    expect(keepWhileRunning([held], [dropped])).toEqual([{ ...held, sessions: 5 }]);
    const done = release({ current: '2.1.354', update: { state: 'idle' } });
    expect(keepWhileRunning([held], [done])).toEqual([done]);
    expect(keepWhileRunning(undefined, [dropped])).toEqual([dropped]);
    // What it does hold is newer than the page's.
    const known = release({ latest: '2.1.360', update: running });
    expect(keepWhileRunning([held], [known])).toEqual([known]);
  });
});

describe('an update that failed', () => {
  it('has the end of what the command printed, says what did not change, and can be run again', () => {
    const { cell, fault } = view({
      release: release({ update: failed('agent_update_failed', 'claude update failed (exit 1)', 'EACCES') }),
    });
    expect(cell).toMatchObject({ words: '有新版本 2.1.354', update: { label: '再试一次', action: '更新到 2.1.354' } });
    expect(fault).toEqual({
      at: ago(8),
      title: '更新没有成功',
      tail: '（14:32）· 版本和模型目录保持原样，可以再试。',
      reason: null,
      output: 'EACCES',
    });
    const silent = view({
      release: release({ update: failed('agent_update_failed', 'claude update failed (exit 1)') }),
    });
    expect(silent.fault).toMatchObject({ reason: '`claude update` 没有正常结束，也没有输出。', output: null });
  });

  it('does not say that all is as before when it is not known', () => {
    const update = failed('agent_update_failed', 'claude does not run after its update', 'done');
    const gone = release({ current: null, latest: null, checkedAt: null, update, ...error('internal_error') });
    expect(view({ release: gone }).fault).toMatchObject({
      tail: '（14:32）· 可以再试。',
      reason: '更新以后 `claude` 运行不起来了，要到 Devbox 的终端里看一下。',
      output: 'done',
    });
  });

  it('says why when it was not the command that failed', () => {
    const reason = (code: string, message = '') =>
      view({ release: release({ update: failed(code, message) }) }).fault?.reason;
    expect(reason('agent_timeout', 'claude update did not finish within 570 s')).toBe(
      '9 分 30 秒还没有完成，已经停掉了。',
    );
    expect(reason('shutting_down')).toBe('Devbox 上的 Dispatcher 停止了，更新中途被结束。');
    expect(reason('claude_halted')).toBe('Claude 保护暂停，更新中途被结束。');
    expect(reason('agent_update_running')).toBe('Devbox 上还有一次 Claude Code 的更新没有结束，等它结束再试。');
    expect(reason('agent_not_found')).toBe('Devbox 上没有找到 `claude`。');
    expect(reason('internal_error')).toBe('更新过程中出了意外错误。');
    expect(reason('something_new', 'It broke.')).toBe('It broke。');
  });

  it('does not call it failed when the answer was lost: it may go on there', () => {
    const lost = (device: PageDevice, code = 'dispatcher_disconnected') =>
      view({ device, release: release({ update: failed(code) }) }).fault;
    expect(lost(devbox)).toMatchObject({
      title: '不知道更新有没有成功',
      tail: '（14:32）',
      reason: '和 Devbox 的连接断过，更新可能还在上面继续。点「刷新模型目录」看现在的版本，也可以再试。',
    });
    expect(lost(mini)?.reason).toBe(
      '和 Mac mini 的连接断了，更新可能还在上面继续。连上以后点「刷新模型目录」看现在的版本，也可以再试。',
    );
    expect(lost(devbox, 'command_timeout')?.reason).toMatch(/^Devbox 10 分钟没有答复，更新可能还在上面继续。/);
  });

  it('says when it can be tried again while it cannot, and is over once the version is the latest', () => {
    const update = failed('agent_update_failed', '', 'x');
    expect(view({ device: mini, release: release({ update }) }).fault?.tail).toMatch(/连上以后可以再试。$/);
    expect(view({ release: release({ update, ...error('claude_halted') }) }).fault?.tail).toMatch(
      /保护解除以后可以再试。$/,
    );
    expect(view({ release: release({ current: '2.1.354', update }) }).fault).toBeNull();
  });
});

describe('what an update brought', () => {
  const start = { version: '2.1.347', entries: [entry('2.1.347')] };
  const done = release({ current: '2.1.354' });
  const outcome = (more: Partial<Parameters<typeof updateOutcome>[0]> = {}) =>
    updateOutcome({
      agent: 'claude',
      start,
      release: done,
      after: [entry('2.1.354', { models: [opusNew, opus], checkedAt: ago(0) })],
      device: 'Devbox',
      keyPreview: null,
      ...more,
    });

  it('names the version, and the new models as a refresh does', () => {
    expect(outcome()).toMatchObject({
      kind: 'changed',
      title: '刚刚更新到 2.1.354，并刷新了模型目录 · 模型目录有变化',
      text: '新增 Opus 5.6。之后按别名开的会话会用新模型。',
      added: ['main/claude-opus-5-6'],
    });
    const same = outcome({ after: [entry('2.1.354')] });
    expect(same).toEqual({ kind: 'same', title: '刚刚更新到 2.1.354，并刷新了模型目录', added: [] });
  });

  it('does not say the models were read when they were not', () => {
    const faulty = [entry('2.1.347', { stale: true, ...error('agent_timeout') })];
    for (const after of [undefined, faulty])
      expect(outcome({ after })).toEqual({ kind: 'same', title: '刚刚更新到 2.1.354', added: [] });
  });

  it('says when the version is the one it was', () => {
    const agy = {
      agent: 'agy' as const,
      start: { version: '1.6.1', entries: [entry('1.6.1', { agent: 'agy' })] },
      release: release({ agent: 'agy', current: '1.6.1', latest: null, ...error('agent_latest_unreachable') }),
      after: [entry('1.6.1', { agent: 'agy' })],
    };
    expect(outcome(agy)).toEqual({
      kind: 'same',
      title: '刚刚运行了 agy update · 已经是最新',
      tail: '，版本还是 1.6.1。模型目录没有变化。',
      added: [],
    });
    expect(outcome({ ...agy, after: [entry('1.6.1', { agent: 'agy', models: [opus, opusNew] })] })).toMatchObject({
      kind: 'changed',
      tail: '，版本还是 1.6.1。',
      text: '新增 Opus 5.6。之后按别名开的会话会用新模型。',
    });
  });

  it('does not call it the latest when a newer one is known, or its package manager decides', () => {
    const still = { after: [entry('2.1.347')] };
    expect(outcome({ ...still, release: release() })).toMatchObject({
      title: '刚刚运行了 claude update · 版本没有变',
      tail: '，还是 2.1.347。模型目录没有变化。',
    });
    const brew = release({
      latest: null,
      ...error('agent_latest_unsupported', 'claude is installed by Homebrew, which'),
    });
    expect(outcome({ ...still, release: brew })?.title).toBe('刚刚运行了 claude update · 版本没有变');
    const inApp = release({ latest: null, ...error('agent_update_unsupported', 'claude comes with X.app, which') });
    expect(outcome({ ...still, release: inApp })?.title).toBe('刚刚运行了 claude update · 版本没有变');
  });

  it('says nothing when it cannot tell what there was or is', () => {
    expect(outcome({ start: { version: null, entries: undefined } })).toBeNull();
    expect(outcome({ release: release({ current: null }), after: undefined })).toBeNull();
  });
});
