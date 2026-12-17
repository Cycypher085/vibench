import { cn } from 'cn';
import { type ReactNode, useId, useState } from 'react';
import { useFollowUpAgentSettings } from '@/app/queries.ts';
import { ApiFault, CautionBox } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { type AgentDirectory, AgentPicker } from '@/features/agents/AgentPicker.tsx';
import { selectionProblem } from '@/lib/selection-problem.ts';
import type { AgentDefaultKind, AgentSelection } from '@/lib/api/types.ts';
import {
  executeCurrent,
  FOLLOW_UP_NAMES,
  FOLLOW_UP_ROWS,
  type FollowUpForm,
  followCurrent,
  ownFollowUp,
  rowSummary,
} from '@/lib/follow-ups.ts';
import { GroupHeading, Note } from './agents-parts.tsx';

/** Beside a row's name: why its tick is not the user's. */
const ROW_TAG: Partial<Record<AgentDefaultKind, string>> = {
  execute: '有 plan 时由你开始',
  merge: '跟随工作区',
};

/**
 * 后续会话 (session-kinds spec A「后续会话」「执行的配置」): the four rows in one card, top to bottom
 * 执行, Code Review, 验证, 合并, none numbered, none before another. Each row its tick, its name, and a
 * line of what it runs on (`rowSummary`): its own choice, or 跟随提示词页 with what that is now;
 * not ticked, what not opening it means. A ticked row's 改 opens the agent picker under it (one row
 * at a time), 收起 folds it. 执行 is always ticked; Code Review and 验证 are the user's to tick; 合并
 * is ticked by the workspace (`worktree`), greyed out for the main one. The execute row follows the
 * prompts page then the built-in default; the others the prompts page then what the execute row runs
 * on. A ticked row that cannot run on the device says why, folded or not.
 */
export function FollowUpList({
  directory,
  form,
  onForm,
  worktree,
  disabled = false,
}: {
  directory: AgentDirectory;
  form: FollowUpForm;
  onForm: (form: FollowUpForm) => void;
  /** The issue works in a worktree of its own: its work is merged back, the merge row is ticked. */
  worktree: boolean;
  disabled?: boolean;
}) {
  const id = useId();
  const defaults = useFollowUpAgentSettings();
  const [open, setOpen] = useState<AgentDefaultKind | null>(null);
  const entries = directory.data;
  const execution = executeCurrent(ownFollowUp(form.execute, null), defaults.data, entries);
  const tickedOf = (kind: AgentDefaultKind) =>
    kind === 'execute' ? true : kind === 'merge' ? worktree : form[kind].on;
  const tick = (kind: 'review' | 'verification', on: boolean) => {
    onForm({ ...form, [kind]: { ...form[kind], on } });
    if (!on && open === kind) setOpen(null);
  };
  return (
    <section aria-labelledby={`${id}-title`} className="space-y-3">
      <GroupHeading id={`${id}-title`} title="后续会话" />
      <Note>
        执行在你审阅 plan 后点「执行」时开；Code Review、验证在 Reporter 回报开发完成后开，都勾上时先 Code
        Review；合并在你点 Merge 时开。勾上才开，勾上后可以换 Agent。
      </Note>
      <ul className="rounded-lg border border-panel-edge bg-card">
        {FOLLOW_UP_ROWS.map((kind) => {
          const own = ownFollowUp(form[kind], kind === 'execute' ? null : execution);
          const current =
            kind === 'execute'
              ? followCurrent('execute', null, defaults.data, entries)
              : followCurrent(kind, execution, defaults.data);
          const on = tickedOf(kind);
          return (
            <Row
              key={kind}
              kind={kind}
              on={on}
              onTick={kind === 'review' || kind === 'verification' ? (next) => tick(kind, next) : undefined}
              own={own}
              current={current}
              onOwn={(next) => onForm({ ...form, [kind]: { ...form[kind], own: next, stored: undefined } })}
              open={on && open === kind}
              onOpen={(next) => setOpen(next ? kind : null)}
              directory={directory}
              disabled={disabled}
              note={kind === 'execute' ? '用「执行」提示词开一条会话实施 plan，和初始会话用的模型无关。' : undefined}
              extra={
                kind === 'merge' && worktree ? (
                  <label className="flex items-center gap-2 text-[0.8125rem]">
                    <Checkbox
                      checked={form.merge.autoMerge === true}
                      disabled={disabled}
                      onCheckedChange={(checked) =>
                        onForm({ ...form, merge: { ...form.merge, autoMerge: checked === true || undefined } })
                      }
                    />
                    进 To Merge 后自动合并
                  </label>
                ) : undefined
              }
            />
          );
        })}
      </ul>
      <Note>
        验证：这一轮已经验证过时直接显示结论，不重复验证。合并：确认通过或完成后进 To Merge；勾上自动合并就排队自动开始，否则点
        Merge 才开始。合并成功后执行结束，仍打开的 Issue 会自动完成。
      </Note>
      {defaults.error && (
        <ApiFault error={defaults.error} title="读不到提示词页的默认配置：跟随的行先不检查，开会话时 Server 会检查">
          <Button type="button" variant="secondary" onClick={() => void defaults.refetch()}>
            再试一次
          </Button>
        </ApiFault>
      )}
    </section>
  );
}

function Row({
  kind,
  on,
  onTick,
  own,
  current,
  onOwn,
  open,
  onOpen,
  directory,
  disabled,
  note,
  extra,
}: {
  kind: AgentDefaultKind;
  on: boolean;
  /** The user's to tick (Code Review, 验证); undefined, the tick is fixed. */
  onTick: ((on: boolean) => void) | undefined;
  own: AgentSelection | null;
  /** What it follows now: null while the prompts page's defaults are read. */
  current: AgentSelection | null;
  onOwn: (own: AgentSelection | null) => void;
  open: boolean;
  onOpen: (open: boolean) => void;
  directory: AgentDirectory;
  disabled: boolean;
  note?: ReactNode;
  /** Under the row's summary: the merge row's 进 To Merge 后自动合并. */
  extra?: ReactNode;
}) {
  const id = useId();
  const name = FOLLOW_UP_NAMES[kind];
  const runs = own ?? current;
  // Folded, the row says itself why it cannot run; open, the picker says it.
  const problem =
    on && !open && runs && directory.data ? selectionProblem(directory.data, runs, { device: directory.device }) : undefined;
  return (
    <li
      data-follow-up={kind}
      data-on={on || undefined}
      className={cn(
        'grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-2.5 border-t border-rule p-3 first:border-t-0',
        kind === 'merge' && !on && 'opacity-55',
      )}
    >
      <div className="pt-0.5">
        <Checkbox
          id={`${id}-tick`}
          aria-describedby={`${id}-summary`}
          checked={on}
          disabled={disabled || !onTick}
          onCheckedChange={(checked) => onTick?.(checked === true)}
        />
      </div>
      <div className="min-w-0 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-0.5">
            <span className="flex flex-wrap items-center gap-1.5">
              <label htmlFor={`${id}-tick`} className="text-sm font-semibold">
                {name}
              </label>
              {ROW_TAG[kind] && (
                <span className="inline-flex h-[1.125rem] items-center rounded-sm border border-input px-1.5 text-[0.6875rem] font-bold whitespace-nowrap text-muted-foreground">
                  {ROW_TAG[kind]}
                </span>
              )}
            </span>
            <p id={`${id}-summary`} data-row-summary className="text-[0.8125rem] leading-relaxed text-muted-foreground">
              {rowSummary(kind, { on, own, current })}
            </p>
          </div>
          {on && (
            <Button
              type="button"
              variant="secondary"
              className="shrink-0"
              aria-expanded={open}
              aria-controls={open ? `${id}-picker` : undefined}
              aria-describedby={`${id}-summary`}
              disabled={disabled}
              onClick={() => onOpen(!open)}
            >
              {open ? '收起' : '改'}
            </Button>
          )}
        </div>
        {open && (
          // On a phone the picker takes the row's whole width, from the tick's column on, so that the
          // follow card leaves room for two presets beside it (the checkbox column and its gap: 1.875rem).
          <div id={`${id}-picker`} className="max-sm:-ml-7.5">
            <AgentPicker
              label={`${name}的 Agent`}
              labelHidden
              directory={directory}
              value={own}
              onChange={onOwn}
              follow={{ label: '跟随提示词页', current }}
              disabled={disabled}
            />
          </div>
        )}
        {problem && <CautionBox>{problem}</CautionBox>}
        {note && <Note>{note}</Note>}
        {extra}
      </div>
    </li>
  );
}
