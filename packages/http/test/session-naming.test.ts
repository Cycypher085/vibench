import { describe, expectTypeOf, it } from '@vibench/test-kit';
import type {
  ActivityDataByKind,
  AgentId,
  AgentSelection,
  ClaudeProvider,
  CreateSessionInput,
  Open,
  PromptKey,
  PromptSegment,
  PromptVariable,
  PromptView,
  RenderedTemplate,
  SaveSessionTemplateInput,
  Session,
  SessionSource,
  SessionTemplate,
  SessionTemplateList,
  UpdateSessionInput,
} from '../src/index.ts';
import type * as Contract from '../src/index.ts';

// The contract of session names, new sessions and session templates
// (kb/plans/2026-10-23-session-naming-and-acceptance/session-naming.md). The web builds against it while the server
// implements it, so its shapes are pinned here.

describe('session naming HTTP contract', () => {
  it('names every session, says why it was made, and counts its turns', () => {
    expectTypeOf<Session['name']>().toEqualTypeOf<string>();
    expectTypeOf<Session['title']>().toEqualTypeOf<string | null>();
    // Session Goals (kb/plans/2026-11-21-session-goals-and-issue-materials.md「存储、命名与读取」).
    expectTypeOf<Session['goal']>().toEqualTypeOf<string | null>();
    expectTypeOf<Session['source']>().toEqualTypeOf<Open<SessionSource>>();
    expectTypeOf<Session['sessionNote']>().toEqualTypeOf<string | null>();
    expectTypeOf<Session['turns']>().toEqualTypeOf<number>();
    // M2 added summary (agent-cli-summary.test.ts).
    // Follow-up sessions added review (follow-ups.test.ts), Issue #77 rebase (rebase.test.ts).
    expectTypeOf<SessionSource>().toEqualTypeOf<
      'start' | 'execute' | 'merge' | 'rebase' | 'manual' | 'summary' | 'report' | 'review' | 'verification'
    >();
    // M3 adds a source (verification) that a client built now still reads.
    expectTypeOf<'verification'>().toExtend<Session['source']>();
  });

  it('has no phase any more: the name replaces it', () => {
    expectTypeOf<Session>().not.toHaveProperty('phase');
    expectTypeOf<'SessionPhase' extends keyof typeof Contract ? true : false>().toEqualTypeOf<false>();
  });

  it('records the name of a started session; activities from before it still carry their phase', () => {
    expectTypeOf<ActivityDataByKind['session_started']['name']>().toEqualTypeOf<string | undefined>();
    expectTypeOf<ActivityDataByKind['session_started']['phase']>().toEqualTypeOf<
      Open<'planning' | 'execution' | 'merge'> | undefined
    >();
    expectTypeOf<{
      name: string;
      trigger: 'start';
      agent: AgentId;
      model: null;
      effort: null;
    }>().toExtend<ActivityDataByKind['session_started']>();
  });

  it('starts a session with its name (or none, for the server to give), its Goal, its template and the first message as written', () => {
    expectTypeOf<CreateSessionInput>().toEqualTypeOf<{
      name?: string;
      title?: string | null;
      goal: string;
      templateId: string;
      prompt: string;
      agent: AgentId;
      provider?: ClaudeProvider | null;
      model: string;
      effort?: string | null;
      planMode?: boolean;
      interrupt?: boolean;
      kind?: 'verification' | 'review';
      purpose?: 'planning' | 'design';
      designSkills?: boolean;
      writesCode?: boolean;
      queue?: boolean;
      acknowledgeMainBusy?: boolean;
    }>();
  });

  it('changes only the title of a session', () => {
    expectTypeOf<UpdateSessionInput>().toEqualTypeOf<{ title: string | null }>();
  });

  it('adds the session note and the rework template to the prompts the user can change', () => {
    expectTypeOf<'session_note' | 'rework'>().toExtend<PromptKey>();
    expectTypeOf<PromptView['key']>().toEqualTypeOf<Open<PromptKey>>();
  });

  it('lists the built-in rework template with the user own ones, and renders one for an issue', () => {
    expectTypeOf<SessionTemplate>().toEqualTypeOf<{
      id: string;
      builtin: boolean;
      title: string;
      sessionName: string;
      content: string;
      variables: PromptVariable[];
      updatedAt: string | null;
    }>();
    expectTypeOf<SessionTemplateList>().toEqualTypeOf<{ templates: SessionTemplate[] }>();
    expectTypeOf<SaveSessionTemplateInput>().toEqualTypeOf<{
      title: string;
      sessionName: string;
      content: string;
    }>();
    expectTypeOf<RenderedTemplate>().toEqualTypeOf<{
      name: string;
      text: string;
      kind?: 'verification' | 'review';
      purpose?: 'planning' | 'design';
      title?: string;
      selection?: AgentSelection;
      planMode?: boolean;
      designSkills?: boolean;
      designTexts?: { skills: string; plain: string };
      segments: PromptSegment[];
      variables: PromptVariable[];
      designSegments?: { skills: PromptSegment[]; plain: PromptSegment[] };
    }>();
  });

  it('renders a prompt in pieces too: its own text, and each value a variable filled in (Issue #100)', () => {
    expectTypeOf<PromptSegment>().toEqualTypeOf<{ text: string } | { variable: string; value: string }>();
  });
});
