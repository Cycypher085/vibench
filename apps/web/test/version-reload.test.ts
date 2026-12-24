import { describe, expect, it, vi } from 'vitest';
import type { VersionInfo } from '@vibench/http';
import { createReloadDrafts } from '../src/lib/connection/reload-drafts.ts';
import { reloadMarkKey, reloadOnce, type ReloadTarget } from '../src/lib/connection/reload.ts';
import { type ConnectionMode, VersionControl } from '../src/lib/connection/version-control.ts';
import { VersionGate, type VersionState } from '../src/lib/connection/version-gate.ts';
import { versionNotice } from '../src/lib/connection/version-notice.ts';
import { keptReview } from '../src/lib/plan-review.ts';
import { ShellUpdates } from '../src/lib/shell-update.ts';
import { fakeWorker } from './support/shell-worker.ts';

// What happens once the versions differ: the drafts written down, one reload per target version for
// a hosted page whose web is older, and what the page says (api-version spec「Web 对接与草稿」).

/** A sessionStorage stand-in; `refuse` makes every write throw, as a full or blocked storage does. */
function memoryStorage() {
  const held = new Map<string, string>();
  const storage = {
    refuse: false,
    held,
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (storage.refuse) throw new DOMException('QuotaExceededError');
      held.set(key, value);
    },
    removeItem: (key: string) => void held.delete(key),
  };
  return storage;
}

const TARGET: ReloadTarget = {
  relayOrigin: 'https://relay.vibench.dev',
  hostId: 'host_1',
  apiVersion: 2,
  tunnelVersion: 1,
};

describe('刷新前的草稿交接', () => {
  it('flush 写下在场页面的草稿；刷新后同一个 key 只交还一次', () => {
    const storage = memoryStorage();
    const before = createReloadDrafts(storage);
    before.keep('message:ses_a', () => '  还没发出的消息\n');
    before.keep('issue-form:new:prj_1', () => ({ title: '标题', description: '描述', extraRequirements: null }));

    expect(before.flush()).toBe(true);

    const after = createReloadDrafts(storage);
    expect(after.take('message:ses_a', asText)).toBe('  还没发出的消息\n');
    expect(after.take('message:ses_a', asText)).toBeUndefined();
    expect(after.take('issue-form:new:prj_1', (kept) => kept)).toEqual({
      title: '标题',
      description: '描述',
      extraRequirements: null,
    });
  });

  it('没有内容的草稿不留记录；放开的草稿不再写', () => {
    const storage = memoryStorage();
    const drafts = createReloadDrafts(storage);
    drafts.keep('message:ses_a', () => undefined);
    const release = drafts.keep('message:ses_b', () => '写了一半');
    release();

    expect(drafts.flush()).toBe(true);

    const after = createReloadDrafts(storage);
    expect(after.take('message:ses_a', asText)).toBeUndefined();
    expect(after.take('message:ses_b', asText)).toBeUndefined();
  });

  it('还没被页面取走的草稿在下一次 flush 时保留', () => {
    const storage = memoryStorage();
    const first = createReloadDrafts(storage);
    first.keep('new-session:iss_1', () => ({ name: 'fix', title: '', prompt: '返工' }));
    first.flush();

    const second = createReloadDrafts(storage);
    second.keep('message:ses_a', () => '另一条');
    second.flush();

    const third = createReloadDrafts(storage);
    expect(third.take('new-session:iss_1', (kept) => kept)).toEqual({ name: 'fix', title: '', prompt: '返工' });
    expect(third.take('message:ses_a', asText)).toBe('另一条');
  });

  it('存储拒绝写入：flush 失败；没有存储而有草稿也失败；没有草稿时不需要存储', () => {
    const storage = memoryStorage();
    storage.refuse = true;
    const refused = createReloadDrafts(storage);
    refused.keep('message:ses_a', () => '写了一半');
    expect(refused.flush()).toBe(false);

    const none = createReloadDrafts(undefined);
    expect(none.flush()).toBe(true);
    none.keep('message:ses_a', () => '写了一半');
    expect(none.flush()).toBe(false);
  });

  it('读不懂的草稿（别的版本留下的）不交还，也不再留着', () => {
    const storage = memoryStorage();
    const before = createReloadDrafts(storage);
    before.keep('message:ses_a', () => ({ not: 'text' }));
    before.flush();

    const after = createReloadDrafts(storage);
    expect(after.take('message:ses_a', asText)).toBeUndefined();
    expect(createReloadDrafts(storage).take('message:ses_a', (kept) => kept)).toBeUndefined();
  });

  it('版本不一致时离开的页面立刻写下草稿；一致时离开不留', () => {
    const storage = memoryStorage();
    let blocked = false;
    const drafts = createReloadDrafts(storage, () => blocked);
    drafts.keep('message:ses_a', () => '一致时离开')();
    blocked = true;
    drafts.keep('message:ses_b', () => '不一致时离开')();
    drafts.keep('message:ses_c', () => undefined)();

    const after = createReloadDrafts(storage);
    expect(after.take('message:ses_a', asText)).toBeUndefined();
    expect(after.take('message:ses_b', asText)).toBe('不一致时离开');
    expect(after.take('message:ses_c', asText)).toBeUndefined();
  });

  it('渲染时只读不取：页面就位后才取走，渲染作废再读一次仍在', () => {
    const storage = memoryStorage();
    const before = createReloadDrafts(storage);
    before.keep('issue-form:new:prj_1', () => ({ title: '标题' }));
    before.flush();

    const after = createReloadDrafts(storage);
    expect(after.peek('issue-form:new:prj_1', (kept) => kept)).toEqual({ title: '标题' });
    expect(after.peek('issue-form:new:prj_1', (kept) => kept)).toEqual({ title: '标题' });
    after.drop('issue-form:new:prj_1');
    expect(after.peek('issue-form:new:prj_1', (kept) => kept)).toBeUndefined();
  });

  it('退出登录清掉交接的草稿', () => {
    const storage = memoryStorage();
    const drafts = createReloadDrafts(storage);
    drafts.keep('message:ses_a', () => '写了一半');
    drafts.flush();

    createReloadDrafts(storage).clear();

    expect(createReloadDrafts(storage).take('message:ses_a', asText)).toBeUndefined();
  });

  it('plan 的批注草稿按批注的形状读回，别的形状不认', () => {
    const review = {
      comment: '整体意见',
      annotations: [{ id: 'a1', quote: '第一步', start: 0, end: 3, comment: '改', createdAt: 't', updatedAt: 't' }],
    };
    expect(keptReview(review)).toEqual(review);
    expect(keptReview({ comment: 1, annotations: [] })).toBeUndefined();
    expect(keptReview('text')).toBeUndefined();
  });
});

describe('同一主机同一版本只自动刷新一次', () => {
  function reloader(marks = memoryStorage(), flushed = true) {
    const order: string[] = [];
    return {
      marks,
      order,
      flushDrafts: vi.fn(() => {
        order.push('drafts');
        return flushed;
      }),
      reload: vi.fn(() => order.push(`reload:${marks.getItem(reloadMarkKey(TARGET)) !== null}`)),
    };
  }

  it('第一次：先存草稿、再写标记、最后刷新', () => {
    const tools = reloader();

    expect(reloadOnce(TARGET, tools)).toBe('reloading');

    expect(tools.order).toEqual(['drafts', 'reload:true']);
  });

  it('刷新后仍是同一个目标版本：不再刷新', () => {
    const marks = memoryStorage();
    reloadOnce(TARGET, reloader(marks));
    const after = reloader(marks);

    expect(reloadOnce(TARGET, after)).toBe('reloaded_before');

    expect(after.reload).not.toHaveBeenCalled();
    expect(after.flushDrafts).not.toHaveBeenCalled();
  });

  it('目标换成更新的版本：允许再刷新一次', () => {
    const marks = memoryStorage();
    reloadOnce(TARGET, reloader(marks));
    const after = reloader(marks);

    expect(reloadOnce({ ...TARGET, apiVersion: 3 }, after)).toBe('reloading');
    expect(after.reload).toHaveBeenCalledOnce();
  });

  it('标记的键分开主机和中转', () => {
    const keys = new Set([
      reloadMarkKey(TARGET),
      reloadMarkKey({ ...TARGET, hostId: 'host_2' }),
      reloadMarkKey({ ...TARGET, relayOrigin: 'https://relay.example' }),
      reloadMarkKey({ ...TARGET, tunnelVersion: 2 }),
    ]);
    expect(keys.size).toBe(4);
  });

  it('草稿存不下：不刷新、不写标记', () => {
    const marks = memoryStorage();
    const tools = reloader(marks, false);

    expect(reloadOnce(TARGET, tools)).toBe('drafts_unsaved');

    expect(tools.reload).not.toHaveBeenCalled();
    expect(marks.held.size).toBe(0);
  });

  it('标记写不下：不刷新（否则可能一直刷新）', () => {
    const marks = memoryStorage();
    marks.refuse = true;
    const tools = reloader(marks);

    expect(reloadOnce(TARGET, tools)).toBe('mark_unsaved');
    expect(tools.reload).not.toHaveBeenCalled();
  });

  it('没有每标签的存储：不刷新', () => {
    const tools = { flushDrafts: vi.fn(() => true), reload: vi.fn() };

    expect(reloadOnce(TARGET, { ...tools, marks: undefined })).toBe('mark_unsaved');
    expect(tools.reload).not.toHaveBeenCalled();
  });
});

const SAME: VersionInfo = { apiVersion: 1, tunnelVersion: 1, dispatcherProtocolVersion: 10, build: 'dev' };

/** A trusted transport stand-in: the versions the host says, read through a fetch the test controls. */
function hostedGate(versions: VersionInfo) {
  const fetch = vi.fn(async () => new Response(JSON.stringify(versions), { status: 200 }));
  return new VersionGate({ fetch, client: { apiVersion: 1, tunnelVersion: 1 } });
}

const HOSTED: ConnectionMode = {
  kind: 'hosted',
  relayOrigin: TARGET.relayOrigin,
  hostId: TARGET.hostId,
  trusted: true,
};

describe('版本变化之后页面做什么', () => {
  function control(mode: ConnectionMode, versions: VersionInfo, marks = memoryStorage()) {
    const gate = hostedGate(versions);
    const reloader = { marks, flushDrafts: vi.fn(() => true), reload: vi.fn() };
    return { gate, reloader, control: new VersionControl(gate, { mode, reloader }) };
  }

  it('Mac 升级后前台自动连上，不刷新页面', async () => {
    vi.useFakeTimers();
    try {
      const host = { ...SAME };
      const gate = new VersionGate({
        fetch: async () => Response.json(host),
        client: { apiVersion: 2, tunnelVersion: 1 },
      });
      const reloader = { marks: memoryStorage(), flushDrafts: vi.fn(() => true), reload: vi.fn() };
      const versions = new VersionControl(gate, { mode: HOSTED, reloader });
      await gate.check();
      expect(versions.view.state.status).toBe('mismatch');
      let visible = false;
      const stop = versions.watchUpgrade(() => visible);
      host.apiVersion = 2;
      await vi.advanceTimersByTimeAsync(30000);
      expect(versions.view.state.status).toBe('mismatch');
      visible = true;
      await vi.advanceTimersByTimeAsync(30000);
      expect(versions.view.state.status).toBe('equal');
      expect(reloader.reload).not.toHaveBeenCalled();
      stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('托管、可信、网页落后：自动刷新一次', async () => {
    const { gate, reloader, control: versions } = control(HOSTED, { ...SAME, apiVersion: 2 });

    await gate.check();

    expect(reloader.reload).toHaveBeenCalledOnce();
    expect(versions.view.outcome).toBe('reloading');
  });

  it('托管、网页落后、已为这个版本刷新过：停下并说明', async () => {
    const marks = memoryStorage();
    marks.setItem(reloadMarkKey({ ...TARGET, apiVersion: 2 }), '1');
    const { gate, reloader, control: versions } = control(HOSTED, { ...SAME, apiVersion: 2 }, marks);

    await gate.check();

    expect(reloader.reload).not.toHaveBeenCalled();
    expect(versions.view.outcome).toBe('reloaded_before');
  });

  it.each([
    ['主机落后', { ...SAME, apiVersion: 0 + 1, tunnelVersion: 1 }, { apiVersion: 2, tunnelVersion: 1 }],
    ['一高一低', { ...SAME, apiVersion: 2, tunnelVersion: 1 }, { apiVersion: 1, tunnelVersion: 2 }],
  ])('托管、%s：不刷新', async (_name, versions, client) => {
    const fetch = vi.fn(async () => new Response(JSON.stringify(versions), { status: 200 }));
    const gate = new VersionGate({ fetch, client });
    const reloader = { marks: memoryStorage(), flushDrafts: vi.fn(() => true), reload: vi.fn() };
    new VersionControl(gate, { mode: HOSTED, reloader });

    await gate.check();

    expect(reloader.reload).not.toHaveBeenCalled();
  });

  it('托管但版本不是经可信通道确认的：不自动刷新', async () => {
    const { gate, reloader } = control({ ...HOSTED, trusted: false }, { ...SAME, apiVersion: 2 });

    await gate.check();

    expect(reloader.reload).not.toHaveBeenCalled();
  });

  it('本机页面：从不自动刷新；按刷新先存草稿再刷新', async () => {
    const { gate, reloader, control: versions } = control({ kind: 'local' }, { ...SAME, apiVersion: 2 });
    await gate.check();
    expect(reloader.reload).not.toHaveBeenCalled();

    versions.refresh();

    expect(reloader.flushDrafts).toHaveBeenCalledOnce();
    expect(reloader.reload).toHaveBeenCalledOnce();
  });

  it('按刷新而草稿存不下：不刷新，说明后可以选择仍然刷新', async () => {
    const { gate, reloader, control: versions } = control({ kind: 'local' }, { ...SAME, apiVersion: 2 });
    reloader.flushDrafts.mockReturnValue(false);
    await gate.check();

    versions.refresh();
    expect(reloader.reload).not.toHaveBeenCalled();
    expect(versions.view.outcome).toBe('drafts_unsaved');

    versions.forceRefresh();
    expect(reloader.reload).toHaveBeenCalledOnce();
  });

  it('版本回到一致：之前的结果清掉', async () => {
    const versions = { current: { ...SAME, apiVersion: 2 } };
    const fetch = vi.fn(async () => new Response(JSON.stringify(versions.current), { status: 200 }));
    const gate = new VersionGate({ fetch, client: { apiVersion: 1, tunnelVersion: 1 } });
    const reloader = { marks: memoryStorage(), flushDrafts: vi.fn(() => false), reload: vi.fn() };
    const control = new VersionControl(gate, { mode: { kind: 'local' }, reloader });
    await gate.check();
    control.refresh();
    expect(control.view.outcome).toBe('drafts_unsaved');

    versions.current = SAME;
    await gate.check();

    expect(control.view.outcome).toBeUndefined();
  });
});

describe('托管页面有离线外壳：网页旧时等新版本下载好再刷新', () => {
  const PAGE_BUILD = 'a'.repeat(40);
  const NEWER_BUILD = 'b'.repeat(40);
  const HOST_NEWER = { ...SAME, apiVersion: 2 };

  /** The hosted page with its shell, the host at `versions`. */
  function shelled(options: { controlled?: boolean; marks?: ReturnType<typeof memoryStorage> } = {}) {
    const versions = { current: HOST_NEWER as VersionInfo };
    const fetch = vi.fn(async () => new Response(JSON.stringify(versions.current), { status: 200 }));
    const gate = new VersionGate({ fetch, client: { apiVersion: 1, tunnelVersion: 1 } });
    const worker = fakeWorker({ controlled: options.controlled ?? true });
    const shell = new ShellUpdates(worker, PAGE_BUILD);
    shell.listen();
    const reloader = { marks: options.marks ?? memoryStorage(), flushDrafts: vi.fn(() => true), reload: vi.fn() };
    const control = new VersionControl(gate, { mode: HOSTED, reloader, shell });
    return { gate, worker, shell, reloader, control, versions };
  }

  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('每次发现都记版本，写完才找新网页，重新检查也不能抢先', async () => {
    const { gate, worker, versions, control } = shelled();
    const pending = Promise.withResolvers<'written'>();
    const remember = vi.fn(() => pending.promise);
    gate.remember = remember;
    versions.current = SAME;
    await gate.check();
    await gate.check();
    expect(remember).toHaveBeenCalledTimes(2);
    versions.current = HOST_NEWER;
    await gate.check();
    control.recheck();
    await gate.check();
    expect(worker.updates).toBe(0);
    pending.resolve('written');
    await gate.saved;
    expect(worker.updates).toBe(1);
  });

  it('新版本已经下载好：照现在的规则自动刷新一次', async () => {
    const { gate, worker, reloader, control } = shelled();
    worker.says(NEWER_BUILD);

    await gate.check();

    expect(reloader.reload).toHaveBeenCalledOnce();
    expect(control.view.outcome).toBe('reloading');
    expect(worker.updates).toBe(0);
  });

  it('还没下载好：说正在下载新版本，不刷新；下载好后自动刷新一次，先存草稿再写标记', async () => {
    const { gate, worker, reloader, control } = shelled();
    worker.finds = 'newer';

    await gate.check();
    await settle();

    expect(worker.updates).toBe(1);
    expect(control.view.outcome).toBe('fetching_web');
    expect(reloader.reload).not.toHaveBeenCalled();

    worker.says(NEWER_BUILD);
    worker.installEnds(true);
    await settle();

    expect(reloader.flushDrafts).toHaveBeenCalledOnce();
    expect(reloader.reload).toHaveBeenCalledOnce();
    expect(reloader.marks.getItem(reloadMarkKey({ ...TARGET, apiVersion: 2 }))).not.toBeNull();
    expect(control.view.outcome).toBe('reloading');
  });

  it('静态站上还没有新版本（主机先升级）：提示，不刷新；重新检查找到了，下载好就刷新', async () => {
    const { gate, worker, reloader, control } = shelled();

    await gate.check();
    await settle();

    expect(control.view.outcome).toBe('no_newer_web');
    expect(reloader.reload).not.toHaveBeenCalled();

    worker.finds = 'newer';
    control.recheck();
    await settle();
    expect(control.view.outcome).toBe('fetching_web');
    worker.says(NEWER_BUILD);
    await settle();

    expect(reloader.reload).toHaveBeenCalledOnce();
  });

  it('还没有新版本时浏览器自己找到了（回到前台）：下载好也自动刷新一次', async () => {
    const { gate, worker, reloader } = shelled();
    await gate.check();
    await settle();

    worker.says(NEWER_BUILD);

    expect(reloader.reload).toHaveBeenCalledOnce();
  });

  it('下载没完成：说没能下载，不刷新，可以重新检查', async () => {
    const { gate, worker, reloader, control } = shelled();
    worker.finds = 'newer';
    await gate.check();
    await settle();

    worker.installEnds(false);
    await settle();

    expect(control.view.outcome).toBe('web_download_failed');
    expect(reloader.reload).not.toHaveBeenCalled();
  });

  it('已为这个版本刷新过一次、仍比主机旧：不等新版本，也不再自动刷新', async () => {
    const marks = memoryStorage();
    marks.setItem(reloadMarkKey({ ...TARGET, apiVersion: 2 }), '1');
    const { gate, worker, reloader, control } = shelled({ marks });

    await gate.check();

    expect(control.view.outcome).toBe('reloaded_before');
    expect(worker.updates).toBe(0);
    worker.says(NEWER_BUILD);
    await settle();
    expect(reloader.reload).not.toHaveBeenCalled();
  });

  it('外壳没装上（页面不受 worker 控制）：照旧从网上刷新一次', async () => {
    const { gate, worker, reloader, control } = shelled({ controlled: false });

    await gate.check();

    expect(worker.updates).toBe(0);
    expect(reloader.reload).toHaveBeenCalledOnce();
    expect(control.view.outcome).toBe('reloading');
  });

  it('等的时候版本回到一致：不再等，新版本下载好也不自动刷新', async () => {
    const { gate, worker, reloader, versions } = shelled();
    worker.finds = 'newer';
    await gate.check();
    await settle();

    versions.current = SAME;
    await gate.check();
    worker.says(NEWER_BUILD);
    await settle();

    expect(reloader.reload).not.toHaveBeenCalled();
  });
});

describe('版本提示', () => {
  const CLIENT = { apiVersion: 1, tunnelVersion: 1 };
  it('本机地址被拒只提示换到安装地址，没有刷新或升级操作', () => {
    const notice = versionNotice(
      {
        state: { status: 'unreadable', reason: 'web_host_forbidden' },
        mode: { kind: 'local' },
        outcome: undefined,
      },
      CLIENT,
    );
    expect(notice?.title).toContain('地址');
    expect(notice?.body).toContain('安装');
    // How to open it from the network, as the Server's refusal page says.
    expect(notice?.body).toContain('vibench config set server.web_bind <这台 Mac 的 IP>');
    expect(notice?.body).not.toContain('不支持');
    expect(notice?.action?.kind).toBe('recheck');
  });

  const mismatch = (direction: 'host_older' | 'web_older' | 'mixed', host: Partial<VersionInfo>): VersionState => ({
    status: 'mismatch',
    direction,
    host: { ...SAME, ...host },
  });

  it('一致、检查中、离线：不提示（离线由各处的「连不上 Server」说明）', () => {
    for (const state of [{ status: 'equal', host: SAME }, { status: 'checking' }, { status: 'offline' }] as const) {
      expect(versionNotice({ state, mode: { kind: 'local' }, outcome: undefined }, CLIENT)).toBeUndefined();
    }
  });

  it('本机页面不一致：请刷新，写明两边的版本', () => {
    const notice = versionNotice(
      {
        state: mismatch('web_older', { apiVersion: 2, build: 'abc1234' }),
        mode: { kind: 'local' },
        outcome: undefined,
      },
      CLIENT,
    );

    expect(notice).toMatchObject({ title: '页面版本已变化，请刷新', action: { kind: 'refresh', label: '刷新' } });
    expect(notice!.versions).toEqual(['页面 API 1 · 隧道 1', 'Server API 2 · 隧道 1 · 构建 abc1234']);
  });

  it('两边的构建号都写上，完整的 git SHA 只写前 12 位', () => {
    const sha = '0123456789abcdef0123456789abcdef01234567';
    const host = { apiVersion: 2, build: 'fedcba9876543210fedcba9876543210fedcba98' };
    const local = versionNotice(
      { state: mismatch('web_older', host), mode: { kind: 'local' }, outcome: undefined },
      CLIENT,
      sha,
    );
    const hosted = versionNotice(
      { state: mismatch('web_older', host), mode: HOSTED, outcome: undefined },
      CLIENT,
      'dev',
    );
    const unreadable = versionNotice(
      { state: { status: 'unreadable' }, mode: HOSTED, outcome: undefined },
      CLIENT,
      sha,
    );

    expect(local!.versions).toEqual([
      '页面 API 1 · 隧道 1 · 构建 0123456789ab',
      'Server API 2 · 隧道 1 · 构建 fedcba987654',
    ]);
    expect(hosted!.versions).toEqual(['网页 API 1 · 隧道 1 · 构建 dev', '主机 API 2 · 隧道 1 · 构建 fedcba987654']);
    expect(unreadable!.versions).toEqual(['网页 API 1 · 隧道 1 · 构建 0123456789ab']);
  });

  it('本机页面按了刷新而草稿存不下：说明会丢，给仍然刷新', () => {
    const notice = versionNotice(
      { state: mismatch('host_older', { tunnelVersion: 1 }), mode: { kind: 'local' }, outcome: 'drafts_unsaved' },
      CLIENT,
    );

    expect(notice!.body).toContain('没能保存');
    expect(notice!.action).toEqual({ kind: 'force_refresh', label: '仍然刷新' });
  });

  it('托管：主机落后要升级主机，不给刷新', () => {
    const notice = versionNotice({ state: mismatch('host_older', {}), mode: HOSTED, outcome: undefined }, CLIENT);

    expect(notice!.title).toBe('这台 Mac 上的 Vibench 需要更新');
    expect(notice!.copy?.kind).toBe('copy_command');
    expect(notice!.body).toContain('vibench upgrade');
    expect(notice!.action?.kind).not.toBe('refresh');
  });

  it.each([
    ['reloading', '正在刷新到新版本', undefined],
    ['reloaded_before', '网页已刷新，仍比主机旧', 'refresh'],
    ['drafts_unsaved', '网页需要刷新到新版本', 'force_refresh'],
    ['mark_unsaved', '网页需要刷新到新版本', 'force_refresh'],
  ] as const)('托管、网页落后（%s）', (outcome, title, action) => {
    const notice = versionNotice({ state: mismatch('web_older', { apiVersion: 2 }), mode: HOSTED, outcome }, CLIENT);

    expect(notice!.title).toBe(title);
    expect(notice!.action?.kind).toBe(action);
  });

  it.each([
    ['fetching_web', '正在下载新版本', undefined],
    ['no_newer_web', '网页还没有这个版本', 'recheck'],
    ['web_download_failed', '新版本没能下载', 'recheck'],
  ] as const)('托管、网页旧、等离线外壳的新版本（%s）', (outcome, title, action) => {
    const notice = versionNotice({ state: mismatch('web_older', { apiVersion: 2 }), mode: HOSTED, outcome }, CLIENT);

    expect(notice!.title).toBe(title);
    expect(notice!.action?.kind).toBe(action);
    expect(notice!.versions).toHaveLength(2);
  });

  it('一高一低：列出两组版本，先升级 Mac 再检查', () => {
    const notice = versionNotice(
      { state: mismatch('mixed', { apiVersion: 2, tunnelVersion: 0 + 1 }), mode: HOSTED, outcome: undefined },
      { apiVersion: 1, tunnelVersion: 2 },
    );

    expect(notice!.title).toBe('网页和 Mac 的版本对不上');
    expect(notice!.versions).toEqual(['网页 API 1 · 隧道 2', '主机 API 2 · 隧道 1 · 构建 dev']);
    expect(notice!.body).toContain('vibench upgrade');
    expect(notice!.copy?.kind).toBe('copy_command');
  });

  it('读不懂：本机说 Server，托管说无法连接主机，都可以重新检查', () => {
    const local = versionNotice(
      { state: { status: 'unreadable' }, mode: { kind: 'local' }, outcome: undefined },
      CLIENT,
    );
    const hosted = versionNotice({ state: { status: 'unreadable' }, mode: HOSTED, outcome: undefined }, CLIENT);

    expect(local!.title).toBe('读不懂 Server 的版本');
    expect(hosted!.title).toBe('无法连接主机');
    expect(local!.action).toEqual({ kind: 'recheck', label: '重新检查' });
    expect(local!.versions).toEqual(['页面 API 1 · 隧道 1']);
  });

  it('提示里没有未验证的主机名和中转地址', () => {
    const mode: ConnectionMode = {
      kind: 'hosted',
      relayOrigin: 'https://evil.example',
      hostId: 'mac-of-someone',
      trusted: false,
    };
    for (const state of [
      mismatch('web_older', { apiVersion: 2 }),
      mismatch('host_older', {}),
      { status: 'unreadable' } as const,
    ]) {
      const text = JSON.stringify(versionNotice({ state, mode, outcome: undefined }, CLIENT));
      expect(text).not.toContain('evil.example');
      expect(text).not.toContain('mac-of-someone');
    }
  });
});

function asText(kept: unknown): string | undefined {
  return typeof kept === 'string' ? kept : undefined;
}
