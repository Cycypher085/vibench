import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { composeLaunch } from '@vibench/prompts';
import type { SessionEvent } from '@vibench/sessions';
import type { FakeDispatcher } from './fake-dispatcher.ts';
import type { TestServer } from './harness.ts';

const DIR = join(import.meta.dirname, '..', 'fixtures');

/** The first message of the session that executes plan (@vibench/prompts): pointing at transcriptPath when given; template: the user's execute prompt. */
export function executeText(plan: string, transcriptPath: string | null, template?: string): string {
  return composeLaunch({ message: { kind: 'execute', issue: { id: '', number: null, title: '' }, plan, transcriptPath, template } }).text;
}

export type PlanInput = {
  plan: string;
  planFilePath: string;
};

export interface ExitPlanModeFixture {
  /** Where the data comes from. */
  source: { record: string; line: number; note: string };
  toolUseId: string;
  timestamp: string;
  input: PlanInput;
}

function load<T>(name: string): T {
  return JSON.parse(readFileSync(join(DIR, `${name}.json`), 'utf8')) as T;
}

/** The plan of the user's own plan mode session in the dev group: 8650 characters, tables, code, lists. */
export const exitPlanMode = () => load<ExitPlanModeFixture>('exit-plan-mode');

export const PLAN_REQUEST_ID = 'req_plan';

/** Reports a request to leave plan mode for the session, with the real plan unless another is given. */
export function emitPlan(
  dispatcher: FakeDispatcher,
  sessionId: string,
  options: { requestId?: string; toolUseId?: string; input?: PlanInput } = {},
): SessionEvent {
  const fixture = exitPlanMode();
  const payload = {
    requestId: options.requestId ?? PLAN_REQUEST_ID,
    name: 'ExitPlanMode',
    toolUseId: options.toolUseId ?? fixture.toolUseId,
    input: options.input ?? fixture.input,
  };
  return dispatcher.emit('event.session.request.exit-plan', { sessionId, payload } as never);
}

/** The items of an issue as the web reads them: its plan and its artifacts, oldest first. */
export async function getIssueItems(server: TestServer, issueId: string): Promise<any[]> {
  return (await server.api.get(`/api/issues/${issueId}/items`)).body.items;
}

/** Where a version of an issue item is read, and what its three write interfaces hang on. */
export function versionPath(issueId: string, itemId: string, version: number | string): string {
  return `/api/issues/${issueId}/items/${itemId}/versions/${version}`;
}

/** The path of a version of the issue's plan. The plan has to be there already. */
export async function planVersionPath(server: TestServer, issueId: string, version = 1): Promise<string> {
  const item = (await getIssueItems(server, issueId)).find((each) => each.type === 'plan');
  if (!item) throw new Error(`issue ${issueId} has no plan yet`);
  return versionPath(issueId, item.id, version);
}

/** One version of the issue's plan as the list gives it: without its content. */
export async function planVersion(server: TestServer, issueId: string, version = 1): Promise<any> {
  const item = (await getIssueItems(server, issueId)).find((each) => each.type === 'plan');
  return item?.versions.find((candidate: any) => candidate.version === version);
}
