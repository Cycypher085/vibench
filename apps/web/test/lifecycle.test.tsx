import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, sync } from '../src/app/runtime.ts';
import { type Lifecycle, useLifecycle } from '../src/features/workbench/use-lifecycle.ts';
import { ApiError } from '../src/lib/api/client.ts';
import type { Issue } from '../src/lib/api/types.ts';
import { issue, session } from '../src/storybook/fixtures.ts';

let root: Root | undefined;
let client: QueryClient;
let lifecycle: Lifecycle;
let started: ReturnType<typeof vi.fn<() => void>>;

afterEach(() => {
  root?.unmount();
  client?.clear();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

function mount(value: Issue) {
  root?.unmount();
  vi.restoreAllMocks();
  client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  started = vi.fn<() => void>();
  vi.spyOn(sync, 'storeIssue').mockImplementation(() => undefined);
  function Probe() {
    lifecycle = useLifecycle(value, { run: started, disabled: false });
    return null;
  }
  const node = document.createElement('div');
  document.body.append(node);
  root = createRoot(node);
  flushSync(() =>
    root!.render(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    ),
  );
}

const act = (run: () => void) => flushSync(run);
const idle = () => issue({ run: { status: 'pending_acceptance' } });
const working = () => issue({ run: { session: session({ busy: true }) } });

describe('改工作流状态：能撤回的直接生效，要打断或会丢东西的先问', () => {
  it('确认通过：Agent 没在工作就直接结束，不弹确认', async () => {
    mount(idle());
    const accept = vi.spyOn(api, 'acceptIssue').mockResolvedValue(idle());
    act(() => lifecycle.accept());
    expect(lifecycle.change).toBeUndefined();
    await vi.waitFor(() => expect(accept).toHaveBeenCalledWith(idle().id, {}));
    await vi.waitFor(() => expect(lifecycle.busy).toBe(false));
    expect(lifecycle.change).toBeUndefined();
  });

  it('标记为完成（草稿）和重新打开也直接生效', async () => {
    mount(issue({ run: { status: 'draft', session: null } }));
    const accept = vi.spyOn(api, 'acceptIssue').mockResolvedValue(idle());
    act(() => lifecycle.accept());
    expect(lifecycle.change).toBeUndefined();
    await vi.waitFor(() => expect(accept).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(lifecycle.busy).toBe(false));

    mount(issue({ run: { status: 'done' } }));
    const reopen = vi.spyOn(api, 'reopenIssue').mockResolvedValue(idle());
    act(() => lifecycle.reopen());
    expect(lifecycle.change).toBeUndefined();
    await vi.waitFor(() => expect(reopen).toHaveBeenCalledTimes(1));
  });

  it('确认通过：已知 Agent 在工作，先在弹层确认打断，确认后带 interrupt 发送', async () => {
    mount(working());
    const accept = vi.spyOn(api, 'acceptIssue').mockResolvedValue(idle());
    act(() => lifecycle.accept());
    expect(accept).not.toHaveBeenCalled();
    expect(lifecycle.change).toMatchObject({ action: 'accept', interrupt: true });
    act(() => lifecycle.confirm());
    await vi.waitFor(() => expect(accept).toHaveBeenCalledWith(working().id, { interrupt: true }));
    await vi.waitFor(() => expect(lifecycle.change).toBeUndefined());
  });

  it('启动和取消 Issue 仍先弹确认', () => {
    mount(issue({ run: { status: 'draft', session: null } }));
    act(() => lifecycle.request('start'));
    expect(lifecycle.change?.action).toBe('start');
    expect(started).not.toHaveBeenCalled();
    act(() => lifecycle.confirm());
    expect(started).toHaveBeenCalledTimes(1);

    mount(idle());
    const cancel = vi.spyOn(api, 'cancelIssue').mockResolvedValue(idle());
    act(() => lifecycle.cancel());
    expect(lifecycle.change?.action).toBe('cancel');
    expect(cancel).not.toHaveBeenCalled();
  });

  it('直接验证时 Server 回 issue_busy：打开弹层的打断步骤，确认后带 interrupt 重发', async () => {
    mount(idle());
    const accept = vi
      .spyOn(api, 'acceptIssue')
      .mockRejectedValueOnce(new ApiError(409, 'issue_busy', 'Agent 正在工作'))
      .mockResolvedValueOnce(idle());
    act(() => lifecycle.accept());
    await vi.waitFor(() => expect(lifecycle.change).toMatchObject({ action: 'accept', interrupt: true }));
    expect(lifecycle.error).toBeUndefined();
    expect(lifecycle.notice).toBeUndefined();
    act(() => lifecycle.confirm());
    await vi.waitFor(() => expect(accept).toHaveBeenLastCalledWith(idle().id, { interrupt: true }));
    await vi.waitFor(() => expect(lifecycle.change).toBeUndefined());
  });

  it('To Merge 里直接完成时 Server 回 worktree_unmerged：打开弹层的未合并步骤，确认后带 acknowledgeUnmerged', async () => {
    const merging = issue({ run: { status: 'pending_merge', workspace: 'worktree', toMergeAt: '2026-11-11T00:00:00.000Z' } });
    mount(merging);
    const accept = vi
      .spyOn(api, 'acceptIssue')
      .mockRejectedValueOnce(new ApiError(409, 'worktree_unmerged', '任务分支上有 2 个提交没有合并'))
      .mockResolvedValueOnce(merging);
    act(() => lifecycle.accept());
    await vi.waitFor(() => expect(lifecycle.change?.unmerged).toBe('任务分支上有 2 个提交没有合并'));
    act(() => lifecycle.confirm());
    await vi.waitFor(() => expect(accept).toHaveBeenLastCalledWith(merging.id, { acknowledgeUnmerged: true }));
    await vi.waitFor(() => expect(lifecycle.change).toBeUndefined());
  });

  it('直接生效的失败写在按钮下方，不弹弹层；弹层里的失败仍留在弹层', async () => {
    mount(idle());
    vi.spyOn(api, 'acceptIssue').mockRejectedValue(new ApiError(503, 'dispatcher_offline', '主设备离线'));
    act(() => lifecycle.accept());
    await vi.waitFor(() => expect(lifecycle.notice?.title).toBe('状态没有修改'));
    expect(lifecycle.change).toBeUndefined();
    expect(lifecycle.error).toBeUndefined();

    mount(idle());
    vi.spyOn(api, 'cancelIssue').mockRejectedValue(new ApiError(503, 'dispatcher_offline', '主设备离线'));
    act(() => lifecycle.cancel());
    act(() => lifecycle.confirm());
    await vi.waitFor(() => expect(lifecycle.error?.title).toBe('状态没有修改'));
    expect(lifecycle.change?.action).toBe('cancel');
    expect(lifecycle.notice).toBeUndefined();
  });
});
