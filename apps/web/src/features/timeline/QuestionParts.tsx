import { cn } from 'cn';
import { Check } from 'lucide-react';
import type { AnsweredQuestion, Question } from '@/lib/question.ts';
import { RequestStatePlate } from './RequestEntry.tsx';

// What the question card is built of, while it waits and afterwards.

export const NOTE = 'text-[0.8125rem] leading-relaxed text-muted-foreground';

/** The title, how many questions there are when that is given, and the plate of the request's state. */
export function CardHead({
  title,
  count,
  state,
  plate,
  readOnly = false,
}: {
  title: string;
  count?: number;
  state: string;
  plate?: string;
  readOnly?: boolean;
}) {
  return (
    <div className="mb-1 flex flex-wrap items-center gap-2">
      <span className="text-sm font-bold">{title}</span>
      {count !== undefined && <span className="text-[0.8125rem] text-muted-foreground tabular">{count} 个问题</span>}
      <RequestStatePlate state={state} plate={plate} readOnly={readOnly} />
    </div>
  );
}

/** Which question of how many, claude's tag for it, and the question itself. */
export function QuestionTitle({
  id,
  question,
  number,
  total,
  showKind = false,
}: {
  id?: string;
  question: Question;
  number: number;
  total: number;
  showKind?: boolean;
}) {
  return (
    <div id={id}>
      <div className="flex items-baseline gap-2 text-xs font-bold text-muted-foreground">
        <span className="tabular">
          {number}/{total}
        </span>
        {question.header && <span className="min-w-0 truncate text-foreground">{question.header}</span>}
        {showKind && <span className="ml-auto shrink-0 font-normal">{question.multiSelect ? '可多选' : '单选'}</span>}
      </div>
      <p className="mt-0.5 text-[0.9375rem] leading-relaxed font-semibold wrap-anywhere">{question.question}</p>
    </div>
  );
}

/**
 * Square, like everything that is not a lamp. Chosen, its rim turns ink and doubles: an ink square
 * set inside it for the one choice; for several, pressed in like a checked box, under an ink check.
 */
export function Mark({ several, chosen }: { several: boolean; chosen: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'mt-px grid size-[1.125rem] shrink-0 place-items-center rounded-sm border',
        !chosen && 'border-input bg-card',
        chosen &&
          (several
            ? 'border-foreground bg-pressed text-foreground inset-ring inset-ring-foreground'
            : 'border-foreground bg-card inset-ring inset-ring-foreground'),
      )}
    >
      {chosen && (several ? <Check className="size-3.5" strokeWidth={3} /> : <span className="size-2 bg-foreground" />)}
    </span>
  );
}

/** What was answered to a question: the chosen options, the user's own answer, or nothing. */
export function Answer({ answered }: { answered: AnsweredQuestion }) {
  if (!answered.answered) return <p className={cn(NOTE, 'mt-1')}>未回答</p>;
  const several = answered.question.multiSelect;
  return (
    <div className="mt-1.5 space-y-1.5">
      {answered.labels.map((label) => (
        <p key={label} className="flex items-start gap-2 text-[0.9375rem] leading-snug font-semibold">
          <Mark several={several} chosen />
          <span className="min-w-0 wrap-anywhere">{label}</span>
        </p>
      ))}
      {answered.custom !== undefined && (
        <div>
          <div className="text-xs font-bold text-muted-foreground">自己输入</div>
          <OwnWords>{answered.custom}</OwnWords>
        </div>
      )}
    </div>
  );
}

/** What the user wrote, exactly as written, on the tint of the user's own messages. */
export function OwnWords({ children, className }: { children: string; className?: string }) {
  return (
    <p
      className={cn(
        'mt-1 rounded-sm bg-secondary px-2 py-1.5 text-[0.9375rem] leading-relaxed break-words whitespace-pre-wrap',
        className,
      )}
    >
      {children}
    </p>
  );
}
