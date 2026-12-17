import { cn } from 'cn';
import { lazy, Suspense } from 'react';
import { boundDraft } from '@/lib/prompt-draft.ts';
import type { SessionPromptEditorProps } from './SessionPromptEditor.tsx';
import type { TemplateTextEditorProps } from './TemplateTextEditor.tsx';

// The prompt editors (Issue #100) load with CodeMirror on their own, the first time a dialog or the
// prompts page shows one. Until then the same frame shows the text, read only, so nothing jumps.

const SessionEditor = lazy(() =>
  import('./SessionPromptEditor.tsx').then((module) => ({ default: module.SessionPromptEditor })),
);
const TemplateEditor = lazy(() =>
  import('./TemplateTextEditor.tsx').then((module) => ({ default: module.TemplateTextEditor })),
);

export type { SessionPromptEditorProps, TemplateTextEditorProps };
export type { TemplateEditorHandle } from './TemplateTextEditor.tsx';

/**
 * The editor of a session's first message in the merge, rebase and new-session dialogs. While it
 * loads, the text shows with the bound field's value in its tag's place, as the editor will have it.
 */
export function SessionPromptField(props: SessionPromptEditorProps) {
  const text = props.bound ? boundDraft(props.value, props.bound).text : props.value.text;
  return (
    <Suspense fallback={<Loading text={text} tall />}>
      <SessionEditor {...props} />
    </Suspense>
  );
}

/** The prompts page's text box. */
export function TemplateTextField(props: TemplateTextEditorProps) {
  return (
    <Suspense fallback={<Loading text={props.content} className={props.className} />}>
      <TemplateEditor {...props} />
    </Suspense>
  );
}

function Loading({ text, tall, className }: { text: string; tall?: boolean; className?: string }) {
  return (
    <div className={cn(tall && 'space-y-2 pt-9', className && 'contents')}>
      <pre
        aria-busy="true"
        className={cn(
          'overflow-auto rounded-md border border-input bg-card px-3 py-2.5 font-sans text-base leading-relaxed break-words whitespace-pre-wrap opacity-70',
          tall ? 'max-h-[50dvh] min-h-40' : className,
        )}
      >
        {text}
      </pre>
    </div>
  );
}
