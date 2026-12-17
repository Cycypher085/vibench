import { describe, expectTypeOf, it } from '@vibench/test-kit';
import type {
  ActivityDataByKind,
  ActivityKind,
  AgentId,
  AttentionReason,
  ClaudeProvider,
  FollowUpAgentSettings,
  FollowUpKind,
  AgentSelection,
  AgentDefaultKind,
  Issue,
  IssueInput,
  KnownIssueActivity,
  MessageOrigin,
  Open,
  PromptKey,
  SaveFollowUpAgentSettingsInput,
  Session,
  SessionSource,
} from '../src/index.ts';

// The contract of follow-up sessions: Code Review and verification after the work is done
// (kb/plans/2026-10-26-follow-up-sessions.md). The server, the command line and the web build
// against it in parallel, so its shapes are pinned here.

describe('follow-ups on the issue', () => {
  it('has one pending handoff, whose next step comes from the current settings', () => {
    expectTypeOf<FollowUpKind>().toEqualTypeOf<'review' | 'verification'>();
    expectTypeOf<Issue>().not.toHaveProperty('followUpRequest');
    expectTypeOf<Issue>().not.toHaveProperty('verificationRequest');
  });

  it('has the auto review switch and the review agent beside the verification ones', () => {
    expectTypeOf<Issue['run']['autoReview']>().toEqualTypeOf<boolean>();
    expectTypeOf<Issue['run']['reviewAgent']>().toEqualTypeOf<AgentId | null>();
    expectTypeOf<Issue['run']['reviewModel']>().toEqualTypeOf<string | null>();
    expectTypeOf<Issue['run']['reviewEffort']>().toEqualTypeOf<string | null>();
  });

  it('takes the review settings when an issue is created or changed, all of them optional', () => {
    expectTypeOf<IssueInput['autoReview']>().toEqualTypeOf<boolean | undefined>();
    expectTypeOf<IssueInput['reviewAgent']>().toEqualTypeOf<AgentId | null | undefined>();
    expectTypeOf<IssueInput['reviewModel']>().toEqualTypeOf<string | null | undefined>();
    expectTypeOf<IssueInput['reviewEffort']>().toEqualTypeOf<string | null | undefined>();
  });

  it('raises review_missing when a Code Review session ends its turn without a report', () => {
    expectTypeOf<'review_missing'>().toExtend<AttentionReason>();
  });
});

describe('follow-up agent defaults (prompts page)', () => {
  it('keeps one selection per kind, null for the same as the execution', () => {
    expectTypeOf<FollowUpAgentSettings>().toEqualTypeOf<{
      execute: AgentSelection | null;
      review: AgentSelection | null;
      verification: AgentSelection | null;
      merge: AgentSelection | null;
    }>();
    expectTypeOf<AgentSelection>().toEqualTypeOf<{
      agent: AgentId;
      provider?: Open<ClaudeProvider> | null;
      model: string;
      effort?: string | null;
    }>();
    expectTypeOf<SaveFollowUpAgentSettingsInput>().toEqualTypeOf<{
      kind: AgentDefaultKind;
      selection: (Omit<AgentSelection, 'provider'> & { provider?: ClaudeProvider | null }) | null;
    }>();
  });
});

describe('Code Review sessions', () => {
  it('is a source of its own, its first message an origin of its own, from a prompt of its own', () => {
    expectTypeOf<'review'>().toExtend<SessionSource>();
    expectTypeOf<'review'>().toExtend<MessageOrigin>();
    expectTypeOf<'review'>().toExtend<PromptKey>();
  });

  it('gives the report a Code Review session submitted, null for every other session', () => {
    // A Code Review is a submission of kind review (submissions.test.ts).
    expectTypeOf<Session['review']>().toEqualTypeOf<{ number: number; submittedAt: string } | null>();
  });
});

describe('follow-up activities', () => {
  it('records review requests, cancelled ones marked, and submitted reports', () => {
    expectTypeOf<'review_requested' | 'review_submitted'>().toExtend<ActivityKind>();
    expectTypeOf<ActivityDataByKind['review_requested']>().toEqualTypeOf<{
      cancelled?: 'user' | 'turn_failed' | 'settings_changed';
    }>();
    expectTypeOf<ActivityDataByKind['verification_requested']>().toEqualTypeOf<
      ActivityDataByKind['review_requested']
    >();
    expectTypeOf<ActivityDataByKind['review_submitted']>().toEqualTypeOf<{ number: number }>();
    expectTypeOf<Extract<KnownIssueActivity, { kind: 'review_submitted' }>['subject']>().toEqualTypeOf<undefined>();
  });
});
