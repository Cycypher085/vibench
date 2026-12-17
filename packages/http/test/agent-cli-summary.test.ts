import { describe, expectTypeOf, it } from '@vibench/test-kit';
import type {
  VerificationVerdict,
  ReportOutcome,
  AgentAttachment,
  AgentIssue,
  AgentMessage,
  AgentPlan,
  AgentPlanVersion,
  AgentSessionDetail,
  AgentSessionSummary,
  AgentWorktree,
  ClaudeProvider,
  IssueStatus,
  MessageOrigin,
  Open,
  PlanDecision,
  PromptKey,
  SaveSideAgentSettingsInput,
  Session,
  SessionSource,
  SubmissionKind,
  SessionStatus,
  SessionSummary,
  SideAgentSettings,
  SummaryStatus,
  VersionState,
  Workspace,
} from '../src/index.ts';

// The contract of the agent's command line and of session summaries
// (kb/plans/2026-10-23-session-naming-and-acceptance/agent-cli-and-summary.md). The command line and the web build against it
// while the server implements it, so its shapes are pinned here.

describe('session summary HTTP contract', () => {
  it('gives every session its summary, null for one nobody looked for yet', () => {
    expectTypeOf<Session['summary']>().toEqualTypeOf<SessionSummary | null>();
    expectTypeOf<SessionSummary>().toEqualTypeOf<{
      status: Open<SummaryStatus>;
      path: string | null;
      text: string | null;
      firstSentence: string | null;
      truncated: boolean;
      readAt: string | null;
      error: string | null;
    }>();
    expectTypeOf<SummaryStatus>().toEqualTypeOf<'locating' | 'found' | 'not_found' | 'failed'>();
  });

  it('reports the latest turn independently of the summary file', () => {
    expectTypeOf<Session['report']>().toEqualTypeOf<{ status: 'reporting' | 'reported' | 'failed'; turnItemId: number | null; error: string | null; conclusion: string | null; at: string; id: string | null; development: Open<'done' | 'unfinished' | 'none'> | null; verification: Open<'done' | 'none'> | null; verdict: VerificationVerdict | null; confirmItems: string[]; outcome: ReportOutcome | null; followUpAt: string | null; submissions: { id: string; kind: SubmissionKind; number: number }[] } | null>();
  });

  it('names the side agent that looks for the summary file as a source, and its prompt', () => {
    expectTypeOf<'summary'>().toExtend<SessionSource>();
    expectTypeOf<'reporter'>().toExtend<PromptKey>();
  });

  it('lets the side agent run on a Claude model of the user', () => {
    expectTypeOf<SideAgentSettings>().toEqualTypeOf<{
      agent: 'claude';
      provider?: Open<ClaudeProvider> | null;
      model: string;
      effort: string | null;
    }>();
    expectTypeOf<SaveSideAgentSettingsInput>().toEqualTypeOf<{
      agent: 'claude';
      provider?: ClaudeProvider | null;
      model: string;
      effort?: string | null;
    }>();
  });
});

describe('agent command line contract (/agent/v1)', () => {
  it('vibench issue: the title, description, acceptance criteria and status; a worktree issue its branches and directory', () => {
    expectTypeOf<AgentIssue>().toEqualTypeOf<{
      number: number;
      dependsOn: { number: number; title: string; status: Open<IssueStatus> }[];
      id: string;
      title: string;
      description: string;
      extraRequirements: string | null;
      status: Open<IssueStatus>;
      workspace: Open<Workspace>;
      worktree: AgentWorktree | null;
      attachments?: AgentAttachment[];
      comments?: number;
    }>();
    expectTypeOf<AgentWorktree>().toEqualTypeOf<{ branch: string; target: string; path: string }>();
    expectTypeOf<AgentAttachment>().toEqualTypeOf<{
      name: string;
      mime: string;
      size: number;
      path: string | null;
      error: string | null;
    }>();
  });

  it('vibench sessions: index, name, title, status, the first sentence of the summary, transcript; which is main and which is this one', () => {
    expectTypeOf<AgentSessionSummary>().toEqualTypeOf<{
      index: number;
      id: string;
      name: string;
      title: string;
      status: Open<SessionStatus>;
      summaryFirstSentence: string | null;
      transcriptPath: string | null;
      main: boolean;
      current: boolean;
    }>();
  });

  it('vibench session <n>: also the first message, the whole summary, where it runs and when', () => {
    expectTypeOf<AgentSessionDetail>().toExtend<AgentSessionSummary>();
    expectTypeOf<Omit<AgentSessionDetail, keyof AgentSessionSummary>>().toEqualTypeOf<{
      report?: { conclusion: string; at: string; development?: 'done' | 'unfinished' | 'none' | null; verification?: 'done' | 'none'; verdict?: 'pass' | 'fail' | 'needs_user' | null } | null;
      prompt: string;
      turns?: number;
      lastTurn?: { index: number; message: Extract<AgentMessage, { kind: 'user_message' }>; reply: { text: string; at: string } | null } | null;
      summary: SessionSummary | null;
      cwd: string;
      createdAt: string;
      startedAt: string | null;
      endedAt: string | null;
    }>();
  });

  it('vibench session <n> --messages N: the user messages, the agent text and a line for each tool call', () => {
    expectTypeOf<AgentMessage>().toEqualTypeOf<
      | { kind: 'user_message'; text: string; origin?: Open<MessageOrigin>; at: string }
      | { kind: 'assistant_text'; text: string; at: string }
      | { kind: 'tool_call'; name: string; summary: string; at: string }
    >();
  });

  it('vibench plan [--version N]: the text of one version, and every version with its annotations, comment and decision', () => {
    expectTypeOf<AgentPlan>().toEqualTypeOf<{
      version: number;
      content: string;
      downloadPath: string | null;
      versions: AgentPlanVersion[];
    }>();
    expectTypeOf<AgentPlanVersion>().toEqualTypeOf<{
      version: number;
      sha256: string;
      state: Open<VersionState>;
      sessionIndex: number | null;
      annotations: Array<{ quote: string; comment: string }>;
      comment: string | null;
      decision: Open<PlanDecision> | null;
      decidedAt: string | null;
      createdAt: string;
    }>();
  });
});
