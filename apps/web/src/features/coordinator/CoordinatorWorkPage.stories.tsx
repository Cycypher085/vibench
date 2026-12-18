import type { Meta, StoryObj } from '@storybook/react-vite';
import { useRef, useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { DemoPanel } from '@/storybook/coordinator/DemoPanel.tsx';
import { sessionView } from '@/storybook/coordinator/project.ts';
import { workerThought } from '@/lib/coordinator-work.ts';
import {
  demoAdvance,
  demoEnd,
  demoNext,
  demoRename,
  demoReopen,
  demoRetry,
  demoSend,
  demoStart,
  type WorkDemo,
} from '@/storybook/coordinator/work-demo.ts';
import { CoordinatorWorkPage } from './CoordinatorWorkPage.tsx';
import { useDraftStore } from './use-draft-store.ts';

// Coordinator 工作页（桌面，kb/docs/coordinator/ui/02-work.md、03-workers.md）：一条已有的工作和一次续话。
// 互动由故事的 fixture 持有（src/storybook/coordinator/work-demo.ts）：说的话排给 Router，左下角
// 「演示」的每一步放出 Server 接着会推来的变化；改名、End、Reopen、重试也由 fixture 照 Server 的规则改。
// 页面组件只接数据和动作。没有接 Server。从首页进来、新建和 Router 停下了见 CoordinatorHomePage 的故事。

/**
 * `refuseSend`: every send fails, as the server refusing it would. `throwOnce`: the first send throws
 * before it returns anything, the next ones go.
 */
function Demo({
  start,
  refuseSend = false,
  throwOnce = false,
}: {
  start: () => WorkDemo;
  refuseSend?: boolean;
  throwOnce?: boolean;
}) {
  const [demo, setDemo] = useState(start);
  const thrown = useRef(false);
  const [open, setOpen] = useState<string | null>(null);
  const drafts = useDraftStore();
  const next = demoNext(demo);
  return (
    <div style={{ height: '100vh', position: 'relative' }}>
      <CoordinatorWorkPage
        work={{
          ...demo.work,
          router: { ...demo.work.router, session: sessionView(demo.work) },
          renderThought: (id) => workerThought(demo.sessions[id] ?? []),
        }}
        now={demo.now}
        openWorker={open}
        session={open ? { items: demo.sessions[`as_${open}`] ?? [] } : null}
        freshTasks={new Set(demo.fresh)}
        onOpenWorker={setOpen}
        drafts={drafts}
        draftKey="work"
        onDraft={(text) => drafts.edit('work', text)}
        onCompose={() => drafts.compose('work')}
        onSend={() =>
          drafts.send('work', (text) => {
            if (throwOnce && !thrown.current) {
              thrown.current = true;
              throw new Error('refused');
            }
            return refuseSend ? Promise.reject(new Error('refused')) : setDemo((current) => demoSend(current, text));
          })
        }
        onRename={(text) => setDemo((current) => demoRename(current, text))}
        onEnd={() => setDemo(demoEnd)}
        onReopen={() => setDemo(demoReopen)}
        onRetry={() => setDemo(demoRetry)}
      />
      <DemoPanel
        label={`演示 · 第 ${demo.step} 步`}
        next={next}
        idle={
          demo.work.life.state === 'ended'
            ? '已经 end：在 title ⌄ 或底下点 Reopen'
            : demo.step === 0
              ? '先在中间的输入框里说一句，按 Enter'
              : '说一句，Coordinator 会收下'
        }
        onNext={() => setDemo(demoAdvance)}
      />
    </div>
  );
}

const meta = {
  title: 'Coordinator/工作页',
  id: 'coordinator-work',
  component: Demo,
  args: { start: demoStart },
  globals: { viewport: { value: 'wide', isRotated: false } },
} satisfies Meta<typeof Demo>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Continue: Story = {
  name: '一条已有的工作，续一句话',
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const thread = await canvas.findByRole('main', { name: 'Thread' });
    const workers = canvas.getByRole('complementary', { name: 'Workers' });
    const left = canvas.getByRole('complementary', { name: 'Coordinator 的 component' });
    const demo = canvas.getByRole('complementary', { name: '演示' });
    const next = () => userEvent.click(within(demo).getByRole('button', { name: /^下一步/ }));
    await expect(within(thread).getByText('Issue 全文搜索')).toBeVisible();

    // The user's words go in exactly as typed and wait for the Router.
    await userEvent.type(
      within(thread).getByRole('textbox', { name: '对 Coordinator 说，或用 @名字 对某个 Worker 说' }),
      'CLI 也要能搜：vibench search{Enter}',
    );
    const queued = await within(thread).findByRole('region', { name: '排着' });
    await expect(within(queued).getByText('CLI 也要能搜：vibench search')).toBeVisible();
    await expect(within(thread).getByRole('textbox', { name: '对 Coordinator 说，或用 @名字 对某个 Worker 说' })).toHaveValue('');

    // The Router takes the batch and adds a Task.
    await next();
    await expect(await within(thread).findByText('处理中', { selector: '.th-live span' })).toBeVisible();
    await expect(await within(left).findByText('CLI：vibench search')).toBeVisible();

    // It opens a Worker for it: the Worker shows up working, and the reply names it.
    await next();
    const working = await within(workers).findByRole('region', { name: '工作中' });
    await expect(within(working).getByText('search-cli')).toBeVisible();
    await expect(await within(thread).findByText(/它用 Codex/)).toBeVisible();

    // Into the Worker's session; it updates while open.
    await userEvent.click(within(working).getByRole('button', { name: /search-cli/ }));
    await expect(await within(workers).findByText('做 T5：CLI 的 vibench search，调 T3 的接口')).toBeVisible();
    await next();
    await expect(await within(workers).findByText(/9 个用例都过了/)).toBeVisible();

    // Back to the list: the Worker is idle now, its Task submitted.
    await userEvent.click(within(workers).getByRole('button', { name: 'Workers' }));
    const idle = await within(workers).findByRole('region', { name: '空闲' });
    await expect(within(idle).getByText('search-cli')).toBeVisible();

    // The Router reports.
    await next();
    await waitFor(() => expect(thread.textContent).toContain('T5 改成 submitted，和 T2、T3 一起等 review'));
    await expect(within(thread).queryByText('处理中', { selector: '.th-live span' })).toBeNull();
  },
};

/** End while the Router is on a turn and a Worker works, then Reopen: the cut turn goes on. */
export const EndReopen: Story = {
  name: 'Router 处理中时 End，再 Reopen',
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const thread = await canvas.findByRole('main', { name: 'Thread' });
    const workers = canvas.getByRole('complementary', { name: 'Workers' });
    const demo = canvas.getByRole('complementary', { name: '演示' });
    const next = () => userEvent.click(within(demo).getByRole('button', { name: /^下一步/ }));
    await userEvent.type(within(thread).getByRole('textbox', { name: '对 Coordinator 说，或用 @名字 对某个 Worker 说' }), 'CLI 也要能搜{Enter}');
    await next();
    await expect(await within(thread).findByText('处理中', { selector: '.th-live span' })).toBeVisible();

    // The confirmation names the Worker at work and says the Router's turn stops too.
    await userEvent.click(within(thread).getByRole('button', { name: /Issue 全文搜索/ }));
    await userEvent.click(await canvas.findByRole('button', { name: 'End' }));
    const confirm = await canvas.findByRole('dialog', { name: 'End 这个 Coordinator' });
    await expect(confirm).toHaveTextContent('还有 1 个 Worker 在工作，会被停下：search-api。Coordinator 这一轮和排着的话也停在这里。');
    await userEvent.click(within(confirm).getByRole('button', { name: 'End' }));

    // Read only: the cut turn says so, the input is gone, search-api is idle, the menu only reopens.
    await expect(await within(thread).findByText('end 时停下了，这一轮没有回复')).toBeVisible();
    await expect(within(thread).getByText('已经 end，只能看')).toBeVisible();
    await expect(within(thread).queryByRole('textbox', { name: '对 Coordinator 说，或用 @名字 对某个 Worker 说' })).toBeNull();
    await expect(within(within(workers).getByRole('region', { name: '空闲' })).getByText('search-api')).toBeVisible();
    await userEvent.click(within(thread).getByRole('button', { name: /Issue 全文搜索/ }));
    const menu = await canvas.findByRole('dialog', { name: 'Coordinator 的菜单' });
    for (const name of ['改名', 'End', '换一条会话', '重新读取'])
      await expect(within(menu).queryByRole('button', { name })).toBeNull();

    // Reopen: the cut turn is on again and the script carries on.
    await userEvent.click(within(menu).getByRole('button', { name: 'Reopen' }));
    await expect(await within(thread).findByText('处理中', { selector: '.th-live span' })).toBeVisible();
    await expect(within(thread).getByRole('textbox', { name: '对 Coordinator 说，或用 @名字 对某个 Worker 说' })).toBeVisible();
    await next();
    await expect(await within(thread).findByText(/它用 Codex/)).toBeVisible();
  },
};

export const SendFails: Story = {
  name: '发送失败时原稿留在输入框里',
  args: { refuseSend: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const thread = await canvas.findByRole('main', { name: 'Thread' });
    const input = within(thread).getByRole('textbox', { name: '对 Coordinator 说，或用 @名字 对某个 Worker 说' });
    await userEvent.type(input, 'CLI 也要能搜{Enter}');
    // A zero-delay task runs after every promise callback of the refused send has.
    await new Promise<void>((resolve) => setTimeout(resolve));
    await expect(input).toHaveValue('CLI 也要能搜');
    await expect(within(thread).queryByRole('region', { name: '排着' })).toBeNull();
  },
};

export const SendThrows: Story = {
  name: '发送同步抛错：原稿留着，同一稿能再发',
  args: { throwOnce: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const thread = await canvas.findByRole('main', { name: 'Thread' });
    const input = within(thread).getByRole('textbox', { name: '对 Coordinator 说，或用 @名字 对某个 Worker 说' });
    await userEvent.type(input, 'CLI 也要能搜{Enter}');
    await new Promise<void>((resolve) => setTimeout(resolve));
    await expect(input).toHaveValue('CLI 也要能搜');
    await expect(within(thread).queryByRole('region', { name: '排着' })).toBeNull();
    // The same words again: they go this time.
    await userEvent.keyboard('{Enter}');
    const queued = await within(thread).findByRole('region', { name: '排着' });
    await expect([...queued.querySelectorAll('.ub')].map((bubble) => bubble.textContent)).toEqual(['CLI 也要能搜']);
    await waitFor(() => expect(input).toHaveValue(''));
  },
};

/** The same work, left for a person to walk: send, play the steps, open and close a Worker. */
export const Walk: Story = {
  name: '从头开始，自己走一遍',
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const thread = await canvas.findByRole('main', { name: 'Thread' });
    await expect(within(thread).getByRole('textbox', { name: '对 Coordinator 说，或用 @名字 对某个 Worker 说' })).toBeVisible();
    await expect(canvas.getByRole('region', { name: '工作中' })).toBeVisible();
  },
};
