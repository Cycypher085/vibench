import { composeStory } from '@storybook/react-vite';
import { expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { within } from 'storybook/test';
import { v1 } from '@/app/paths.ts';
import meta from '@/features/setup-guide/SetupGuidePage.stories.tsx';
import { guideWorld, permissionReport, VIBENCH_HOLDER } from '@/storybook/scenes/setup-guide.ts';

// Device page "系统授权": shares PermissionPanel without overlapping the checklist below,
// and keeps waiting state across viewport breakpoint switches (R9).

const DevicePermissionsStory = composeStory(
  {
    parameters: {
      url: v1.device('dev_local'),
      world: guideWorld({}, { permissions: permissionReport() }),
    },
  },
  meta,
);

test('设备页的系统授权不与检查清单重叠，且跨断点不丢等待状态 (R9)', async () => {
  await page.viewport(1280, 900);
  await DevicePermissionsStory.run();

  const body = within(document.body);
  const permHeading = await body.findByRole('heading', { name: '系统授权' });
  const checkHeading = await body.findByRole('heading', { name: '检查清单' });
  const permSection = permHeading.closest('section')!;
  const checkSection = checkHeading.closest('section')!;

  const permRect = permSection.getBoundingClientRect();
  const checkRect = checkSection.getBoundingClientRect();
  expect(permRect.height).toBeGreaterThan(200);
  expect(permRect.bottom).toBeLessThanOrEqual(checkRect.top);

  const fda = await body.findByRole('group', { name: '完全磁盘访问' });
  await userEvent.click(await within(fda).findByRole('button', { name: '去打开' }));
  await within(fda).findByText(/⇧⌘G/);
  within(fda).getByText(VIBENCH_HOLDER.path);

  // 开发者工具 cannot be looked up: 点过了 at once, while 完全磁盘访问 is still waited for.
  const asked = /已在「Atlas」上打开系统设置的「开发者工具」/;
  const tools = await body.findByRole('group', { name: '开发者工具' });
  await userEvent.click(within(tools).getByRole('button', { name: '去打开' }));
  await within(tools).findByText(asked);

  // Switch to phone width and back: waiting state must survive (R9).
  await page.viewport(390, 844);
  const fdaPhone = await body.findByRole('group', { name: '完全磁盘访问' });
  await within(fdaPhone).findByText(/等你在「Atlas」上打开/);
  await within(await body.findByRole('group', { name: '开发者工具' })).findByText(asked);
  expect(permSection.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    checkSection.getBoundingClientRect().top,
  );

  await page.viewport(1280, 900);
  const fdaBack = await body.findByRole('group', { name: '完全磁盘访问' });
  await within(fdaBack).findByText(/等你在「Atlas」上打开/);
});
