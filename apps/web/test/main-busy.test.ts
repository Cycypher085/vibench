import { describe, expect, it } from 'vitest';
import { mainBusyNotice } from '../src/features/queue/main-busy.ts';
import { ApiError } from '../src/lib/api/client.ts';
import type { BranchHolder } from '../src/lib/api/types.ts';

const holder = (number: number, status: string, queued = false): BranchHolder => ({ id: `i${number}`, number, title: `标题${number}`, status, queued });
const busy = (issues: BranchHolder[]) => new ApiError(409, 'main_branch_busy', '主分支被其他 Issue 占用', undefined, undefined, undefined, issues);
const href = (issueId: string) => `/issues/${issueId}`;

describe('主分支被占用', () => {
  it('挡着的 Issue 一行一个，编号和标题点开它，状态跟在后面', () => {
    const notice = mainBusyNotice(busy([holder(12, 'running'), holder(15, 'waiting', true)]), [], '说明', href);
    expect(notice?.title).toBe('主分支被占用');
    expect(notice?.detail).toBeUndefined();
    expect(notice?.links).toEqual([
      { label: '#12 标题12', to: '/issues/i12', after: ' · 运行中' },
      { label: '#15 标题15', to: '/issues/i15', after: ' · 排队中' },
    ]);
  });

  it('别的错误不算', () => {
    expect(mainBusyNotice(new ApiError(409, 'issue_queued', '已在排队'), [], '说明', href)).toBeUndefined();
  });
});
