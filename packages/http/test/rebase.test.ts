import { expectTypeOf, it } from '@vibench/test-kit';
import type {
  ActivityDataByKind,
  ActivityKind,
  AgentSelection,
  AgentId,
  ClaudeProvider,
  MessageOrigin,
  PromptKey,
  PromptSegment,
  PromptVariable,
  RebaseIssueInput,
  RebasePreview,
  SessionSource,
} from '../src/index.ts';

// worktree 的 Rebase 与快进（Issue #77, kb/plans/2026-11-14-worktree-rebase.md）: a rebase session of
// its own source, origin and prompt; its preview and start; the fast-forward's activity.

it('makes the rebase session a source of its own, its first message an origin and its prompt a key', () => {
  expectTypeOf<'rebase'>().toExtend<SessionSource>();
  expectTypeOf<'rebase'>().toExtend<MessageOrigin>();
  expectTypeOf<'rebase'>().toExtend<PromptKey>();
});

it('previews the rebase prompt with the Agent it suggests, and starts it with the one chosen', () => {
  // The prompt in pieces with its variables, and changed for this rebase only (Issue #100).
  expectTypeOf<RebasePreview>().toEqualTypeOf<{
    selection: AgentSelection;
    text: string;
    segments: PromptSegment[];
    variables: PromptVariable[];
    target: string;
  }>();
  expectTypeOf<RebaseIssueInput>().toEqualTypeOf<{
    agent: AgentId;
    provider?: ClaudeProvider | null;
    model: string;
    effort?: string | null;
    interrupt?: boolean;
    prompt?: string;
  }>();
});

it('records a fast-forward with the branch it moved to, from where to where, and how many commits', () => {
  expectTypeOf<'worktree_fast_forwarded'>().toExtend<ActivityKind>();
  expectTypeOf<ActivityDataByKind['worktree_fast_forwarded']>().toEqualTypeOf<{
    target: string;
    from: string;
    to: string;
    commits: number;
  }>();
});
