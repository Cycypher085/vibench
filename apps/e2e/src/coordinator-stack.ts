import { existsSync, readFileSync } from 'node:fs';
import type {
  CoordinatorDetail,
  CoordinatorOverviewRead,
  CoordinatorParts,
  CoordinatorEntryResponse,
  CoordinatorThreadPageVNext,
} from '../../../packages/http/src/coordinators.ts';
import { Api } from './api.ts';
import { isAlive } from './processes.ts';
import { STATE_FILE, type StackState } from './stack.ts';

export function readStackState(file = STATE_FILE): StackState | undefined {
  if (!existsSync(file)) return undefined;
  const state = JSON.parse(readFileSync(file, 'utf8')) as StackState;
  return isAlive(state.pid) ? state : undefined;
}

export async function stackApi(file = STATE_FILE, signal?: () => AbortSignal): Promise<Api> {
  const state = readStackState(file);
  if (!state) throw new Error('没有运行中的 stack，请先运行 pnpm stack up');
  const { phase, serverUrl, username, password } = state;
  if (phase !== 'ready' || !serverUrl || !username || !password) throw new Error('stack 尚未就绪');
  const api = new Api(serverUrl, undefined, signal);
  await api.login(username, password);
  return api;
}

const PAGE_SIZE = 200;

export async function* threadPages(api: Api, path: string, after: number) {
  while (true) {
    const page = await api.ok<CoordinatorThreadPageVNext>(
      'GET',
      path + '/thread?after=' + after + '&limit=' + PAGE_SIZE,
    );
    yield page;
    if (!page.hasAfter) return;
    const last = page.entries.at(-1);
    if (!last || last.seq <= after) throw new Error(`Thread 分页游标没有前进（after=${after}）`);
    after = last.seq;
  }
}

export async function fullEntry(api: Api, path: string, entry: CoordinatorThreadPageVNext['entries'][number]) {
  if (!entry.truncated) return entry;
  return (await api.ok<CoordinatorEntryResponse>('GET', `${path}/thread/${entry.seq}`)).entry;
}

/** Bench and smoke runs have no cache. Request all parts, keeping registration order. */
export async function readOverview(api: Api, path: string): Promise<CoordinatorDetail> {
  const { parts, digests: _digests, ...head } = await api.ok<CoordinatorOverviewRead>('GET', path);
  const {
    status: { recap, overviewCard, ...status },
    workerStates,
    archivedWorkerStates,
    ...rest
  } = parts as CoordinatorParts;
  const states = new Map([...workerStates, ...archivedWorkerStates].map((w) => [w.name, w]));
  return { ...head, ...rest, status, recap, overviewCard, workerStates: rest.workers.map((w) => states.get(w.name)!) };
}
