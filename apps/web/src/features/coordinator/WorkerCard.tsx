import { useEffect, useRef, useState } from 'react';
import { Pin, PinOff } from 'lucide-react';
import type { WorkerDisplayInput } from '../../lib/api/types.ts';
import { providerLabel } from '../../lib/claude-provider.ts';
import { commandFailure } from '../../lib/coordinator-error.ts';
import type { WorkerView } from '../../lib/coordinator-view.ts';
import { canSwitchWorker, workerContextCard, workerInfoLine, workerSessionOption } from '../../lib/coordinator-work.ts';
import { agentLabel } from '../../lib/labels.ts';
import { tokenCount } from '../../lib/format.ts';
import { ClaudeAuthObservation } from '../session/ClaudeAuthObservation.tsx';
import { HoverTip } from './HoverTip.tsx';

export type WorkerDisplayAction = (name: string, input: WorkerDisplayInput) => Promise<void>;

const COLORS = [
  [null, '默认'],
  ['blue', '蓝'],
  ['teal', '青'],
  ['green', '绿'],
  ['violet', '紫'],
  ['magenta', '品红'],
] as const;

export function ContextBar({ line, large = false }: { line: ReturnType<typeof workerInfoLine>; large?: boolean }) {
  if (line.percent === null && line.marker === null) return null;
  return (
    <span className={large ? 'wc-bar' : 'cbar'} aria-hidden="true">
      <i style={{ width: `${Math.min(100, Math.max(0, line.percent ?? 0))}%` }} />
      {line.marker !== null && <i className="tk" style={{ left: `${line.marker}%` }} />}
    </span>
  );
}

function useDisplay(worker: WorkerView, onDisplay?: WorkerDisplayAction) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const change = async (input: WorkerDisplayInput) => {
    if (!onDisplay || pending) return;
    setPending(true);
    setError('');
    try {
      await onDisplay(worker.name, input);
    } catch (error) {
      setError(commandFailure('display', error));
    } finally {
      setPending(false);
    }
  };
  return { disabled: !onDisplay || pending, error, change };
}

export function RowPin({ worker, onDisplay }: { worker: WorkerView; onDisplay: WorkerDisplayAction }) {
  const { disabled, error, change } = useDisplay(worker, onDisplay);
  const label = worker.pinnedAt ? '取消置顶' : '置顶';
  return (
    <>
      <HoverTip tip={label}>
        <button
          type="button"
          className="pin-btn"
          disabled={disabled}
          aria-label={label}
          onClick={() => change({ pinned: !worker.pinnedAt })}
        >
          {worker.pinnedAt ? <PinOff /> : <Pin />}
        </button>
      </HoverTip>
      {error && (
        <p className="wd-err" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

interface Props {
  worker: WorkerView;
  now: Date;
  viewing?: string;
  onSession?: (n: number) => void;
  onSwitch?: (name: string) => Promise<void>;
  onDisplay?: WorkerDisplayAction;
  close: () => void;
}

export function WorkerCard({ worker, now, viewing, onSession, onSwitch, onDisplay, close }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const trigger = document.activeElement;
    panel.current?.focus({ preventScroll: true });
    return () => {
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    // During a save the pressed control may be disabled, leaving focus on the document.
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    window.addEventListener('keydown', dismiss, true);
    return () => window.removeEventListener('keydown', dismiss, true);
  }, [close]);
  const { disabled, error, change } = useDisplay(worker, onDisplay);
  const line = workerInfoLine(worker);
  const card = workerContextCard(worker, now);
  const current = worker.currentSession?.id ?? null;
  const held = worker.sessions.find((s) => s.id === (viewing ?? current)) ?? worker.sessions.at(-1);
  const selected = COLORS.find(([key]) => key === worker.color) ?? COLORS[0];
  return (
    <>
      <button type="button" className="menu-back" aria-label="关闭 Worker 信息" onClick={close} />
      <div ref={panel} tabIndex={-1} className="menu wk-card" role="dialog" aria-label="Worker 信息">
        <div className="wc-top">
          <div className="wc-id">
            <span className="wc-name" data-wc={worker.color}>
              {worker.name}
            </span>
            <span className="wc-role">{worker.role}</span>
          </div>
          {worker.status === 'archived' ? (
            <span className="wc-arch">已归档，不能置顶</span>
          ) : (
            <button
              type="button"
              className="wc-pin"
              disabled={disabled}
              aria-pressed={!!worker.pinnedAt}
              onClick={() => change({ pinned: !worker.pinnedAt })}
            >
              <Pin />
              {worker.pinnedAt ? '取消置顶' : '置顶'}
            </button>
          )}
        </div>
        <section className="wc-sec">
          <div className="wc-h">名字的颜色</div>
          <div className="wc-sw" role="radiogroup" aria-label="名字的颜色">
            {COLORS.map(([key, label]) => (
              <input
                key={label}
                type="radio"
                name="worker-color"
                checked={selected[0] === key}
                aria-label={label}
                className="sw"
                data-wc={key}
                aria-disabled={disabled}
                onChange={() => change({ color: key })}
              />
            ))}
            <span className="sw-name">{selected[1]}</span>
          </div>
          <p className="wc-note">用在 Workers 列表、这里的标题、Thread 里提到它的地方和 Artifacts 的分组。</p>
          {error && (
            <p className="wd-err" role="alert">
              {error}
            </p>
          )}
        </section>
        <section className="wc-sec">
          <div className="wc-h">
            上下文<span className="wc-pct">{line.context}</span>
          </div>
          <ContextBar line={line} large />
          {line.marker !== null && worker.contextSwitch && (
            <div className="wc-ticks">
              <span style={{ left: `clamp(65px, ${line.marker}%, 100% - 65px)` }}>
                换会话的线 · {tokenCount(worker.contextSwitch.tokens, 'exact')}
              </span>
            </div>
          )}
          <div className="wc-num">{card.amount}</div>
          <p className="wc-rule">
            <strong>{card.lead}</strong>
            {card.rule}
          </p>
          {card.cache && <p className="wc-rule">{card.cache}</p>}
          {onSwitch && canSwitchWorker(worker) && (
            <div className="wc-act">
              <SwitchSession name={worker.name} onSwitch={onSwitch} />
              <span>下一条发给它的话进新会话，带着简报</span>
            </div>
          )}
        </section>
        <section className="wc-sec" aria-label="Worker 配置">
          <div className="wc-h">配置</div>
          <dl className="wc-dl">
            <dt>会话</dt>
            <dd>
              {onSession && worker.sessions.length > 1 ? (
                <select
                  aria-label="Worker 会话"
                  value={held?.n}
                  onChange={(event) => {
                    onSession(Number(event.target.value));
                    close();
                  }}
                >
                  {worker.sessions.map((s) => (
                    <option key={s.id} value={s.n}>
                      {workerSessionOption(s, current)}
                    </option>
                  ))}
                </select>
              ) : held ? (
                workerSessionOption(held, current)
              ) : (
                '—'
              )}
            </dd>
            <dt>Agent</dt>
            <dd>
              {agentLabel(worker.agent)}
              {worker.agent === 'claude' && (
                <>
                  {' '}
                  · <span>{providerLabel(worker.provider)}</span>
                  <ClaudeAuthObservation authSource={worker.authSource} authMismatch={worker.authMismatch} />
                </>
              )}
            </dd>
            <dt>模型</dt>
            <dd>{worker.model ?? line.model}</dd>
            <dt>Effort</dt>
            <dd>{line.effort}</dd>
            <dt>目录</dt>
            <dd>
              <code>{worker.cwd}</code>
              {/\/worktrees\/[^/]+\/[^/]+\/?$/.test(worker.cwd) && <span className="wc-tag">worktree</span>}
            </dd>
          </dl>
        </section>
      </div>
    </>
  );
}

function SwitchSession({ name, onSwitch }: { name: string; onSwitch: (name: string) => Promise<void> }) {
  const [state, setState] = useState<{ pending: boolean; failure: string | null }>({ pending: false, failure: null });
  return (
    <>
      <HoverTip tip="下一条发给它的话会进一条新会话，带着简报。它正在工作时等这一轮做完。">
        <button
          type="button"
          className="wd-sw"
          disabled={state.pending}
          onClick={() => {
            setState({ pending: true, failure: null });
            onSwitch(name).then(
              () => setState({ pending: false, failure: null }),
              (error: unknown) => setState({ pending: false, failure: commandFailure('switch', error) }),
            );
          }}
        >
          换一条会话
        </button>
      </HoverTip>
      {state.failure ? (
        <span className="wd-err" role="alert">
          {state.failure}
        </span>
      ) : null}
    </>
  );
}
