import { describe, expectTypeOf, it } from '@vibench/test-kit';
import type {
  VerificationVerdict,
  ActivityDataByKind,
  ActivityKind,
  AgentId,
  AttentionReason,
  Issue,
  IssueInput,
  IssueItem,
  IssueItemFile,
  IssueItemType,
  IssueItemVersion,
  KnownIssueActivity,
  MessageOrigin,
  Open,
  PromptKey,
  Session,
  SessionVerification,
  SessionSource,
} from '../src/index.ts';
import type * as Items from '../src/items.ts';
import type * as Plans from '../src/plans.ts';

// The contract of agent verification and its artifacts (kb/plans/2026-10-23-session-naming-and-acceptance/agent-acceptance.md).
// The server, the command line and the web build against it in parallel, so its shapes are pinned here.

describe('verification on the issue', () => {
  it('has the auto verification switch, the verification agent and the one pending request', () => {
    expectTypeOf<Issue['run']['verificationMode']>().toEqualTypeOf<'auto' | 'off'>();
    expectTypeOf<Issue['run']['verificationAgent']>().toEqualTypeOf<AgentId | null>();
    expectTypeOf<Issue['run']['verificationModel']>().toEqualTypeOf<string | null>();
    expectTypeOf<Issue['run']['verificationEffort']>().toEqualTypeOf<string | null>();
    // Follow-up sessions renamed verificationRequest to followUpRequest (follow-ups.test.ts).
    expectTypeOf<Issue>().not.toHaveProperty('followUpRequest');
  });

  it('takes the verification settings when an issue is created or changed, all of them optional', () => {
    expectTypeOf<IssueInput['verificationMode']>().toEqualTypeOf<'auto' | 'off' | undefined>();
    expectTypeOf<IssueInput['verificationAgent']>().toEqualTypeOf<AgentId | null | undefined>();
    expectTypeOf<IssueInput['verificationModel']>().toEqualTypeOf<string | null | undefined>();
    expectTypeOf<IssueInput['verificationEffort']>().toEqualTypeOf<string | null | undefined>();
    expectTypeOf<{
      title: string;
      description: string;
      workspace: 'main';
      planMode: false;
      extraRequirements: null;
      dependsOn: [];
    }>().toExtend<IssueInput>();
  });

  it('names the three attention reasons verification raises', () => {
    expectTypeOf<'verification_passed' | 'verification_failed' | 'verification_missing'>().toExtend<AttentionReason>();
  });
});

describe('verification sessions', () => {
  it('is a source of its own, and its first message an origin of its own', () => {
    expectTypeOf<'verification'>().toExtend<SessionSource>();
    expectTypeOf<'verification'>().toExtend<MessageOrigin>();
    // Follow-up sessions add review (follow-ups.test.ts), Issue #77 rebase (rebase.test.ts).
    expectTypeOf<PromptKey>().toEqualTypeOf<
      | 'merge'
      | 'rebase'
      | 'session_note'
      | 'rework'
      | 'reporter'
      | 'review'
      | 'verification'
      | 'planning'
      | 'design'
      | 'execute'
    >();
  });

  it('gives the verdict a verification session submitted, null for every other session', () => {
    expectTypeOf<Session['verification']>().toEqualTypeOf<SessionVerification | null>();
    expectTypeOf<SessionVerification>().toEqualTypeOf<{
      number: number;
      verdict: Open<VerificationVerdict>;
      submittedAt: string;
    }>();
    expectTypeOf<VerificationVerdict>().toEqualTypeOf<'pass' | 'fail' | 'needs_user'>();
  });
});

describe('artifacts as issue items', () => {
  it('moves the items to items.ts and keeps plans.ts as the same types', () => {
    expectTypeOf<Plans.IssueItem>().toEqualTypeOf<Items.IssueItem>();
    expectTypeOf<Plans.IssueItemVersion>().toEqualTypeOf<Items.IssueItemVersion>();
    expectTypeOf<Plans.PlanReview>().toEqualTypeOf<Items.PlanReview>();
  });

  it('gives an item a name, null for the plan, and a version its file, null for a plan', () => {
    // Evidence is no longer an item (submissions.test.ts).
    expectTypeOf<IssueItemType>().toEqualTypeOf<'plan' | 'artifact'>();
    expectTypeOf<IssueItem['type']>().toEqualTypeOf<Open<IssueItemType>>();
    expectTypeOf<IssueItem['name']>().toEqualTypeOf<string | null>();
    expectTypeOf<IssueItemVersion['file']>().toEqualTypeOf<IssueItemFile | null>();
    expectTypeOf<IssueItemFile>().toEqualTypeOf<{
      id: string;
      path: string | null;
      mime: string;
      size: number;
      sha256: string;
      stored: boolean;
      deviceId: string | null;
      modifiedAt: string | null;
      width: number | null;
      height: number | null;
    }>();
  });
});

describe('verification activities', () => {
  it('records requests, cancelled ones marked, and submitted verdicts', () => {
    expectTypeOf<'verification_requested' | 'verification_submitted'>().toExtend<ActivityKind>();
    expectTypeOf<ActivityDataByKind['verification_requested']>().toEqualTypeOf<{
      cancelled?: 'user' | 'turn_failed' | 'settings_changed';
    }>();
    expectTypeOf<ActivityDataByKind['verification_submitted']>().toEqualTypeOf<{
      number: number;
      verdict: Open<VerificationVerdict>;
    }>();
    expectTypeOf<Extract<KnownIssueActivity, { kind: 'verification_submitted' }>['subject']>().toEqualTypeOf<undefined>();
  });
});
