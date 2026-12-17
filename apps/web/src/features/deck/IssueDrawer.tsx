import { ChevronDown, CornerDownLeft, Flag, Paperclip, Play, X } from 'lucide-react';
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useDeckIssue } from '@/app/queries.ts';
import { FileChip } from '@/features/files/FileChip.tsx';
import { FileDialog, opensInViewer } from '@/features/files/FileViewer.tsx';
import type { DeckCoordinatorRef, DeckIssueDetail, DeckIssueResponse, FileRef } from '@/lib/api/types.ts';
import { attachmentRef } from '@/lib/attachments.ts';
import { beginEdit } from '@/lib/deck-issue-edit.ts';
import {
  type CommentTarget,
  closure,
  closurePage,
  coordinatorStatus,
  drawerEscape,
  executionNote,
  hasExecution,
  issueTag,
  planLabel,
  stateName,
} from '@/lib/deck-issues.ts';
import { formatFull } from '@/lib/format.ts';
import { deckCoordinatorLink } from './coordinator-link.ts';
import { IssueWriteNotice, MoreIssues, useIssueAction } from './IssueAction.tsx';
import { IssueEditor, type EditField, useIssueEdit } from './IssueEditor.tsx';
import { CommentBox, IssueAuthor, IssueHistory } from './IssueHistory.tsx';
import { ReadNotice } from './ReadNotice.tsx';
import type { IssueDrawerProps, ScopeProps, VisitIssue } from './sections.ts';
import './issue-drawer.css';

export function useIssueHistory(id: string | null, comment?: CommentTarget) {
  const query = useDeckIssue(id);
  const { fetchNextPage } = query;
  const before = closurePage(query, comment);
  useEffect(() => {
    if (before !== null) void fetchNextPage({ cancelRefetch: false });
  }, [before, fetchNextPage]);
  return query;
}

export function IssueDrawer({ id, scope, onTag, onOpen, onClose }: IssueDrawerProps) {
  const query = useIssueHistory(id);
  const { data } = query;
  const visit: VisitIssue = (issue) => onOpen(issue.id);
  const sheet = useRef<HTMLElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.dataset.issueRow === id) opener.current = active;
    sheet.current?.focus({ preventScroll: true });
  }, [id]);

  // A disabled or removed action button can leave focus on the document body.
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (!drawerEscape(e) || sheet.current?.closest('[inert]')) return;
      if (e.target !== document.body && !sheet.current?.contains(e.target as Node) && e.target !== opener.current)
        return;
      e.preventDefault();
      close();
    }
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  });

  function close() {
    const root = sheet.current?.closest('.dk');
    const previous = opener.current;
    onClose();
    // W2 may be moving the left panel out of inert in the same commit.
    requestAnimationFrame(() => {
      if (!root?.isConnected || root.querySelector('.dk-issue-sheet')) return;
      const row = previous?.isConnected
        ? previous
        : root.querySelector<HTMLElement>('[data-issue-row="' + CSS.escape(id) + '"]');
      const target = row ?? root.querySelector<HTMLElement>('.dk-issues');
      const rail = root.querySelector<HTMLElement>('.dk-left .dk-rail');
      (target?.closest('[inert]') ? rail : target)?.focus({ preventScroll: true });
    });
  }

  return (
    <div className="dk-issue-overlay">
      <button tabIndex={-1} aria-label="返回中栏" className="dk-issue-veil" onClick={close} />
      <section ref={sheet} className="dk-issue-sheet" role="dialog" aria-label="Issue 详情" tabIndex={-1}>
        <header className="dk-head">
          Issue
          <button aria-label="关闭抽屉" title="关闭抽屉，保留未保存的输入" onClick={close}>
            <X size={18} />
          </button>
        </header>
        <div className="dk-scroll" key={id}>
          <div className="dk-issue-body">
            <ReadNotice query={query} name={query.isFetchNextPageError ? '更早的 Issue 动态' : 'Issue 详情'} />
            {data && (
              <>
                <IssueContent data={data} scope={scope} onTag={onTag} onVisit={visit} />
                <h3 className="dk-h">动态</h3>
                <MoreIssues query={query} earlier />
                <IssueHistory activities={data.activities} scope={scope} onVisit={visit} />
                <CommentBox id={id} />
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

interface DialogActions {
  mention?: () => void;
  view: (issueId: string, files: FileRef[], index: number) => void;
  menu: RefObject<(() => void) | null>;
}
type ContentProps = ScopeProps & { data: DeckIssueResponse; onVisit: VisitIssue } & (
    | { onTag: IssueDrawerProps['onTag']; dialog?: never }
    | { dialog: DialogActions; onTag?: never }
  );
export function IssueContent({ data, scope, onTag, onVisit, dialog }: ContentProps) {
  const { issue, activities } = data;
  const { edit, slot } = useIssueEdit(issue.id);
  const [first, setFirst] = useState<EditField | null>(null);
  const action = useIssueAction(issue);
  const tag = issueTag(issue);
  const active = tag?.openCoordinators ?? [];
  const status = tag ? (active.length ? '在做' : '没开工') : stateName(issue.state);
  const closed = closure(issue, activities);
  const attachments = (
    <>
      <dt>附件</dt>
      <dd>
        <IssueFiles issue={issue} view={dialog?.view} />
        <button onClick={() => start('attachments')}>加附件</button>
      </dd>
    </>
  );
  function start(field: EditField) {
    setFirst(field);
    slot.set(beginEdit(issue));
  }
  return (
    <>
      <div className="dk-issue-words">
        {!dialog && (
          <p className="dk-issue-meta">
            {issue.projectName} #{issue.number} · {status}
            {issue.planned && ' · 准备做'}
          </p>
        )}
        {edit ? (
          <IssueEditor issue={issue} draft={edit} slot={slot} first={first} busy={action.busy} />
        ) : (
          <>
            <button className="dk-issue-title" aria-label="编辑标题" onClick={() => start('title')}>
              {issue.title}
            </button>
            <button className="dk-issue-description" aria-label="编辑描述" onClick={() => start('description')}>
              {issue.description.trim() ? issue.description : <span>没有描述，点这里写</span>}
            </button>
          </>
        )}
      </div>
      <aside className="dk-issue-side" aria-label="操作和信息">
        <div className="dk-issue-buttons">
          {dialog?.mention && (
            <button
              className="dk-issue-primary"
              title="关掉弹窗，把编号写进给 Coordinator 的输入框"
              onClick={dialog.mention}
            >
              <CornerDownLeft size={14} />
              在输入框里提到 #{issue.number}
            </button>
          )}
          {tag ? (
            <>
              {onTag && (
                <button className="dk-issue-primary" onClick={() => onTag(tag)}>
                  <Play size={14} />
                  开工
                </button>
              )}
              <button disabled={action.busy} onClick={() => action.change('planned')}>
                <Flag size={14} fill={issue.planned ? 'currentColor' : 'none'} />
                {planLabel(issue.planned)}
              </button>
              <CloseChoices issue={issue} action={action} dialog={dialog} />
            </>
          ) : (
            <button disabled={action.busy} onClick={() => action.change('open')}>
              重新打开
            </button>
          )}
        </div>
        <IssueWriteNotice action={action} />
        {!tag && (
          <p className="dk-issue-note">
            {closed && (
              <>
                <IssueAuthor by={closed.by} scope={scope} /> 将 Issue 标为「{stateName(issue.state)}」
              </>
            )}
            {!closed && <>Issue 已标为「{stateName(issue.state)}」</>}
            {issue.endedAt && ' · ' + formatFull(issue.endedAt)}。{executionNote(issue.execution, false)}
          </p>
        )}
        {!dialog && active.length > 0 && <Working coordinators={active} scope={scope} />}
        <dl className="dk-issue-info">
          <dt>来源</dt>
          <dd>
            {issue.creator?.type === 'user' ? '你记的' : <IssueAuthor by={issue.creator} scope={scope} />}
            {dialog && <time>{formatFull(issue.createdAt)}</time>}
          </dd>
          {dialog && active.length > 0 && (
            <>
              <dt>在做</dt>
              <dd>
                <Working coordinators={active} scope={scope} />
              </dd>
            </>
          )}
          {!edit && (
            <>
              {!dialog && attachments}
              <dt>依赖</dt>
              <dd>
                {issue.dependencies.map((d) => (
                  <button key={d.id} className="dk-issue-ref" onClick={() => onVisit(d)}>
                    {'#' + d.number + ' ' + d.title + ' · ' + stateName(d.state)}
                  </button>
                ))}
                <button onClick={() => start('dependencies')}>加依赖</button>
              </dd>
              {dialog && attachments}
            </>
          )}
          {hasExecution(issue.execution) && (
            <>
              <dt>执行</dt>
              <dd>会话和排队在 Signal Box 里看</dd>
            </>
          )}
        </dl>
      </aside>
    </>
  );
}

function Working({ coordinators, scope }: ScopeProps & { coordinators: DeckCoordinatorRef[] }) {
  return (
    <div className="dk-issue-working">
      在做（开工时记下的，不保证它此刻还在碰这个 Issue）
      {coordinators.map((c) => {
        const { icon, text } = coordinatorStatus(c);
        return (
          <Link key={c.id} {...deckCoordinatorLink(c.id, scope)}>
            <span aria-hidden className={'si si-' + icon} />
            <span>{c.title ?? '新的 Coordinator'}</span>
            <span data-status={icon}>{text}</span>
          </Link>
        );
      })}
    </div>
  );
}

function CloseChoices({
  issue,
  action,
  dialog,
}: {
  dialog?: DialogActions;
  issue: DeckIssueDetail;
  action: ReturnType<typeof useIssueAction>;
}) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    function outside(e: PointerEvent) {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  // Radix handles Escape in capture phase before the menu gets a keydown.
  const menu = dialog?.menu;
  useLayoutEffect(() => {
    if (!open || !menu) return;
    menu.current = () => {
      setOpen(false);
      toggle.current?.focus();
    };
    return () => {
      menu.current = null;
    };
  }, [open, menu]);

  function select(state: 'done' | 'dropped') {
    setOpen(false);
    toggle.current?.focus();
    action.change(state);
  }
  return (
    <div
      ref={root}
      className="dk-issue-close"
      onKeyDown={(e) => {
        if (open && drawerEscape(e.nativeEvent)) {
          e.preventDefault();
          e.stopPropagation();
          setOpen(false);
          toggle.current?.focus();
        }
      }}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={toggle}
        disabled={action.busy}
        aria-expanded={open}
        onClick={(e) => {
          e.currentTarget.focus({ preventScroll: true });
          setOpen(!open);
        }}
      >
        关掉
        <ChevronDown size={13} />
      </button>
      {open && (
        <div role="group" aria-label="关掉 Issue" className="dk-issue-choices">
          <p>{executionNote(issue.execution, true)}</p>
          <button disabled={action.busy} aria-label="做完了" onClick={() => select('done')}>
            做完了<small>标成 done</small>
          </button>
          <button disabled={action.busy} aria-label="不做了" onClick={() => select('dropped')}>
            不做了<small>标成 dropped，误建的也这样关</small>
          </button>
        </div>
      )}
    </div>
  );
}

function IssueFiles({ issue, view }: { issue: DeckIssueDetail; view?: DialogActions['view'] }) {
  const [opened, setOpened] = useState<string>();
  const refs = issue.attachments.map(attachmentRef);
  const viewable = refs.filter(opensInViewer);
  const index = viewable.findIndex((f) => f.id === opened);
  return (
    <>
      {refs.map((file) => (
        <FileChip
          key={file.id}
          issueId={issue.id}
          file={file}
          className="dk-issue-file"
          label={'查看附件 ' + file.name}
          onOpen={() => (view ? view(issue.id, viewable, viewable.indexOf(file)) : setOpened(file.id))}
        >
          <Paperclip size={14} />
          <span>{file.name}</span>
        </FileChip>
      ))}
      {index >= 0 && (
        <FileDialog
          issueId={issue.id}
          files={viewable}
          index={index}
          onIndex={(i) => setOpened(viewable[i]?.id)}
          onClose={() => setOpened(undefined)}
        />
      )}
    </>
  );
}
