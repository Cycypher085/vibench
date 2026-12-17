import { server } from '@/storybook/runtime.ts';
import { playCoordinator } from '@/storybook/fake-server/coordinators.ts';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { paths } from '@/app/paths.ts';
import { flag, question, routerReply, userSays } from '@/storybook/coordinator/build.ts';
import { storyRouter } from '@/storybook/route.ts';
import { coordinatorWorld } from '@/storybook/scenes/coordinators.ts';
import { CoordinatorsPage } from './CoordinatorsPage.tsx';

function recordsWorld() {
  const world = coordinatorWorld();
  const { work } = world.coordinators!.find((row) => row.id === 'c-search')!.demo;
  const at = '2026-12-03T07:16:00.000Z';
  work.tasks = work.tasks.map((task) =>
    task.n === 3
      ? {
          ...task,
          dependsOn: [2],
          content: '按相关度排序，分数相同的结果按最近更新时间排序。',
        }
      : task,
  );
  work.flags = [
    { ...work.flags[0]!, state: '等待确认编译选项', links: ['T3'], blocking: true },
    flag(2, '测试库缺少样本', { status: 'closed', state: '已补齐样本' }),
  ];
  work.questions = [
    question(1, '是否沿用 SQLite？', { status: 'answered', answer: { option: '是', text: '避免额外部署服务。' } }),
    question(2, '是否需要独立搜索服务？', { status: 'skipped' }),
  ];
  work.decisions = [{ ...work.decisions[0]!, links: ['Q1', 'Q2'] }];
  work.entries = [
    ...work.entries,
    userSays(13, at, 'F1 会影响搜索吗？', 3),
    routerReply(14, at, 3, '按 D1 选用的分词器需要 SQLite 支持。F1 还在核对，T3 暂时受阻。F2 已解决。'),
  ];
  work.blocks = [...work.blocks, { n: 3, state: 'done' }];
  return world;
}

const meta = {
  title: 'Coordinator/记录详情',
  id: 'coordinator-records',
  component: CoordinatorsPage,
  parameters: { url: paths.coordinator('c-search'), world: recordsWorld() },
  globals: { viewport: { value: 'wide', isRotated: false } },
} satisfies Meta<typeof CoordinatorsPage>;
export default meta;
type Story = StoryObj<typeof meta>;

const page = () => within(document.body);
const dialog = (name: string) => page().findByRole('dialog', { name });
const dismissed = () => waitFor(() => expect(page().queryByRole('dialog')).toBeNull());

export const Browse: Story = { name: '查看三类记录和关联问题' };

export const StatusList: Story = {
  name: '左栏的 Status 是列表，编号没有下划线，折着也能点开',
  play: async () => {
    const status = await page().findByRole('region', { name: 'Status' });
    expect(within(status).getAllByRole('listitem').length).toBeGreaterThan(4);
    const summary = status.querySelector('.st-sum')!;
    expect(summary.scrollHeight).toBeGreaterThan(summary.clientHeight);
    const ref = within(summary as HTMLElement).getByRole('button', { name: '查看 D1' });
    expect(getComputedStyle(ref).textDecorationLine).toBe('none');
    const thread = within(page().getByRole('main', { name: 'Thread' }));
    expect(getComputedStyle(thread.getByRole('button', { name: '查看 F2' })).textDecorationLine).toBe('underline');
    await userEvent.hover(ref);
    expect(await page().findByRole('tooltip')).toHaveTextContent('D1');
    await userEvent.click(ref);
    await dialog('Decision D1');
    await userEvent.keyboard('{Escape}');
    await dismissed();
    expect(summary).toHaveClass('clamp');
    await userEvent.click(within(summary as HTMLElement).getByText(/索引和迁移已交/));
    expect(summary).not.toHaveClass('clamp');
  },
};

export const PhoneStatus: Story = {
  name: '手机顶上的下一步是列表，先显示两行，编号能点开',
  globals: { viewport: { value: 'phone', isRotated: false } },
  play: async () => {
    const progress = within(await page().findByRole('region', { name: '进展' }));
    await userEvent.click(await progress.findByRole('button', { name: '展开全文' }));
    expect(progress.getAllByRole('listitem')).toHaveLength(3);
    const ref = progress.getByRole('button', { name: '查看 T4' });
    expect(getComputedStyle(ref).textDecorationLine).toBe('none');
    await userEvent.click(ref);
    await dialog('Task T4');
    await storyRouter.current!.navigate(-1);
    await dismissed();
    await userEvent.click(progress.getByRole('button', { name: '显示摘要' }));
    await progress.findByRole('button', { name: '展开全文' });
  },
};

export const Records: Story = {
  name: '左栏和 Thread 打开同一条记录，查看问题、阻塞和 Worker',
  play: async () => {
    const side = within(await page().findByRole('complementary', { name: 'Coordinator 的 component' }));
    await userEvent.click(within(side.getByRole('region', { name: 'Decisions' })).getByRole('button', { name: /D1/ }));
    const decision = await dialog('Decision D1');
    expect(decision).toHaveTextContent('是否沿用 SQLite？');
    expect(decision).toHaveTextContent('避免额外部署服务。');
    expect(decision).toHaveTextContent('是否需要独立搜索服务？');
    expect(decision).toHaveTextContent('没回答');
    await userEvent.keyboard('{Escape}');
    await dismissed();
    await userEvent.click(side.getByRole('button', { name: /node 的 SQLite 版本不明/ }));
    expect(await dialog('Flag F1')).toHaveTextContent('等待确认编译选项');
    await userEvent.click(page().getByRole('button', { name: '关闭详情' }));
    await dismissed();
    await userEvent.click(side.getByRole('button', { name: /Server：搜索接口和排序/ }));
    const task = await dialog('Task T3');
    expect(task).toHaveTextContent('接口草案出来了');
    expect(task).toHaveTextContent('T2');
    expect(task).toHaveTextContent('F1');
    await userEvent.keyboard('{Escape}');
    await dismissed();
    const thread = within(page().getByRole('main', { name: 'Thread' }));
    const ref = thread.getByRole('button', { name: '查看 F2' });
    await userEvent.hover(ref);
    expect(await page().findByRole('tooltip')).toHaveTextContent('测试库缺少样本');
    await userEvent.click(ref);
    expect(await dialog('Flag F2')).toHaveTextContent('已补齐样本');
    await userEvent.keyboard('{Escape}');
    await dismissed();
    await userEvent.click(thread.getAllByRole('button', { name: '查看 T3' }).at(-1)!);
    await userEvent.click(within(await dialog('Task T3')).getByRole('button', { name: /search-api/ }));
    await dismissed();
    await waitFor(() => expect(storyRouter.current!.state.location.search).toContain('worker=search-api'));
  },
};

export const Phone: Story = {
  name: '手机点编号直达详情，后退回到全局或 Thread',
  globals: { viewport: { value: 'phone', isRotated: false } },
  play: async () => {
    await userEvent.click(await page().findByRole('button', { name: '查看全局' }));
    const side = within(page().getByRole('region', { name: 'Decisions' }));
    await userEvent.click(side.getByRole('button', { name: /D1/ }));
    expect(await dialog('Decision D1')).toHaveTextContent('是否沿用 SQLite？');
    await storyRouter.current!.navigate(-1);
    await dismissed();
    await userEvent.click(page().getByRole('button', { name: '关闭全局' }));
    await page().findByRole('button', { name: '查看全局' });
    const thread = within(page().getByRole('main', { name: 'Thread' }));
    await userEvent.click(thread.getAllByRole('button', { name: '查看 F1' })[0]!);
    expect(await dialog('Flag F1')).toHaveTextContent('等待确认编译选项');
    // A normal close must never flash the fallback for a restored history entry.
    const inserted: Node[] = [];
    const observer = new MutationObserver((changes) => {
      for (const change of changes) inserted.push(...change.addedNodes);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    try {
      await userEvent.click(page().getByRole('button', { name: '关闭详情' }));
      await dismissed();
      await waitFor(() => expect(storyRouter.current!.state.location.state?.layers).toBeUndefined());
    } finally {
      observer.disconnect();
    }
    expect(inserted.some((node) => node.textContent?.includes('详情已关闭'))).toBe(false);
    await userEvent.click(thread.getAllByRole('button', { name: '查看 T3' }).at(-1)!);
    await userEvent.click(within(await dialog('Task T3')).getByRole('button', { name: /search-api/ }));
    await waitFor(() => expect(storyRouter.current!.state.location.search).toContain('worker=search-api'));
    await storyRouter.current!.navigate(-1);
    await page().findByRole('button', { name: '查看全局' });
    expect(page().queryByRole('dialog')).toBeNull();
  },
};

async function openTask() {
  const side = within(await page().findByRole('complementary', { name: 'Coordinator 的 component' }));
  await userEvent.click(side.getByRole('button', { name: /Server：搜索接口和排序/ }));
  return within(await dialog('Task T3'));
}

export const LoadingTask: Story = {
  name: '读取正文时已有依赖和最新备注',
  play: async () => {
    server.world.answers.getCoordinatorTask = { holdResponse: true };
    const task = await openTask();
    await waitFor(() => expect(server.responseHeld('getCoordinatorTask')).toBe(true));
    expect(task.getByText('正在读取正文')).toBeVisible();
    expect(task.getByText(/接口草案出来了/)).toBeVisible();
    expect(task.getByText(/T2/)).toBeVisible();
    delete server.world.answers.getCoordinatorTask;
    server.releaseResponse('getCoordinatorTask');
    expect(await task.findByText(/按相关度排序/)).toBeVisible();
  },
};

export const TaskError: Story = {
  name: '正文读取失败后重试',
  play: async () => {
    server.world.answers.getCoordinatorTask = {
      fail: { status: 500, code: 'internal_error', message: '读取失败，请稍后再试' },
    };
    const task = await openTask();
    expect(await task.findByText(/读取失败，请稍后再试/)).toBeVisible();
    delete server.world.answers.getCoordinatorTask;
    await userEvent.click(task.getByRole('button', { name: '重试' }));
    expect(await task.findByText(/按相关度排序/)).toBeVisible();
  },
};

export const TaskUpdated: Story = {
  name: '详情开着时追加备注，保留已读正文',
  play: async () => {
    const task = await openTask();
    expect(await task.findByText(/按相关度排序/)).toBeVisible();
    server.world.answers.getCoordinatorTask = { holdResponse: true };
    playCoordinator(server, 'c-search', (demo) => ({
      ...demo,
      work: {
        ...demo.work,
        tasks: demo.work.tasks.map((row) =>
          row.n === 3
            ? {
                ...row,
                notes: [...row.notes, { by: 'builder', at: '2026-12-03T07:19:00.000Z', text: '排序测试已通过' }],
              }
            : row,
        ),
      },
    }));
    await waitFor(() => expect(server.responseHeld('getCoordinatorTask')).toBe(true));
    expect(task.getByText(/按相关度排序/)).toBeVisible();
    expect(task.queryByText('正在读取正文')).toBeNull();
    delete server.world.answers.getCoordinatorTask;
    server.releaseResponse('getCoordinatorTask');
    expect(await task.findByText(/排序测试已通过/)).toBeVisible();
    expect(task.getByText(/接口草案出来了/)).toBeVisible();
  },
};
