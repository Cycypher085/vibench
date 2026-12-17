import { describe, expectTypeOf, it } from '@vibench/test-kit';
import type {
  AgentId,
  AgentSelection,
  ClaudeProvider,
  EndIssueInput,
  Issue,
  IssueWorktree,
  MergeIssueInput,
  MergePreview,
  MessageOrigin,
  Open,
  PromptKey,
  PromptList,
  PromptPreview,
  PromptPreviewInput,
  PromptSegment,
  PromptVariable,
  PromptView,
  RecycleWorktreeInput,
  SavePromptInput,
  Session,
  UserMessageItem,
  WorktreeObservation,
  WorktreeProblem,
  WorktreeProblemAction,
  WorktreeState,
} from '../src/index.ts';

// The contract of worktree issues, merging and prompts (kb/plans/2026-10-22-worktree-issues.md).
// The web builds against it while the server implements it, so its shapes are pinned here.

describe('worktree HTTP contract', () => {
  it('adds the worktree to an issue, null until it is made', () => {
    expectTypeOf<Issue['run']['worktree']>().toEqualTypeOf<IssueWorktree | null>();
  });

  it('keeps what vibench decided next to what git was last seen to say, and a state the server works out', () => {
    expectTypeOf<IssueWorktree>().toEqualTypeOf<{
      path: string;
      branch: string;
      target: string;
      baseCommit: string;
      deviceId: string;
      createdAt: string;
      recycledAt: string | null;
      branchDeleted: boolean | null;
      preservedPath: string | null;
      observation: WorktreeObservation | null;
      problem: WorktreeProblem | null;
      state: Open<WorktreeState>;
    }>();
    expectTypeOf<WorktreeState>().toEqualTypeOf<'active' | 'missing' | 'recycling' | 'recycled' | 'recycle_failed'>();
    expectTypeOf<'some_later_state'>().toExtend<IssueWorktree['state']>();
  });

  it('carries the observation as the dispatcher reports it, with the time the server looked', () => {
    expectTypeOf<WorktreeObservation>().toEqualTypeOf<{
      checkedAt: string;
      exists: boolean;
      branchExists: boolean;
      head: { commit: string; subject: string; committedAt: string } | null;
      mergeBase: string | null;
      ahead: number | null;
      behind: number | null;
      dirty: number | null;
      wouldConflict: boolean | null;
      integrated: boolean | null;
    }>();
  });

  it('names the step that failed last, with the raw error', () => {
    expectTypeOf<WorktreeProblemAction>().toEqualTypeOf<'observe' | 'recycle' | 'rebuild'>();
    expectTypeOf<WorktreeProblem>().toEqualTypeOf<{
      action: Open<WorktreeProblemAction>;
      code: string;
      message: string;
      detail?: string;
      at: string;
    }>();
  });

  it('tells a merge session by its source, and its first message by its origin', () => {
    expectTypeOf<'merge'>().toExtend<Session['source']>();
    expectTypeOf<'merge'>().toExtend<MessageOrigin>();
    // A merge or rebase prompt the user changed for that one time (Issue #100): 你改过.
    expectTypeOf<UserMessageItem['edited']>().toEqualTypeOf<boolean | undefined>();
  });

  it('merges with an agent selection like executing a plan, after previewing the exact text', () => {
    // The prompt in pieces with its variables, and changed for this merge only (Issue #100).
    expectTypeOf<MergePreview>().toEqualTypeOf<{
      text: string;
      segments: PromptSegment[];
      variables: PromptVariable[];
      target: string;
      selection: AgentSelection;
    }>();
    expectTypeOf<MergeIssueInput>().toEqualTypeOf<{
      agent: AgentId;
      provider?: ClaudeProvider | null;
      model: string;
      effort?: string | null;
      interrupt?: boolean;
      queue?: boolean;
      acknowledgeMainBusy?: boolean;
      prompt?: string;
    }>();
    expectTypeOf<RecycleWorktreeInput>().toEqualTypeOf<{ force?: boolean }>();
  });

  it('lets an issue with unmerged work end once the user acknowledged it', () => {
    expectTypeOf<EndIssueInput>().toEqualTypeOf<{ interrupt?: boolean; acknowledgeUnmerged?: boolean }>();
  });

  it('lists prompts with their defaults and variables, saves, previews', () => {
    expectTypeOf<PromptView>().toEqualTypeOf<{
      key: Open<PromptKey>;
      title: string;
      purpose: string;
      content: string;
      defaultContent: string;
      customized: boolean;
      updatedAt: string | null;
      variables: { name: string; description: string }[];
    }>();
    expectTypeOf<PromptList>().toEqualTypeOf<{ prompts: PromptView[] }>();
    expectTypeOf<SavePromptInput>().toEqualTypeOf<{ content: string }>();
    expectTypeOf<PromptPreviewInput>().toEqualTypeOf<{ content: string; issueId?: string }>();
    expectTypeOf<PromptPreview>().toEqualTypeOf<{ text: string }>();
  });
});
