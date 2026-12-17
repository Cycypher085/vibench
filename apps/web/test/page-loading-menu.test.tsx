import { QueryClientProvider } from '@tanstack/react-query';
import type { ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { userEvent, waitFor, within } from 'storybook/test';
import { AppLayout, CoordinatorLayout, SignalBoxLayout } from '@/app/AppLayout.tsx';
import { lazyPage } from '@/app/routes.tsx';
import { hosted } from '@/app/runtime.ts';
import { ThemeProvider } from '@/app/theme.tsx';
import { TopBar } from '@/components/panel.tsx';
import type { ConnectionControl } from '@/lib/tunnel/connection.ts';
import { dock, openVersions, queryClient, server, stream, sync } from '@/storybook/runtime.ts';
import { world } from '@/storybook/fixtures.ts';

// KI-108: while a page's code loads, its stand-in (PageLoading) has the same top bar with the menu.
// When the page arrives it takes the stand-in's place, and its bar is a new one: what was open in
// the menu (the menu itself, 断开这台主机's sheet) is the layout's, so it is still open.

/** The hosted page's connection, ready: the menu offers 断开这台主机 only there. */
const connected: ConnectionControl = {
  state: {
    status: 'connected',
    path: 'relay',
    hostName: '书房的 Mac',
    since: 0,
    retryAt: undefined,
    host: undefined,
    unknown: 0,
    stopped: false,
    connectedOnce: true,
    reconnects: 0,
  },
  generation: 1,
  relayUrl: 'wss://relay.example/ws',
  directUrl: null,
  hostId: 'hst_ki108',
  watch: () => () => undefined,
  retry: () => undefined,
  acknowledge: () => undefined,
  networkLost: () => undefined,
  resume: async () => undefined,
  logout: async () => ({ local: 'cleared', host: 'ended' }),
  disconnect: async () => undefined,
  close: () => undefined,
  usePath: () => undefined,
  offer: () => undefined,
};

/** A page whose code arrives only when the test says so; until then the route shows its stand-in. */
function heldPage(crumb: string) {
  let arrive!: () => void;
  const code = new Promise<{ default: ComponentType }>((resolve) => {
    arrive = () => resolve({ default: () => <TopBar crumbs={[{ label: crumb }]} /> });
  });
  return { Page: lazyPage(() => code, 'wide'), arrive };
}

let root: Root | undefined;
let router: ReturnType<typeof createMemoryRouter> | undefined;
beforeEach(() => {
  stream.stop();
  sync.dispose();
  queryClient.clear();
  server.reset(world());
  dock.reset();
  openVersions();
});
afterEach(() => {
  root?.unmount();
  router?.dispose();
  hosted.connection = undefined;
  stream.stop();
  dock.reset();
  queryClient.clear();
  document.body.replaceChildren();
});

function open(held: ComponentType, layout = CoordinatorLayout) {
  router = createMemoryRouter([
    {
      Component: AppLayout,
      children: [{
        Component: layout,
        children: [
          { index: true, Component: held },
          { path: 'other', Component: () => <TopBar crumbs={[{ label: '另一页' }]} /> },
        ],
      }],
    },
  ]);
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  root.render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider initial="light">
        <RouterProvider router={router} />
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

const standIn = () => document.body.textContent?.includes('正在加载页面…') ?? false;

it('断开这台主机的弹层在加载占位的顶栏里打开，页面到了还是那个弹层', async () => {
  await page.viewport(1280, 800);
  hosted.connection = connected;
  const late = heldPage('到了的页面');
  open(late.Page);
  const body = within(document.body);
  await waitFor(() => expect(standIn()).toBe(true));

  await userEvent.click(body.getByRole('button', { name: '导航与账号' }));
  await userEvent.click(await body.findByRole('menuitem', { name: '断开这台主机' }));
  const sheet = await body.findByRole('dialog', { name: '断开「书房的 Mac」？' });

  late.arrive();
  await body.findByText('到了的页面');
  expect(standIn()).toBe(false);
  // The same sheet, not one drawn again: what it was doing (断开中…) would go with it.
  expect(sheet.isConnected).toBe(true);
  expect(within(sheet).getByRole('button', { name: '确认断开' })).toBeEnabled();
});

it.each([
  ['Signal Box', SignalBoxLayout, 'dialog', { name: '导航与账号' }],
  ['Coordinator', CoordinatorLayout, 'menu', {}],
] as const)('手机 %s 占位里打开的菜单，页面到了还开着，换地址才关上', async (_, layout, role, options) => {
  await page.viewport(390, 844);
  const late = heldPage('到了的页面');
  open(late.Page, layout);
  const body = within(document.body);
  await waitFor(() => expect(standIn()).toBe(true));

  await userEvent.click(body.getByRole('button', { name: '导航与账号' }));
  await body.findByRole(role, options);

  late.arrive();
  await waitFor(() => expect(standIn()).toBe(false));
  await body.findByRole(role, options);

  await router!.navigate('/other');
  await waitFor(() => expect(body.queryByRole(role, options)).toBeNull());
});
