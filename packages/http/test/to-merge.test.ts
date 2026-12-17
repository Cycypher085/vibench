import { expectTypeOf, it } from '@vibench/test-kit';
import type {
  ActivityDataByKind, AgentSubmission, AgentActivity, AgentArtifact, AgentDefaultKind,
  AgentFile, AgentId, AgentSessionDetail, FollowUpKind, Issue, IssueInput, IssueStatus,
} from '../src/index.ts';

it('separates merge defaults from automatic follow-ups and retains the To Merge marker during work', () => {
  expectTypeOf<AgentDefaultKind>().toEqualTypeOf<FollowUpKind | 'merge' | 'execute'>();
  expectTypeOf<'pending_merge'>().toExtend<IssueStatus>();
  expectTypeOf<Issue['run']['toMergeAt']>().toEqualTypeOf<string | null>();
  expectTypeOf<Issue['run']['mergeAgent']>().toEqualTypeOf<AgentId | null>();
  expectTypeOf<Issue['run']['mergeModel']>().toEqualTypeOf<string | null>();
  expectTypeOf<Issue['run']['mergeEffort']>().toEqualTypeOf<string | null>();
  expectTypeOf<IssueInput['mergeAgent']>().toEqualTypeOf<AgentId | null | undefined>();
  expectTypeOf<IssueInput['mergeModel']>().toEqualTypeOf<string | null | undefined>();
  expectTypeOf<IssueInput['mergeEffort']>().toEqualTypeOf<string | null | undefined>();
  expectTypeOf<ActivityDataByKind['accepted']>().toEqualTypeOf<{ stage?: 'to_merge' | 'merged'; direct?: true }>();
});

it('gives read commands delivered files, nullable review verdicts and historical versions', () => {
  expectTypeOf<AgentFile>().toEqualTypeOf<{
    name: string; mime: string; size: number; path: string | null; unavailable: string | null;
  }>();
  expectTypeOf<AgentSubmission['kind']>().toEqualTypeOf<'verification' | 'review'>();
  expectTypeOf<AgentSubmission['number']>().toEqualTypeOf<number>();
  expectTypeOf<AgentSubmission['latest']>().toEqualTypeOf<boolean>();
  expectTypeOf<AgentSubmission['report']>().toEqualTypeOf<(AgentFile & { content: string | null }) | null>();
  expectTypeOf<AgentSubmission['files']>().toEqualTypeOf<AgentFile[]>();
  expectTypeOf<AgentSubmission['submissions'][number]>().toEqualTypeOf<Pick<AgentSubmission,
    'number' | 'verdict' | 'sessionIndex' | 'submittedAt' | 'invalidatedAt' | 'conclusion'>>();
  expectTypeOf<AgentArtifact['file']>().toEqualTypeOf<AgentFile>();
  expectTypeOf<AgentArtifact['versions'][number]>().toEqualTypeOf<{
    version: number; submissionTitle: string | null; sessionIndex: number | null; createdAt: string;
  }>();
  expectTypeOf<AgentActivity['data']>().toEqualTypeOf<Record<string, unknown>>();
});

it('lets a new CLI read reports from an older Server without the new facts', () => {
  type Report = NonNullable<AgentSessionDetail['report']>;
  expectTypeOf<{ conclusion: string; at: string }>().toExtend<Report>();
  expectTypeOf<Report['development']>().toEqualTypeOf<'done' | 'unfinished' | 'none' | null | undefined>();
  expectTypeOf<Report['verification']>().toEqualTypeOf<'done' | 'none' | undefined>();
  expectTypeOf<Report['verdict']>().toEqualTypeOf<'pass' | 'fail' | 'needs_user' | null | undefined>();
});
