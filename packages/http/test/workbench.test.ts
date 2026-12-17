import { describe, expectTypeOf, it } from '@vibench/test-kit';
import type {
  AttentionReason,
  EndIssueInput,
  Issue,
  IssueActivity,
  IssueGlance,
  KnownIssueActivity,
  Open,
  Project,
  PushEvent,
  WorkbenchCard,
  WorkbenchList,
} from '../src/index.ts';

describe('Workbench HTTP contract', () => {
  it('separates issue, run and placement fields and accepts future attention reasons', () => {
    expectTypeOf<Extract<keyof Issue, keyof Issue['run'] | 'categoryId'>>().toEqualTypeOf<'endedAt'>();
    expectTypeOf<Issue['board']>().toEqualTypeOf<{ categoryId: string }>();
    expectTypeOf<Issue['run']['endedAt']>().toEqualTypeOf<string | null>();
    expectTypeOf<AttentionReason>().toEqualTypeOf<
      | 'question'
      | 'plan'
      | 'error'
      | 'usage_limit'
      | 'turn_end'
      | 'interrupted'
      | 'resume_needed'
      | 'reopened'
      | 'verification_passed'
      | 'verification_failed'
      | 'verification_needs_user'
      | 'development_done'
      | 'verification_missing'
      | 'review_missing'
      | 'merge_ready'
      | 'merge_incomplete'
      | 'merge_verification_failed'
      | 'merge_needs_user'
      | 'queue_failed'
    >();
    expectTypeOf<Issue['run']['attention']>().toEqualTypeOf<
      { reason: Open<AttentionReason>; since: string; note: string | null; reportId: string | null } | null
    >();
    expectTypeOf<Issue['run']['shelf']>().toEqualTypeOf<{ reason: Open<AttentionReason>; at: string } | null>();
    expectTypeOf<Issue['endedAt']>().toEqualTypeOf<string | null>();
  });

  it('carries activities on the global push channel and preserves kind-specific subjects', () => {
    expectTypeOf<Extract<PushEvent, { type: 'issue.activity.updated' }>>().toEqualTypeOf<{
      type: 'issue.activity.updated';
      issueId: string;
      activity: IssueActivity;
    }>();
    expectTypeOf<Extract<KnownIssueActivity, { kind: 'question' }>['data']>().toEqualTypeOf<{
      requestId: string;
      count: number;
    }>();
    expectTypeOf<
      Extract<KnownIssueActivity, { kind: 'plan_version' }>['subject']['annotationCount']
    >().toEqualTypeOf<number>();
    expectTypeOf<Extract<KnownIssueActivity, { kind: 'user_message' }>['subject']['delivery']>().toExtend<string>();
    expectTypeOf<
      { kind: 'future_kind'; data: { future: true }; subject: { future: true } } & Omit<
        Extract<KnownIssueActivity, { kind: 'accepted' }>,
        'kind' | 'data' | 'subject'
      >
    >().toExtend<IssueActivity>();
  });

  it('serves all cards together with projects and optional summaries', () => {
    expectTypeOf<WorkbenchList>().toEqualTypeOf<{ projects: Project[]; cards: WorkbenchCard[] }>();
    expectTypeOf<WorkbenchCard>().toEqualTypeOf<{ issue: Issue; glance: IssueGlance }>();
    expectTypeOf<IssueGlance['question']>().toEqualTypeOf<{ first: string; count: number } | undefined>();
    expectTypeOf<IssueGlance['plan']>().toEqualTypeOf<
      { itemId: string; version: number; title: string | null } | undefined
    >();
  });

  it('lets an idle issue end without an interrupt flag', () => {
    expectTypeOf<{}>().toExtend<EndIssueInput>();
    expectTypeOf<EndIssueInput['interrupt']>().toEqualTypeOf<boolean | undefined>();
  });
});
