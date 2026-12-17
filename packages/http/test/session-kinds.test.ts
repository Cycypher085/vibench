import { expectTypeOf, it } from '@vibench/test-kit';
import type { AgentDefaultKind, AgentId, IssueEditChange, CreateSessionInput, InitialKind, Issue, IssueInput, IssuePreviewInput, IssuePreview, MessageOrigin, PromptKey, RenderedTemplate, Session, SessionPurpose } from '../src/index.ts';

it('separates initial configuration from nullable execution defaults', () => {
  expectTypeOf<InitialKind>().toEqualTypeOf<'planning' | 'design' | 'default'>();
  expectTypeOf<Issue['run']['initialKind']>().toEqualTypeOf<InitialKind>();
  expectTypeOf<Issue['run']['designSkills']>().toEqualTypeOf<boolean>();
  expectTypeOf<Issue['run']['executeAgent']>().toEqualTypeOf<AgentId | null>();
  expectTypeOf<Issue['run']['executeModel']>().toEqualTypeOf<string | null>();
  expectTypeOf<Issue['run']['executeEffort']>().toEqualTypeOf<string | null>();
  expectTypeOf<IssueInput['initialKind']>().toEqualTypeOf<InitialKind | undefined>();
  expectTypeOf<IssueInput['designSkills']>().toEqualTypeOf<boolean | undefined>();
  expectTypeOf<IssueInput['executeAgent']>().toEqualTypeOf<AgentId | null | undefined>();
  expectTypeOf<IssueInput['executeModel']>().toEqualTypeOf<string | null | undefined>();
  expectTypeOf<IssueInput['executeEffort']>().toEqualTypeOf<string | null | undefined>();
  expectTypeOf<'execute'>().toExtend<AgentDefaultKind>();
});
it('keeps historical purposes unknown and distinguishes planning templates from checking kinds', () => {
  expectTypeOf<SessionPurpose>().toEqualTypeOf<'planning' | 'design' | 'default'>();
  expectTypeOf<Session['purpose']>().toEqualTypeOf<SessionPurpose | null>();
  expectTypeOf<CreateSessionInput['purpose']>().toEqualTypeOf<'planning' | 'design' | undefined>();
  expectTypeOf<CreateSessionInput['designSkills']>().toEqualTypeOf<boolean | undefined>();
  expectTypeOf<RenderedTemplate['purpose']>().toEqualTypeOf<'planning' | 'design' | undefined>();
  expectTypeOf<RenderedTemplate['designTexts']>().toEqualTypeOf<{ skills: string; plain: string } | undefined>();
  expectTypeOf<RenderedTemplate['planMode']>().toEqualTypeOf<boolean | undefined>();
  expectTypeOf<'planning' | 'design' | 'execute'>().toExtend<MessageOrigin>();
  expectTypeOf<'planning' | 'design' | 'execute'>().toExtend<PromptKey>();
});
it('previews the initial message with optional issue context and its generated origin', () => {
  expectTypeOf<IssuePreviewInput>().toEqualTypeOf<{ description: string; initialKind?: InitialKind; planMode?: boolean; designSkills?: boolean; agent?: AgentId; title?: string; extraRequirements?: string | null; issueId?: string }>();
  expectTypeOf<IssuePreview>().toEqualTypeOf<{ text: string; origin?: 'design' | 'planning' }>();
});


it('records edits to the initial kind and design skills in the shared activity contract', () => {
  expectTypeOf<Extract<IssueEditChange, { field: 'initialKind' }>['after']>().toExtend<string>();
  expectTypeOf<Extract<IssueEditChange, { field: 'designSkills' }>['after']>().toEqualTypeOf<boolean>();
});
