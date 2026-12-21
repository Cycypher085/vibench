import { QueryClient } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { FakeServer } from '../src/storybook/fake-server.ts';
import { workerMessageExample } from '../../../packages/http/test/fixtures/deck.ts';
import { recordNext } from '../src/storybook/coordinator/home-demo.ts';
import { userSays } from '../src/storybook/coordinator/build.ts';
import { takeQueued } from '../src/storybook/coordinator/work-demo.ts';
import { coordinatorOf, playCoordinator, notifyRouter } from '../src/storybook/fake-server/coordinators.ts';
import { world, PROJECT_ID } from '../src/storybook/fixtures.ts';
import { ServerSync } from '../src/lib/sync.ts';

it('B0x 通知入批仅更新 placement，重连重读同一 seq，不增加等待数', async () => {
  vi.useFakeTimers();
  const server = new FakeServer(world());
  // WebCrypto finishes outside the fake clock. Deliver each subsequent reply in its own microtask.
  server.later = (_ms, run) => Promise.resolve().then(run);
  const client = new QueryClient();
  const sync = new ServerSync(client, server.api);
  const attempt = async () => {
    const {
      summary: { id },
    } = await server.api.createCoordinator(PROJECT_ID, undefined, { features: { notify_router: true } });
    const e = workerMessageExample();
    const { demo } = coordinatorOf(server, id);
    demo.now = new Date(e.at);
    demo.work.entries = [1, 2, 3].map((n) => userSays(n, e.at, '消息'));
    const off = sync.coordinators.watch(id);
    const before = (await server.api.getDeckProjects()).rows[0]!;
    notifyRouter(server, id, e.session, e.turn, e.content.text);
    expect((await server.api.getCoordinatorThread(id, { after: 3, limit: 1 })).entries).toEqual([e]);
    await sync.coordinators.loadLatest(id);
    const thread = () => sync.coordinators.thread(id).entries;
    expect(thread().get(4)?.value).toEqual(e);
    const project = (await server.api.getDeckProjects()).rows[0]!;
    expect(project.watermark.entryAt).toBe(e.at);
    expect(project.watermark.entryAt).toBe(before.watermark.entryAt);
    expect(project.watermark.entryKey).not.toBe(before.watermark.entryKey);
    expect(project.waitingCount).toBe(0);
    playCoordinator(server, id, (d) => ({ ...d, work: takeQueued(d.work, 2, e.at) }), { quiet: true });
    await sync.afterReady([]);
    await sync.coordinators.refresh(id);
    expect(thread().size).toBe(4);
    expect(thread().get(4)?.value).toEqual(workerMessageExample(2));
    expect((await server.api.getCoordinatorEntry(id, 4)).entry).toEqual(workerMessageExample(2));
    off();
  };
  try {
    await attempt();
  } finally {
    client.clear();
    vi.useRealTimers();
  }
});

it('P9 显式打开中途通知会叫醒 Coordinator；跨重连保留 session、turn、预览和全文', async () => {
  vi.useFakeTimers();
  const server = new FakeServer(world());
  // WebCrypto finishes outside the fake clock. Deliver each subsequent reply in its own microtask.
  server.later = (_ms, run) => Promise.resolve().then(run);
  const client = new QueryClient();
  const sync = new ServerSync(client, server.api);
  const attempt = async () => {
    const old = await server.api.createCoordinator(PROJECT_ID, undefined, { features: { notify_router: true } });
    expect(old.meta.features.notify_router).toBe(true);
    const disabled = await server.api.startDeck({
      projectId: PROJECT_ID,
      text: '开始',
      issueIds: [],
      features: { notify_router: false },
    });
    const session = { who: 'Reader', n: 2, id: 'as_read' };
    const text = '  进度\n'.repeat(15000);
    expect(notifyRouter(server, disabled.coordinator.summary.id, session, 3, text)).toBe(false);
    expect((await server.api.getCoordinatorThread(disabled.coordinator.summary.id)).entries).toHaveLength(1);
    const id = old.summary.id;
    const off = sync.coordinators.watch(id);
    await sync.coordinators.loadLatest(id);
    expect(notifyRouter(server, id, session, 3, text)).toBe(true);
    expect(recordNext(coordinatorOf(server, id))).not.toBeNull();
    await sync.afterReady([]);
    await sync.coordinators.refresh(id);
    const entries = sync.coordinators.thread(id).entries;
    expect(entries.size).toBe(1);
    const info = {
      kind: 'worker.message',
      from: 'Reader',
      to: 'router',
      expects: 'act',
      session,
      turn: 3,
      links: ['Reader'],
    };
    expect(entries.get(1)?.value).toMatchObject({ ...info, truncated: true });
    expect((await server.api.getCoordinatorEntry(id, 1)).entry).toMatchObject({ ...info, content: { text } });
    off();
  };
  try {
    await attempt();
  } finally {
    client.clear();
    vi.useRealTimers();
  }
});
