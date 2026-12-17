import { isDeliveryUnknown, submitFailure } from '@/lib/delivery.ts';
import { useSessionClaudeBlocked } from '@/app/claude-guard.ts';
import { useIsMutating, useMutation } from '@tanstack/react-query';
import { mutationKeys } from '@/lib/mutation-keys.ts';
import { cn } from 'cn';
import { Check, ChevronRight, TriangleAlert } from 'lucide-react';
import { type FormEvent, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { api, sync } from '@/app/runtime.ts';
import { ApiFault, CautionBox, Lamp } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useMediaQuery, WIDE_SCREEN } from '@/components/use-media-query.ts';
import type { RequestItem } from '@/lib/api/types.ts';
import { ApiError } from '@/lib/api/client.ts';
import {
  type AnswerCheck,
  type AnswerDraft,
  answerInput,
  checkAnswer,
  deliveryUnresolved,
  emptyDraft,
  firstOpenTab,
  movesOn,
  type Question,
  type QuestionDraft,
  type QuestionProgress,
  questionProgress,
  reviewDraft,
  submitLabel,
  toggleCustom,
  toggleOption,
  writeComment,
  writeCustom,
} from '@/lib/question.ts';
import { tabQuestionDrafts } from '@/lib/question-draft.ts';
import { Row } from './parts.tsx';
import { Answer, CardHead, Mark, NOTE, QuestionTitle } from './QuestionParts.tsx';
import { endTop, restTop } from './resting.ts';

async function refreshQuestion(item: RequestItem, error: unknown) {
  if (
    !isDeliveryUnknown(error) &&
    (!(error instanceof ApiError) || !['request_not_pending', 'request_delivery_unresolved'].includes(error.code))
  )
    return;
  try {
    sync.storeItem(await api.getRequest(item.sessionId, item.requestId));
  } catch {
    // Leave the original error visible and keep the draft.
  }
}

/** Shared by the pending action, each question tab and the main session's compact row. */
export function CancelQuestion({ item }: { item: RequestItem }) {
  const { sessionId, requestId } = item;
  const mutationKey = mutationKeys.question(sessionId, requestId);
  const changing = useIsMutating({ mutationKey });
  const blocked = useSessionClaudeBlocked(sessionId);
  const cancel = useMutation({
    mutationKey,
    mutationFn: () => api.cancelRequest(sessionId, requestId),
    onSuccess: (current) => sync.storeItem(current),
    onError: (error) => refreshQuestion(item, error),
  });
  const unresolved = deliveryUnresolved(item);
  return (
    <div className="min-w-0">
      <Button
        type="button"
        variant="secondary"
        size="lg"
        disabled={changing > 0 || unresolved || (blocked && !item.detached)}
        onClick={() => cancel.mutate()}
      >
        {cancel.isPending ? '取消中…' : '取消'}
      </Button>
      {unresolved && <p className={NOTE}>上一次操作还没确认送达，暂时不能回答或取消。</p>}
      {cancel.error && (
        <ApiFault error={cancel.error} title={isDeliveryUnknown(cancel.error) ? '不确定送到没有' : '取消失败'} />
      )}
    </div>
  );
}

export const drafts = tabQuestionDrafts();

/** How long a choice stays in view before the card moves on to the next question. */
const MOVE_ON_MS = 260;

/** What the two layouts of the card work with. */
interface Filling {
  blocked: boolean;
  item: RequestItem;
  questions: Question[];
  draft: AnswerDraft;
  check: AnswerCheck;
  /** The answer is on its way: nothing can be changed. */
  sending: boolean;
  failure: unknown;
  onOption: (index: number, label: string) => void;
  onCustom: (index: number) => void;
  onWrite: (index: number, text: string) => void;
  onComment: (text: string) => void;
}

/**
 * The card while claude waits. On a wide screen the questions are listed one after the other; on
 * a phone each question has its own tab and the last tab sends, the way Claude Code asks in the
 * terminal. What is filled in is the same in both, so turning the phone loses nothing.
 */
export function QuestionForm({
  item,
  questions,
  time,
  bare = false,
  onTabShown,
}: {
  item: RequestItem;
  questions: Question[];
  time?: string;
  /** Without the register's row around it: the form alone, where the Workbench asks for the answer. */
  bare?: boolean;
  /** Another tab was shown: where the card lives moves to it. Without it the page is scrolled. */
  onTabShown?: (tab: number) => void;
}) {
  const { sessionId, requestId } = item;
  const blocked = useSessionClaudeBlocked(sessionId);
  const [draft, setDraft] = useState(() => drafts.load({ sessionId, requestId }, questions) ?? emptyDraft(questions));
  const [tab, setTab] = useState(() => firstOpenTab(questions, draft));
  const check = checkAnswer(questions, draft);
  const wide = useMediaQuery(WIDE_SCREEN);
  const tabbed = !wide && questions.length > 1;
  const movingOn = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => drafts.save({ sessionId, requestId }, draft), [draft, sessionId, requestId]);
  useEffect(() => () => clearTimeout(movingOn.current), []);

  // Another tab: a question is read from the card's top, the tab that sends is used at its end,
  // where the button is. The questions differ in length, so the page cannot stay where it was.
  const shownTab = useRef(tab);
  useLayoutEffect(() => {
    if (shownTab.current === tab) return;
    shownTab.current = tab;
    if (onTabShown) onTabShown(tab);
    else window.scrollTo({ top: tab >= questions.length ? endTop() : restTop() });
  }, [tab, questions.length, onTabShown]);

  const send = useMutation({
    mutationKey: mutationKeys.question(sessionId, requestId),
    mutationFn: () => api.answerRequest(sessionId, requestId, answerInput(questions, draft)),
    onSuccess: (answered) => sync.storeItem(answered),
    onError: (error) => refreshQuestion(item, error),
  });
  const changing = useIsMutating({ mutationKey: mutationKeys.question(sessionId, requestId) });
  const sending = changing > 0 || deliveryUnresolved(item);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (check.ok && !sending && !blocked) send.mutate();
  };

  const openTab = (index: number) => {
    clearTimeout(movingOn.current);
    setTab(index);
  };

  const filling: Filling = {
    blocked,
    item,
    questions,
    draft,
    check,
    sending,
    failure: send.error,
    onOption: (index, label) => {
      const next = toggleOption(draft, questions, index, label);
      setDraft(next);
      clearTimeout(movingOn.current);
      if (tabbed && movesOn(questions[index]!, next.questions[index]!)) {
        movingOn.current = setTimeout(() => openTab(index + 1), MOVE_ON_MS);
      }
    },
    onCustom: (index) => setDraft((held) => toggleCustom(held, questions, index)),
    onWrite: (index, text) => setDraft((held) => writeCustom(held, index, text)),
    onComment: (text) => setDraft((held) => writeComment(held, text)),
  };

  const form = (
    <form onSubmit={submit} aria-label="回答 Agent 的提问" data-waiting-question={bare ? undefined : ''} data-question-submission={tabbed && tab >= questions.length ? '' : undefined}>
      {!bare && <CardHead title="Agent 有问题要问你" state={item.state} />}
      {tabbed ? <Tabs filling={filling} tab={tab} onTab={openTab} /> : <Listed filling={filling} />}
    </form>
  );
  if (bare) return form;
  return (
    // Waiting on the user: it is their move.
    <Row node={<Lamp tone="ask" />} time={time} tint="waiting">
      {form}
    </Row>
  );
}

// ---- a wide screen: every question, one after the other ----

function Listed({ filling }: { filling: Filling }) {
  const { questions } = filling;
  return (
    <>
      <p className={cn(NOTE, 'mb-3')}>
        {questions.length > 1 ? `共 ${questions.length} 题，可以只答一部分。` : '点选一个选项，或者自己输入。'}
      </p>
      <div className="space-y-5">
        {questions.map((_, index) => (
          <Field key={index} filling={filling} index={index} />
        ))}
      </div>
      <div className="mt-5 border-t border-border pt-3">
        <Comment filling={filling} />
      </div>
      <Send filling={filling} />
    </>
  );
}

// ---- a phone: one question at a time ----

function Tabs({ filling, tab, onTab }: { filling: Filling; tab: number; onTab: (index: number) => void }) {
  const { questions, draft } = filling;
  const id = useId();
  const progress = questionProgress(questions, draft);
  const last = questions.length;
  const sendTab = tab >= last;
  return (
    <>
      <p className={cn(NOTE, 'mb-2')}>共 {questions.length} 题，一页一题，可以只答一部分。</p>
      <div
        role="tablist"
        aria-label="题目"
        className="grid overflow-hidden rounded-md border border-input bg-secondary"
        style={{ gridTemplateColumns: `repeat(${questions.length}, minmax(0, 1fr)) minmax(0, 1.4fr)` }}
      >
        {questions.map((question, index) => (
          <Tab
            key={index}
            id={`${id}-tab-${index}`}
            panel={`${id}-panel`}
            selected={tab === index}
            onSelect={() => onTab(index)}
            label={`第 ${index + 1} 题${question.header ? `：${question.header}` : ''}，${PROGRESS[progress[index]!]}`}
          >
            <span className="tabular">{index + 1}</span>
            <TabMark progress={progress[index]!} />
          </Tab>
        ))}
        <Tab
          id={`${id}-tab-${last}`}
          panel={`${id}-panel`}
          selected={sendTab}
          onSelect={() => onTab(last)}
          label="提交"
        >
          提交
        </Tab>
      </div>

      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${sendTab ? last : tab}`} className="mt-3">
        {sendTab ? (
          <SendPage filling={filling} onTab={onTab} />
        ) : (
          <>
            <Field key={tab} filling={filling} index={tab} />
            <div className="mt-4 flex gap-2">
              {tab > 0 && (
                <Button type="button" variant="secondary" size="lg" className="flex-1" onClick={() => onTab(tab - 1)}>
                  上一题
                </Button>
              )}
              <Button type="button" size="lg" className="flex-[1.4]" onClick={() => onTab(tab + 1)}>
                {tab + 1 === last ? '去提交' : '下一题'}
              </Button>
            </div>
            <div className="mt-2">
              <CancelQuestion item={filling.item} />
            </div>
          </>
        )}
      </div>
    </>
  );
}

const PROGRESS: Record<QuestionProgress, string> = { open: '没答', answered: '已答', invalid: '填的内容不能提交' };

/** A segment of the strip; the one shown is pressed in, like the segmented toggle. */
function Tab({
  id,
  panel,
  selected,
  onSelect,
  label,
  children,
}: {
  id: string;
  panel: string;
  selected: boolean;
  onSelect: () => void;
  label: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      id={id}
      aria-controls={panel}
      aria-selected={selected}
      aria-label={label}
      onClick={onSelect}
      className={cn(
        'flex h-11 min-w-0 items-center justify-center gap-1 border-l border-input text-sm font-semibold transition-colors duration-150 ease-out outline-none first:border-l-0 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
        selected ? 'pressed-in' : 'text-foreground hover:bg-card',
      )}
    >
      {children}
    </button>
  );
}

/** Beside the number: a check once answered, a warning when what is filled in cannot be sent. */
function TabMark({ progress }: { progress: QuestionProgress }) {
  if (progress === 'answered') return <Check aria-hidden className="size-3.5" strokeWidth={3} />;
  if (progress === 'invalid') return <TriangleAlert aria-hidden className="size-3.5" />;
  return null;
}

/** The last tab: the answers as they stand, the comment, and the button. */
function SendPage({ filling, onTab }: { filling: Filling; onTab: (index: number) => void }) {
  const { questions, draft } = filling;
  return (
    <>
      <div className="text-xs font-bold text-muted-foreground">你的回答</div>
      <ol className="mt-1 divide-y divide-border border-y border-border">
        {reviewDraft(questions, draft).map((answered, index) => (
          <li key={index} className="relative flex items-start gap-2 py-2">
            <span className="w-3 shrink-0 pt-px text-xs font-bold text-muted-foreground tabular">{index + 1}</span>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold wrap-anywhere">
                {answered.question.header ?? answered.question.question}
              </div>
              <Answer answered={answered} />
            </div>
            <ChevronRight aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            {/* The whole line goes back to its question. */}
            <button
              type="button"
              onClick={() => onTab(index)}
              aria-label={`回到第 ${index + 1} 题${answered.question.header ? `：${answered.question.header}` : ''}`}
              className="absolute inset-0 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </li>
        ))}
      </ol>
      <div className="mt-4">
        <Comment filling={filling} />
      </div>
      <Send filling={filling} />
    </>
  );
}

// ---- shared by both ----

function Field({ filling, index }: { filling: Filling; index: number }) {
  const { questions, draft, check, sending } = filling;
  return (
    <QuestionField
      question={questions[index]!}
      number={index + 1}
      total={questions.length}
      held={draft.questions[index]!}
      invalid={check.invalid.includes(index) ? check.hint : undefined}
      disabled={sending}
      onOption={(label) => filling.onOption(index, label)}
      onCustom={() => filling.onCustom(index)}
      onWrite={(text) => filling.onWrite(index, text)}
    />
  );
}

function Comment({ filling }: { filling: Filling }) {
  const { draft, check, sending } = filling;
  const id = useId();
  return (
    <>
      <label htmlFor={id} className="flex items-baseline gap-2 text-xs font-bold text-muted-foreground">
        整体想法
        <span className="font-normal">可不填</span>
      </label>
      <p className={cn(NOTE, 'mt-0.5 mb-1.5')}>这些问题都不合适，或者想先说点别的，写在这里。</p>
      <Textarea
        id={id}
        rows={2}
        className="min-h-[4.25rem] resize-none"
        placeholder="写给 Agent，原样发送"
        value={draft.comment}
        onChange={(event) => filling.onComment(event.target.value)}
        disabled={sending}
        aria-invalid={check.invalid.includes('comment') || undefined}
      />
      {check.withComment && (
        <Caution>写了整体想法，这次提问就不按选项继续：Agent 会收到你的想法和已选的答案，先回应你的想法。</Caution>
      )}
    </>
  );
}

/** Why the card cannot be sent or was not, the button, and what happens to the questions left open. */
function Send({ filling }: { filling: Filling }) {
  const { check, sending, failure } = filling;
  const unanswered = check.total - check.answered;
  const failed = submitFailure(failure, '提交失败');
  return (
    <div className="mt-4 space-y-2">
      {isDeliveryUnknown(failure) ? (
        <div role="alert">
          <CautionBox>
            <p className="font-bold">不确定送到没有</p>
            <code className="text-xs">{failure.code}</code>
            <pre className="mt-0.5 max-h-24 overflow-auto font-mono text-xs break-words whitespace-pre-wrap">
              {[failure.message, failure.detail].filter(Boolean).join('\n')}
            </pre>
            <p className={NOTE}>回答已保留。请先核对会话记录，等确认未送达后再提交。</p>
          </CautionBox>
        </div>
      ) : (
        failure !== null &&
        failure !== undefined && (
          <>
            <ApiFault error={failure} title={failed.title} />
            <p className={NOTE}>
              {failed.reason}填好的内容还在。{!deliveryUnresolved(filling.item) && '可以再提交一次。'}
            </p>
          </>
        )
      )}
      {check.hint && <p className={NOTE}>{check.hint}</p>}
      <div className="flex flex-wrap items-start gap-2">
        <CancelQuestion item={filling.item} />
        <Button
          type="submit"
          size="lg"
          className="h-auto min-h-11 min-w-0 flex-1 py-2 whitespace-normal"
          disabled={!check.ok || sending || filling.blocked}
        >
          {sending && !deliveryUnresolved(filling.item) ? '处理中…' : submitLabel(check)}
        </Button>
      </div>
      {check.ok && unanswered > 0 && (
        <p className={NOTE}>
          {check.withComment
            ? `还有 ${unanswered} 题没答，Agent 会看到它们没有回答。`
            : `还有 ${unanswered} 题没答，没答的题不会交给 Agent。`}
        </p>
      )}
    </div>
  );
}

function QuestionField({
  question,
  number,
  total,
  held,
  invalid,
  disabled,
  onOption,
  onCustom,
  onWrite,
}: {
  question: Question;
  number: number;
  total: number;
  held: QuestionDraft;
  /** Why this question's own answer cannot be sent, said next to its field too: the card is long. */
  invalid: string | undefined;
  disabled: boolean;
  onOption: (label: string) => void;
  onCustom: () => void;
  onWrite: (text: string) => void;
}) {
  const titleId = useId();
  const role = question.multiSelect ? 'checkbox' : 'radio';
  return (
    <div role={question.multiSelect ? 'group' : 'radiogroup'} aria-labelledby={titleId}>
      <QuestionTitle id={titleId} question={question} number={number} total={total} showKind />
      <div className="mt-2 space-y-1.5">
        {question.options.map((option) => (
          <OptionButton
            key={option.label}
            role={role}
            chosen={held.labels.includes(option.label)}
            disabled={disabled}
            onClick={() => onOption(option.label)}
            label={option.label}
            description={option.description}
          />
        ))}
        <OptionButton role={role} chosen={held.customOn} disabled={disabled} onClick={onCustom} label="自己输入" />
        {held.customOn && (
          <Textarea
            autoFocus
            rows={2}
            className="min-h-[4.25rem] resize-none"
            aria-label={`第 ${number} 题，自己输入的答案`}
            placeholder="写下你的答案，原样交给 Agent"
            value={held.custom}
            onChange={(event) => onWrite(event.target.value)}
            disabled={disabled}
            aria-invalid={invalid !== undefined || undefined}
          />
        )}
        {held.customOn && invalid && <p className={NOTE}>{invalid}</p>}
      </div>
    </div>
  );
}

/**
 * An option is a push button whose face never changes: while chosen only its rim turns ink and
 * its mark fills, so the description stays as easy to read as before. The mark tells the two kinds
 * of question apart: a square for the one choice, a check for several.
 */
function OptionButton({
  role,
  chosen,
  disabled,
  onClick,
  label,
  description,
}: {
  role: 'radio' | 'checkbox';
  chosen: boolean;
  disabled: boolean;
  onClick: () => void;
  label: string;
  description?: string;
}) {
  return (
    <button
      type="button"
      role={role}
      aria-checked={chosen}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex min-h-11 w-full items-start gap-2.5 rounded-md border bg-secondary px-3 pt-2.5 pb-3 text-left text-secondary-foreground transition-[box-shadow,background-color,border-color] duration-150 ease-out outline-none enabled:hover:bg-card focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-accent disabled:opacity-60',
        // The inset ring doubles the rim without moving the text.
        chosen
          ? 'border-foreground inset-ring inset-ring-foreground'
          : 'border-input shadow-[inset_0_-2px_0_color-mix(in_oklch,var(--input)_70%,transparent)]',
      )}
    >
      <Mark several={role === 'checkbox'} chosen={chosen} />
      <span className="min-w-0 flex-1">
        <span className="block text-[0.9375rem] leading-snug font-semibold wrap-anywhere">{label}</span>
        {description && (
          <span className="mt-1 block text-[0.9375rem] leading-relaxed wrap-anywhere">{description}</span>
        )}
      </span>
    </button>
  );
}

/** What the user should know before sending. Not a lamp: lamps only show the state of a session. */
function Caution({ children }: { children: ReactNode }) {
  return (
    <div
      role="note"
      className="mt-2 flex gap-2 rounded-md border border-[color-mix(in_oklch,var(--hand)_55%,transparent)] bg-caution-ground px-2.5 py-2 text-[0.8125rem] leading-relaxed text-caution-ink"
    >
      <TriangleAlert className="mt-0.5 size-4 shrink-0" />
      <p className="min-w-0 flex-1">{children}</p>
    </div>
  );
}
