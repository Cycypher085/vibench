import { expect, userEvent, waitFor, within } from 'storybook/test';
import { holdFile } from './fake-server/files.ts';
import type { SubmittedFile, World } from './fake-server/world.ts';

const DESCRIPTION = '先看[设计稿](https://example.com/design)和[计划](kb/plans/search.md)。\n\n**完成标准**\n\n- 标题能搜到\n- `#编号` 能搜到';
const COMMENT = '**先做标题**\n\n- 评论以后再说';

const EMBEDS =
  '改之前：\n\n![[长图.png]]\n\n图标 ![[图标.png]] 太小，记录在 ![[运行记录.txt]]，![[没有.png]] 还没传，![[坏图.png]] 打不开。\n\n```md\n![[长图.png]]\n```';

const picture = (width: number, height: number) =>
  'data:image/svg+xml,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#9db7d8"/></svg>`,
  );

type Embedded = SubmittedFile & { width?: number; height?: number };
const FILES: Embedded[] = [
  { name: '长图.png', mime: 'image/png', size: 98304, width: 800, height: 1520, url: picture(800, 1520) },
  { name: '图标.png', mime: 'image/png', size: 512, width: 48, height: 24, url: picture(48, 24) },
  { name: '运行记录.txt', mime: 'text/plain', text: '第一行' },
  { name: '坏图.png', mime: 'image/png', size: 9, width: 300, height: 200, url: 'data:,' },
];

/** The world with these files attached to the Issue, and `description` as what it says. */
export function withAttachments(world: World, issueId: string, description = EMBEDS, files = FILES): World {
  const next = { ...world, files: { ...world.files }, fileUrls: { ...world.fileUrls } };
  const at = '2026-12-03T07:00:00.000Z';
  const attachments = files.map((given, index) => {
    const id = `${issueId}_${index}`;
    const ids = { file: () => `fil_${id}`, item: () => `ii_${id}`, version: () => `iiv_${id}` };
    const origin = { issueId, deviceId: null, path: null, at, width: given.width, height: given.height };
    const { id: fileId, name, mime, size, width, height } = holdFile(next, ids, { ...given, stored: true }, origin);
    return { id: `ii_${id}`, fileId, name, mime, size, width, height, createdAt: at };
  });
  next.issues = world.issues.map((issue) => (issue.id === issueId ? { ...issue, description, attachments } : issue));
  return next;
}

/** In the Deck's drawer and in the Issue dialog, of `withAttachments`: each file is where it is written, and opens. */
export async function showsAttachmentsInPlace(detail: HTMLElement) {
  const shown = within(detail);
  const source = () => shown.queryByRole('textbox', { name: '描述' });
  const viewer = (name: string) => within(document.body).findByRole('dialog', { name: new RegExp(name) });
  const closed = (name: string) =>
    waitFor(() => expect(within(document.body).queryByRole('dialog', { name: new RegExp(name) })).toBeNull());

  const tall = await shown.findByRole('button', { name: '放大查看 长图.png' });
  const image = within(tall).getByRole<HTMLImageElement>('img', { name: '长图.png' });
  await waitFor(() => expect(image.naturalWidth).toBe(800));
  // As laid out: the dialog may still be growing into view.
  expect(image.offsetHeight).toBe(420);
  expect(image.offsetWidth).toBe(Math.round((420 * 800) / 1520));
  const small = shown.getByRole('button', { name: '放大查看 图标.png' });
  expect([small.offsetWidth, small.offsetHeight]).toEqual([48, 24]);

  const words = tall.closest<HTMLElement>('.md')!;
  expect(words).toHaveTextContent('![[没有.png]] 还没传');
  expect(words.querySelector('pre')).toHaveTextContent('![[长图.png]]');
  // An image that cannot be read is its name, as any other file is.
  await within(words).findByRole('button', { name: '查看附件 坏图.png' });

  await userEvent.click(tall);
  await viewer('长图.png');
  expect(source()).toBeNull();
  await userEvent.keyboard('{ArrowRight}');
  await viewer('图标.png');
  await userEvent.keyboard('{Escape}');
  await closed('图标.png');

  await userEvent.click(within(words).getByRole('button', { name: '查看附件 运行记录.txt' }));
  await within(await viewer('运行记录.txt')).findByText('第一行');
  await userEvent.keyboard('{Escape}');
  await closed('运行记录.txt');
  expect(source()).toBeNull();

  await userEvent.click(shown.getByText('改之前：'));
  expect(source()).toHaveValue(EMBEDS);
  await userEvent.click(shown.getByRole('button', { name: '取消' }));
  await shown.findByRole('button', { name: '放大查看 长图.png' });
}

/** In the Deck's drawer and in the Issue dialog: the words are drawn, a click on them edits their source. */
export async function readsAndEditsMarkdown(detail: HTMLElement) {
  const shown = within(detail);
  const source = () => shown.queryByRole('textbox', { name: '描述' });
  await userEvent.click(await shown.findByRole('button', { name: '编辑描述' }));
  await userEvent.clear(source()!);
  await userEvent.click(source()!);
  await userEvent.paste(DESCRIPTION);
  await userEvent.click(shown.getByRole('button', { name: '保存' }));

  const heading = await shown.findByText('完成标准');
  expect(source()).toBeNull();
  expect(heading.tagName).toBe('STRONG');
  expect(shown.getByText('标题能搜到').tagName).toBe('LI');

  const link = shown.getByRole('link', { name: '设计稿' });
  link.addEventListener('click', (event) => event.preventDefault());
  await userEvent.click(link);
  expect(source()).toBeNull();
  // A path of the repository opens nothing: it says why.
  await userEvent.click(shown.getByRole('button', { name: '计划' }));
  expect(source()).toBeNull();

  await userEvent.click(heading);
  expect(source()).toHaveValue(DESCRIPTION);
  expect(source()).toHaveFocus();
  await userEvent.click(shown.getByRole('button', { name: '取消' }));
  await waitFor(() => expect(source()).toBeNull());

  await userEvent.click(shown.getByRole('textbox', { name: '写评论' }));
  await userEvent.paste(COMMENT);
  await userEvent.keyboard('{Enter}');
  const comment = await shown.findByText('先做标题');
  expect(comment.tagName).toBe('STRONG');
  expect(Number(getComputedStyle(comment).fontWeight)).toBeGreaterThan(500);
  expect(shown.getByText('评论以后再说').tagName).toBe('LI');
}
