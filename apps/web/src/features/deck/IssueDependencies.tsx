import { useMutation } from '@tanstack/react-query';
import { ChevronDown, CircleCheck, CircleDot, CircleMinus, Plus, Search, Undo2, X } from 'lucide-react';
import { Popover } from 'radix-ui';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useIssueRefs } from '@/app/queries.ts';
import { sync } from '@/app/runtime.ts';
import { ApiError, OutcomeUnknownError } from '@/lib/api/client.ts';
import type { DeckIssueDetail } from '@/lib/api/types.ts';
import { afterDependencySave, dependencyChoices, dependencyEmptyText, writeProblem } from '@/lib/deck-issue-edit.ts';
import { stateName } from '@/lib/deck-issues.ts';
import { issueActionKey } from './IssueAction.tsx';
import type { useIssueEdit } from './IssueEditor.tsx';
import { ReadNotice } from './ReadNotice.tsx';
import type { VisitIssue } from './sections.ts';

type Target = Pick<DeckIssueDetail['dependencies'][number], 'id' | 'number' | 'title' | 'state'>;
type Change = { target: Target; add: boolean; undo?: boolean };

export function IssueDependencies({
  issue,
  onVisit,
  slot,
  busy,
}: {
  issue: DeckIssueDetail;
  onVisit: VisitIssue;
  slot: ReturnType<typeof useIssueEdit>['slot'];
  busy: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [undo, setUndo] = useState<Change>();
  const { id, dependsOn, updatedAt } = issue;
  const mutation = useMutation({
    mutationKey: issueActionKey(id),
    networkMode: 'always',
    retry: false,
    mutationFn: async (change: Change) => {
      // Undo and confirmed retries reverse one link against the current set, never restore a stale list.
      const next = change.add ? [...dependsOn, change.target.id] : dependsOn.filter((i) => i !== change.target.id);
      const saved = await sync.deck.update(id, { expectedUpdatedAt: updatedAt, dependsOn: next });
      const draft = slot.get();
      if (draft) slot.set(afterDependencySave(draft, updatedAt, saved.updatedAt));
      return saved;
    },
    onSuccess: (_, change) => {
      setUndo(change.undo ? undefined : { target: change.target, add: !change.add, undo: true });
    },
  });
  const { error, variables, data } = mutation;
  const refreshing = !!data && data.updatedAt > updatedAt;
  const disabled = busy || refreshing || error instanceof OutcomeUnknownError;
  const applicable = (change: Change) => dependsOn.includes(change.target.id) !== change.add;
  const changeLink = (change: Change) => {
    if (disabled || !applicable(change)) return;
    setOpen(false);
    mutation.mutate(change);
  };
  return (
    <section className="dk-relations" aria-label="依赖">
      <div className="dk-rel-head">
        <h3>依赖</h3>
        <span>{dependsOn.length || '暂无'}</span>
        <span role="status">
          {mutation.isPending ? '保存中…' : refreshing ? '更新中…' : data && undo ? '已保存' : '· 自动保存'}
        </span>
        {undo && applicable(undo) && !refreshing && (
          <button disabled={disabled} onClick={() => changeLink(undo)}>
            <Undo2 size={13} />
            撤销
          </button>
        )}
        <Popover.Root open={open} onOpenChange={setOpen}>
          <Popover.Trigger className="dk-rel-add" disabled={disabled}>
            <Plus size={15} />
            添加依赖
            <ChevronDown size={13} />
          </Popover.Trigger>
          <Popover.Content
            className="dk-rel-pop"
            align="end"
            sideOffset={5}
            collisionPadding={12}
            aria-label="添加依赖"
            onEscapeKeyDown={(e) => {
              if (e.isComposing || e.keyCode === 229) e.preventDefault();
            }}
          >
            <DependencyPicker issue={issue} onSelect={(target) => changeLink({ target, add: true })} />
          </Popover.Content>
        </Popover.Root>
      </div>
      {issue.dependencies.map((target) => {
        const label = '#' + target.number + ' ' + target.title;
        return (
          <div key={target.id} className="dk-rel-row">
            <button
              className="dk-rel-item"
              aria-label={label + ' · ' + stateName(target.state)}
              onClick={() => onVisit(target)}
            >
              <IssueLabel target={target} />
            </button>
            <button
              className="dk-rel-remove"
              disabled={disabled}
              aria-label={'移除依赖 ' + label}
              onClick={() => changeLink({ target, add: false })}
            >
              <X size={15} />
            </button>
          </div>
        );
      })}
      {error && variables && (
        <div className="dk-issue-error" role="alert">
          {variables.add ? '添加' : '移除'} #{variables.target.number} {variables.target.title} · {writeProblem(error)}
          {error instanceof ApiError && error.code === 'issue_edit_conflict' && applicable(variables) && (
            <button disabled={disabled} onClick={() => changeLink(variables)}>
              已核对，重新{variables.add ? '添加' : '移除'}
            </button>
          )}
          <button onClick={() => mutation.reset()}>{error instanceof OutcomeUnknownError ? '已核对' : '知道了'}</button>
        </div>
      )}
    </section>
  );
}

function IssueLabel({ target }: { target: Target }) {
  const Icon = target.state === 'done' ? CircleCheck : target.state === 'dropped' ? CircleMinus : CircleDot;
  return (
    <>
      <span>#{target.number}</span>
      <span>{target.title}</span>
      <small data-state={target.state}>
        <Icon size={13} />
        {stateName(target.state)}
      </small>
    </>
  );
}

function DependencyPicker({ issue, onSelect }: { issue: DeckIssueDetail; onSelect: (target: Target) => void }) {
  const query = useIssueRefs(issue.projectId);
  const [search, setSearch] = useState('');
  const [index, setIndex] = useState(0);
  const listId = useId();
  const selected = useRef<HTMLDivElement>(null);
  const choices = dependencyChoices(query.data ?? [], issue, issue.dependsOn, search);
  const active = Math.min(index, choices.length - 1);
  const current = choices[active];
  useLayoutEffect(() => {
    selected.current?.scrollIntoView({ block: 'nearest' });
  }, [current]);
  return (
    <>
      <label>
        <Search size={16} />
        <input
          role="combobox"
          aria-label="搜索依赖"
          aria-autocomplete="list"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={current ? listId + active : undefined}
          placeholder="搜索标题或编号，如 #236"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setIndex(0);
          }}
          onKeyDown={(e) => {
            if (!current || e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              setIndex((active + choices.length + (e.key === 'ArrowDown' ? 1 : -1)) % choices.length);
            }
            if (e.key === 'Enter') {
              e.preventDefault();
              if (!e.repeat) onSelect(current);
            }
          }}
        />
      </label>
      <ReadNotice query={query} name="可选的依赖" />
      <div id={listId} role="listbox" aria-label="可添加的依赖">
        {choices.map((target, i) => (
          <div
            className="dk-rel-item"
            role="option"
            aria-selected={i === active}
            key={target.id}
            ref={i === active ? selected : undefined}
            id={listId + i}
            onPointerMove={(e) => {
              if (e.pointerType === 'mouse') setIndex(i);
            }}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onSelect(target)}
          >
            <IssueLabel target={target} />
          </div>
        ))}
      </div>
      {query.data && !current && <p role="status">{dependencyEmptyText(issue, search)}</p>}
      <footer>↑ ↓ 选择　↵ 添加　Esc 收起</footer>
    </>
  );
}
