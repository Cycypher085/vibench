import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { QUESTIONS_CANCELLED_REASON } from '@vibench/prompts';
import { paths } from '@/app/paths.ts';
import { threadEntries } from '@/lib/coordinator-thread-cache.ts';
import { coordinatorOf, playCoordinator } from '@/storybook/fake-server/coordinators.ts';
import { storyRouter } from '@/storybook/route.ts';
import { panelClock, server, sync } from '@/storybook/runtime.ts';
import {
  ASKING_ID,
  answeredWorld,
  askingWorld,
  FIRST_QUESTION,
  GROUPED_ID,
  groupedCoordinator,
  groupedWorld,
  looseWorld,
  PLAN_REPLY,
  PLANNER,
  SUMMARY,
} from '@/storybook/scenes/coordinator-questions.ts';
import { coordinatorWorld } from '@/storybook/scenes/coordinators.ts';
import type { WorkDemo } from '@/storybook/coordinator/work-demo.ts';
import { CoordinatorsPage } from './CoordinatorsPage.tsx';

// 成组提问的桌面路径（kb/docs/coordinator/ui/01-home.md、02-work.md「答题卡」「底部」），走应用的路由和
// 数据层，连假 Server：首页直达答题面板，逐题选、写、跳过再一次提交，换组留草稿，取消、失败、丢回执，
// End，Worker 的会话，和已经答完的历史题。

const meta = {
  title: 'Coordinator/提问和回答',
  id: 'coordinator-questions',
  component: CoordinatorsPage,
  parameters: { url: paths.coordinator(GROUPED_ID), world: groupedWorld() },
  globals: { viewport: { value: 'wide', isRotated: false } },
} satisfies Meta<typeof CoordinatorsPage>;

export default meta;
type Story = StoryObj<typeof meta>;

const LONG = { timeout: 4000 };
const PLAN_GROUP = `${PLANNER} 问了 3 个问题：下载做在哪一层？`;
const OWN_GROUP = 'Coordinator 问了 2 个问题：功能叫什么名字？';

async function workPage(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  const thread = await canvas.findByRole('main', { name: 'Thread' }, LONG);
  const workers = canvas.getByRole('complementary', { name: 'Workers' });
  return {
    canvas,
    thread,
    workers,
    card: (range: string, root = thread) => within(root).findByRole('region', { name: `问题组 ${range}` }, LONG),
    panel: (root = thread) => within(root).findByRole('region', { name: '回答问题' }, LONG),
    panels: () => canvas.queryAllByRole('region', { name: '回答问题' }),
    bar: () => within(thread).findByRole('group', { name: '等你回答' }, LONG),
    row: async (name: string) => within(await within(thread).findByRole('group', { name: '等你回答' }, LONG)).getByText(
      (_, element) => element?.classList.contains('ask-t') === true && element.textContent === name,
    ),
  };
}

type Panel = HTMLElement;

/** The current Question on the panel. */
const visibleQuestion = (panel: Panel, n: number) => within(panel).findByRole('region', { name: `Question Q${n}` }, LONG);
const option = (question: HTMLElement, name: RegExp) =>
  within(within(question).getByRole('group', { name: '选项' })).getByRole('button', { name });
const words = (question: HTMLElement) => within(question).getByRole('textbox', { name: '自己写回答' });
const tab = (panel: Panel, n: number) => within(panel).getByRole('button', { name: 'Q' + n });
const review = (panel: Panel) => userEvent.click(within(panel).getByRole('button', { name: '核对' }));
const write = (panel: Panel) => userEvent.click(within(panel).getByRole('button', { name: '写一段话' }));
const submit = (panel: Panel) => within(panel).getByRole('button', { name: /^(提交|正在提交)$/ });
const answerWrites = () => server.coordinatorWrites.filter((write) => write.call === 'answer');

const change = (id: string, questions: (each: WorkDemo['work']['questions'][number]) => object, quiet = false) =>
  playCoordinator(
    server,
    id,
    (demo) => ({
      ...demo,
      work: { ...demo.work, questions: demo.work.questions.map((each) => ({ ...each, ...questions(each) })) },
    }),
    { quiet },
  );
const cancel = (numbers: number[], quiet = false) =>
  change(
    GROUPED_ID,
    (each) => (numbers.includes(each.n) ? { status: 'cancelled', cancelledBy: 'router', cancelReason: '不用定了' } : {}),
    quiet,
  );

export const FromHome: Story = {
  name: '从「等你处理」直达答题面板：每组一行，看提问时引的回复不进 Thread',
  parameters: { url: paths.deck() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const inbox = await canvas.findByRole('region', { name: '等你处理' }, LONG);
    await expect(await within(inbox).findAllByRole('link', { name: /Q\d+–Q\d+/ }, LONG)).toHaveLength(2);
    const row = within(inbox).getByRole('link', { name: /Q1–Q3.*下载做在哪一层/ });
    await expect(row).not.toHaveTextContent('决定 T1 拆成几步。');
    await userEvent.click(row);
    const page = await workPage(canvasElement);
    await expect(storyRouter.current!.state.location.search).toBe('?question=1');
    const panel = await page.panel();
    await expect(panel).toHaveTextContent(`来自 ${PLANNER}`);
    await expect(panel).toHaveTextContent('3 个问题');
    const first = await visibleQuestion(panel, 1);
    await expect(first).toHaveTextContent('下载做在哪一层？');
    await expect(option(first, /后台和 Agent 都做/)).toHaveTextContent('建议');

    await userEvent.click(within(panel).getByRole('button', { name: '最大化' }));
    await expect(panel.querySelector('header')).toHaveTextContent('Q1');
    await expect(panel.querySelector('header')).not.toHaveTextContent(PLANNER);
    await expect(within(panel).getByRole('button', { name: '查看完整消息' })).toBeVisible();
    await expect(await within(panel).findByText(PLAN_REPLY, undefined, LONG)).toBeVisible();
    await userEvent.click(await within(panel).findByRole('radio', { name: 'Coordinator 的说明' }, LONG));
    await expect(within(panel).getByText(SUMMARY)).toBeVisible();
    await expect(within(panel).queryByRole('button', { name: /收起消息|展开消息/ })).toBeNull();
    await expect(within(panel).getByRole('region', { name: '完整消息' })).toBeVisible();
    await userEvent.click(within(panel).getByRole('button', { name: '退出最大化' }));
    await expect(within(page.thread).getByText(SUMMARY)).toBeVisible();
    await expect(within(page.workers).queryByRole('region', { name: '回答问题' })).toBeNull();
  },
};

export const SingleQuestion: Story = {
  name: '单题：来源在题签上方',
  parameters: { url: paths.coordinator(ASKING_ID) + '?question=1', world: askingWorld() },
};

function downloadWorld() {
  const reply = [
    '**建议先做后台下载，安装包保留 7 天。**',
    '后台已经能列出每次构建的产物。用户选中一个版本，就能从详情页拿到下载链接。Agent 还需要一个按版本查询的命令。',
    '### 两种入口的区别',
    [
      '| 入口 | 适合的场景 | 还需要做的事 |',
      '| --- | --- | --- |',
      '| 后台 | 临时取一次安装包 | 在详情页放下载按钮 |',
      '| Agent | 脚本安装或批量更新 | 支持指定版本、校验和与失败重试 |',
    ].join('\n'),
    '### 下载中断后怎么办',
    '桌面端安装包约 200 MB。网络中断后，如果服务器支持断点续传，客户端只需要重新下载缺失的部分。',
    '### 文件要保留多久',
    '团队通常只用最近几天的测试版。建议保留一周，并在详情页写明到期时间。正式版仍然长期保存。',
    '请确认入口、续传和保留期限。确定后我会把实现和验证步骤写进 T1。',
  ].join('\n\n');
  const record = groupedCoordinator(reply);
  const { work } = record.demo;
  record.demo.work = {
    ...work,
    questions: work.questions.map((q) => q.n !== 1 ? q : {
      ...q,
      options: [
        { name: '后台和 Agent 都做', description: '支持手动下载和自动更新，需要新增命令和版本校验。' },
        { name: '只做后台', description: '从构建详情页直接下载，先满足测试人员的需要。' },
        { name: '只做 Agent', description: '优先支持脚本安装，手动下载仍需使用命令行。' },
      ],
      recommend: '只做后台',
    }),
  };
  return coordinatorWorld({ coordinators: [record] });
}

export const LongSource: Story = {
  name: '三题：长原话和不同高度的选项',
  parameters: { url: paths.coordinator(GROUPED_ID) + '?question=1', world: downloadWorld() },
};

export const FollowRouter: Story = {
  ...LongSource,
  name: '三题：最大化时上方原话可滚动，切换到 Router 说明后可以定位到 Thread',
  play: async ({ canvasElement }) => {
    const page = await workPage(canvasElement);
    const panel = await page.panel();
    await userEvent.click(within(panel).getByRole('button', { name: '最大化' }));
    await within(panel).findByText(/团队通常只用最近几天/, undefined, LONG);
    const source = panel.querySelector<HTMLElement>('.qp-src')!;
    await expect(source.scrollHeight).toBeGreaterThan(source.clientHeight);
    await expect(getComputedStyle(panel.querySelector('.qp-msg')!).borderTopWidth).toBe('0px');
    await userEvent.click(within(panel).getByRole('radio', { name: 'Coordinator 的说明' }));
    await userEvent.click(within(panel).getByRole('button', { name: '查看完整消息' }));
    await waitFor(() => expect(page.panels()).toHaveLength(0), LONG);
    await expect(within(page.thread).getByText(SUMMARY).closest('.th-entry')).toHaveFocus();
  },
};

export const Answering: Story = {
  name: '逐题选、写、跳过，一次提交：一个气泡，组卡写每题的结果，另一组还在条上',
  play: async ({ canvasElement }) => {
    const page = await workPage(canvasElement);
    const bar = await page.bar();
    await expect(within(bar).getAllByRole('button')).toHaveLength(2);
    // The card where it was asked cannot be answered.
    const card = await page.card('Q1–Q3');
    await expect(card).toHaveTextContent(`Coordinator 问了 3 个问题· 来自 ${PLANNER}`);
    await expect(within(card).queryByRole('textbox')).toBeNull();
    await expect(within(card).getByRole('button', { name: '去回答' })).toBeVisible();

    await userEvent.click(await page.row(PLAN_GROUP));
    const panel = await page.panel();
    await expect(within(panel).getByRole('button', { name: '核对' })).toHaveAttribute('aria-description', '已答 0 / 3');
    await expect(within(panel).queryByRole('button', { name: '提交' })).toBeNull();
    // Picking selects: nothing is sent, the Question folds and the next one unfolds.
    await userEvent.click(option(await visibleQuestion(panel, 1), /后台和 Agent 都做/));
    await expect(tab(panel, 1)).toHaveAttribute('aria-description', '后台和 Agent 都做');
    const second = await visibleQuestion(panel, 2);
    await expect(second).toHaveFocus();
    await expect(within(panel).getAllByRole('region', { name: /^Question Q/ })).toHaveLength(1);
    await expect(within(panel).getByRole('button', { name: '核对' })).toHaveAttribute('aria-description', '已答 1 / 3');
    await expect(answerWrites()).toEqual([]);

    const typed = '  先不做\n\n上线后再看  ';
    await write(panel);
    await userEvent.type(words(second), '  先不做{Shift>}{Enter}{Enter}{/Shift}上线后再看  {Enter}');
    // The line is the first of the words; the leading blanks are theirs and kept in the draft.
    await expect(tab(panel, 2)).toHaveAttribute('aria-description', '  先不做');
    await userEvent.click(within(panel).getByRole('button', { name: '跳过这题' }));
    await expect(tab(panel, 3)).toHaveAttribute('aria-description', '跳过');
    await expect(panel).toHaveTextContent('已答 2 / 3');
    await expect(panel).toHaveTextContent('还有 1 题没答，提交后 Coordinator 会看到「没回答」');

    // A previous question opens again to change: here an option beside the words.
    await userEvent.click(tab(panel, 2));
    const again = await visibleQuestion(panel, 2);
    await expect(words(again)).toHaveValue(typed);
    await userEvent.click(option(again, /不要/));
    await expect(tab(panel, 2)).toHaveAttribute('aria-description', '不要　  先不做');

    await userEvent.type(within(panel).getByRole('textbox', { name: '整组补充' }), '  一起上线  ');
    await userEvent.keyboard('{Meta>}{Enter}{/Meta}');
    await waitFor(() => expect(page.panels()).toHaveLength(0), LONG);
    await expect(answerWrites()).toEqual([
      {
        call: 'answer',
        id: GROUPED_ID,
        group: expect.any(Number),
        note: '  一起上线  ',
        answers: [
          { n: 1, option: '后台和 Agent 都做' },
          { n: 2, option: '不要', text: typed },
        ],
      },
    ]);
    await waitFor(async () => expect(within(await page.bar()).getAllByRole('button')).toHaveLength(1), LONG);
    await expect(await page.bar()).toHaveTextContent(OWN_GROUP);

    // One bubble for the whole group, a line each.
    const queued = await within(page.thread).findByRole('region', { name: '排着' }, LONG);
    const note = within(queued).getByRole('button', { name: '回答 Q1–Q3' });
    const bubble = note.closest('.ub-wrap')!;
    await expect(bubble.querySelectorAll('.ub-line')).toHaveLength(4);
    await expect(bubble).toHaveTextContent('一起上线');
    await expect(bubble).toHaveTextContent('Q3没回答');
    await expect(card).toHaveTextContent('你选了 A：后台和 Agent 都做');
    await expect(card).toHaveTextContent('没回答');
    await expect(within(card).queryByRole('button', { name: '去回答' })).toBeNull();
    // Answered, the card opens nothing; the bubble leads back to it.
    await userEvent.click(card);
    await expect(page.panels()).toHaveLength(0);
    await userEvent.click(note);
    await waitFor(() => expect(card).toHaveFocus(), LONG);
    await expect(page.panels()).toHaveLength(0);
  },
};

export const Switching: Story = {
  name: '两组换着答：面板一次一组；收起、换组后草稿都在；组卡和短 ID 打开指定的那题',
  play: async ({ canvasElement }) => {
    const page = await workPage(canvasElement);
    await userEvent.click(await page.row(PLAN_GROUP));
    let panel = await page.panel();
    await userEvent.click(option(await visibleQuestion(panel, 1), /只做后台/));
    await write(panel);
    await userEvent.type(words(await visibleQuestion(panel, 2)), '还没想好');

    await userEvent.click(await page.row(OWN_GROUP));
    panel = await page.panel();
    await expect(page.panels()).toHaveLength(1);
    await expect(panel).toHaveTextContent('Coordinator 的问题');
    await userEvent.click(within(panel).getByRole('button', { name: '跳过这题' }));

    await userEvent.click(within(panel).getByRole('button', { name: '收起' }));
    await expect(page.panels()).toHaveLength(0);
    // The whole card opens it too.
    await userEvent.click(within(await page.card('Q1–Q3')).getByText('安装包存多久？'));
    panel = await page.panel();
    await expect(tab(panel, 1)).toHaveAttribute('aria-description', '只做后台');
    await expect(tab(panel, 2)).toHaveAttribute('aria-description', '还没想好');
    await expect(words(await visibleQuestion(panel, 2))).toHaveValue('还没想好');

    await userEvent.click(await page.row(OWN_GROUP));
    panel = await page.panel();
    await expect(tab(panel, 4)).toHaveAttribute('aria-description', '跳过');
    await expect(await visibleQuestion(panel, 5)).toBeVisible();

    // A short ID where it is written opens its group at that very Question: Q2, though it has words
    // already and Q3 is the one the group would open at by itself.
    const left = page.canvas.getByRole('complementary', { name: 'Coordinator 的 component' });
    await userEvent.click(within(left).getByRole('button', { name: 'Q2' }));
    panel = await page.panel();
    await expect(panel).toHaveTextContent(`来自 ${PLANNER}`);
    await expect(panel).toHaveTextContent('3 个问题');
    await expect(words(await visibleQuestion(panel, 2))).toHaveValue('还没想好');
    await expect(tab(panel, 3)).toBeVisible();
    await expect(page.panels()).toHaveLength(1);
    await expect(answerWrites()).toEqual([]);
  },
};

export const Cancelled: Story = {
  name: '答题中途 Router 取消：那题变成「已取消」不挡提交；全部取消时说明原因，随后收起',
  play: async ({ canvasElement }) => {
    const page = await workPage(canvasElement);
    await userEvent.click(await page.row(PLAN_GROUP));
    const panel = await page.panel();
    await userEvent.click(option(await visibleQuestion(panel, 1), /只做后台/));
    await visibleQuestion(panel, 2);
    cancel([2]);
    await waitFor(() => expect(panel).toHaveTextContent('Q2 已取消 · 不用定了'), LONG);
    await expect(await visibleQuestion(panel, 3)).toBeVisible();
    await review(panel);
    await expect(panel).toHaveTextContent('已答 1 / 2');
    await expect(submit(panel)).toBeEnabled();
    // The bar keeps the group's line as it was.
    await expect(await page.bar()).toHaveTextContent(PLAN_GROUP);

    cancel([1, 3]);
    await waitFor(() => expect(panel).toHaveTextContent('这组问题已经取消'), LONG);
    await expect(panel).toHaveTextContent('不用定了');
    await expect(within(panel).queryByRole('button', { name: '提交' })).toBeNull();
    await expect(await page.bar()).not.toHaveTextContent(PLAN_GROUP);
    // It closes after a while: the page's clock, fired here.
    await expect(page.panels()).toHaveLength(1);
    panelClock.fire();
    await waitFor(() => expect(page.panels()).toHaveLength(0), LONG);
    await expect(answerWrites()).toEqual([]);
  },
};

export const CancelledBySystem: Story = {
  name: '答题中途用户在 Worker 会话里说了话、程序取消了：面板用中文说为什么，不画写给 Agent 的原因',
  play: async ({ canvasElement }) => {
    const page = await workPage(canvasElement);
    await userEvent.click(await page.row(PLAN_GROUP));
    const panel = await page.panel();
    await visibleQuestion(panel, 1);
    const bySystem = (numbers: number[]) =>
      change(GROUPED_ID, (each) =>
        numbers.includes(each.n)
          ? { status: 'cancelled', cancelledBy: 'system', cancelReason: QUESTIONS_CANCELLED_REASON }
          : {},
      );
    const why = `你直接对 ${PLANNER} 说了话，程序取消了这个问题`;
    bySystem([2]);
    await waitFor(() => expect(panel).toHaveTextContent(`Q2 已取消 · ${why}`), LONG);
    bySystem([1, 3]);
    await waitFor(() => expect(panel).toHaveTextContent('这组问题已经取消'), LONG);
    await expect(panel).toHaveTextContent(why);
    await expect(panel).not.toHaveTextContent(QUESTIONS_CANCELLED_REASON);
  },
};

export const Refused: Story = {
  name: '提交失败：面板留着、写明原因，能再试；推送丢了而整组已取消时照实说',
  parameters: {
    world: {
      ...groupedWorld(),
      answers: { answerCoordinatorQuestionGroup: { fail: { status: 500, code: 'internal_error', message: '服务器出错' } } },
    },
  },
  play: async ({ canvasElement }) => {
    const page = await workPage(canvasElement);
    await userEvent.click(await page.row(PLAN_GROUP));
    let panel = await page.panel();
    await userEvent.click(option(await visibleQuestion(panel, 1), /只做后台/));
    await review(panel);
    await userEvent.click(submit(panel));
    await expect(await within(panel).findByRole('alert', undefined, LONG)).toHaveTextContent('回答没成功：服务器出错');
    await expect(tab(panel, 1)).toHaveAttribute('aria-description', '只做后台');
    await expect(submit(panel)).toBeEnabled();
    delete server.world.answers.answerCoordinatorQuestionGroup;
    await userEvent.click(submit(panel));
    await waitFor(() => expect(page.panels()).toHaveLength(0), LONG);
    await expect(answerWrites()).toHaveLength(2);

    // The Router cancels the other group while the answers are on their way, and the push is lost: in the
    // same turn as the click, so the fake server, which answers by the world as it is when the answer is due,
    // refuses the submission. Reads the page makes meanwhile (those that follow the first receipt) may show
    // the cancel before the refusal or after it: either way both are said.
    await userEvent.click(await page.row(OWN_GROUP));
    panel = await page.panel();
    await userEvent.click(option(await visibleQuestion(panel, 4), /导出/));
    await review(panel);
    submit(panel).click();
    cancel([4, 5], true);
    await waitFor(() => expect(panel).toHaveTextContent('这组问题已经取消'), LONG);
    await waitFor(() => expect(panel).toHaveTextContent('这一组问题已经答过或取消了'), LONG);
    await expect(answerWrites()).toHaveLength(3);
  },
};

export const LostReceipt: Story = {
  name: '回执丢了而服务端已经记下：只重读不重发，面板收起，说不确定',
  parameters: { world: { ...groupedWorld(), answers: { answerCoordinatorQuestionGroup: { holdResponse: true } } } },
  play: async ({ canvasElement }) => {
    const page = await workPage(canvasElement);
    await userEvent.click(await page.row(PLAN_GROUP));
    const panel = await page.panel();
    await userEvent.click(option(await visibleQuestion(panel, 1), /只做后台/));
    await review(panel);
    await userEvent.click(submit(panel));
    await waitFor(() => expect(server.responseHeld('answerCoordinatorQuestionGroup')).toBe(true), LONG);
    // The server has it and says so by a push, while the receipt is still on its way.
    await waitFor(() => expect(page.panels()).toHaveLength(0), LONG);
    server.releaseResponse('answerCoordinatorQuestionGroup', { status: 0, code: 'network_error', message: '网络断了' });
    const alert = await within(page.thread).findByRole('alert', undefined, LONG);
    await expect(alert).toHaveTextContent('Q1–Q3：不确定这次回答成没成');
    await expect(alert).not.toHaveTextContent(/没成功|再试/);
    await expect(answerWrites()).toHaveLength(1);
  },
};

export const InFlight: Story = {
  name: '提交在途：换组、换回来仍是「正在提交」；前一组的回执不动后一组的面板和草稿',
  parameters: { world: { ...groupedWorld(), answers: { answerCoordinatorQuestionGroup: { delayMs: 60_000 } } } },
  play: async ({ canvasElement }) => {
    const page = await workPage(canvasElement);
    await userEvent.click(await page.row(PLAN_GROUP));
    let panel = await page.panel();
    await userEvent.click(option(await visibleQuestion(panel, 1), /只做后台/));
    await review(panel);
    await userEvent.click(submit(panel));
    await expect(submit(panel)).toHaveTextContent('正在提交');
    await expect(submit(panel)).toBeDisabled();

    await userEvent.click(await page.row(OWN_GROUP));
    panel = await page.panel();
    await expect(within(panel).getByRole('button', { name: '核对答案' })).toBeEnabled();
    await userEvent.click(option(await visibleQuestion(panel, 4), /导出/));

    await userEvent.click(await page.row(PLAN_GROUP));
    panel = await page.panel();
    await expect(submit(panel)).toBeDisabled();
    await expect(answerWrites()).toHaveLength(1);
  },
};

export const LateReceipt: Story = {
  name: '前一组晚到的回执：失败写明是哪几题，后一组的面板和草稿不动',
  parameters: { world: { ...groupedWorld(), answers: { answerCoordinatorQuestionGroup: { holdResponse: true } } } },
  play: async ({ canvasElement }) => {
    const page = await workPage(canvasElement);
    await userEvent.click(await page.row(PLAN_GROUP));
    await review(await page.panel());
    await userEvent.click(submit(await page.panel()));
    await waitFor(() => expect(server.responseHeld('answerCoordinatorQuestionGroup')).toBe(true), LONG);
    await userEvent.click(await page.row(OWN_GROUP));
    const panel = await page.panel();
    await userEvent.click(option(await visibleQuestion(panel, 4), /导出/));
    server.releaseResponse('answerCoordinatorQuestionGroup', { status: 0, code: 'network_error', message: '网络断了' });
    await expect(await within(panel).findByRole('alert', undefined, LONG)).toHaveTextContent(
      'Q1–Q3：不确定这次回答成没成',
    );
    await expect(panel).toHaveTextContent('Coordinator 的问题');
    await expect(tab(panel, 4)).toHaveAttribute('aria-description', '导出');
    await expect(page.panels()).toHaveLength(1);
  },
};

export const EndAndReopen: Story = {
  name: 'End 之后没有面板和「等你回答」条，组卡只能看；Reopen 后接着答，草稿还在',
  // With the Question still in the address: letting go of it must not keep the page from going home.
  parameters: { url: `${paths.coordinator(GROUPED_ID)}?question=1` },
  play: async ({ canvasElement }) => {
    const first = await workPage(canvasElement);
    await userEvent.click(option(await visibleQuestion(await first.panel(), 1), /只做后台/));
    await userEvent.click(within(first.thread).getByRole('button', { name: /下载功能怎么做/ }));
    await userEvent.click(await first.canvas.findByRole('button', { name: 'End' }));
    await userEvent.click(
      within(await first.canvas.findByRole('dialog', { name: 'End 这个 Coordinator' })).getByRole('button', {
        name: 'End',
      }),
    );
    await first.canvas.findByRole('region', { name: '进行中的 Coordinator' }, LONG);
    await expect(storyRouter.current!.state.location.pathname).toBe(paths.deck('p-vibench'));
    await storyRouter.current!.navigate(paths.coordinator(GROUPED_ID));
    const page = await workPage(canvasElement);
    const card = await page.card('Q1–Q3');
    await waitFor(() => expect(card).toHaveTextContent('end 时还没回答'), LONG);
    await expect(page.panels()).toHaveLength(0);
    await expect(within(page.thread).queryByRole('group', { name: '等你回答' })).toBeNull();
    await expect(within(card).queryByRole('button', { name: '去回答' })).toBeNull();
    await userEvent.click(within(card).getByText('安装包存多久？'));
    await expect(page.panels()).toHaveLength(0);
    // A short ID leads to the card, never to a panel.
    await userEvent.click(within(page.thread).getByRole('button', { name: 'Reopen' }));
    await userEvent.click(await within(card).findByRole('button', { name: '去回答' }, LONG));
    await expect(tab(await page.panel(), 1)).toHaveAttribute('aria-description', '只做后台');
  },
};

export const FromWorkerSession: Story = {
  name: '在 Worker 的会话里开同一组：面板在那一栏下部，只有一个，草稿是同一份',
  parameters: { url: `${paths.coordinator(GROUPED_ID)}?worker=${PLANNER}` },
  play: async ({ canvasElement }) => {
    const page = await workPage(canvasElement);
    await userEvent.click(await page.row(PLAN_GROUP));
    await userEvent.click(option(await visibleQuestion(await page.panel(), 1), /只做后台/));
    const inSession = await page.card('Q1–Q3', page.workers);
    await expect(within(page.workers).queryByRole('region', { name: '问题组 Q4–Q5' })).toBeNull();
    await userEvent.click(within(inSession).getByRole('button', { name: '去回答' }));
    const panel = await page.panel(page.workers);
    await expect(page.panels()).toHaveLength(1);
    await expect(tab(panel, 1)).toHaveAttribute('aria-description', '只做后台');
    await userEvent.click(option(await visibleQuestion(panel, 2), /^B/));
    await review(panel);
    await userEvent.click(submit(panel));
    await waitFor(() => expect(page.panels()).toHaveLength(0), LONG);
    const history = await within(page.workers).findByRole('button', { name: '已处理 3 个问题', expanded: false }, LONG);
    await expect(inSession).not.toBeInTheDocument();
    await userEvent.click(history);
    const result = await page.card('Q1–Q3', page.workers);
    await expect(result).toHaveTextContent('你选了 B：不要');
    await expect(result).toHaveTextContent('没回答');
    await expect(await page.card('Q1–Q3')).toHaveTextContent('你选了 B：不要');
    await waitFor(
      () => expect(coordinatorOf(server, GROUPED_ID).demo.work.questions[2]!.status).toBe('skipped'),
      LONG,
    );
    await expect(answerWrites()).toHaveLength(1);
  },
};

export const WorkerQuestionHistory: Story = {
  name: '手机 Worker 会话里同组有取消和待答，展开历史不影响待答入口',
  globals: { viewport: { value: 'phone', isRotated: false } },
  parameters: { url: `${paths.coordinator(GROUPED_ID)}?worker=${PLANNER}` },
  play: async ({ canvasElement }) => {
    const column = await within(canvasElement).findByRole('complementary', { name: 'Workers' }, LONG);
    const workers = within(column);
    await workers.findByRole('region', { name: '问题组 Q1–Q3' }, LONG);
    cancel([1]);
    const history = await workers.findByRole('button', { name: '已处理 1 个问题', expanded: false }, LONG);
    await expect(column).not.toHaveTextContent('下载做在哪一层？');
    await userEvent.click(history);
    await expect(workers.getByRole('region', { name: '问题组 Q1' })).toHaveTextContent('已取消不用定了');
    await userEvent.click(history);
    await expect(workers.getByRole('region', { name: '问题组 Q2–Q3' })).toHaveTextContent('去回答');
  },
};

/** The card is in the Thread's view and has the focus. */
async function arrivedAt(thread: HTMLElement, card: HTMLElement) {
  await waitFor(() => expect(card).toHaveFocus(), LONG);
  const view = thread.querySelector('.scroll')!.getBoundingClientRect();
  await waitFor(() => {
    const top = card.getBoundingClientRect().top;
    expect(top).toBeGreaterThanOrEqual(view.top);
    expect(top).toBeLessThan(view.bottom);
  }, LONG);
}

export const History: Story = {
  name: '早已答过的单题：回答气泡、短 ID 和地址都回到提问处的组卡，不开面板',
  parameters: { url: `${paths.coordinator(ASKING_ID)}?question=1`, world: answeredWorld() },
  play: async ({ canvasElement }) => {
    const page = await workPage(canvasElement);
    // Turn 20 of 45, in no page read at first.
    const card = await page.card('Q1');
    await arrivedAt(page.thread, card);
    await expect(card).toHaveTextContent('你选了 A：trigram');
    await expect(page.panels()).toHaveLength(0);

    const scroll = page.thread.querySelector<HTMLElement>('.scroll')!;
    scroll.scrollTop = scroll.scrollHeight;
    const note = within(page.thread).getByRole('button', { name: '回答 Q1' });
    await expect(note.closest('.ub-wrap')!).toHaveTextContent('A：trigram');
    await userEvent.click(note);
    await arrivedAt(page.thread, card);
    await expect(page.panels()).toHaveLength(0);
  },
};

export const AnsweredOnArrival: Story = {
  name: '从旧链接进来、题早已答过：输入框上方写明是哪题，点「关闭」去掉',
  parameters: { url: `${paths.coordinator(ASKING_ID)}?question=1`, world: answeredWorld() },
  play: async ({ canvasElement }) => {
    const page = await workPage(canvasElement);
    const notice = await within(page.thread).findByText('Q1 已经回答过了', undefined, LONG);
    await arrivedAt(page.thread, await page.card('Q1'));
    await expect(within(notice).getByRole('button', { name: '关闭' })).toBeVisible();
  },
};

export const AskedBefore: Story = {
  name: '没读到的段里问的、还等着的单题：条上一行，面板里只有这一题和「核对」，回复不进 Thread',
  parameters: { world: askingWorld(), url: paths.coordinator(ASKING_ID) },
  play: async ({ canvasElement }) => {
    const page = await workPage(canvasElement);
    const bar = await page.bar();
    await expect(within(bar).getAllByRole('button')).toHaveLength(3);
    await expect(bar).toHaveTextContent('还有 1 组');
    await userEvent.click(await page.row(`search-api 问：${FIRST_QUESTION}`));
    const panel = await page.panel();
    await expect(panel).toHaveTextContent('来自 search-api');
    const first = await visibleQuestion(panel, 1);
    await userEvent.click(within(panel).getByRole('button', { name: '最大化' }));
    await waitFor(() => expect(panel.querySelector('.qp-msg .reply')).not.toBeNull(), LONG);
    await expect(threadEntries(sync.coordinators.thread(ASKING_ID)).map((entry) => entry.seq)).not.toContain(4);
    await userEvent.click(option(first, /trigram/));
    // Nothing more to unfold: the focus goes to 「提交」.
    await expect(submit(panel)).toHaveFocus();
    await expect(panel).toHaveTextContent('1 题都已回答');
    await userEvent.click(submit(panel));
    await waitFor(() => expect(page.panels()).toHaveLength(0), LONG);
    await expect(answerWrites()).toMatchObject([{ answers: [{ n: 1, option: 'trigram' }] }]);
  },
};

export const OutsideBlock: Story = {
  name: '没归进任何一块的提问：首页打开面板，答完从气泡回到提问处唯一的组卡',
  parameters: { url: paths.deck(), world: looseWorld() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const inbox = await canvas.findByRole('region', { name: '等你处理' }, LONG);
    await userEvent.click(await within(inbox).findByRole('link', { name: /这次发布要不要带迁移/ }, LONG));
    const page = await workPage(canvasElement);
    await write(await page.panel());
    await userEvent.type(words(await visibleQuestion(await page.panel(), 1)), '这次不带{Enter}');
    await userEvent.click(submit(await page.panel()));
    await waitFor(() => expect(page.panels()).toHaveLength(0), LONG);
    await expect(answerWrites()).toMatchObject([{ answers: [{ n: 1, text: '这次不带' }] }]);

    // Asked far back: the answer's bubble reads that stretch and goes to the card.
    await userEvent.click(await within(page.thread).findByRole('button', { name: '回答 Q1' }, LONG));
    const card = await page.card('Q1');
    await arrivedAt(page.thread, card);
    await expect(within(page.thread).getAllByRole('region', { name: '问题组 Q1' })).toHaveLength(1);
    // No matching Worker reply: the Task write stays between turn 20 and the question.
    const task = page.thread.querySelector('[data-block="20"] + [data-anchor]');
    await expect(task).toHaveTextContent('search-api建了 T1');
    await expect(task?.nextElementSibling).toContainElement(card);
  },
};
