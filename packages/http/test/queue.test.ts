import { expectTypeOf, it } from '@vibench/test-kit';
import type {
  ActivityDataByKind, BranchHolder, ClientActor, CreateSessionInput, ExecutePlanInput, Issue, IssueInput, IssueQueue,
  MainBranchBusyError, MainHold, MergeIssueInput, Open, QueueKind, Session,
} from '../src/index.ts';

it('shows an issue queued for the main branch, and the place it holds', () => {
  expectTypeOf<Issue['run']['queue']>().toEqualTypeOf<IssueQueue | null>();
  expectTypeOf<Issue['run']['mainHold']>().toEqualTypeOf<MainHold | null>();
  expectTypeOf<Issue['run']['mainReleasedAt']>().toEqualTypeOf<string | null>();
  expectTypeOf<Issue['run']['autoMerge']>().toEqualTypeOf<boolean>();
  expectTypeOf<IssueInput['autoMerge']>().toEqualTypeOf<boolean | undefined>();
  expectTypeOf<QueueKind>().toEqualTypeOf<'execute' | 'start' | 'session' | 'merge'>();
  expectTypeOf<IssueQueue['position']>().toEqualTypeOf<number | null>();
  expectTypeOf<IssueQueue['blockers']>().toEqualTypeOf<BranchHolder[]>();
  expectTypeOf<IssueQueue['failure']>().toEqualTypeOf<{ code: string; message: string; detail?: string; at: string } | null>();
  expectTypeOf<IssueQueue['cwd']>().toEqualTypeOf<string>();
  expectTypeOf<MainHold>().toEqualTypeOf<{ since: string; queuedBehind: number; deviceId: string; cwd: string }>();
  expectTypeOf<MainBranchBusyError['issues']>().toEqualTypeOf<BranchHolder[]>();
  expectTypeOf<Session['writesCode']>().toEqualTypeOf<boolean>();
});

it('lets the requests that may wait for the main branch queue or go ahead', () => {
  expectTypeOf<ExecutePlanInput['queue']>().toEqualTypeOf<boolean | undefined>();
  expectTypeOf<CreateSessionInput['queue']>().toEqualTypeOf<boolean | undefined>();
  expectTypeOf<CreateSessionInput['acknowledgeMainBusy']>().toEqualTypeOf<boolean | undefined>();
  expectTypeOf<CreateSessionInput['writesCode']>().toEqualTypeOf<boolean | undefined>();
  expectTypeOf<MergeIssueInput['queue']>().toEqualTypeOf<boolean | undefined>();
  expectTypeOf<MergeIssueInput['acknowledgeMainBusy']>().toEqualTypeOf<boolean | undefined>();
});

it('records queueing, leaving the queue, releasing and taking the main branch again', () => {
  expectTypeOf<ActivityDataByKind['queued']>().toEqualTypeOf<{ kind: Open<QueueKind>; version?: number; auto?: true; by?: ClientActor }>();
  expectTypeOf<ActivityDataByKind['dequeued']['outcome']>().toEqualTypeOf<Open<'started' | 'failed' | 'cancelled' | 'dropped'>>();
  expectTypeOf<ActivityDataByKind['main_released']>().toEqualTypeOf<{ by: Open<'verification' | 'user'> }>();
  expectTypeOf<ActivityDataByKind['main_reclaimed']>().toEqualTypeOf<Record<string, never>>();
});
