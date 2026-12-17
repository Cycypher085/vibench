import { useMutation } from '@tanstack/react-query';
import { type ReactNode, useId, useState } from 'react';
import { api, sync } from '@/app/runtime.ts';
import { ApiFault } from '@/components/panel.tsx';
import { Input } from '@/components/ui/input';
import type { PromptVariable, SaveSessionTemplateInput, SessionTemplate } from '@/lib/api/types.ts';
import { checkTemplate } from '@/lib/prompts.ts';
import { EditorColumns, SaveBar } from './PromptEditor.tsx';
import { EditTabs, type EditTab, Preview, PromptTextarea, useVariableInsert, VariableList } from './prompt-fields.tsx';
import { useReportDirty } from './use-leave-guard.ts';

const EMPTY: SaveSessionTemplateInput = { title: '', sessionName: '', content: '' };

/**
 * Making a template, or changing one of the user's own (`template`), on its page (prompts-pages
 * spec「会话模板的页面」): its title, the default name of a session made from it, and its text with
 * the variables beside it from 1024px, previewed as the rework prompt is (the same variables, the
 * server's preview of rework). The page is laid out as a prompt's, the sticky bar at the bottom.
 * Saved exactly as written; what stops it is said before the server says it, and the server's
 * refusal (a title taken) is shown above the bar as it came. `onSaved` hears the template saved;
 * `onDirtyChange` whether there is a change not saved; `notice` hangs above the bar.
 */
export function TemplateEditor({
  template,
  templates,
  variables,
  onSaved,
  onDirtyChange,
  notice,
}: {
  template?: SessionTemplate;
  templates: SessionTemplate[];
  variables: PromptVariable[];
  onSaved: (saved: SessionTemplate) => void;
  onDirtyChange?: (dirty: boolean) => void;
  notice?: ReactNode;
}) {
  const id = useId();
  const held: SaveSessionTemplateInput = template
    ? { title: template.title, sessionName: template.sessionName, content: template.content }
    : EMPTY;
  const [input, setInput] = useState(held);
  const [tab, setTab] = useState<EditTab>('edit');
  // What was just saved: nothing left to save while the cache catches up.
  const [saved, setSaved] = useState(false);
  const check = checkTemplate(input, templates, variables, template?.id);
  const changed =
    !saved && (input.title !== held.title || input.sessionName !== held.sessionName || input.content !== held.content);
  useReportDirty(changed, onDirtyChange);

  const save = useMutation({
    mutationFn: () => (template ? api.updateSessionTemplate(template.id, input) : api.createSessionTemplate(input)),
    onSuccess: (next) => {
      sync.storeSessionTemplate(next);
      setSaved(true);
      onSaved(next);
    },
  });
  const edit = (changes: Partial<SaveSessionTemplateInput>) => {
    setInput((current) => ({ ...current, ...changes }));
    setSaved(false);
    save.reset();
  };
  const inserting = useVariableInsert();
  const label = template ? `模板「${template.title}」` : '新建模板';

  return (
    <div className="space-y-4">
      <EditorColumns
        main={
          <>
            <div className="space-y-2">
              <label htmlFor={`${id}-title`} className="text-sm font-semibold">
                模板名
              </label>
              <Input
                id={`${id}-title`}
                value={input.title}
                readOnly={save.isPending}
                autoComplete="off"
                aria-invalid={check.invalid.includes('title') || undefined}
                onChange={(event) => edit({ title: event.target.value })}
              />
            </div>
            <div className="space-y-2 pb-1">
              <label htmlFor={`${id}-name`} className="text-sm font-semibold">
                默认的会话 name
              </label>
              <Input
                id={`${id}-name`}
                value={input.sessionName}
                readOnly={save.isPending}
                spellCheck={false}
                autoComplete="off"
                className="font-mono"
                aria-invalid={check.invalid.includes('sessionName') || undefined}
                aria-describedby={`${id}-name-hint`}
                onChange={(event) => edit({ sessionName: event.target.value })}
              />
              <p id={`${id}-name-hint`} className="text-[0.8125rem] leading-relaxed text-muted-foreground">
                用它新建的会话默认叫这个名字，新建时可以改。一行，最多 24 个字符。
              </p>
            </div>
            <EditTabs id={id} label={`${label}的正文`} tab={tab} onTab={setTab} />
            {tab === 'edit' ? (
              <PromptTextarea
                id={id}
                label="正文"
                content={input.content}
                variables={variables}
                invalid={check.invalid.includes('content')}
                readOnly={save.isPending}
                onChange={(content) => edit({ content })}
                inserting={inserting}
              />
            ) : (
              <Preview id={id} previewKey="rework" content={input.content} dirty={changed} />
            )}
          </>
        }
        aside={
          tab === 'edit' && <VariableList variables={variables} readOnly={save.isPending} onInsert={inserting.insert} />
        }
      />

      <SaveBar
        label="保存模板"
        notice={notice}
        error={save.error && <ApiFault error={save.error} title="没有保存" />}
        status={
          changed
            ? (check.hint ?? '有没保存的修改，保存后新建会话时就能选它。')
            : saved
              ? '已保存，新建会话时可以选它。'
              : template
                ? '没有修改。'
                : '填好模板名、默认的会话 name 和正文才能保存。'
        }
        secondary={{
          label: '撤销修改',
          disabled: !changed || save.isPending,
          onClick: () => {
            setInput(held);
            save.reset();
          },
        }}
        primary={{
          label: save.isPending ? '保存中…' : '保存',
          disabled: !changed || !check.ok || save.isPending,
          onClick: () => save.mutate(),
        }}
      />
    </div>
  );
}
