import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient } from '../src/lib/api/client.ts';

// The worktree calls of the HTTP API (kb/docs/server-api.md「worktree Issue 的 worktree」, worktree
// main plan「src/http/app.ts 和 schemas.ts」): merging, its preview, refreshing, rebuilding and
// recycling the worktree, and ending an issue that still has unmerged work.

function fakeFetch(respond: (url: string) => unknown, status = 200) {
  const requests: Array<[string, string, string | undefined]> = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push([init?.method ?? 'GET', String(input), typeof init?.body === 'string' ? init.body : undefined]);
    return new Response(JSON.stringify(respond(String(input))), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  });
  return { fetch, requests };
}

describe('worktree 的接口', () => {
  it('合并：预览读出全文和目标分支，合并发出 Agent 的选择和打断，回的是启动的结果', async () => {
    const { fetch, requests } = fakeFetch((url) =>
      url.endsWith('/preview')
        ? { text: 'You are in the merge phase', target: 'main' }
        : { issue: { id: 'iss_1' }, startError: null },
    );
    const api = createApiClient({ fetch });
    await expect(api.mergePreview('iss_1')).resolves.toEqual({ text: 'You are in the merge phase', target: 'main' });
    await expect(
      api.mergeIssue('iss_1', { agent: 'claude', model: 'claude-opus-5-5', effort: 'high', interrupt: true }),
    ).resolves.toEqual({ issue: { id: 'iss_1' }, startError: null });
    expect(requests).toEqual([
      ['GET', '/api/issues/iss_1/merge/preview', undefined],
      [
        'POST',
        '/api/issues/iss_1/merge',
        '{"agent":"claude","model":"claude-opus-5-5","effort":"high","interrupt":true}',
      ],
    ]);
  });

  it('rebase：预览读出全文、目标分支和建议的 Agent，开始时发出 Agent 的选择和打断', async () => {
    const preview = {
      text: 'You are in the rebase phase',
      target: 'main',
      selection: { agent: 'claude', model: 'claude-opus-5-5', effort: 'high' },
    };
    const { fetch, requests } = fakeFetch((url) =>
      url.endsWith('/preview') ? preview : { issue: { id: 'iss_1' }, startError: null },
    );
    const api = createApiClient({ fetch });
    await expect(api.rebasePreview('iss_1')).resolves.toEqual(preview);
    await expect(
      api.rebaseIssue('iss_1', { agent: 'claude', model: 'claude-opus-5-5', effort: 'high', interrupt: true }),
    ).resolves.toEqual({ issue: { id: 'iss_1' }, startError: null });
    expect(requests).toEqual([
      ['GET', '/api/issues/iss_1/rebase/preview', undefined],
      [
        'POST',
        '/api/issues/iss_1/rebase',
        '{"agent":"claude","model":"claude-opus-5-5","effort":"high","interrupt":true}',
      ],
    ]);
  });

  it('快进回 Issue；被拒时是带错误码的 ApiError', async () => {
    const ok = fakeFetch(() => ({ issue: { id: 'iss_1' } }));
    await expect(createApiClient({ fetch: ok.fetch }).fastForwardWorktree('iss_1')).resolves.toEqual({ id: 'iss_1' });
    expect(ok.requests).toEqual([['POST', '/api/issues/iss_1/worktree/fast-forward', '{}']]);
    const refused = fakeFetch(
      () => ({ error: { code: 'worktree_not_fast_forward', message: '任务分支有自己的提交，不能快进' } }),
      409,
    );
    const error = await createApiClient({ fetch: refused.fetch })
      .fastForwardWorktree('iss_1')
      .catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, code: 'worktree_not_fast_forward' });
  });

  it('刷新、重建、回收都回 Issue；回收不强制时请求体为空', async () => {
    const { fetch, requests } = fakeFetch(() => ({ issue: { id: 'iss_1' } }));
    const api = createApiClient({ fetch });
    await expect(api.refreshWorktree('iss_1')).resolves.toEqual({ id: 'iss_1' });
    await expect(api.rebuildWorktree('iss_1')).resolves.toEqual({ id: 'iss_1' });
    await expect(api.recycleWorktree('iss_1')).resolves.toEqual({ id: 'iss_1' });
    await api.recycleWorktree('iss_1', { force: true });
    expect(requests).toEqual([
      ['POST', '/api/issues/iss_1/worktree/refresh', '{}'],
      ['POST', '/api/issues/iss_1/worktree/rebuild', '{}'],
      ['POST', '/api/issues/iss_1/worktree/recycle', '{}'],
      ['POST', '/api/issues/iss_1/worktree/recycle', '{"force":true}'],
    ]);
  });

  it('结束时确认了未合并的工作：acknowledgeUnmerged 和 interrupt 一起带上', async () => {
    const { fetch, requests } = fakeFetch(() => ({ issue: { id: 'iss_1' } }));
    const api = createApiClient({ fetch });
    await api.acceptIssue('iss_1', { interrupt: true, acknowledgeUnmerged: true });
    await api.cancelIssue('iss_1', { acknowledgeUnmerged: true });
    expect(requests.map(([, , body]) => body)).toEqual([
      '{"interrupt":true,"acknowledgeUnmerged":true}',
      '{"acknowledgeUnmerged":true}',
    ]);
  });

  it('409 worktree_unmerged 原样成为 ApiError，message 是 Server 写的几个提交、几处改动', async () => {
    const { fetch } = fakeFetch(
      () => ({ error: { code: 'worktree_unmerged', message: '任务分支上有 3 个提交没有合并到 main' } }),
      409,
    );
    const api = createApiClient({ fetch });
    const error = await api.acceptIssue('iss_1').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 409,
      code: 'worktree_unmerged',
      message: '任务分支上有 3 个提交没有合并到 main',
    });
  });
});
