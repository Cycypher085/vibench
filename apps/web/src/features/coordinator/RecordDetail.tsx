import { useCoordinatorTask } from '@/app/coordinator-queries.ts';
import { useParams } from 'react-router';
import { ArrowUpRight } from 'lucide-react';
import { DetailDialog } from './DetailDialog.tsx';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import type { CoordinatorDecision, CoordinatorFlag, CoordinatorTaskVNext } from '@/lib/api/types.ts';
import { storedId } from '@/lib/coordinator-artifacts.ts';
import { answerWords, cancelWords, closedWords } from '@/lib/coordinator-question.ts';
import { latestNote, stateWords } from '@/lib/coordinator-work.ts';
import { formatFull } from '@/lib/format.ts';
import type { CoordinatorWork } from './CoordinatorWorkPage.tsx';
import { taskWords } from './parts.tsx';
import type { MobileWork } from './use-mobile-work.ts';

type Row = CoordinatorDecision | CoordinatorFlag | CoordinatorTaskVNext;
type Entry = { kind: 'Decision' | 'Flag' | 'Task'; row: Row; title: string; summary: string; status: string };

function recordIndex({ tasks, flags, decisions }: Pick<CoordinatorWork, 'tasks' | 'flags' | 'decisions'>) {
  const index = new Map<string, Entry>();
  for (const row of tasks)
    index.set(`T${row.n}`, {
      kind: 'Task',
      row,
      title: row.title,
      summary: row.summary || latestNote(row) || taskWords(row.status),
      status: taskWords(row.status),
    });
  for (const row of flags)
    index.set(`F${row.n}`, {
      kind: 'Flag',
      row,
      title: row.title,
      summary: row.impact || row.state || '',
      status: row.status === 'closed' ? '已关闭' : row.blocking ? '挡着工作' : '未关闭',
    });
  for (const row of decisions)
    index.set(`D${row.n}`, {
      kind: 'Decision',
      row,
      title: row.chose,
      summary: row.why,
      status: row.by === 'user' ? '你决定的' : row.by === 'router' ? 'Coordinator 决定的' : row.by,
    });
  return index;
}

// Only keep the ID. New notes, answers and changed states come from the latest overview.
export function useRecordDetails(
  work: CoordinatorWork,
  mobile: MobileWork | undefined,
  onWorker: (name: string) => void,
) {
  const { tasks, flags, decisions } = work;
  const previews = useMemo(() => recordIndex({ tasks, flags, decisions }), [tasks, flags, decisions]);
  const [selection, setSelection] = useState<{ id: string; phone: boolean; opener: HTMLElement | null } | null>(null);
  const back = useRef<(() => void) | null>(null);
  const layer = mobile?.layer;
  useEffect(() => {
    if (!mobile) return;
    // The close function from before open() has no layer to pop on a bare Thread.
    if (layer === 'record') back.current = mobile.close;
    else if (back.current) {
      back.current = null;
      setSelection(null);
    }
  }, [layer]);
  const open = (key: string) => {
    setSelection({
      id: key,
      phone: !!mobile,
      opener: document.activeElement instanceof HTMLElement ? document.activeElement : null,
    });
    mobile?.open('record');
  };
  const close = () => {
    // Keep the dialog until the navigation completes. Otherwise the missing-record
    // fallback briefly covers the previous surface and intercepts its next tap.
    if (mobile && layer === 'record') return mobile.close();
    back.current?.();
    back.current = null;
    setSelection(null);
  };
  const visit = (name: string) => {
    if (mobile && layer === 'record') {
      mobile.workerPanel(name, undefined, true);
    } else {
      close();
      onWorker(name);
    }
  };
  // Opening also waits for its history entry. Escape must never close the surface below it.
  const shown = mobile && selection?.phone && layer !== 'record' ? null : selection;
  const item = shown && previews.get(shown.id);
  const dialog =
    shown && item ? (
      <RecordDialog id={shown.id} item={item} close={close} opener={shown.opener}>
        <RecordBody
          work={work}
          row={item.row}
          index={previews}
          select={(id) => setSelection({ ...shown, id })}
          visit={visit}
        />
      </RecordDialog>
    ) : layer === 'record' ? (
      <button type="button" className="mob-sheet" onClick={mobile?.close}>
        详情已关闭，返回上一页
      </button>
    ) : null;
  return { links: { phone: !!mobile, previews, open }, dialog };
}

function RecordDialog({
  id,
  item,
  close,
  opener,
  children,
}: {
  id: string;
  item: Entry;
  close: () => void;
  opener: HTMLElement | null;
  children: ReactNode;
}) {
  return (
    <DetailDialog
      title={item.kind + ' ' + id}
      close={close}
      opener={opener}
      status={<span className="text-[13px] text-neutral-500 dark:text-neutral-400">{item.status}</span>}
    >
      <div
        key={id}
        className="min-h-0 space-y-4 overflow-y-auto overscroll-contain p-5 text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]"
      >
        <h3 className="text-[17px] leading-snug font-semibold">{item.title}</h3>
        {children}
        <p className="border-t border-neutral-200 pt-3 text-xs text-neutral-500 dark:border-neutral-700 dark:text-neutral-400">
          记录于 {formatFull(item.row.createdAt)}
        </p>
      </div>
    </DetailDialog>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section>
      <h4 className="mb-1 text-[13px] font-medium text-neutral-500 dark:text-neutral-400">{label}</h4>
      {children}
    </section>
  );
}

function RecordBody({
  work,
  row,
  index,
  select,
  visit,
}: {
  work: CoordinatorWork;
  row: Row;
  index: ReadonlyMap<string, Entry>;
  select: (id: string) => void;
  visit: (name: string) => void;
}) {
  const links = (label: string, ids: string[]) =>
    ids.length > 0 && (
      <Field label={label}>
        {ids.map((id) => {
          const target = index.get(id);
          return target ? (
            <button
              key={id}
              type="button"
              className="block py-1 text-left text-blue-600 hover:underline dark:text-blue-300"
              onClick={() => select(id)}
            >
              {id} · {target.title}
            </button>
          ) : (
            <span className="mr-3" key={id}>
              {storedId(id)}
            </span>
          );
        })}
      </Field>
    );
  if ('dependsOn' in row) {
    return <TaskBody row={row} work={work} links={links} visit={visit} />;
  }
  const questions = work.questions.filter((q) => row.links.includes(`Q${q.n}`));
  return (
    <>
      {'chose' in row ? (
        <Field label="原因">{row.why}</Field>
      ) : (
        <>
          {row.impact && <Field label="影响">{row.impact}</Field>}
          {row.state && <Field label="当前情况">{row.state}</Field>}
          {row.blocking && row.status === 'open' && row.blockingSince && (
            <Field label="开始阻塞">{formatFull(row.blockingSince)}</Field>
          )}
        </>
      )}
      {questions.length > 0 && (
        <Field label="关联问题">
          <div className="space-y-2">
            {questions.map((q) => (
              <div key={q.n} className="rounded-lg bg-neutral-100 px-3 py-2 dark:bg-neutral-700">
                <p className="font-medium">
                  Q{q.n} · {q.question}
                </p>
                {q.impact && <p>{q.impact}</p>}
                <p className="mt-1 text-neutral-600 dark:text-neutral-300">
                  {q.answer
                    ? `你的回答 · ${answerWords(q, q.answer)}`
                    : (closedWords(q, work.life.state === 'ended') ?? '等你回答')}
                  {cancelWords(q) && ` · ${cancelWords(q)}`}
                </p>
              </div>
            ))}
          </div>
        </Field>
      )}
      {links(
        '关联',
        row.links.filter((id) => !questions.some((q) => id === `Q${q.n}`)),
      )}
    </>
  );
}

function TaskBody({
  row,
  work,
  links,
  visit,
}: {
  row: CoordinatorTaskVNext;
  work: CoordinatorWork;
  links: (label: string, ids: string[]) => ReactNode;
  visit: (name: string) => void;
}) {
  const { coordinatorId = '' } = useParams();
  const { data, error, refetch, isFetching } = useCoordinatorTask(coordinatorId, row);
  const notes = data?.notes ?? (row.latestNote ? [row.latestNote] : []);
  const blockers = work.flags.filter(
    (flag) => flag.blocking && flag.status === 'open' && flag.links.includes(`T${row.n}`),
  );
  return (
    <>
      {data?.content && <p>{data.content}</p>}
      {!data && !error && <p role="status">正在读取正文</p>}
      {error && (
        <div role="alert">
          读取 Task 正文失败，{error.message}
          <button
            className="ml-2 text-blue-600 hover:underline dark:text-blue-300"
            type="button"
            disabled={isFetching}
            onClick={() => void refetch()}
          >
            重试
          </button>
        </div>
      )}
      {row.droppedReason && <Field label="不做的原因">{row.droppedReason}</Field>}
      {row.workers.length > 0 && (
        <Field label="Worker">
          {row.workers.map((name) => {
            const worker = work.workers.find((each) => each.name === name);
            return worker ? (
              <button
                key={name}
                type="button"
                className="flex min-h-10 w-full items-center gap-2 rounded-lg bg-neutral-100 px-3 py-2 text-left dark:bg-neutral-700"
                onClick={() => visit(name)}
              >
                <span className="flex-1 font-medium text-blue-600 dark:text-blue-300">{name}</span>
                <span className="text-xs">{stateWords(worker)}</span>
                <ArrowUpRight size={15} />
              </button>
            ) : (
              <span key={name}>{name}</span>
            );
          })}
        </Field>
      )}
      {row.parent !== null && links('上级 Task', [`T${row.parent}`])}
      {links(
        '依赖',
        row.dependsOn.map((n) => `T${n}`),
      )}
      {links(
        '挡着工作的 Flag',
        blockers.map(({ n }) => `F${n}`),
      )}
      {notes.length > 0 && (
        <Field label="进展">
          <ol className="space-y-2">
            {notes.toReversed().map(({ by, at, text }, i) => (
              <li key={i}>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  {by ?? 'Coordinator'} · {formatFull(at)}
                </p>
                {text}
              </li>
            ))}
          </ol>
        </Field>
      )}
    </>
  );
}
