import { expect, it } from '@vibench/test-kit';
import { coordinatorProject } from './support/coordinator.ts';
import { startTestServer } from './support/harness.ts';

it('reads open and ended reports offline without appending to the Thread', async () => {
  const server = await startTestServer();
  const { host, project, user, dispatcher, coordinators } = await coordinatorProject(server);
  const id = await host.create(project.id, user);
  const path = '/api/coordinators/' + id;
  await dispatcher.close();
  for (const ended of [false, true]) {
    if (ended) await server.api.post(path + '/end', {});
    const before = coordinators.thread(id);
    const response = await server.api.get(path + '/work-report');
    expect(response).toMatchObject({
      status: 200,
      body: {
        report: { workers: [], endedAt: ended ? expect.any(String) : null },
        labels: [],
        rewrite: null,
        checkNames: expect.arrayContaining([expect.any(String)]),
      },
    });
    expect(coordinators.thread(id)).toEqual(before);
  }
  expect((await server.api.get('/api/coordinators/missing/work-report')).status).toBe(404);
});
