import { useLayoutEffect, useRef, useState } from 'react';
import { CircleCheck, MessageSquare, NotebookPen, Play, Square } from 'lucide-react';
import { Link } from 'react-router';
import { useDeckDraft } from '@/app/queries.ts';
import { sync } from '@/app/runtime.ts';
import { Prose } from '@/components/Prose.tsx';
import type { DeckActivity, DeckIssueDetail } from '@/lib/api/types.ts';
import { authorName } from '@/lib/coordinator-author.ts';
import { type IssueComment, commentEnter, keepSubmission, restoreComment, submitDraft } from '@/lib/deck-issue-edit.ts';
import { drawerEvent } from '@/lib/deck-issues.ts';
import { checkIssueComment } from '@/lib/forms.ts';
import { formatFull } from '@/lib/format.ts';
import { deckCoordinatorLink } from './coordinator-link.ts';
import type { ScopeProps, VisitIssue } from './sections.ts';

export function IssueAuthor({ by, scope }: ScopeProps & { by: DeckIssueDetail['creator'] }) {
  switch (by?.type) {
    case 'user':
      return <>你</>;
    case 'coordinator':
      return <Link {...deckCoordinatorLink(by.coordinatorId, scope)}>{authorName(by)}</Link>;
    case 'agent':
      return (
        <>
          #{by.issueNumber} 的会话「{by.sessionName}」
        </>
      );
    case 'client':
      return <>命令行客户端「{by.name}」</>;
    default:
      return <>没有来源记录</>;
  }
}

export function IssueHistory({
  activities,
  scope,
  target,
  coordinatorId,
  onVisit,
  onWorker,
}: ScopeProps & {
  activities: DeckActivity[];
  target?: string;
  coordinatorId?: string;
  onVisit: VisitIssue;
  onWorker?: (name: string) => void;
}) {
  return (
    <ol aria-label="动态">
      {activities.map((a) => {
        const item = drawerEvent(a);
        if (!item) return null;
        const { coordinator, createdIssue, by, body } = item;
        const Icon =
          a.kind === 'comment'
            ? MessageSquare
            : a.kind === 'coordinator_started'
              ? Play
              : a.kind === 'coordinator_ended'
                ? Square
                : a.kind === 'state_changed'
                  ? CircleCheck
                  : NotebookPen;
        const time = formatFull(a.createdAt);
        const worker =
          body !== undefined && by?.type === 'coordinator' && by.coordinatorId === coordinatorId ? by.worker : null;
        return (
          <li className="dk-issue-event" data-target={target === a.id || undefined} key={a.id}>
            <Icon size={15} aria-hidden />
            <div>
              {by && (
                <strong>
                  {worker && onWorker ? (
                    <button className="dk-issue-author" onClick={() => onWorker(worker)}>
                      {worker}
                    </button>
                  ) : (
                    <IssueAuthor by={by} scope={scope} />
                  )}{' '}
                </strong>
              )}
              {coordinator && (
                <>
                  Coordinator「
                  <Link {...deckCoordinatorLink(coordinator.coordinatorId, scope)}>
                    {coordinator.title ?? '新的 Coordinator'}
                  </Link>
                  」
                </>
              )}
              {item.text}
              {createdIssue && (
                <>
                  {' '}
                  <button
                    className="dk-issue-ref"
                    onClick={() => onVisit({ id: createdIssue.issueId, number: createdIssue.issueNumber })}
                  >
                    #{createdIssue.issueNumber} {createdIssue.title}
                  </button>
                </>
              )}
              {body !== undefined && <CommentText text={body} selected={target === a.id} />}
            </div>
            <time dateTime={a.createdAt} title={time}>
              {time.slice(5, 16)}
            </time>
          </li>
        );
      })}
    </ol>
  );
}

function CommentText({ text, selected }: { text: string; selected: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(selected);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const body = ref.current!;
    const measure = () => setLong(body.scrollHeight > parseFloat(getComputedStyle(body).lineHeight) * 6 + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(body);
    return () => observer.disconnect();
  }, [text]);
  return (
    <>
      <div ref={ref} className={'dk-issue-text' + (expanded ? '' : ' dk-issue-cut')} data-long={long || undefined}>
        <Prose text={text} />
      </div>
      {long && (
        <button className="dk-issue-more" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? '收起' : '展开全文'}
        </button>
      )}
    </>
  );
}

export function CommentBox({ id }: { id: string }) {
  const key = JSON.stringify(['deck', sync.deck.identity, 'comment', id]);
  const [draft, slot] = useDeckDraft<IssueComment>('comment', id, {
    key,
    keep: keepSubmission,
    restore: restoreComment,
  });
  const text = draft?.text ?? '';
  const check = checkIssueComment(text, { optional: false });
  const blocked = draft?.pending || draft?.unknown;
  function send() {
    if (!draft || !check.ok || blocked) return;
    void submitDraft(slot, draft, () => sync.deck.comment(id, { text }));
  }
  return (
    <>
      <div className="dk-issue-comment">
        <textarea
          aria-label="写评论"
          rows={2}
          placeholder="写评论，回车发出"
          value={text}
          readOnly={blocked}
          onChange={(e) => slot.set(e.target.value ? { text: e.target.value } : undefined)}
          onKeyDown={(e) => {
            if (!commentEnter(e.nativeEvent)) return;
            e.preventDefault();
            send();
          }}
        />
        {draft && (
          <div>
            <span>Shift + 回车换行</span>
            <button disabled={blocked || !check.ok} onClick={send}>
              {draft.pending ? '正在发送…' : '发送评论'}
            </button>
          </div>
        )}
      </div>
      {(draft?.problem || check.hint) && (
        <p role="alert" className="dk-issue-error">
          {draft?.problem ?? check.hint}
        </p>
      )}
      {draft?.unknown && (
        <div className="dk-issue-buttons">
          <button onClick={() => slot.set(undefined)}>已在动态中看到，清除草稿</button>
          <button onClick={() => slot.set({ text })}>已核对，继续编辑</button>
        </div>
      )}
    </>
  );
}
