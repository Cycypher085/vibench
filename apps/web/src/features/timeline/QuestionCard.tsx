import { cn } from 'cn';
import { ChevronDown } from 'lucide-react';
import { useContext, useEffect, useId, useMemo, useState } from 'react';
import { Lamp } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import type { RequestItem } from '@/lib/api/types.ts';
import { COPY_FAILED, copyText } from '@/lib/copy-text.ts';
import { type AnsweredQuestion, cardView, draftText, submissionDraft, type Question } from '@/lib/question.ts';
import { Row, SessionReadOnly } from './parts.tsx';
import { drafts, QuestionForm } from './QuestionForm.tsx';
import { CardHead, Mark, NOTE, OwnWords, QuestionTitle } from './QuestionParts.tsx';
import { RequestEntry } from './RequestEntry.tsx';

/**
 * claude's question (AskUserQuestion) on the register. While it waits it is a small panel of
 * push buttons the user answers from; afterwards it is a record of what was asked and answered.
 * A question of a shape the card does not know is shown read-only, as the request came; so is one
 * still waiting in a session that can only be read (SessionReadOnly), saying why.
 */
export function QuestionCard({ item, time }: { item: RequestItem; time?: string }) {
  const readOnly = useContext(SessionReadOnly);
  const view = useMemo(() => cardView(item, readOnly), [item, readOnly]);
  const { sessionId, requestId } = item;
  // Cancellation is not delivery: keep unsent input available as a read-only draft.
  useEffect(() => {
    if (item.state === 'answered') drafts.clear({ sessionId, requestId });
  }, [item.state, sessionId, requestId]);

  switch (view.kind) {
    case 'form':
      return <QuestionForm key={requestId} item={item} questions={view.questions} time={time} />;
    case 'answered':
      return <AnsweredCard item={item} questions={view.questions} comment={view.comment} time={time} />;
    case 'closed':
      return (
        <ClosedCard
          item={item}
          questions={view.questions}
          readOnlyNote={view.readOnlyNote}
          plate={view.plate}
          note={view.note}
          time={time}
        />
      );
    case 'unknown':
      return <RequestEntry item={item} time={time} />;
  }
}

/** A ruled line of the answered card: the number's column, then the rest. */
const LINE = 'grid grid-cols-[1.25rem_1fr] gap-x-2 py-3';
/** claude's tag for a question, the title of its line. */
const LINE_TITLE = 'text-[0.9375rem] leading-snug font-bold wrap-anywhere';
/** The answer is set smaller than the title it stands under. */
const SMALL_WORDS = 'text-[0.8125rem]';

/**
 * A summary of what was asked and answered. The questions are ruled apart like register lines,
 * each led by its number on a plate with claude's tag as its title, the question and the answer
 * set smaller below it.
 */
function AnsweredCard({
  item,
  questions,
  comment,
  time,
}: {
  item: RequestItem;
  questions: AnsweredQuestion[];
  comment: string | undefined;
  time?: string;
}) {
  return (
    <Row node={<Lamp tone="off" />} time={time}>
      <CardHead title="Agent 问了你" count={questions.length} state={item.state} />
      <ol className="mt-2 divide-y divide-rule border-y border-rule">
        {questions.map((answered, index) => (
          <AnsweredLine key={index} answered={answered} number={index + 1} />
        ))}
        {comment !== undefined && (
          <li className={LINE}>
            <span aria-hidden />
            <div className="min-w-0">
              <h3 className={LINE_TITLE}>整体想法</h3>
              <OwnWords className={cn(SMALL_WORDS, 'mt-2')}>{comment}</OwnWords>
              <p className={cn(NOTE, 'mt-2')}>
                写了整体想法，这次提问没有按选项继续：Agent 收到的是你的想法和上面的回答。
              </p>
            </div>
          </li>
        )}
      </ol>
    </Row>
  );
}

/** One question of the summary. What was chosen shows; all the options only when opened. */
function AnsweredLine({ answered, number }: { answered: AnsweredQuestion; number: number }) {
  const [open, setOpen] = useState(false);
  const answerId = useId();
  const { header, question, options } = answered.question;
  return (
    <li className={LINE}>
      <span className="mt-px grid h-5 min-w-5 place-items-center rounded-sm bg-plate px-1 text-xs leading-none font-bold text-plate-ink tabular">
        {number}
      </span>
      <div className="min-w-0">
        <div className="flex items-start gap-2">
          <h3 className={cn(LINE_TITLE, 'min-w-0 flex-1')}>{header ?? question}</h3>
          {options.length > 0 && (
            <button
              type="button"
              onClick={() => setOpen((value) => !value)}
              aria-expanded={open}
              aria-controls={answerId}
              aria-label={`第 ${number} 题的全部选项`}
              className="-my-2 -mr-1.5 flex h-9 shrink-0 items-center gap-1 rounded-md px-1.5 text-[0.8125rem] text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              全部选项
              <ChevronDown aria-hidden className={cn('size-4 transition-transform', open && 'rotate-180')} />
            </button>
          )}
        </div>
        {header && <p className={cn(NOTE, 'mt-1 wrap-anywhere')}>{question}</p>}
        <div id={answerId} className="mt-2 space-y-1.5">
          {open ? <AllOptions answered={answered} /> : <Chosen answered={answered} />}
        </div>
      </div>
    </li>
  );
}

/** What was answered: the chosen options, the user's own answer, or nothing. */
function Chosen({ answered }: { answered: AnsweredQuestion }) {
  if (!answered.answered) return <p className={NOTE}>未回答</p>;
  return (
    <>
      {answered.labels.map((label) => (
        <p key={label} className="flex items-start gap-2 text-sm leading-snug font-semibold">
          <Mark several={answered.question.multiSelect} chosen />
          <span className="min-w-0 wrap-anywhere">{label}</span>
        </p>
      ))}
      {answered.custom !== undefined && (
        <div>
          <div className="text-xs font-bold text-muted-foreground">自己输入</div>
          <OwnWords className={SMALL_WORDS}>{answered.custom}</OwnWords>
        </div>
      )}
    </>
  );
}

/**
 * Every option as claude offered it, with its description: the chosen ones in ink with their mark
 * filled, the others faded. The user's own answer comes last, where 自己输入 stood on the card.
 */
function AllOptions({ answered }: { answered: AnsweredQuestion }) {
  const { options, multiSelect } = answered.question;
  return (
    <>
      <ul className="space-y-2.5">
        {options.map((option) => {
          const chosen = answered.labels.includes(option.label);
          return (
            <li key={option.label} className={cn('flex items-start gap-2', !chosen && 'text-muted-foreground')}>
              <Mark several={multiSelect} chosen={chosen} />
              <div className="min-w-0 flex-1">
                <p className="text-sm leading-snug font-semibold">
                  {chosen && <span className="sr-only">选了：</span>}
                  <span className="wrap-anywhere">{option.label}</span>
                </p>
                {option.description && (
                  <p className={cn(SMALL_WORDS, 'mt-0.5 leading-relaxed wrap-anywhere')}>{option.description}</p>
                )}
              </div>
            </li>
          );
        })}
        {answered.custom !== undefined && (
          <li className="flex items-start gap-2">
            <Mark several={multiSelect} chosen />
            <div className="min-w-0 flex-1">
              <p className="text-sm leading-snug font-semibold">自己输入</p>
              <OwnWords className={SMALL_WORDS}>{answered.custom}</OwnWords>
            </div>
          </li>
        )}
      </ul>
      {!answered.answered && <p className={NOTE}>未回答</p>}
    </>
  );
}

/**
 * Cancelled, in a state the web cannot say more about, or waiting in a session that can only be read
 * (`readOnlyNote` says why): the questions as they were asked.
 */
function ClosedCard({
  item,
  questions,
  readOnlyNote,
  plate,
  note,
  time,
}: {
  item: RequestItem;
  questions: Question[];
  readOnlyNote?: string;
  plate?: string;
  note?: string;
  time?: string;
}) {
  return (
    <Row node={<Lamp tone="off" />} time={time}>
      <CardHead title="Agent 问了你" state={item.state} plate={plate} readOnly={readOnlyNote !== undefined} />
      {note && <p className={cn(NOTE, 'my-3')}>{note}</p>}
      <UnsentDraft item={item} questions={questions} readOnlyNote={readOnlyNote} />
      <div className="space-y-4">
        {questions.map((question, index) => (
          <div key={index}>
            <QuestionTitle question={question} number={index + 1} total={questions.length} showKind />
            <ol className="mt-1.5 divide-y divide-rule border-y border-rule">
              {question.options.map((option) => (
                <li key={option.label} className="py-1.5">
                  <span className="block text-sm font-semibold wrap-anywhere">{option.label}</span>
                  {option.description && (
                    <span className="block text-[0.8125rem] leading-relaxed wrap-anywhere text-muted-foreground">
                      {option.description}
                    </span>
                  )}
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
      {item.state !== 'cancelled' && (
        <p className={cn(NOTE, 'mt-3')}>
          {readOnlyNote ??
            (item.state === 'answered'
              ? item.answer === undefined
                ? '回答已送到 Agent，内容没有保存下来（回答送到时 Server 正在重启）。'
                : '已经回答。回答的内容这个版本的页面读不出来。'
              : '这个提问已经不在等待，不能在这里回答。')}
        </p>
      )}
    </Row>
  );
}

export function UnsentDraft({
  item,
  questions,
  readOnlyNote,
}: {
  item: RequestItem;
  questions: Question[];
  readOnlyNote?: string;
}) {
  const [draft] = useState(() => drafts.load(item, questions) ?? submissionDraft(questions, item.submission));
  const text = draft ? draftText(questions, draft) : '';
  const [copyStatus, setCopyStatus] = useState('');
  async function copyDraft() {
    try {
      await copyText(text);
      setCopyStatus('已复制');
    } catch {
      setCopyStatus(COPY_FAILED);
    }
  }
  return (
    <>
      {item.state !== 'answered' && text !== '' && (
        <section aria-label="未发送的草稿" className="my-4 border-y border-rule py-3">
          <h3 className={LINE_TITLE}>未发送的草稿</h3>
          <OwnWords className="mt-2 select-text">{text}</OwnWords>
          <p className={cn(NOTE, 'my-2')}>
            {readOnlyNote
              ? '这条会话不能再发消息，可复制后在新建会话里发送。'
              : '如仍需补充，请复制后在当前消息框发送。'}
          </p>
          <Button type="button" variant="secondary" onClick={copyDraft}>
            复制草稿
          </Button>
          <p role="status" className={NOTE}>
            {copyStatus}
          </p>
        </section>
      )}
    </>
  );
}
