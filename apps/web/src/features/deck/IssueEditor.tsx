import { useLayoutEffect, useRef } from 'react';
import { useDeckDraft, useIssues } from '@/app/queries.ts';
import { sync } from '@/app/runtime.ts';
import { attachmentDraft } from '@/features/attachments/use-attachment-draft.ts';
import { useComposerFiles } from '@/features/coordinator/composer-files.tsx';
import { useNow } from '@/features/workbench/use-now.ts';
import type { DeckIssueDetail } from '@/lib/api/types.ts';
import {
  type IssueEdit,
  beginEdit,
  canKeepInput,
  dependencyChoices,
  editRequest,
  keepEdit,
  restoreEdit,
  submitDraft,
} from '@/lib/deck-issue-edit.ts';
import { stateName } from '@/lib/deck-issues.ts';
import { ReadNotice } from './ReadNotice.tsx';

export type EditField = 'title' | 'description' | 'attachments' | 'dependencies';

export function useIssueEdit(id: string) {
  const key = JSON.stringify(['deck', sync.deck.identity, 'issue', id]);
  const [edit, slot] = useDeckDraft<IssueEdit>('issue', id, { key, keep: keepEdit, restore: restoreEdit });
  return { edit, slot };
}

type EditProps = {
  issue: DeckIssueDetail;
  draft: IssueEdit;
  slot: ReturnType<typeof useIssueEdit>['slot'];
  first: EditField | null;
  busy: boolean;
};

export function IssueEditor({ issue, draft, slot, first, busy }: EditProps) {
  const title = useRef<HTMLTextAreaElement>(null);
  const description = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const dependencies = useRef<HTMLSelectElement>(null);
  const opened = useRef(false);
  useLayoutEffect(() => {
    if (opened.current) return;
    opened.current = true;
    if (first === 'attachments') picker.current?.click();
    if (first === 'description') description.current?.focus();
    if (first === 'title') title.current?.focus();
    if (first === 'dependencies') {
      dependencies.current?.scrollIntoView({ block: 'nearest' });
      dependencies.current?.focus({ preventScroll: true });
    }
  }, [first]);

  function change(fields: Partial<IssueEdit>) {
    const current = slot.get();
    if (!current || current.base !== draft.base || current.pending) return;
    slot.set({ ...current, problem: current.unknown ? current.problem : undefined, ...fields });
  }

  const attachments = attachmentDraft(draft.attachments, {
    get: () => slot.get()?.attachments ?? [],
    set: (update) => {
      const current = slot.get();
      if (!current || current.base !== draft.base || current.pending) return;
      const next = update(current.attachments);
      // An upload can resolve after the tile was removed or a different draft was opened.
      if (next.length === current.attachments.length && next.every((item, i) => item === current.attachments[i]))
        return;
      change({ attachments: next });
      // The draft outlives this drawer. Individual removals are handled by attachmentDraft.
      for (const { url } of next) {
        if (!url || current.attachments.some((a) => a.url === url)) continue;
        const release = slot.subscribe(() => {
          const held = slot.get();
          if (!held) URL.revokeObjectURL(url);
          if (!held?.attachments.some((a) => a.url === url)) release();
        });
      }
    },
  });
  const files = useComposerFiles(
    description,
    { text: draft.description, attachments: draft.attachments },
    (text) => change({ description: text }),
    attachments,
  );
  const conflict = draft.conflict || issue.updatedAt !== draft.base.updatedAt;
  const request = editRequest(draft, issue.updatedAt, useNow());
  const disabled = !!draft.pending || !!draft.unknown;
  const save = () => {
    const { input, problem } = editRequest(draft, issue.updatedAt, Date.now());
    if (!input || busy) {
      if (problem) change({ problem });
      return;
    }
    void submitDraft(slot, draft, () => sync.deck.update(issue.id, input));
  };
  return (
    <div className="dk-issue-edit">
      <fieldset disabled={disabled}>
        <textarea
          ref={title}
          rows={1}
          className="dk-issue-title"
          aria-label="标题"
          value={draft.title}
          onChange={(e) => change({ title: e.target.value })}
        />
        <textarea
          ref={description}
          rows={4}
          className="dk-issue-description"
          aria-label="描述"
          placeholder="写下描述，也可以粘贴或拖入附件"
          value={draft.description}
          onChange={(e) => change({ description: e.target.value })}
          onSelect={files.remember}
          onBlur={files.remember}
          {...files.fieldProps}
        />
        <div className="dk-issue-upload">
          <button className="dk-issue-more" onClick={() => picker.current?.click()}>
            添加附件
          </button>
          <input
            hidden
            ref={picker}
            aria-label="选择附件"
            type="file"
            multiple
            onChange={(e) => {
              const added = Array.from(e.target.files ?? []);
              e.target.value = '';
              if (added.length) files.add(added);
            }}
          />
          {files.strip}
        </div>
        {draft.missing && (
          <button className="dk-issue-more" onClick={() => change({ missing: false })}>
            已核对附件列表
          </button>
        )}
        <EditDependencies
          issue={issue}
          ids={draft.dependsOn}
          select={dependencies}
          onChange={(dependsOn) => change({ dependsOn })}
        />
      </fieldset>
      {(draft.problem || request.problem) && (
        <p role="alert" className="dk-issue-error">
          {draft.problem ?? request.problem}
        </p>
      )}
      {conflict && (
        <div className="dk-issue-current">
          <p>最新标题和描述</p>
          <strong>{issue.title}</strong>
          <p>{issue.description || '没有描述'}</p>
          <p>最新附件　{issue.attachments.map((a) => a.name).join('、') || '无'}</p>
          <p>最新依赖　{issue.dependencies.map((d) => '#' + d.number + ' ' + d.title).join('、') || '无'}</p>
        </div>
      )}
      <div className="dk-issue-buttons">
        <button className="dk-issue-primary" disabled={!request.input || busy} onClick={save}>
          {draft.pending ? '正在保存…' : '保存'}
        </button>
        <button disabled={draft.pending} onClick={() => slot.set(undefined)}>
          {conflict || draft.unknown ? '放弃本地修改，载入最新内容' : '取消'}
        </button>
        {conflict && !disabled && draft.base.updatedAt !== issue.updatedAt && canKeepInput(draft, issue) && (
          <button onClick={() => change({ base: beginEdit(issue).base, conflict: false })}>
            已核对，保留输入并使用新版本
          </button>
        )}
        {draft.unknown && (
          <button onClick={() => change({ unknown: false, problem: undefined })}>已核对，继续编辑</button>
        )}
      </div>
    </div>
  );
}

function EditDependencies({
  issue,
  ids,
  onChange,
  select,
}: {
  issue: DeckIssueDetail;
  ids: string[];
  onChange: (ids: string[]) => void;
  select: React.Ref<HTMLSelectElement>;
}) {
  const query = useIssues(issue.projectId);
  const choices = dependencyChoices(query.data ?? [], issue, ids);
  return (
    <div className="dk-issue-deps">
      <label>
        依赖
        <select
          aria-label="加依赖"
          ref={select}
          value=""
          disabled={!choices.length}
          onChange={(e) => onChange([...ids, e.target.value])}
        >
          <option value="">{query.data && !choices.length ? '没有可添加的依赖' : '加依赖'}</option>
          {choices.map((d) => (
            <option key={d.id} value={d.id}>
              #{d.number} {d.title} · {stateName(d.state)}
            </option>
          ))}
        </select>
      </label>
      <ReadNotice query={query} name="可选的依赖" />
      {ids.map((id) => {
        const d = query.data?.find((row) => row.id === id) ?? issue.dependencies.find((row) => row.id === id);
        const label = d ? '#' + d.number + ' ' + d.title : id;
        return (
          <div key={id}>
            {label}{' '}
            <button
              className="dk-issue-more"
              aria-label={'移除依赖 ' + label}
              onClick={() => onChange(ids.filter((i) => i !== id))}
            >
              移除
            </button>
          </div>
        );
      })}
    </div>
  );
}
