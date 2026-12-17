import { CancelledError, onlineManager, type InfiniteData, type Query, type QueryClient } from '@tanstack/react-query';
import { ApiError, OutcomeUnknownError, UnconfirmedResponseError, type ApiClient } from './api/client.ts';
import type {
  DeckCreateIssueInput,
  DeckIssueResponse,
  DeckPlannedInput,
  DeckStartInput,
  DeckStateInput,
  DeckUpdateIssueInput,
  DeckIssueWriteResponse,
  Issue,
  IssueActivity,
  IssueCommentInput,
  User,
} from './api/types.ts';
import type { CoordinatorSync } from './coordinator-sync.ts';
import { DeckDrafts } from './deck-draft.ts';
import { deckQueries } from './deck-queries.ts';
import { queryKeys } from './query-keys.ts';

const deckOnly = { queryKey: queryKeys.deck.all };
type Detail = InfiniteData<DeckIssueResponse>;

function applies(query: Query, projects: Set<string>) {
  const [, kind, id] = query.queryKey;
  if (kind !== 'issue') return id == null || projects.has(String(id));
  const project = (query.state.data as Detail | undefined)?.pages[0]?.issue.projectId;
  return !project || projects.has(project);
}

// The three expiry times are in the Server's clock. Do not compare them with Date.now()
// on the client. Each active result owns at most one timer, even with several observers.
function expiry(query: Query) {
  const data = query.state.data as { pages?: unknown[] } | undefined;
  const first = (data?.pages?.[0] ?? data) as { asOf?: string; nextChangeAt?: string | null } | undefined;
  if (!first?.nextChangeAt || !first.asOf) return;
  return Date.parse(first.nextChangeAt) - Date.parse(first.asOf);
}

export class DeckSync {
  readonly drafts = new DeckDrafts();
  readonly read;
  private host = 'local';
  private user?: string;
  private generation = 0;
  private locks = new Set<string>();
  private pending = new Set<string>();
  private all = false;
  private legacy?: { projects: Set<string | undefined>; ids: Set<string | undefined> };
  private timers = new Map<Query, ReturnType<typeof setTimeout>>();

  constructor(
    private client: QueryClient,
    private api: ApiClient,
    private coordinators: CoordinatorSync,
    private storeComment: (activity: IssueActivity) => void,
  ) {
    this.read = deckQueries(api);
    this.user = client.getQueryData<User>(queryKeys.me)?.id;
    client.getQueryCache().subscribe((event) => {
      const q = event.query;
      if (q.queryKey[0] === 'me' && (event.type === 'removed' || event.type === 'updated')) {
        const next = event.type === 'removed' ? undefined : (q.state.data as User | undefined)?.id;
        if (next !== this.user) {
          this.forget();
          this.user = next;
        }
      }
      if (q.queryKey[0] !== 'deck') return;
      // Keep stale content during a transient outage, but never for a vanished or inaccessible resource.
      if (event.type === 'updated' && event.action.type === 'error') {
        const error = q.state.error;
        if (error instanceof ApiError && (error.status === 403 || error.status === 404))
          q.setState({ data: undefined, dataUpdatedAt: 0 });
      }
      // Appending retains the old head. Its timer must also survive a failed or slow
      // next page. Invalidation at the boundary cancels that page and refetches the head.
      if (event.type === 'removed' || !q.isActive()) {
        clearTimeout(this.timers.get(q));
        this.timers.delete(q);
      } else if (event.type === 'updated' && event.action.type === 'success' && !q.state.fetchMeta?.fetchMore) {
        this.schedule(q);
      }
    });
  }

  get identity() {
    return JSON.stringify([this.host, this.user]);
  }
  get epoch() {
    return this.generation;
  }

  setHost(host: string) {
    if (host === this.host) return;
    this.host = host;
    this.forget();
  }

  forget() {
    this.generation++;
    this.locks.clear();
    this.drafts.clear();
    this.pending.clear();
    this.all = false;
    this.legacy = undefined;
    this.client.removeQueries(deckOnly);
  }

  private schedule(q: Query) {
    clearTimeout(this.timers.get(q));
    this.timers.delete(q);
    const delay = expiry(q);
    if (!delay || delay < 0 || delay > 2147483647) return;
    this.timers.set(
      q,
      setTimeout(() => {
        this.timers.delete(q);
        if (q.isActive()) void this.client.invalidateQueries({ queryKey: q.queryKey, exact: true });
      }, delay),
    );
  }

  // A ready replaces even an unfinished initial read (invalidate alone would join it).
  ready() {
    this.pending.clear();
    this.all = false;
    this.legacy = undefined;
    void this.client.cancelQueries(deckOnly);
    void this.client.invalidateQueries(deckOnly);
  }

  activity(id: string) {
    const project =
      this.client.getQueryData<Detail>(queryKeys.deck.issue(id))?.pages[0]?.issue.projectId ??
      this.client.getQueryData<Issue>(queryKeys.issue(id))?.projectId;
    this.refresh(project);
  }

  // Collapse a burst into one refresh per affected query. Even an uncooperative transport
  // cannot write its old response after TanStack cancels the request.
  refresh(projectId?: string) {
    if (this.all || (projectId && this.pending.has(projectId))) return;
    const enqueue = this.pending.size === 0;
    if (projectId) this.pending.add(projectId);
    else this.all = true;
    if (!enqueue) return;
    const generation = this.generation;
    queueMicrotask(() => {
      if (generation !== this.generation || (!this.all && !this.pending.size)) return;
      const projects = this.pending;
      const all = this.all;
      this.pending = new Set();
      this.all = false;
      const legacy = this.legacy;
      this.legacy = undefined;
      if (legacy) this.refreshLegacy(legacy.projects, legacy.ids);
      const filters = { ...deckOnly, predicate: (q: Query) => all || applies(q, projects) };
      if (!this.client.getQueryCache().findAll(filters).length) return;
      void this.client.cancelQueries(filters);
      void this.client.invalidateQueries(filters);
    });
  }

  // Thin acknowledgements never enter the old pages' complete, revisioned Issue caches.
  changed(projectId: string | undefined, issueIds?: string[]) {
    this.refresh(projectId);
    const legacy = (this.legacy ??= { projects: new Set<string | undefined>(), ids: new Set<string | undefined>() });
    legacy.projects.add(projectId);
    if (!issueIds) legacy.ids.add(undefined);
    else for (const id of issueIds) legacy.ids.add(id);
  }

  private refreshLegacy(projects: Set<string | undefined>, ids: Set<string | undefined>) {
    const filters = {
      predicate: (q: Query) => {
        const [kind, id] = q.queryKey;
        if (kind === 'projects' || kind === 'workbench') return true;
        if (kind === 'issues') return projects.has(undefined) || projects.has(String(id));
        return (kind === 'issue' || kind === 'activities') && (ids.has(undefined) || ids.has(String(id)));
      },
    };
    void this.client.cancelQueries(filters);
    void this.client.invalidateQueries(filters);
  }

  private async once<T>(key: string, send: () => Promise<T>, settle: (answer?: T) => void): Promise<T> {
    if (!onlineManager.isOnline()) throw new ApiError(0, 'offline', '连接不可用，未发送。');
    if (this.locks.has(key)) throw new ApiError(409, 'deck_busy', '正在提交，请稍候。');
    const generation = this.generation;
    this.locks.add(key);
    let result: T | undefined;
    try {
      result = await send();
      if (this.generation !== generation) throw new CancelledError();
      return result;
    } catch (error) {
      if (this.generation !== generation) throw new CancelledError();
      if (error instanceof ApiError && !(error instanceof UnconfirmedResponseError) && error.code !== 'network_error')
        throw error;
      throw new OutcomeUnknownError(String(error));
    } finally {
      if (this.generation === generation) {
        this.locks.delete(key);
        settle(result);
      }
    }
  }

  start(input: DeckStartInput) {
    return this.once(
      'composer:' + input.projectId,
      () => this.api.startDeck(input),
      () => {
        this.changed(input.projectId, input.issueIds);
        this.coordinators.poke();
      },
    );
  }

  create(input: DeckCreateIssueInput) {
    return this.once(
      'composer:' + input.projectId,
      () => this.api.createDeckIssue(input),
      (answer) => this.changed(input.projectId, answer && [answer.id]),
    );
  }

  private write(id: string, send: () => Promise<DeckIssueWriteResponse>) {
    return this.once('issue:' + id, send, (answer) => this.changed(answer?.projectId, [id]));
  }

  update(id: string, input: DeckUpdateIssueInput) {
    return this.write(id, () => this.api.updateDeckIssue(id, input));
  }
  planned(id: string, input: DeckPlannedInput) {
    return this.write(id, () => this.api.setDeckPlanned(id, input));
  }
  state(id: string, input: DeckStateInput) {
    return this.write(id, () => this.api.setDeckState(id, input));
  }
  comment(id: string, input: IssueCommentInput) {
    return this.once(
      'comment:' + id,
      () => this.api.addIssueComment(id, input),
      (answer) => {
        if (answer) this.storeComment(answer);
        else this.changed(undefined, [id]);
      },
    );
  }
  reopen(id: string, projectId: string) {
    return this.once(
      'reopen:' + id,
      () => this.coordinators.reopen(id),
      () => this.refresh(projectId),
    );
  }
}
