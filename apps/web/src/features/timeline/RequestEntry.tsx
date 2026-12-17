import { useContext } from 'react';
import { Lamp, Plate, type PlateTone } from '@/components/panel.tsx';
import type { RequestItem } from '@/lib/api/types.ts';
import { readOnlyRequestNote } from '@/lib/session-state.ts';
import { Row, SessionReadOnly } from './parts.tsx';
import { PermissionCard } from './PermissionCard.tsx';

/**
 * A request claude is waiting on that cannot be answered here, shown as it came: a question of a
 * shape the question card does not know, a plan the plan card cannot read, or a kind the web does
 * not know. A tool claude asked to use has its own card, where it is allowed or denied.
 */
export function RequestEntry({ item, time }: { item: RequestItem; time?: string }) {
  if (item.request.kind === 'permission') return <PermissionCard item={item} time={time} />;
  return <OtherRequest item={item} time={time} />;
}

function OtherRequest({ item, time }: { item: RequestItem; time?: string }) {
  // Nothing answers a request of a session that can only be read: it does not wait on the user.
  const readOnly = useContext(SessionReadOnly);
  const refused = item.state === 'pending' ? readOnlyRequestNote(readOnly, 'request') : undefined;
  const pending = item.state === 'pending' && refused === undefined;
  return (
    // Waiting on the user while pending: it is their move.
    <Row node={<Lamp tone={pending ? 'ask' : 'off'} />} time={time} tint={pending ? 'waiting' : undefined}>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold">
          {item.request.kind === 'plan'
            ? 'Agent 请求退出 plan mode'
            : item.request.kind === 'question'
              ? 'Agent 有问题要问你'
              : `Agent 在等你回答（${item.toolName}）`}
        </span>
        <RequestStatePlate state={item.state} readOnly={refused !== undefined} />
      </div>
      <RequestContent item={item} />
      <p className="mt-2 text-[0.8125rem] leading-relaxed text-muted-foreground">
        {refused ??
          (pending
            ? '现在还只能查看，不能在这里回答，Agent 会一直等着。要让它继续，可以先打断，再发消息告诉它怎么做。'
            : item.state === 'answered'
              ? '这个请求已回答。'
              : item.state === 'cancelled'
                ? '这个请求已作废。'
                : '这个请求已经不在等待。')}
      </p>
    </Row>
  );
}

const STATE_PLATE: Record<string, { tone: PlateTone; label: string }> = {
  pending: { tone: 'ink', label: '等你回答' },
  answered: { tone: 'ink', label: '已回答' },
  cancelled: { tone: 'faint', label: '已作废' },
};

/**
 * A state this version of the web does not know shows its raw value. `readOnly`: the session can only
 * be read, so one still waiting reads 只能查看, as the session's state line does.
 */
export function RequestStatePlate({
  state,
  plate,
  readOnly = false,
}: {
  state: string;
  plate?: string;
  readOnly?: boolean;
}) {
  if (readOnly && state === 'pending') return <Plate tone="faint">只能查看</Plate>;
  const known = STATE_PLATE[state];
  return <Plate tone={known?.tone ?? 'unknown'}>{plate ?? known?.label ?? state}</Plate>;
}

function RequestContent({ item }: { item: RequestItem }) {
  const { input } = item;
  const questions = item.request.kind === 'question' ? item.request.questions ?? item.request.previewQuestions : undefined;
  if (questions) {
    return (
      <div className="space-y-3">
        {questions.map((question, index) => (
          <div key={index}>
            <p className="text-[0.9375rem] leading-relaxed font-semibold">
              {String(question.question ?? '')}
              {question.multiSelect === true && (
                <span className="ml-1 text-xs font-normal text-muted-foreground">（可多选）</span>
              )}
            </p>
            {Array.isArray(question.options) && (
              <ol className="mt-1 divide-y divide-rule border-y border-rule">
                {question.options.map((option, optionIndex) => (
                  <li key={optionIndex} className="flex gap-2 py-1.5 text-sm">
                    <span className="w-4 shrink-0 font-mono text-xs leading-5 text-muted-foreground tabular">
                      {optionIndex + 1}
                    </span>
                    <span className="min-w-0">
                      <span className="font-semibold">{String(option.label ?? '')}</span>
                      {typeof option.description === 'string' && (
                        <span className="block text-[0.8125rem] text-muted-foreground">{option.description}</span>
                      )}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        ))}
      </div>
    );
  }
  return (
    <pre className="max-h-72 overflow-auto rounded-sm bg-secondary p-2 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap">
      {JSON.stringify(input, null, 2)}
    </pre>
  );
}
