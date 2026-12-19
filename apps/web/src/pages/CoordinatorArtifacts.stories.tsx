import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { paths } from '@/app/paths.ts';
import { storyRouter } from '@/storybook/route.ts';
import { artifacts, server } from '@/storybook/runtime.ts';
import {
  API_WORKER,
  ARTIFACTS_ID,
  artifactsWorld,
  DESIGN_B,
  DESIGNER,
  LONG_TITLE,
  VERSIONS_ID,
  versionsWorld,
} from '@/storybook/scenes/coordinator-artifacts.ts';
import type { PreviewLoader } from '@/lib/tunnel/preview.ts';
import { CoordinatorsPage } from './CoordinatorsPage.tsx';

// Artifact 的界面（kb/docs/coordinator/ui/02-work.md），走应用的路由和数据层，连假 Server：左栏第五节
// 的行和分组，查看器按类型显示、左右换文件、编号按钮换版本，Worker 回复下面的标签和文字里的编号，
// 答题面板的参考文件，内容已清理的样子。

const meta = {
  title: 'Coordinator/Artifact',
  id: 'coordinator-artifacts',
  component: CoordinatorsPage,
  parameters: { url: paths.coordinator(ARTIFACTS_ID), world: artifactsWorld() },
  globals: { viewport: { value: 'wide', isRotated: false } },
} satisfies Meta<typeof CoordinatorsPage>;

export default meta;
type Story = StoryObj<typeof meta>;

const LONG = { timeout: 4000 };

async function workPage(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  const thread = await canvas.findByRole('main', { name: 'Thread' }, LONG);
  const left = canvas.getByRole('complementary', { name: 'Coordinator 的 component' });
  const section = await within(left).findByRole('region', { name: 'Artifacts' }, LONG);
  await waitFor(() => expect(section.querySelector('[data-artifact]')).not.toBeNull(), LONG);
  return {
    canvas,
    thread,
    section,
    listed: () => [...section.querySelectorAll('[data-artifact]')].map((row) => row.getAttribute('data-artifact')),
    row: (id: string) => section.querySelector<HTMLElement>(`[data-artifact="${id}"]`)!,
    headings: () => [...section.querySelectorAll('.sec-sub')].map((each) => each.textContent),
  };
}

/** The viewer once it has faded in: nothing in it counts as visible before that. */
const viewer = async () => {
  const dialog = await within(document.body).findByRole('dialog', undefined, LONG);
  await waitFor(() => expect(dialog).toBeVisible(), LONG);
  return dialog;
};
const noViewer = () => waitFor(() => expect(within(document.body).queryByRole('dialog')).toBeNull(), LONG);
const head = (dialog: HTMLElement) => dialog.querySelector<HTMLElement>('[data-viewer-head]')!;

export const LeftSection: Story = {
  name: '左栏：一个文件一条，先显示 6 条，按类型全部列出',
  play: async ({ canvasElement }) => {
    const page = await workPage(canvasElement);
    await expect(page.section).toHaveTextContent('Artifacts· 7');
    // Nine submissions, seven files (A7 was A3 and A1 before): the newest six, all of one day.
    await expect(page.listed()).toEqual(['A9', 'A8', 'A7', 'A6', 'A5', 'A4']);
    await expect(page.headings()).toEqual([]);
    await expect(page.row('A8').querySelector('.t2')).toHaveTextContent(new RegExp(`^${DESIGNER}$`));
    await expect(page.row('A7')).toHaveTextContent(`${DESIGNER} · 共 3 版`);

    // A long title keeps to one line, the whole of it a hover away.
    const long = page.row('A9');
    const words = long.querySelector<HTMLElement>('.t1')!;
    await expect(words.scrollWidth).toBeGreaterThan(words.clientWidth);
    await expect(words.getBoundingClientRect().height).toBeLessThan(24);
    await expect(long.title).toContain(LONG_TITLE);

    await userEvent.click(within(page.section).getByRole('button', { name: '显示其余 1 个' }));
    await expect(page.listed()).toEqual(['A9', 'A8', 'A7', 'A6', 'A5', 'A4', 'A2']);
    // Now two days are listed, each under its own.
    await expect(page.headings()).toHaveLength(2);

    await userEvent.click(within(page.section).getByRole('button', { name: '按类型' }));
    await expect(page.headings()).toEqual(['页面', '文档', '图片', 'diff', '其他']);
    await expect(page.listed()).toEqual(['A8', 'A7', 'A9', 'A2', 'A4', 'A5', 'A6']);
    await userEvent.click(within(page.section).getByRole('button', { name: '按时间' }));
    await expect(page.listed()[0]).toBe('A9');
  },
};

export const Viewer: Story = {
  name: '查看器：谁交的、原路径，左右键走过页面、Markdown、zip、diff、图片，关掉焦点回到那一条',
  play: async ({ canvasElement }) => {
    const page = await workPage(canvasElement);
    await userEvent.click(page.row('A8'));
    let dialog = await viewer();
    await expect(head(dialog)).toHaveTextContent(`${DESIGN_B}A8-1`);
    await expect(head(dialog)).toHaveTextContent(`${DESIGNER} 交的`);
    await expect(head(dialog)).toHaveTextContent('显示的是交的时候存下的内容');
    await expect(head(dialog)).toHaveTextContent('/Users/me/code/vibench/design/home-b.html');
    await expect(head(dialog)).toHaveTextContent('第 2 个文件，共 7 个');
    await expect(within(dialog).getByTitle('home-b.html 的页面')).toHaveAttribute('sandbox', 'allow-scripts');

    // The newest one, a Markdown file: typeset.
    await userEvent.keyboard('{ArrowLeft}');
    await expect(head(dialog)).toHaveTextContent('A9-1');
    await expect(await within(dialog).findByRole('heading', { level: 1, name: LONG_TITLE }, LONG)).toBeVisible();

    // A8, A7 once, whatever its versions, then the archive.
    await userEvent.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}');
    await expect(head(dialog)).toHaveTextContent('A6-1');
    await expect(within(dialog).getByText('这种类型的文件在页面里显示不了，可以下载后查看')).toBeVisible();
    await expect(within(dialog).getAllByRole('link', { name: '下载' }).length).toBeGreaterThan(0);

    await userEvent.keyboard('{ArrowRight}');
    await expect(head(dialog)).toHaveTextContent('A5-1');
    await waitFor(() => expect(dialog.querySelector('[data-diff="add"]')).not.toBeNull(), LONG);
    await expect(dialog.querySelector('[data-diff="add"]')).toHaveTextContent('+ return index.match(query);');
    await expect(dialog.querySelector('[data-diff="del"]')).toHaveTextContent('- return scan(query);');
    await expect(dialog.querySelector('[data-diff="hunk"]')).toHaveTextContent('@@ -1,3 +1,3 @@');

    await userEvent.keyboard('{ArrowRight}');
    await expect(head(dialog)).toHaveTextContent('A4-1');
    await expect(within(dialog).getByRole('img', { name: 'results.png' })).toBeVisible();

    // The plan: its image is read as its description and fetches nothing, its table is a table.
    await userEvent.keyboard('{ArrowRight}');
    await expect(head(dialog)).toHaveTextContent('A2-1');
    const plan = await within(dialog).findByRole('heading', { level: 1, name: '搜索接口的 plan' }, LONG);
    const text = plan.closest<HTMLElement>('[data-text-as="markdown"]')!;
    await expect(text).toHaveTextContent('结构图');
    await expect(text.querySelector('img')).toBeNull();
    await expect(within(text).getByRole('table')).toBeVisible();

    await userEvent.keyboard('{Escape}');
    await noViewer();
    await expect(page.row('A8')).toHaveFocus();

    // The Worker named in the head leads to its session.
    await userEvent.click(page.row('A8'));
    dialog = await viewer();
    await userEvent.click(within(head(dialog)).getByRole('button', { name: DESIGNER }));
    await noViewer();
    await expect(storyRouter.current!.state.location.search).toContain(`worker=${DESIGNER}`);
  },
};

export const ThreadTags: Story = {
  name: 'Thread：回复下面两个标签加「还有 1 个」，交的那次调用不成行，文字里的 A1 能点、没有这个编号的不是引用',
  play: async ({ canvasElement }) => {
    const page = await workPage(canvasElement);
    const tags = await within(page.thread).findByRole('group', { name: `${DESIGNER} 这一回合交的文件` }, LONG);
    await expect(
      within(tags)
        .getAllByRole('button')
        .map((each) => each.textContent),
    ).toEqual(['A7-1首页设计 A', 'A8-1首页设计 B', '还有 1 个']);
    // Three were submitted; none of the calls is a row.
    await expect(page.thread.textContent).not.toMatch(/交了/);

    await userEvent.click(within(tags).getByRole('button', { name: '还有 1 个' }));
    let dialog = await viewer();
    await expect(head(dialog)).toHaveTextContent('A9-1');
    await expect(head(dialog)).toHaveTextContent('第 3 个文件，共 3 个');
    await userEvent.keyboard('{Escape}');
    await noViewer();

    // In the Router's reply: A1 is an Artifact; `A12 纸` and A99 name none and read as words.
    await expect([...page.thread.querySelectorAll('.reply .ref')].map((each) => each.textContent)).toEqual(['A1']);
    await userEvent.click(within(page.thread).getByRole('button', { name: '查看 A1' }));
    dialog = await viewer();
    await expect(head(dialog)).toHaveTextContent('A1-1');
    await expect(head(dialog)).toHaveTextContent('旧版，共 3 版');
    await expect(head(dialog)).toHaveTextContent('共 7 个');
    await userEvent.keyboard('{Escape}');
    await noViewer();
  },
};

export const QuestionPanel: Story = {
  name: '答题面板：从问题链接打开，文件和完整消息入口在题签上方',
  parameters: { url: paths.coordinator(ARTIFACTS_ID) + '?question=1' },
  play: async ({ canvasElement }) => {
    const panel = await within(canvasElement).findByRole('region', { name: '回答问题' }, LONG);
    const tabs = within(panel).getByRole('navigation', { name: '选择题目' });
    const files = within(panel).getByRole('group', { name: '这组问题的参考文件' });
    const more = within(panel).getByRole('button', { name: '查看完整消息' });
    for (const control of [files, more]) {
      await expect(control.getBoundingClientRect().bottom).toBeLessThanOrEqual(tabs.getBoundingClientRect().top);
    }
  },
};

export const AnswerFiles: Story = {
  name: '答题面板：整组共享参考文件，查看器里可以切换，关掉后选的那一项还在',
  play: async ({ canvasElement }) => {
    const page = await workPage(canvasElement);
    const bar = await within(page.thread).findByRole('group', { name: '等你回答' }, LONG);
    await userEvent.click(within(bar).getByRole('button'));
    const panel = await within(page.thread).findByRole('region', { name: '回答问题' }, LONG);
    const first = () => within(panel).findByRole('region', { name: 'Question Q1' }, LONG);
    // Return to the first question after advancing to the second.
    await userEvent.click(within(await first()).getByRole('button', { name: /A 版/ }));
    await userEvent.click(within(panel).getByRole('button', { name: /^Q1\b/ }));
    const files = within(panel).getByRole('group', { name: '这组问题的参考文件' });
    await expect(
      within(files)
        .getAllByRole('button')
        .map((each) => each.textContent?.slice(0, 4)),
    ).toEqual(['A7-1', 'A8-1', 'A9-1']);

    await userEvent.click(within(files).getByRole('button', { name: /A7/ }));
    const dialog = await viewer();
    await expect(head(dialog)).toHaveTextContent('第 1 个文件，共 3 个');
    await userEvent.keyboard('{ArrowRight}');
    await expect(head(dialog)).toHaveTextContent(`${DESIGN_B}A8-1`);
    await userEvent.keyboard('{Escape}');
    await noViewer();

    await expect(within(await first()).getByRole('button', { name: /A 版/ })).toHaveAttribute('aria-pressed', 'true');
    // The shared files stay above the questions and the review.
    await userEvent.click(within(panel).getByRole('button', { name: /^Q2\b/ }));
    const second = await within(panel).findByRole('region', { name: 'Question Q2' }, LONG);
    await expect(within(second).queryByRole('group', { name: /参考文件/ })).toBeNull();
    await userEvent.click(within(panel).getByRole('button', { name: '核对' }));
    await expect(within(panel).getByRole('group', { name: '这组问题的参考文件' })).toBe(files);
  },
};

const VERSIONS = { url: paths.coordinator(VERSIONS_ID), world: versionsWorld() };
const picker = (dialog: HTMLElement) => within(dialog).getByRole('button', { name: /^正在看/ });
const versionMenu = () => within(document.body).findByRole('menu', { name: /正在看|这个文件的各版/ }, LONG);
// Until the menu has faded out, the viewer under it is hidden from the roles.
const noMenu = () => waitFor(() => expect(within(document.body).queryByRole('menu')).toBeNull(), LONG);
/** Picks a version in the list, open already or not. */
async function choose(dialog: HTMLElement, id: string) {
  if (!within(document.body).queryByRole('menu')) await userEvent.click(picker(dialog));
  await userEvent.click(within(await versionMenu()).getByRole('menuitemradio', { name: new RegExp(id) }));
  await noMenu();
}
/** A text file's heading, once the viewer has faded in. */
const heading = async (dialog: HTMLElement, name: string) => {
  const found = await within(dialog).findByRole('heading', { name, level: 1 }, LONG);
  await waitFor(() => expect(found).toBeVisible(), LONG);
};
const opened = async (id: string) => {
  const dialog = await viewer();
  await waitFor(() => expect(dialog).toHaveTextContent(id), LONG);
  return dialog;
};

export const VersionAddress: Story = {
  name: '从新页面链接打开指定旧版，换版后地址跟着更新',
  parameters: { ...VERSIONS, url: paths.coordinator(VERSIONS_ID) + '?artifact=A5-1' },
  play: async () => {
    const dialog = await opened('A5-1');
    await heading(dialog, '搜索接口的规划（待审阅）');
    await choose(dialog, 'A5-3');
    await waitFor(() => expect(storyRouter.current!.state.location.search).toBe('?artifact=A5-3'));
    await userEvent.keyboard('{Escape}');
    await noViewer();
    await expect(storyRouter.current!.state.location.search).toBe('');
  },
};

export const Versions: Story = {
  name: '多版：左栏只有一条，编号按钮换版本，左右只换文件，翻回来还是刚才那一版',
  parameters: VERSIONS,
  play: async ({ canvasElement }) => {
    const page = await workPage(canvasElement);
    await expect(page.listed()).toEqual(['A5', 'A8', 'A6', 'A4', 'A7', 'A2']);
    await expect(page.row('A5')).toHaveTextContent(`${API_WORKER} · 共 3 版`);
    // A1, A3 and A4 were the numbers of one file before versions.
    await expect(page.row('A4')).toHaveTextContent('home-design · 共 4 版');
    await expect(page.row('A8')).not.toHaveTextContent('版');

    await userEvent.click(page.row('A5'));
    let dialog = await opened('A5-3');
    await expect(head(dialog)).toHaveTextContent('最新，共 3 版');
    await expect(head(dialog)).toHaveTextContent('第 1 个文件，共 6 个');
    await expect(dialog.querySelector('[data-viewer-notice]')).toBeNull();

    // The list is the keyboard's while it is open: the sideways arrows change no file, Escape closes only it.
    await userEvent.click(picker(dialog));
    const menu = await versionMenu();
    const items = within(menu).getAllByRole('menuitemradio');
    await expect(items.map((item) => item.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false']);
    await expect(items[0]).toHaveTextContent(`A5-3最新搜索接口的规划（已认可）${API_WORKER} · `);
    await expect(items[2]).toHaveTextContent('A5-1搜索接口的规划（待审阅）search-plan · ');
    await userEvent.keyboard('{ArrowRight}{ArrowLeft}{ArrowLeft}');
    await expect(head(dialog)).toHaveTextContent('第 1 个文件，共 6 个');
    await userEvent.keyboard('{Escape}');
    await noMenu();
    dialog = await opened('A5-3');

    await choose(dialog, 'A5-1');
    const link = within(dialog).getByRole('link', { name: '在新页面打开' });
    await expect(link).toHaveAttribute('href', paths.coordinator(VERSIONS_ID) + '?artifact=A5-1');
    await expect(link).toHaveAttribute('target', '_blank');
    await opened('旧版，共 3 版');
    await heading(dialog, '搜索接口的规划（待审阅）');
    const notice = dialog.querySelector<HTMLElement>('[data-viewer-notice]')!;
    await expect(notice).toHaveTextContent(new RegExp(`^这是旧版，最新的是 A5-3，${API_WORKER} .+ 交的看最新版$`));

    // The other files are as they were; back on this one, still the version left.
    await userEvent.click(within(dialog).getByRole('button', { name: '下一个文件' }));
    await expect(head(dialog)).toHaveTextContent('A8-1');
    await expect(within(dialog).queryByRole('button', { name: /^正在看/ })).toBeNull();
    await expect(head(dialog)).not.toHaveTextContent('版');
    await userEvent.click(within(dialog).getByRole('button', { name: '上一个文件' }));
    await expect(picker(dialog)).toHaveTextContent('A5-1');

    await userEvent.click(within(dialog).getByRole('button', { name: '看最新版' }));
    await expect(picker(dialog)).toHaveTextContent('A5-3');
    // The button pressed is gone; the keys still step.
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    await userEvent.keyboard('{ArrowRight}');
    await expect(head(dialog)).toHaveTextContent('A8-1');
    await userEvent.keyboard('{Escape}');
    await noViewer();
  },
};

export const OldNumbers: Story = {
  name: '以前分开编号：四个编号都是这个文件的一版，各自打开原来的内容',
  parameters: VERSIONS,
  play: async ({ canvasElement }) => {
    const page = await workPage(canvasElement);
    await userEvent.click(page.row('A4'));
    const dialog = await opened('A4-2');
    await userEvent.click(picker(dialog));
    const menu = await versionMenu();
    await expect(
      within(menu)
        .getAllByRole('menuitemradio')
        .map((item) => item.querySelector('b')?.textContent),
    ).toEqual(['A4-2', 'A4-1', 'A3-1', 'A1-1']);
    await choose(dialog, 'A3-1');
    await expect(head(dialog)).toHaveTextContent('首页设计（第二稿）');
    await expect(dialog.querySelector('[data-viewer-notice]')).toHaveTextContent('最新的是 A4-2');
    await userEvent.keyboard('{Escape}');
    await noViewer();
  },
};

export const WrittenIds: Story = {
  name: '消息里的编号：A5-1 打开那一版，A5 打开最新版，旧版的标签写“有新版”，以前存的裸编号是第 1 版',
  parameters: VERSIONS,
  play: async ({ canvasElement }) => {
    const page = await workPage(canvasElement);
    const thread = within(page.thread);
    await userEvent.click((await thread.findAllByRole('button', { name: '查看 A5-1' }, LONG))[0]!);
    await expect(picker(await viewer())).toHaveTextContent('A5-1');
    await userEvent.keyboard('{Escape}');
    await noViewer();
    // The user's own words, written when the latest was A5-1.
    const bare = thread.getByRole('button', { name: '查看 A5' });
    await expect(bare).toHaveTextContent(/^A5$/);
    await userEvent.click(bare);
    await expect(picker(await viewer())).toHaveTextContent('A5-3');
    await userEvent.keyboard('{Escape}');
    await noViewer();

    const tags = [...page.thread.querySelectorAll<HTMLElement>('.th-files .achip')];
    await expect(tags.map((tag) => [tag.querySelector('.id')!.textContent, !!tag.querySelector('.nv')])).toEqual([
      ['A1-1', true],
      ['A5-1', true],
      ['A5-2', true],
      ['A5-3', false],
    ]);
    await userEvent.click(tags[1]!);
    let dialog = await viewer();
    await expect(picker(dialog)).toHaveTextContent('A5-1');
    await expect(within(dialog).queryByRole('button', { name: '下一个文件' })).toBeNull();
    await userEvent.keyboard('{Escape}');
    await noViewer();
    // The tag kept as a bare A1.
    await userEvent.click(tags[0]!);
    dialog = await viewer();
    await expect(head(dialog)).toHaveTextContent('首页设计（初稿）');
    await userEvent.keyboard('{Escape}');
    await noViewer();

    // A decision's links are written in full.
    await userEvent.click(within(canvasElement).getByRole('button', { name: /首页照初稿的结构做/ }));
    dialog = await viewer();
    await expect(within(dialog).getByText('A1-1')).toBeVisible();
    await expect(within(dialog).getByText('A5-2')).toBeVisible();
  },
};

/** Nothing of the file is asked for, and nothing is there to take. */
async function clearedBody(dialog: HTMLElement) {
  await waitFor(() => expect(within(dialog).getByText(/^内容已在.+清理$/)).toBeVisible(), LONG);
  await expect(dialog).toHaveTextContent('编号和记录还在');
  await expect(dialog).toHaveTextContent(/交的时候，原文件在\/Users\/me\/code/);
  await expect(dialog).not.toHaveTextContent(/\d+ 天/);
  await expect(within(dialog).queryByRole('link')).toBeNull();
  await expect(within(dialog).queryByRole('button', { name: /下载|再试/ })).toBeNull();
  await expect(dialog.querySelector('iframe, img')).toBeNull();
  await expect(server.fileReads).toEqual([]);
}

async function allGone(canvasElement: HTMLElement) {
  const page = await workPage(canvasElement);
  await expect(page.section).toHaveTextContent('内容都已清理，只留下编号和记录');
  await expect(page.row('A5')).toHaveTextContent('共 3 版');
  await expect(page.row('A5')).not.toHaveTextContent('已清理');
  await userEvent.click(page.row('A5'));
  const dialog = await opened('A5-3');
  await expect(head(dialog)).toHaveTextContent(/交的时候 9.*KB/);
  await expect(head(dialog)).not.toHaveTextContent('存下的内容');
  await clearedBody(dialog);
  // The page, the image and the diff, each by its own way of being read.
  for (let step = 0; step < 5; step += 1) {
    await userEvent.keyboard('{ArrowRight}');
    await clearedBody(dialog);
  }
  // An older one has no newer content to go to.
  await userEvent.keyboard('{ArrowRight}');
  await userEvent.click(picker(dialog));
  const menu = await versionMenu();
  await expect(menu).not.toHaveTextContent('已清理');
  await choose(dialog, 'A5-1');
  await expect(picker(dialog)).toHaveTextContent('A5-1');
  await expect(dialog.querySelector('[data-viewer-notice]')).toBeNull();
  await clearedBody(dialog);
}

export const ContentsCleared: Story = {
  name: '内容已清理：左栏写一次，查看器说明原因，不读文件，没有下载和新标签页',
  parameters: { ...VERSIONS, world: versionsWorld('cleared') },
  play: ({ canvasElement }) => allGone(canvasElement),
};

const unread = () => {
  throw new Error('a cleared file was read through the tunnel');
};

export const ContentsClearedHosted: Story = {
  name: '内容已清理，托管页面：同样的说明，不经隧道读取',
  parameters: { ...VERSIONS, world: versionsWorld('cleared') },
  beforeEach: () => {
    artifacts.access = {
      kind: 'tunnel',
      previews: { acquire: unread, acquireDocument: unread } as unknown as PreviewLoader,
      downloads: { start: unread, abortAll: () => {} },
      sandbox: undefined,
    };
    return () => {
      artifacts.access = { kind: 'url' };
    };
  },
  play: ({ canvasElement }) => allGone(canvasElement),
};

export const ClearedThenNew: Story = {
  name: '清理后又交新版：新版照常打开，旧版说明已清理、能去最新版，别的文件在左栏写明',
  parameters: { ...VERSIONS, world: versionsWorld('reopened') },
  play: async ({ canvasElement }) => {
    const page = await workPage(canvasElement);
    await expect(page.section).not.toHaveTextContent('内容都已清理');
    await expect(page.listed()).toHaveLength(6);
    await expect(page.row('A5')).toHaveTextContent('共 4 版');
    await expect(page.row('A5')).not.toHaveTextContent('已清理');
    await expect(page.row('A4')).toHaveTextContent('共 4 版 · 内容已清理');
    await userEvent.click(page.row('A5'));
    const dialog = await opened('A5-4');
    await heading(dialog, '搜索接口的规划（加分页）');
    await userEvent.click(picker(dialog));
    const menu = await versionMenu();
    await expect(within(menu).getAllByText(/内容已清理/)).toHaveLength(3);
    server.fileReads.length = 0;
    await choose(dialog, 'A5-3');
    await waitFor(() => expect(dialog.querySelector('[data-viewer-notice]')).toHaveTextContent('最新的是 A5-4'));
    await clearedBody(dialog);
    await userEvent.click(within(dialog).getByRole('button', { name: '看最新版' }));
    await heading(dialog, '搜索接口的规划（加分页）');
  },
};

const PHONE = {
  globals: { viewport: { value: 'screen', isRotated: false } },
  viewport: {
    options: { screen: { name: '手机', styles: { width: '390px', height: '812px' }, type: 'mobile' as const } },
  },
};

export const Phone: Story = {
  name: '手机：版本单独一行，没有新标签页打开，换过版本后返回先关查看器',
  globals: PHONE.globals,
  parameters: { ...VERSIONS, viewport: PHONE.viewport },
  play: async () => {
    const body = within(document.body);
    await userEvent.click(await body.findByRole('button', { name: '查看全局' }, LONG));
    await body.findByRole('button', { name: '关闭全局' }, LONG);
    await userEvent.click(document.querySelector<HTMLElement>('[data-artifact="A5"]')!);
    const dialog = await opened('最新，共 3 版');
    const bar = () => dialog.querySelector<HTMLElement>('[data-viewer-versions]')!;
    await expect(head(dialog)).not.toHaveTextContent('A5-3');
    await expect(bar()).toHaveTextContent('A5-3最新，共 3 版');
    await expect(within(dialog).queryByRole('link', { name: '新标签页打开' })).toBeNull();
    await expect(within(dialog).getByRole('link', { name: '下载' })).toBeVisible();

    await userEvent.click(picker(dialog));
    const menu = await versionMenu();
    const box = menu.getBoundingClientRect();
    await expect(box.left).toBeGreaterThanOrEqual(0);
    await expect(box.right).toBeLessThanOrEqual(innerWidth);
    await choose(dialog, 'A5-1');
    await waitFor(() => expect(bar()).toHaveTextContent('A5-1旧版，共 3 版看最新版'));
    await expect(dialog.querySelector('[data-viewer-notice]')).toBeNull();
    await userEvent.click(within(bar()).getByRole('button', { name: '看最新版' }));
    await expect(bar()).toHaveTextContent('A5-3最新，共 3 版');

    // One version: its ID beside the title, in sight however long that is, and no row.
    await userEvent.click(within(dialog).getByRole('button', { name: '下一个文件' }));
    await expect(within(head(dialog)).getByText('A8-1')).toBeVisible();
    await expect(bar()).toBeNull();

    // Back closes the viewer alone, however many versions and files were looked at.
    await storyRouter.current!.navigate(-1);
    await noViewer();
    await body.findByRole('button', { name: '关闭全局' }, LONG);
  },
};

export const PhoneCleared: Story = {
  name: '手机：内容已清理，没有下载',
  globals: PHONE.globals,
  parameters: { ...VERSIONS, world: versionsWorld('cleared'), viewport: PHONE.viewport },
  play: async () => {
    const body = within(document.body);
    await userEvent.click((await body.findAllByRole('button', { name: '查看 A5-1' }, LONG))[0]!);
    const dialog = await opened('旧版，共 3 版');
    await clearedBody(dialog);
    await expect(within(dialog).queryByRole('button', { name: '看最新版' })).toBeNull();
  },
};
