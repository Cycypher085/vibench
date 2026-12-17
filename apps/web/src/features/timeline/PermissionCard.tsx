import { useMutation } from '@tanstack/react-query';
import { useContext, useId, useState } from 'react';
import { useSessionClaudeBlocked } from '@/app/claude-guard.ts';
import { api, sync } from '@/app/runtime.ts';
import { ApiFault, CautionBox, Lamp, Plate } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import type { PermissionDecision, RequestItem } from '@/lib/api/types.ts';
import { ApiError } from '@/lib/api/client.ts';
import { isDeliveryUnknown } from '@/lib/delivery.ts';
import { checkDenyReason } from '@/lib/forms.ts';
import { mutationKeys } from '@/lib/mutation-keys.ts';
import { denyDecision, permissionView } from '@/lib/permission.ts';
import { Row, SessionReadOnly } from './parts.tsx';
import { NOTE } from './QuestionParts.tsx';

/**
 * A tool claude asked to use, for example a file to write in plan mode: what it would run with,
 * and while claude waits for this very call, 允许 or 拒绝 (with what to do instead, if anything). In a
 * session that can only be read (SessionReadOnly) nothing is decided: the card says why.
 */
export function PermissionCard({ item, time }: { item: RequestItem; time?: string }) {
  const view = permissionView(item, useContext(SessionReadOnly));
  return (
    // Waiting on the user while it is their move.
    <Row node={<Lamp tone={view.decidable ? 'ask' : 'off'} />} time={time} tint={view.decidable ? 'waiting' : undefined}>
      <section aria-label={view.title}>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <span className="text-sm font-bold">{view.title}</span>
          <Plate tone={view.decidable || item.state === 'answered' ? 'ink' : 'faint'}>
            {view.plate}
          </Plate>
        </div>
        <pre className="max-h-72 overflow-auto rounded-sm bg-secondary p-2 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap">
          {JSON.stringify(item.input, null, 2)}
        </pre>
        {view.reason !== undefined && (
          <div className="mt-2">
            <div className="text-xs font-bold text-muted-foreground">你写给 Agent 的</div>
            <p className="mt-0.5 text-sm break-words whitespace-pre-wrap">{view.reason}</p>
          </div>
        )}
        {view.note && <p className={`mt-2 ${NOTE}`}>{view.note}</p>}
        {view.decidable && <Decide item={item} />}
      </section>
    </Row>
  );
}

function Decide({ item }: { item: RequestItem }) {
  const { sessionId, requestId } = item;
  const blocked = useSessionClaudeBlocked(sessionId);
  const [denying, setDenying] = useState(false);
  const [reason, setReason] = useState('');
  const id = useId();
  const check = checkDenyReason(reason);
  const send = useMutation({
    mutationKey: mutationKeys.sessionAnswer(sessionId),
    mutationFn: (decision: PermissionDecision) => api.decideRequest(sessionId, requestId, decision),
    onSuccess: (decided) => sync.storeItem(decided),
    onError: async (error) => {
      if (!(error instanceof ApiError) || error.code !== 'request_not_pending') return;
      // Read only this item: replacing the timeline would discard its older pages.
      try {
        sync.storeItem(await api.getItem(sessionId, item.id));
      } catch {
        // The original error stays visible.
      }
    },
  });
  const sending = send.isPending;
  const failure = send.error;

  return (
    <div className="mt-3 space-y-2">
      {isDeliveryUnknown(failure) ? (
        <div role="alert">
          <CautionBox>
            <p className="font-bold">不确定送到没有</p>
            <p className={NOTE}>Agent 可能已经收到：先看它之后有没有回应，没有再决定一次。</p>
          </CautionBox>
        </div>
      ) : (
        failure !== null && <ApiFault error={failure} title="提交失败" />
      )}
      {denying ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (check.ok && !sending && !blocked) send.mutate(denyDecision(reason));
          }}
          className="space-y-2"
        >
          <label htmlFor={id} className="flex items-baseline gap-2 text-xs font-bold text-muted-foreground">
            理由
            <span className="font-normal">可不填</span>
          </label>
          <Textarea
            id={id}
            rows={2}
            className="min-h-[4.25rem] resize-none"
            placeholder="告诉 Agent 该怎么做，原样发送"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            disabled={sending}
            aria-invalid={check.invalid.includes('reason') || undefined}
          />
          {check.hint && <p className={NOTE}>{check.hint}</p>}
          <div className="flex gap-2">
            <Button type="submit" size="lg" className="flex-1" disabled={!check.ok || sending || blocked}>
              {sending ? '提交中…' : '拒绝'}
            </Button>
            <Button type="button" size="lg" variant="outline" disabled={sending} onClick={() => setDenying(false)}>
              返回
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex gap-2">
          <Button
            type="button"
            size="lg"
            className="flex-1"
            disabled={sending || blocked}
            onClick={() => send.mutate({ allow: true })}
          >
            {sending ? '提交中…' : '允许'}
          </Button>
          <Button type="button" size="lg" variant="outline" className="flex-1" disabled={sending || blocked} onClick={() => setDenying(true)}>
            拒绝…
          </Button>
        </div>
      )}
    </div>
  );
}
