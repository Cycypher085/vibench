import { QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { fireEvent, waitFor, within } from 'storybook/test';
import { paths } from '@/app/paths.ts';
import { routes } from '@/app/routes.tsx';
import { ThemeProvider } from '@/app/theme.tsx';
import { annotationDrafts, openVersions, queryClient, server, stream, sync } from '@/storybook/runtime.ts';
import { PLAN, POINTED_ID, pointedWorld } from '@/storybook/scenes/coordinator-pointed.ts';
import '@/index.css';

// A phone turned while an annotation is being written: the sheet becomes the box at the passage, and back.

const LONG = { timeout: 4000 };
let mounted: { root: Root; host: HTMLElement } | undefined;

afterEach(() => {
  mounted?.root.unmount();
  mounted?.host.remove();
  mounted = undefined;
  stream.stop();
  sync.dispose();
  queryClient.clear();
  annotationDrafts.clear();
});

async function openPlan() {
  await page.viewport(390, 844);
  server.reset(pointedWorld());
  openVersions();
  stream.start();
  const router = createMemoryRouter(routes, { initialEntries: [paths.coordinatorArtifact(POINTED_ID, PLAN)] });
  const host = document.createElement('div');
  host.style.height = '100vh';
  document.body.append(host);
  mounted = { root: createRoot(host), host };
  mounted.root.render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <RouterProvider router={router} />
      </ThemeProvider>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(document.querySelector('.an-text h1')).not.toBeNull(), LONG);
}

const field = () => within(document.body).findByRole<HTMLTextAreaElement>('textbox', { name: '批注' }, LONG);

test('写到一半把手机转过来再转回去：框换了样子，写的字还在，能保存', async () => {
  await openPlan();
  const heading = document.querySelector('.an-text h2')!;
  fireEvent.pointerDown(heading, { button: 0 });
  const settled = new Promise((resolve) =>
    document.addEventListener('selectionchange', () => setTimeout(resolve, 20), { once: true }),
  );
  document.getSelection()!.selectAllChildren(heading);
  await settled;
  fireEvent.pointerUp(heading, { button: 0 });
  await waitFor(() => expect(document.querySelector('.an-pick')).not.toBeNull());
  fireEvent.click(document.querySelector('.an-pick')!);
  await userEvent.type(await field(), '写到一半');

  await page.viewport(852, 393);
  await waitFor(() => expect(document.querySelector('.an-pop textarea')).toHaveValue('写到一半'));
  await page.viewport(390, 844);
  await waitFor(() => expect(document.querySelector('.an-sheet textarea')).toHaveValue('写到一半'));
  fireEvent.click(within(document.body).getByRole('button', { name: '保存批注' }));
  await waitFor(() =>
    expect(annotationDrafts.get(POINTED_ID, PLAN).annotations.map(({ quote, text }) => [quote, text])).toEqual([
      ['索引', '写到一半'],
    ]),
  );
});
