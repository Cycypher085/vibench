import { composeStory } from '@storybook/react-vite';
import { expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { within } from 'storybook/test';
import { paths } from '@/app/paths.ts';
import meta from '@/pages/ModelsPage.stories.tsx';
import { atNoon } from '@/storybook/clock.ts';
import { modelsWorld } from '@/storybook/scenes/models.ts';

// The model page on a phone never scrolls sideways, whatever the command lines of the device list: all of it is
// inside its card, wrapped, and a model's default effort stays in one piece.

/** What takes the most width: every effort there is, names and versions as long as a preview's, a device's full name. */
function crowdedWorld() {
  const world = modelsWorld();
  const [claude, codex, agy] = world.directories!.dev_local!;
  const [astra, sol] = codex!.inspection!.models;
  const long = 'gemini-4.1-pro-preview-customtools-20261218-high-throughput';
  world.devices[0]!.name = 'engineering-macbook-pro-16.tailnet-0a1b2c.ts.net';
  codex!.inspection!.models = [
    astra!,
    { ...sol!, efforts: astra!.efforts.slice(0, -1), defaultEffort: 'persistent' },
  ];
  claude!.inspection!.version = '2.1.354-beta.20261218.1';
  world.directories!.dev_local![2] = {
    ...agy!,
    inspection: {
      ...codex!.inspection!,
      agent: 'agy',
      version: '1.4.2',
      account: { label: 'a-rather-long-address-of-somebody@subdomain.example.com', plan: 'Ultra' },
      models: [
        { id: long, displayName: long.replaceAll('-', '_'), isDefault: true, efforts: ['high'], defaultEffort: 'high' },
      ],
      error: undefined,
    },
  };
  world.agentVersions!.dev_local = {
    ...world.agentVersions!.dev_local,
    claude: { latest: '2.2.0-beta.20261222.1', sessions: 4 },
    agy: {
      latest: null,
      error: { code: 'agent_latest_unsupported', message: 'agy is installed by Homebrew, which decides its version' },
    },
  };
  return atNoon(world);
}

const Crowded = composeStory({ parameters: { url: paths.models(), world: crowdedWorld() } }, meta);

const frames = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

/** The texts under `root` drawn beyond the box that has to hold them. */
function outside(root: Element): string[] {
  const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const found: string[] = [];
  while (texts.nextNode()) {
    const text = texts.currentNode as Text;
    const holder = text.parentElement!.closest('.mdl-card, .stg-devices button') ?? document.documentElement;
    const { left, right } = holder.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(text);
    // Half a pixel of rounding.
    const beyond = [...range.getClientRects()].some((each) => each.right > right + 0.5 || each.left < left - 0.5);
    if (beyond) found.push(text.data);
  }
  return found;
}

test('手机宽度的模型页面不能左右滑动：长的模型名、版本和 effort 都换行，不出卡片，「默认」不被拆开', async () => {
  await page.viewport(1280, 900);
  await Crowded.run();
  const canvas = within(document.body);
  const codex = within(await canvas.findByRole('region', { name: 'Codex' }));
  await codex.findByText('· 随 ChatGPT 应用更新，不能在这里更新');
  await within(await canvas.findByRole('region', { name: 'Antigravity' })).findByText(/用 Homebrew 装的/);

  const wrong: string[] = [];
  // Up to 640 a model takes lines instead of columns; 1280 is the table.
  for (const width of [320, 360, 390, 430, 560, 640, 1280]) {
    await page.viewport(width, 900);
    await frames();
    const { scrollWidth } = document.documentElement;
    if (scrollWidth > width) wrong.push(`${width}：整页宽 ${scrollWidth}`);
    for (const text of outside(document.querySelector('.mdl')!)) wrong.push(`${width}：「${text}」在卡片外面`);
    for (const cell of document.querySelectorAll('.mdl-default'))
      if (cell.getBoundingClientRect().height > 30) wrong.push(`${width}：默认 ${cell.textContent} 被拆成几行`);
  }
  expect(wrong).toEqual([]);
});
