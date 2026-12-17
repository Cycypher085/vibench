import type { Page } from 'playwright';

const SHORT = { timeout: 15_000 };

/** Wait for the signed-in root to have read its data. The header and phone sidebar mount earlier. */
export async function home(page: Page) {
  const viewport = page.viewportSize();
  if (viewport && viewport.width < 768) {
    await page.getByRole('heading', { name: /^Coordinator \d+$/ }).waitFor(SHORT);
    return;
  }

  const empty = page.getByRole('heading', { name: '先添加一个 Project', exact: true });
  const projects = page
    .locator('header')
    .filter({ has: page.getByRole('heading', { name: '全部', exact: true }) })
    .getByText(/^[1-9]\d* 个 Project$/);
  await empty.or(projects).waitFor(SHORT);
}

export async function signalBox(page: Page) {
  if (new URL(page.url()).pathname !== '/v1') {
    await page.getByRole('button', { name: '导航与账号', exact: true }).click(SHORT);
    await page.getByRole('menuitem', { name: /Signal Box/ }).click(SHORT);
  }
  await page.getByRole('region', { name: '轮到你', exact: true }).waitFor(SHORT);
}

/** Leave the Signal Box menu open so its device count keeps reflecting the stream. */
export async function openDeviceCount(page: Page) {
  await signalBox(page);
  await page.getByRole('button', { name: '导航与账号', exact: true }).click(SHORT);
  return page.getByRole('menuitem', { name: /^设备/ }).locator('span').last();
}
