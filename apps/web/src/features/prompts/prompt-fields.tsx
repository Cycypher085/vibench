import { useQuery } from '@tanstack/react-query';
import { cn } from 'cn';
import { Braces, Plus } from 'lucide-react';
import { type RefObject, useId, useRef, useState } from 'react';
import { useWorkbench } from '@/app/queries.ts';
import { api } from '@/app/runtime.ts';
import { ApiFault } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { type TemplateEditorHandle, TemplateTextField } from '@/features/prompt-text/index.tsx';
import { ApiError } from '@/lib/api/client.ts';
import type { PromptVariable } from '@/lib/api/types.ts';
import { previewIssues, promptAudience } from '@/lib/prompts.ts';

// The parts of editing a prompt on its page (PromptEditor.tsx), which a session template's editor
// (TemplateEditor.tsx) uses as well: the text box, the variables to put in where its caret is, and
// the preview the server renders.

export type EditTab = 'edit' | 'preview';

/** 编辑 and 预览, the segmented strip of the question card; the panels have the ids `${id}-edit` and `${id}-preview`. */
export function EditTabs({
  id,
  label,
  tab,
  onTab,
}: {
  id: string;
  label: string;
  tab: EditTab;
  onTab: (tab: EditTab) => void;
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className="grid grid-cols-2 overflow-hidden rounded-md border border-input bg-secondary"
    >
      {(['edit', 'preview'] as const).map((shown) => (
        <button
          key={shown}
          type="button"
          role="tab"
          id={`${id}-${shown}-tab`}
          aria-selected={tab === shown}
          aria-controls={`${id}-${shown}`}
          onClick={() => onTab(shown)}
          className={cn(
            'h-11 border-l border-input text-[0.875rem] font-semibold transition-colors duration-150 ease-out outline-none first:border-l-0 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
            tab === shown ? 'pressed-in' : 'text-foreground hover:bg-card',
          )}
        >
          {shown === 'edit' ? '编辑' : '预览'}
        </button>
      ))}
    </div>
  );
}

/**
 * Putting a variable in where the cursor of the text box is, shared by the box and the variables'
 * list, which stand apart (side by side from 1024px): `field` goes on the box, `insert` on each
 * variable. Until the box has been in focus its cursor is nowhere the user put it, so a variable goes
 * at the end; after one goes in, the cursor is right behind it and the box in focus (TemplateTextEditor).
 */
export function useVariableInsert(): VariableInsert {
  const field = useRef<TemplateEditorHandle>(null);
  return { field, insert: (name) => field.current?.insert(name) };
}

export interface VariableInsert {
  field: RefObject<TemplateEditorHandle | null>;
  insert: (name: string) => void;
}

/**
 * The text box, the 编辑 tab's panel: saved exactly as written, marked invalid when it cannot be
 * saved. A session template's editor (TemplateEditor.tsx) uses it too, with `label` for its box.
 */
export function PromptTextarea({
  id,
  content,
  variables,
  invalid,
  readOnly,
  onChange,
  inserting,
  label = '内容',
}: {
  id: string;
  content: string;
  /** What the prompt's {{names}} can be: these show as tags, others under a wavy line. */
  variables: PromptVariable[];
  invalid: boolean;
  readOnly: boolean;
  onChange: (content: string) => void;
  inserting: VariableInsert;
  label?: string;
}) {
  return (
    <div id={`${id}-edit`} role="tabpanel" aria-labelledby={`${id}-edit-tab`} className="space-y-2">
      <TemplateTextField
        handle={inserting.field}
        id={`${id}-content`}
        label={label}
        content={content}
        variables={variables}
        readOnly={readOnly}
        invalid={invalid}
        describedBy={`${id}-content-hint`}
        className="min-h-60 lg:min-h-[28rem]"
        onChange={onChange}
      />
      <p id={`${id}-content-hint`} className="text-[0.8125rem] leading-relaxed text-muted-foreground">
        原样保存，不裁剪首尾空白。不能为空；<code className="font-mono text-xs">{'{{变量名}}'}</code>{' '}
        只能用列出的变量，写对了显示成标签，点它看说明。预览里可以选一个 Issue，看 Server 填好变量后发出的原文。
      </p>
    </div>
  );
}

/** The variables the text can use, each put in where the caret was by a press (`useVariableInsert`). */
export function VariableList({
  variables,
  readOnly,
  onInsert,
}: {
  variables: PromptVariable[];
  readOnly: boolean;
  onInsert: (name: string) => void;
}) {
  const id = useId();
  return (
    <section aria-labelledby={`${id}-title`} className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <Braces className="size-4 text-muted-foreground" aria-hidden />
        <h2 id={`${id}-title`} className="text-sm font-bold">
          变量
        </h2>
        <p className="text-[0.8125rem] text-muted-foreground">点一下插到光标处，选中了文字时替换它</p>
      </div>
      <ul className="divide-y divide-rule overflow-hidden rounded-lg border border-panel-edge bg-card">
        {variables.map((variable) => (
          <li key={variable.name}>
            <button
              type="button"
              disabled={readOnly}
              aria-label={`插入 {{${variable.name}}}：${variable.description}`}
              // Keep the caret in the box on a pointer press: the selection stays where it was.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onInsert(variable.name)}
              className="flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset active:bg-accent disabled:opacity-45"
            >
              <span className="min-w-0 flex-1">
                <code className="block font-mono text-[0.8125rem] font-bold wrap-anywhere">{`{{${variable.name}}}`}</code>
                <span className="block text-[0.8125rem] leading-relaxed text-muted-foreground">
                  {variable.description}
                </span>
              </span>
              <Plus className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The text in the box rendered by the server, with sample values or an issue's: exactly what a
 * session would get once it is saved. The server checks it as saving does, so a blank text or an
 * unknown variable is its 400. The merge prompt is rendered for a worktree issue only; the others,
 * and a session template (which previews as the rework prompt does, `previewKey` rework), for any:
 * the Code Review and verification prompts as if the issue's main session asked for one now.
 */
export function Preview({
  id,
  previewKey,
  content,
  dirty,
}: {
  id: string;
  previewKey: string;
  content: string;
  dirty: boolean;
}) {
  const workbench = useWorkbench();
  const worktreeOnly = previewKey === 'merge' || previewKey === 'rebase';
  const locator = previewKey === 'reporter';
  const verification = previewKey === 'verification';
  const review = previewKey === 'review';
  const design = previewKey === 'design';
  const { received } = promptAudience(previewKey);
  const issues = previewIssues(workbench.data, previewKey);
  const [chosen, setChosen] = useState('');
  // An issue that left the list (ended long ago) is not offered any more: back to the sample values.
  const issue = issues.find((held) => held.id === chosen);
  const preview = useQuery({
    queryKey: ['prompt-preview', previewKey, content, issue?.id ?? null],
    queryFn: () => api.promptPreview(previewKey, { content, ...(issue && { issueId: issue.id }) }),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });

  return (
    <div id={`${id}-preview`} role="tabpanel" aria-labelledby={`${id}-preview-tab`} className="space-y-4">
      <div className="space-y-2">
        <label htmlFor={`${id}-issue`} className="text-sm font-semibold">
          用哪个 Issue 的值
        </label>
        <select
          id={`${id}-issue`}
          value={issue?.id ?? ''}
          onChange={(event) => setChosen(event.target.value)}
          className="h-11 w-full min-w-0 rounded-md border border-input bg-card px-3 text-base text-card-foreground shadow-[inset_0_1px_2px_oklch(0_0_0/0.08)] outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          <option value="">示例值</option>
          {issues.map((held) => (
            <option key={held.id} value={held.id}>
              {held.project} · #{held.number} {held.title}
              {held.branch ? `（${held.branch}）` : ''}
            </option>
          ))}
        </select>
        <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
          {workbench.error
            ? '读不到 Issue 列表，先用示例值。'
            : workbench.data && issues.length === 0
              ? worktreeOnly
                ? '还没有 worktree Issue，用示例值。'
                : '还没有 Issue，用示例值。'
              : worktreeOnly
                ? '选一个 worktree Issue，用它现在的分支、目录和上一条会话来渲染；不选就用示例值。'
                : locator
                  ? '选一个 Issue，用它主会话现在的目录、最后的回复和工具调用来渲染；不选就用示例值。'
                  : verification
                    ? '选一个 Issue，当作它的主会话现在申请了验证来渲染，第几次验证按它已经交过的次数算；不选就用示例值。'
                    : review
                      ? '选一个 Issue，当作它的主会话现在申请了 Code Review 来渲染，第几条按它已有的 Code Review 会话算；不选就用示例值。'
                      : design
                        ? '选一个 Issue，用它现在的内容来渲染，页面怎么写按它带不带设计 skill；不选就用示例值，按带设计 skill 的。'
                        : '选一个 Issue，用它现在的内容、plan 和会话来渲染；不选就用示例值。'}
        </p>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-semibold">渲染后的全文</p>
        <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
          {dirty
            ? `这是编辑框里还没保存的内容。保存之后，${received}就是这样，一字不差。`
            : `${received}就是这样，一字不差。`}
        </p>
        {preview.data !== undefined ? (
          <pre
            aria-label="渲染后的全文"
            className="overflow-x-auto rounded-sm border border-input bg-card px-3 py-2.5 font-sans text-[0.9375rem] leading-relaxed break-words whitespace-pre-wrap"
          >
            {preview.data}
          </pre>
        ) : preview.error ? (
          // A 400 is the text itself (blank, a variable that does not exist): asking again changes nothing.
          preview.error instanceof ApiError && preview.error.status === 400 ? (
            <ApiFault error={preview.error} title="预览不了，先回到「编辑」改一下" />
          ) : (
            <ApiFault error={preview.error} title="预览不了">
              <Button variant="secondary" onClick={() => void preview.refetch()}>
                再试一次
              </Button>
            </ApiFault>
          )
        ) : (
          <p role="status" className="text-[0.8125rem] text-muted-foreground">
            正在渲染…
          </p>
        )}
      </div>
    </div>
  );
}
