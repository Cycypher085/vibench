import { createMemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';
import { startState } from '@/lib/issue-edit.ts';
import { useReturnedStartError } from '@/pages/use-issue-submission.ts';
import { issue, ISSUE_ID } from '@/storybook/fixtures.ts';

let router: ReturnType<typeof createMemoryRouter>;
vi.mock('react-router', async (load) => ({
  ...(await load<typeof import('react-router')>()),
  useLocation: () => router.state.location,
  useNavigate: () => router.navigate,
}));
vi.mock('@/app/runtime.ts', () => ({}));
vi.mock('@/components/panel.tsx', () => ({}));

const path = '/issues/' + ISSUE_ID + '/edit';
const routes = [{ path }];
const saved = issue({
  revision: '2026-12-13T01:00:00.000Z',
  run: { status: 'draft', session: null },
});

it.each(['issue_device_locked', 'dispatcher_offline'])(
  '%s 只属于对应草稿、版本，消费后重载保留其他历史状态',
  async (code) => {
    const failure = { code, message: '没有启动' };
    const state = { noTrail: true, ...startState(saved, failure) };
    router = createMemoryRouter(routes, { initialEntries: [{ pathname: path, search: '?a=b', hash: '#edit', state }] });
    expect(useReturnedStartError(saved).error).toMatchObject(failure);
    expect(useReturnedStartError({ ...saved, id: 'other' }).error).toBeNull();
    const newer = { ...saved, revision: '2026-12-13T02:00:00.000Z' };
    expect(useReturnedStartError(newer).error).toBeNull();
    await useReturnedStartError(newer).dismiss();
    expect(router.state.historyAction).toBe('REPLACE');
    expect(router.state.location).toMatchObject({
      pathname: path,
      search: '?a=b',
      hash: '#edit',
      state: { noTrail: true },
    });
    const entry = structuredClone(router.state.location);
    router.dispose();
    router = createMemoryRouter(routes, { initialEntries: [entry] });
    expect(useReturnedStartError(saved).error).toBeNull();
    await router.navigate(path, { replace: true, state: startState(newer, failure) });
    expect(useReturnedStartError(newer).error).toMatchObject(failure);
    await useReturnedStartError(newer).dismiss();
    expect(useReturnedStartError(newer).error).toBeNull();
    router.dispose();
  },
);
