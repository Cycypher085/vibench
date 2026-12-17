import { expect, it } from '@vibench/test-kit';
import { createApiClient } from '../../web/src/lib/api/client.ts';
import { deckContract, expectedDeckContract } from '../../web/test/support/deck-contract.ts';
import { coordinatorProject } from './support/coordinator.ts';

it('真实 Web 客户端经 HTTP 执行和 FakeServer 相同的 Deck 操作，核对每次编辑的通知', async () => {
  const { server, project } = await coordinatorProject();
  const events: string[] = [];
  server.runtime.bus.subscribe(({ type }) => {
    if (type === 'issue.updated' || type === 'issue.activity.updated' || type === 'deck.changed') events.push(type);
  });
  const edits: string[][] = [];
  const api = createApiClient({
    fetch: async (path, init) => {
      const first = events.length;
      const response = await fetch(server.url + path, {
        ...init,
        headers: { ...server.api.headers(), ...init?.headers },
      });
      if (init?.method === 'PATCH') edits.push(events.slice(first).sort());
      return response;
    },
  });
  expect(await deckContract(api, project.id)).toEqual(expectedDeckContract);
  // The Issue label follows the rename. The Coordinator keeps the name chosen at start.
  const { rows } = await api.listDeckCoordinators({ projectId: project.id });
  expect(rows).toMatchObject([
    { title: expectedDeckContract.initialTitle, issues: [{ title: expectedDeckContract.renamed.full }] },
  ]);
  const changed = ['deck.changed', 'issue.activity.updated', 'issue.updated'];
  expect(edits).toEqual([
    changed, // description
    changed, // dependencies
    [], // unchanged selection
    changed, // same filename, new upload
    changed, // rename the Issue tagged at start
    ['issue.activity.updated', 'issue.updated'], // replace again through the original Issue form
    ['issue.updated'], // save the same attachment IDs through that form
  ]);
});
