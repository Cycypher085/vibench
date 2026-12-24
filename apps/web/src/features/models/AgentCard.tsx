import { Check, CircleAlert, RefreshCw, X } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { HoverTip } from '@/features/coordinator/HoverTip.tsx';
import { useNow } from '@/features/workbench/use-now.ts';
import type { AgentCard as Card, RefreshOutcome } from '@/lib/agent-models.ts';
import { type agentUpdate, elapsedWords, type UpdateFault, type VersionCell } from '@/lib/agent-versions.ts';
import { Catalog } from './Catalog.tsx';
import { ConfirmUpdate } from './ConfirmUpdate.tsx';
import { Marked } from './Marked.tsx';
import type { Refresh } from './use-device-agents.ts';

/** One agent of the device shown: what the last check found, checking it again, updating it, and what that brought. */
export function AgentCard({
  card,
  update,
  refresh,
  waiting,
  below,
  onRefresh,
  onClose,
  onAsk,
  onUpdate,
  onCloseFault,
}: {
  card: Card;
  update: ReturnType<typeof agentUpdate>;
  refresh: Refresh;
  /** Its first check is on its way: there is nothing yet to refresh. */
  waiting: boolean;
  /** What is still shown after a refresh that failed. */
  below: string | null;
  onRefresh: () => void;
  onClose: () => void;
  /** The confirmation opens: how many sessions run may have changed. */
  onAsk: () => void;
  /** Why the update was not started, null once it runs. */
  onUpdate: () => Promise<string | null>;
  onCloseFault: (at: string) => void;
}) {
  const { chip, notice } = card;
  const { cell, fault } = update;
  const [asking, setAsking] = useState(false);
  const offer = cell?.update ?? null;
  // The device left, or someone else started it: nothing to confirm, also not later by itself.
  if (asking && !offer) setAsking(false);
  const off = refresh.running || waiting || card.blocked !== null;
  return (
    <section className="mdl-card" aria-label={card.name} aria-busy={refresh.running || waiting}>
      <header>
        <h2>{card.name}</h2>
        <span className="mdl-chip" data-tone={chip.tone}>
          <i />
          {chip.words}
        </span>
        <span className="mdl-when">
          {card.when}
          {card.old && (
            <>
              {' · '}
              <b>旧结果</b>
            </>
          )}
        </span>
        <HoverTip tip={card.blocked}>
          <button
            type="button"
            className="stg-button"
            aria-label={`刷新 ${card.name} 的模型目录`}
            aria-disabled={off || undefined}
            onClick={off ? undefined : onRefresh}
          >
            <RefreshCw size={14} className={refresh.running ? 'stg-spin' : undefined} />
            {refresh.running ? (
              '正在刷新'
            ) : (
              <span>
                刷新<span className="mdl-long">模型目录</span>
              </span>
            )}
          </button>
        </HoverTip>
      </header>
      {(cell || card.facts.length > 0) && (
        <dl>
          {cell && (
            <Version
              cell={cell}
              name={card.name}
              onAsk={() => {
                setAsking(true);
                onAsk();
              }}
            />
          )}
          {card.facts.map(({ label, value, quiet }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd data-quiet={quiet}>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {notice && (
        <div className="mdl-notice" data-tone={notice.tone} role="status">
          <i />
          <span>
            <Marked text={notice.text} />
          </span>
        </div>
      )}
      {update.notice && (
        <div className="mdl-notice" role="status">
          <RefreshCw size={14} className="stg-spin" />
          <span>
            <Marked text={update.notice} />
          </span>
        </div>
      )}
      {fault && fault.at !== refresh.closedFault && (
        <UpdateFailed fault={fault} onClose={() => onCloseFault(fault.at)} />
      )}
      {refresh.outcome && <Outcome outcome={refresh.outcome} below={below} onClose={onClose} />}
      {card.empty && (
        <p className="mdl-empty">
          <Marked text={card.empty} />
        </p>
      )}
      {card.catalogs.map((view) => (
        <Catalog key={view.key} view={view} added={refresh.added} />
      ))}
      {asking && offer && <ConfirmUpdate offer={offer} onRun={onUpdate} onClose={() => setAsking(false)} />}
    </section>
  );
}

function Version({ cell, name, onAsk }: { cell: VersionCell; name: string; onAsk: () => void }) {
  const { version, words, tone, since, update } = cell;
  return (
    <div>
      <dt>版本</dt>
      <dd className="mdl-version">
        {version && `${version} `}
        <span data-tone={tone}>
          {version && '· '}
          {since && <RefreshCw size={13} className="stg-spin" />}
          {words}
          {since && <Elapsed since={since} />}
        </span>
        {update && (
          <button
            type="button"
            className="stg-button"
            data-primary={update.primary || undefined}
            aria-label={`${name}：${update.label}`}
            onClick={onAsk}
          >
            {update.label}
          </button>
        )}
      </dd>
    </div>
  );
}

function Elapsed({ since }: { since: string }) {
  return <> · 已经 {elapsedWords(useNow(1000) - Date.parse(since))}</>;
}

function Note({
  title,
  tail,
  failed = false,
  onClose,
  children,
}: {
  title: string;
  tail?: string;
  failed?: boolean;
  onClose: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="mdl-outcome" data-failed={failed || undefined} role="status">
      <div>
        {failed ? <CircleAlert size={14} /> : <Check size={14} />}
        <b>
          {title}
          {tail && <span>{tail}</span>}
        </b>
        <button type="button" aria-label="收起这条说明" onClick={onClose}>
          <X size={14} />
        </button>
      </div>
      {children}
    </div>
  );
}

function Outcome({ outcome, below, onClose }: { outcome: RefreshOutcome; below: string | null; onClose: () => void }) {
  if (outcome.kind === 'failed')
    return (
      <Note failed title="没有刷新成功" tail={`：${outcome.reason}。`} onClose={onClose}>
        {below && <p>{below}</p>}
      </Note>
    );
  return (
    <Note title={outcome.title} tail={outcome.tail} onClose={onClose}>
      {outcome.text && <p>{outcome.text}</p>}
      {outcome.note && <p className="mdl-note">{outcome.note}</p>}
    </Note>
  );
}

function UpdateFailed({ fault, onClose }: { fault: UpdateFault; onClose: () => void }) {
  return (
    <Note failed title={fault.title} tail={fault.tail} onClose={onClose}>
      {fault.reason && (
        <p>
          <Marked text={fault.reason} />
        </p>
      )}
      {fault.output && (
        <>
          <p className="mdl-note">命令输出的末尾</p>
          <pre>{fault.output}</pre>
        </>
      )}
    </Note>
  );
}
