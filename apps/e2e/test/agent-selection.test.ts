import { afterEach, expect, it, vi } from 'vitest';
import { Api, parseApiResponse } from '../src/api.ts';
import { CODEX_CONFIG, startWithAgent } from '../src/codex.ts';
import type { Run } from '../src/run.ts';
import type { Issue, Project } from '../src/types.ts';

afterEach(() => vi.unstubAllGlobals());

function transport(status = 200) {
  const requests: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    requests.push({ method: init.method!, path: new URL(url).pathname, body: init.body ? JSON.parse(String(init.body)) : undefined });
    return new Response(JSON.stringify(status === 200 ? { issue: { id: 'iss_1', run: {}, board: { categoryId: 'backlog' }, revision: 'saved' }, startError: null } : { error: { code: 'issue_not_editable' } }), { status });
  }));
  return { api: new Api('http://localhost'), requests };
}

it('only flattens execution snapshots, leaving Deck rows, references, details and nested data untouched', () => {
  const ref = { id: 'iss_1', title: 'title', number: 1 };
  const issue = { ...ref, execution: { status: 'draft' }, updatedAt: 'core' };
  const wire = { ...ref, run: { status: 'draft' }, board: { categoryId: 'todo' }, revision: 'rev' };
  const data = { issue, issues: [ref], cards: [{ issue }], rows: [issue], input: { issue: wire } };
  expect(parseApiResponse(JSON.stringify(data))).toEqual(data);
  const flat = { ...ref, status: 'draft', categoryId: 'todo', updatedAt: 'rev', revision: 'rev' };
  expect(parseApiResponse(JSON.stringify({ issue: wire, issues: [wire], cards: [{ issue: wire }] })))
    .toEqual({ issue: flat, issues: [flat], cards: [{ issue: flat }] });
});

it('creates Claude scenarios with an explicit Sonnet/high selection and preserves the prompt', async () => {
  const { api, requests } = transport();
  await api.createIssue('prj_1', { title: 'test', description: '  exact\n', start: true });
  expect(requests[0]!.body).toEqual({ initialKind: 'default', planMode: false, executeAgent: 'claude', executeModel: 'claude-sonnet-5', executeEffort: 'high', autoReview: false, verificationMode: 'off', workspace: 'main', agent: 'claude', model: 'claude-sonnet-5', effort: 'high', title: 'test', description: '  exact\n', start: true });
});

it('honors explicit creation choices, including null effort', async () => {
  const { api, requests } = transport();
  await api.createIssue('prj_1', { title: 'test', description: 'exact', ...CODEX_CONFIG, effort: null });
  expect(requests[0]!.body).toMatchObject({ ...CODEX_CONFIG, effort: null });
});

it('starts a selected draft through PATCH then start without accessing a database', async () => {
  const { api, requests } = transport();
  await startWithAgent(api, { root: '/does-not-exist' } as Run, {} as Project, { id: 'iss_1', revision: 'base' } as Issue, CODEX_CONFIG);
  expect(requests).toEqual([
    { method: 'PATCH', path: '/api/issues/iss_1', body: { ...CODEX_CONFIG, expectedRevision: 'base' } },
    { method: 'POST', path: '/api/issues/iss_1/start', body: { expectedRevision: 'saved' } },
  ]);
});

it('does not start when the server rejects editing a non-draft', async () => {
  const { api, requests } = transport(409);
  await expect(startWithAgent(api, {} as Run, {} as Project, { id: 'iss_1' } as Issue, CODEX_CONFIG)).rejects.toThrow('issue_not_editable');
  expect(requests).toHaveLength(1);
  expect(requests[0]!.method).toBe('PATCH');
});

it('sends execution overrides only to the selected version of the same issue', async () => {
  const { api, requests } = transport();
  await api.executePlan('iss_1', { issueItemId: 'ii_1', version: 2 }, CODEX_CONFIG);
  expect(requests).toEqual([{ method: 'POST', path: '/api/issues/iss_1/items/ii_1/versions/2/execute', body: CODEX_CONFIG }]);
});

it('omits execution overrides to use the Issue execution configuration', async () => {
  const { api, requests } = transport();
  await api.executePlan('iss_1', { issueItemId: 'ii_1', version: 2 });
  expect(requests[0]!.body).toBeUndefined();
});

it('keeps planning and execution selections independent and forwards explicit null follow-up settings', async () => {
  const { api, requests } = transport();
  await api.createIssue('prj_1', {
    title: 'planning', description: '  plan\n', initialKind: 'planning', planMode: true,
    ...CODEX_CONFIG, executeAgent: null, executeModel: null, executeEffort: null,
  });
  expect(requests[0]!.body).toMatchObject({
    initialKind: 'planning', planMode: true, ...CODEX_CONFIG,
    executeAgent: null, executeModel: null, executeEffort: null, description: '  plan\n',
  });
});

it('forwards design options and a manual planning purpose without rewriting the prompt', async () => {
  const { api, requests } = transport();
  await api.createIssue('prj_1', { title: 'design', description: 'design', initialKind: 'design', designSkills: false });
  await api.createSession('iss_1', { name: 'my plan', goal: 'plan', templateId: 'planning', purpose: 'planning', planMode: true, prompt: '  plan\n' });
  expect(requests[0]!.body).toMatchObject({ initialKind: 'design', designSkills: false, planMode: false });
  expect(requests[1]!.body).toMatchObject({ name: 'my plan', purpose: 'planning', planMode: true, prompt: '  plan\n' });
});
