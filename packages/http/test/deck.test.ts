import { expect, expectTypeOf, it } from '@vibench/test-kit';
import type {
  ActivityDataByKind,
  CoordinatorEntry,
  CoordinatorEntryResponse,
  CoordinatorModelChoice,
  CoordinatorThreadPageVNext,
  DeckActivityWatermark,
  DeckChangedEvent,
  DeckIssueRow,
  DeckStartInput,
  DeckStartMetadata,
  DeckUpdateIssueInput,
  IssueInput,
  IssueStateActor,
  MoveIssueInput,
  PushEvent,
  StartIssueInput,
  UpdateIssueInput,
} from '../src/index.ts';
import { deckExample, workerMessageExample } from './fixtures/deck.ts';

it('guards a form save and its subsequent start without changing moves, creates or independent starts', () => {
  expectTypeOf<UpdateIssueInput>().toEqualTypeOf<Partial<IssueInput> & { expectedRevision: string }>();
  expectTypeOf<StartIssueInput>().toEqualTypeOf<{ expectedRevision?: string }>();
  expectTypeOf<MoveIssueInput>().toEqualTypeOf<{ categoryId: string }>();
  expectTypeOf<'expectedRevision'>().not.toExtend<keyof IssueInput>();
  expectTypeOf<{ expectedUpdatedAt: string }>().not.toExtend<DeckUpdateIssueInput>();
  expectTypeOf<{ title: string }>().not.toExtend<DeckUpdateIssueInput>();
  expectTypeOf<Extract<'run' | 'board' | 'revision', keyof DeckIssueRow>>().toBeNever();
});

it('accepts only Router overrides at start', () => {
  expectTypeOf<DeckStartInput['routerModel']>().toEqualTypeOf<CoordinatorModelChoice | undefined>();
  expectTypeOf<DeckStartInput['features']>().toEqualTypeOf<
    { notify_router?: boolean; worker_messages?: boolean } | undefined
  >();
  expectTypeOf<'models'>().not.toExtend<keyof DeckStartInput>();
  const { start } = deckExample();
  expect(start.routerModel).toBeDefined();
  expect(start.features.notify_router).toBe(false);
});

it('uses identical first-message offsets on the Thread preview and full entry, independent of truncation', () => {
  type Preview = CoordinatorThreadPageVNext['entries'][number];
  expectTypeOf<Preview['deckStart']>().toEqualTypeOf<DeckStartMetadata | undefined>();
  expectTypeOf<CoordinatorEntryResponse['entry']['deckStart']>().toEqualTypeOf<Preview['deckStart']>();
  const { page, full, start, started } = deckExample();
  const { deckStart, content } = full.entry;
  expect(page.entries[0]?.deckStart).toEqual(deckStart);
  expect(page.entries[0]?.truncated).toBe(true);
  expect(deckStart.firstSeq).toBe(started.firstSeq);
  expect(deckStart.issues.map(({ id }) => id)).toEqual(start.issueIds);
  expect(content.text.slice(0, deckStart.prefixEnd)).toBe('Work on #12.');
  expect(content.text.slice(deckStart.userTextStart)).toBe(start.text);
});

it('keeps a mid-turn Worker notification on the Thread when the next batch takes it as input', () => {
  type Notification<T> = Extract<T, { kind: 'worker.message' }>;
  type Preview = Notification<CoordinatorThreadPageVNext['entries'][number]>;
  type Full = Notification<CoordinatorEntryResponse['entry']>;
  expectTypeOf<Notification<CoordinatorEntry>['content']>().toEqualTypeOf<{ text: string }>();
  expectTypeOf<Preview['content']>().toEqualTypeOf<{ text: string }>();
  expectTypeOf<Full['content']>().toEqualTypeOf<Preview['content']>();

  const pending: Preview = workerMessageExample();
  const delivered: Full = workerMessageExample(2);
  expect(pending).toMatchObject({
    kind: 'worker.message',
    from: 'builder',
    to: 'router',
    expects: 'act',
    links: ['builder'],
    session: { who: 'builder', n: 1, id: 'as_builder' },
    turn: 1,
    inputSession: null,
    placement: { inBatch: null, byBatch: null, byAttempt: null, held: null, heldDetail: null },
  });
  expect(pending.content).toEqual({ text: '  finding {{x}}\n$&  ' });
  expect(delivered).toEqual({ ...pending, placement: { ...pending.placement, inBatch: 2 } });
});

it('carries the exact project activity total as a required decimal string alongside real timestamps', () => {
  expectTypeOf<Pick<DeckActivityWatermark, 'activityTotal'>>().toEqualTypeOf<{ activityTotal: string }>();
  const { projects, issues } = deckExample();
  const { watermark, lastActivityAt } = projects.rows[0]!;
  const issue = issues.rows[0]!;
  // One Issue, one Coordinator, two Thread entries and the highest comment position.
  const total = BigInt(Date.parse(issue.updatedAt)) + 1n + 1n + 2n + BigInt(watermark.commentPosition);
  expect(watermark.activityTotal).toBe(total.toString());
  expect(lastActivityAt).toBe(issue.updatedAt);
});

it('agrees across the project grid, both waiting lists, statistics, linked rows and activity history', () => {
  const { projects, issues, coordinators, stats, detail, attention, events } = deckExample();
  expect(projects.totals.waitingCount).toBe(attention.rows.length);
  expect(projects.totals.issueWaitingCount).toBe(events.rows.length);
  expect(projects.totals.openIssueCount).toBe(issues.counts.open);
  expect(stats.totals.plannedCount).toBe(issues.rows.filter((row) => row.planned).length);
  expect(stats.rows[0]).toMatchObject(projects.totals);
  expect(issues.rows[0]?.openCoordinators[0]?.id).toBe(coordinators.rows[0]!.id);
  expect(coordinators.rows[0]?.issues[0]?.id).toBe(detail.issue.id);
  expect(detail.activities.map((a) => a.position)).toEqual([1, 2, 3]);
  expect(attention.rows[0]).toMatchObject({ kind: 'question', firstN: 2, lastN: 3, n: 2 });
});

it('records only the external actor and broadcasts invalidation without personal read progress', () => {
  expectTypeOf<ActivityDataByKind['state_changed']['by']>().toEqualTypeOf<IssueStateActor>();
  expectTypeOf<IssueStateActor['type']>().toEqualTypeOf<'user' | 'coordinator'>();
  expectTypeOf<Extract<PushEvent, { type: 'deck.changed' }>>().toEqualTypeOf<DeckChangedEvent>();
  expectTypeOf<DeckChangedEvent>().toEqualTypeOf<{
    type: 'deck.changed';
    projectId: string;
    issueIds?: string[];
    coordinatorId?: string;
  }>();
});
