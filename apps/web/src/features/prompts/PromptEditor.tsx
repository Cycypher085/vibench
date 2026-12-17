import { useMutation } from '@tanstack/react-query';
import { RotateCcw } from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';
import type { Blocker } from 'react-router';
import { api, sync } from '@/app/runtime.ts';
import { ApiFault, CautionBox, Plate } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import type { PromptView } from '@/lib/api/types.ts';
import { changedAt, checkPrompt, customizedNote, promptAudience, REQUIRED_VARIABLES, spaced } from '@/lib/prompts.ts';
import { EditTabs, type EditTab, Preview, PromptTextarea, useVariableInsert, VariableList } from './prompt-fields.tsx';
import { useReportDirty } from './use-leave-guard.ts';

/**
 * One prompt on its own page (prompts-pages spec「一个提示词的页面」): what it is for, whether the user
 * changed the default and when, 恢复默认 asked in place; then 编辑 / 预览 and the text, with the
 * variables beside it from 1024px and under it below that, and under them what the prompt brings
 * with it (`aside`: the side agent's model, a follow-up's default agent), each saved on its own. The
 * sticky bar at the bottom is the text's alone; `notice` hangs above its status line (the page's
 * question before leaving). What the user types is a draft over the saved text until it is saved or
 * dropped, so a read of the list never overwrites it. Saved or reset, the draft stays until the list
 * in the cache holds the same text (the cache tells its readers a moment later): the box never
 * shows the old text in between. `onDirtyChange` hears whether there is a change not saved.
 */
export function PromptEditor({
  prompt,
  aside,
  notice,
  onDirtyChange,
}: {
  prompt: PromptView;
  aside?: ReactNode;
  notice?: ReactNode;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [tab, setTab] = useState<EditTab>('edit');
  const [confirmReset, setConfirmReset] = useState(false);
  // The draft is what was just saved: nothing left to save while the cache catches up.
  const [saved, setSaved] = useState(false);
  const content = draft ?? prompt.content;
  const { later } = promptAudience(prompt.key);
  const dirty = draft !== null && draft !== prompt.content && !saved;
  const check = checkPrompt(content, prompt.variables, REQUIRED_VARIABLES[prompt.key]);
  if (draft !== null && draft === prompt.content) setDraft(null);
  useReportDirty(dirty, onDirtyChange);

  const save = useMutation({
    mutationFn: () => api.savePrompt(prompt.key, content),
    onSuccess: (view) => {
      sync.storePrompt(view);
      setSaved(true);
    },
  });
  const reset = useMutation({
    mutationFn: () => api.resetPrompt(prompt.key),
    onSuccess: (view) => {
      sync.storePrompt(view);
      setDraft(view.content);
      setConfirmReset(false);
      setSaved(false);
    },
  });
  const busy = save.isPending || reset.isPending;
  const edit = (next: string) => {
    setDraft(next);
    setSaved(false);
    save.reset();
  };
  const inserting = useVariableInsert();

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">{prompt.purpose}</p>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem] text-muted-foreground">
            <Plate tone={prompt.customized ? 'ink' : 'faint'} className="h-5 px-1.5 text-[0.6875rem]">
              {prompt.customized ? '已修改' : '默认'}
            </Plate>
            {prompt.customized && prompt.updatedAt ? (
              <ChangedAt iso={prompt.updatedAt} />
            ) : (
              <span>{customizedNote(prompt)}</span>
            )}
          </p>
        </div>
        {prompt.customized && !confirmReset && (
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => setConfirmReset(true)}>
            <RotateCcw />
            恢复默认
          </Button>
        )}
      </div>

      {confirmReset && (
        <CautionBox>
          <p className="font-bold">恢复默认的{prompt.title}提示词？</p>
          <p className="mt-0.5">
            丢掉你保存的版本，换回默认内容{dirty ? '，编辑框里没保存的修改也一起丢掉' : ''}
            。只影响{later}
            {prompt.key === 'reporter' ? '' : '，已经开过的会话不变'}。
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button type="button" disabled={reset.isPending} onClick={() => reset.mutate()}>
              {reset.isPending ? '恢复中…' : '确认恢复默认'}
            </Button>
            <Button type="button" variant="ghost" disabled={reset.isPending} onClick={() => setConfirmReset(false)}>
              先不
            </Button>
          </div>
        </CautionBox>
      )}
      {reset.error && <ApiFault error={reset.error} title="没有恢复默认" />}

      <EditorColumns
        main={
          <>
            <EditTabs id={id} label={`${prompt.title}提示词`} tab={tab} onTab={setTab} />
            {tab === 'edit' ? (
              <PromptTextarea
                id={id}
                content={content}
                variables={prompt.variables}
                invalid={content !== '' && !check.ok}
                readOnly={busy}
                onChange={edit}
                inserting={inserting}
              />
            ) : (
              <Preview id={id} previewKey={prompt.key} content={content} dirty={dirty} />
            )}
          </>
        }
        aside={
          <>
            {tab === 'edit' && (
              <VariableList variables={prompt.variables} readOnly={busy} onInsert={inserting.insert} />
            )}
            {aside}
          </>
        }
      />

      <SaveBar
        label="保存提示词"
        notice={notice}
        error={save.error && <ApiFault error={save.error} title="没有保存" />}
        status={
          dirty
            ? (check.hint ?? `有没保存的修改，保存后${spaced(later)}才会用它。`)
            : saved
              ? `已保存，${spaced(later)}用这份提示词。`
              : '没有修改。'
        }
        secondary={{
          label: '撤销修改',
          disabled: !dirty || busy,
          onClick: () => {
            setDraft(null);
            save.reset();
          },
        }}
        primary={{
          label: save.isPending ? '保存中…' : '保存',
          disabled: !dirty || !check.ok || busy,
          onClick: () => save.mutate(),
        }}
      />
    </div>
  );
}

/** 修改于 and how long ago, the moment in brackets in mono (`changedAt`). */
export function ChangedAt({ iso }: { iso: string }) {
  const { when, moment } = changedAt(iso);
  return (
    <span>
      <span>修改于 {when}</span>
      {moment && (
        <span>
          （<time className="font-mono">{moment}</time>）
        </span>
      )}
    </span>
  );
}

/**
 * The text and what goes with it: side by side from 1024px, the text on the left and a 320px column
 * on the right (the variables, then the settings the prompt brings); one column below that.
 */
export function EditorColumns({ main, aside }: { main: ReactNode; aside: ReactNode }) {
  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:gap-5">
      <div data-editor-main className="min-w-0 flex-1 space-y-3">
        {main}
      </div>
      <aside data-editor-aside className="min-w-0 space-y-6 lg:w-80 lg:shrink-0">
        {aside}
      </aside>
    </div>
  );
}

interface BarButton {
  label: string;
  disabled: boolean;
  onClick: () => void;
}

/**
 * The sticky bar at the bottom of a prompt's or a template's page, as on the issue form: what the
 * server refused, one status line, then the secondary and the primary button, 1 : 1.4. `notice`
 * hangs above it all: the question before leaving with changes not saved.
 */
export function SaveBar({
  label,
  notice,
  error,
  status,
  secondary,
  primary,
}: {
  label: string;
  notice?: ReactNode;
  error?: ReactNode;
  status: string;
  secondary: BarButton;
  primary: BarButton;
}) {
  return (
    <div role="group" aria-label={label} className="sticky bottom-0 z-20 -mx-4 border-t border-panel-edge bg-desk">
      <div className="pb-safe flex flex-col gap-2 px-4 pt-3">
        {notice}
        {error && <div className="max-h-[35dvh] overflow-y-auto">{error}</div>}
        <p role="status" className="text-center text-[0.8125rem] text-muted-foreground">
          {status}
        </p>
        <div className="flex gap-2 lg:justify-end">
          <Button
            type="button"
            variant="secondary"
            size="lg"
            className="flex-1 lg:w-50 lg:flex-none"
            disabled={secondary.disabled}
            onClick={secondary.onClick}
          >
            {secondary.label}
          </Button>
          <Button
            type="button"
            size="lg"
            className="flex-[1.4] lg:w-70 lg:flex-none"
            disabled={primary.disabled}
            onClick={primary.onClick}
          >
            {primary.label}
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * The page's question when the user goes away from it with changes not saved: 留下 keeps the page
 * and every change on it, 放弃修改 goes where the user was going. Asked in place, above the bar.
 */
export function LeaveQuestion({ blocker }: { blocker: Blocker }) {
  if (blocker.state !== 'blocked') return null;
  return (
    <div role="alertdialog" aria-label="离开这一页" aria-describedby="leave-question">
      <CautionBox>
        <p id="leave-question" className="font-bold">
          有没保存的修改，离开会丢掉
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button type="button" autoFocus onClick={() => blocker.reset()}>
            留下
          </Button>
          <Button type="button" variant="ghost" onClick={() => blocker.proceed()}>
            放弃修改
          </Button>
        </div>
      </CautionBox>
    </div>
  );
}
