import { type KeyboardEvent, type PointerEvent, useCallback, useId, useLayoutEffect, useRef, useState } from 'react';
import {
  type CoordinatorSession,
  type contextMeter,
  dragThreshold,
  keyThreshold,
  maxThreshold,
  thresholdWords as fmt,
} from '../../lib/session-facts.ts';
import type { RouterThreshold } from './use-router-threshold.ts';

type Drag = {
  id: number;
  startX: number;
  startY: number;
  origin: number;
  width: number;
  active: boolean;
};

type Props = {
  session: CoordinatorSession;
  meter: ReturnType<typeof contextMeter>;
  command: RouterThreshold;
  requested: boolean;
};

export function SwitchThreshold({ session, meter, command, requested }: Props) {
  const { tokens: saved, defaultTokens: baseline, overrideTokens, measured } = session.contextSwitch;
  const capacity = session.contextUsage?.windowTokens ?? null;
  const max = maxThreshold(capacity);
  const locked = requested || command.pending;
  const track = useRef<HTMLDivElement>(null);
  const slider = useRef<HTMLDivElement>(null);
  const amount = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const drag = useRef<Drag | null>(null);
  const held = useRef<string | null>(null);
  const [width, setWidth] = useState(0);
  const [preview, setPreview] = useState<number | null>(null);
  const [input, setInput] = useState<string | null>(null);
  const [cancelled, setCancelled] = useState('');
  const keys = useId();
  const range = useId();
  const fine = input !== null;
  const typed = input && /^\d+$/.test(input) ? Number(input) * 1000 : 0;
  const valid = typed > 0 && typed <= max;
  const draft = valid ? typed : preview;
  const value = draft ?? (command.target === null ? baseline : (command.target ?? saved));
  const modified = command.pending
    ? command.target !== null
    : value === saved
      ? overrideTokens !== null
      : value !== baseline;
  const outside = (n: number) => (capacity && n > capacity ? ' · 窗口外' : '');
  const extension = outside(baseline) || outside(saved) ? 34 : 0;
  const position = (n: number) => (!capacity ? 0 : n > capacity ? width + extension : (width * n) / capacity);
  const x = position(value);
  const center = Math.max(22, Math.min(width + extension - 22, x));
  const editable = !locked && max > 0;

  const cancelGesture = useCallback(() => {
    const pointer = drag.current;
    drag.current = null;
    held.current = null;
    if (pointer && slider.current?.hasPointerCapture(pointer.id)) slider.current.releasePointerCapture(pointer.id);
    setPreview(null);
  }, []);

  // A usage sample may change while dragging. Only changes to the edit's preconditions invalidate it.
  useLayoutEffect(() => {
    if (drag.current || held.current || field.current) {
      cancelGesture();
      setInput(null);
      setCancelled('会话、窗口或阈值已变化，已取消编辑');
    } else setCancelled('');
  }, [session.id, capacity, baseline, overrideTokens, requested, cancelGesture]);

  useLayoutEffect(() => {
    const line = track.current!;
    const resize = () => {
      const next = line.getBoundingClientRect().width;
      if (drag.current && next !== drag.current.width) cancelGesture();
      setWidth(next);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(line);
    window.addEventListener('blur', cancelGesture);
    return () => {
      observer.disconnect();
      window.removeEventListener('blur', cancelGesture);
    };
  }, [cancelGesture]);

  function submit(n: number, restore = false) {
    cancelGesture();
    setInput(null);
    if (locked || (!restore && n === saved)) return;
    const focus = max ? slider.current : track.current?.closest<HTMLElement>('[role=dialog]');
    focus?.focus({ preventScroll: true });
    setCancelled('');
    command.save({
      sessionId: session.id,
      expectedOverrideTokens: overrideTokens,
      windowTokens: capacity,
      tokens: restore || n === baseline ? null : n,
    });
  }

  function start(event: PointerEvent<HTMLDivElement>) {
    if (!editable || fine || held.current || drag.current || !event.isPrimary || event.button !== 0) return;
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origin: x,
      width,
      active: false,
    };
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const pointer = drag.current;
    if (!pointer || pointer.id !== event.pointerId || !capacity) return;
    const dx = event.clientX - pointer.startX;
    const dy = event.clientY - pointer.startY;
    if (!pointer.active) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < (event.pointerType === 'touch' ? 6 : 2)) return;
      if (Math.abs(dy) >= Math.abs(dx)) return cancelGesture();
      pointer.active = true;
    }
    return Math.abs(dx) < 1 ? saved : dragThreshold(pointer.origin + dx, pointer.width, capacity, baseline, saved);
  }

  function abort(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id === event.pointerId) cancelGesture();
  }

  function openFine() {
    if (!editable || fine) return;
    cancelGesture();
    setCancelled('');
    setInput(saved % 1000 === 0 && saved <= max ? String(saved / 1000) : '');
  }

  function closeFine() {
    setInput(null);
    amount.current?.focus({ preventScroll: true });
  }

  function keyDown(event: KeyboardEvent) {
    if (!editable || fine || drag.current) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      openFine();
      return;
    }
    const next = keyThreshold(event.key, value, max);
    if (next === null) return;
    event.preventDefault();
    if (event.repeat && !held.current) return;
    held.current = event.key;
    setPreview(next);
  }

  const hint = !capacity
    ? '暂时不知道窗口容量，无法拖动。'
    : !max
      ? '窗口太小，无法调节。'
      : outside(value)
        ? '向左拖动箭头处的滑块，可把阈值移回窗口内。'
        : null;
  const forecast = draft === null ? meter.above : measured && (session.contextUsage?.usedTokens ?? 0) > draft;
  const notice = cancelled ? `${cancelled}。当前生效的是 ${fmt(saved)}。` : command.notice;

  return (
    <div
      className={modified ? 'switch-limit modified' : 'switch-limit'}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || (!fine && !drag.current && !held.current)) return;
        event.preventDefault();
        event.stopPropagation();
        if (fine) closeFine();
        else cancelGesture();
      }}
    >
      <div className="wc-legend">
        {meter.amount && <span>{meter.amount}</span>}
        {meter.updated && <span>{meter.updated}</span>}
        <div className="limit-legend">
          <span className="limit-value">
            自动换会话
            <button
              type="button"
              ref={amount}
              disabled={!editable}
              aria-expanded={fine}
              onClick={openFine}
              aria-label={`精确调整自动换会话阈值，当前 ${fmt(value)}`}
            >
              {fmt(value)}
            </button>
            {outside(value)}
          </span>
          {value !== baseline && (
            <span className="limit-default">
              默认 {fmt(baseline)}
              {outside(baseline)}
            </span>
          )}
          {overrideTokens !== null && !requested && (
            <button
              type="button"
              className="pf-link"
              disabled={locked || fine || preview !== null}
              aria-label={`恢复默认 ${fmt(baseline)}`}
              onClick={() => submit(baseline, true)}
            >
              恢复默认
            </button>
          )}
        </div>
      </div>
      <div className="limit-rail" hidden={!capacity && meter.percent === null}>
        <div ref={track} aria-hidden="true" className={meter.percent === null ? 'limit-track empty' : 'limit-track'}>
          {meter.percent !== null && <i style={{ width: `${meter.percent}%` }} />}
        </div>
        {extension > 0 && (
          <svg width="34" height="14" aria-hidden="true" stroke="currentColor" fill="none" strokeWidth="1.5">
            <path strokeDasharray="1 4" d="M2 7h14" />
            <path d="M16 3l4 4-4 4" />
          </svg>
        )}
        {capacity && value !== baseline ? (
          <i
            aria-hidden="true"
            className="limit-guide"
            style={{ left: position(baseline), height: Math.abs(x - position(baseline)) < 14 ? 32 : 18 }}
          />
        ) : null}
        {capacity && (!max || requested) ? (
          <i className="limit-guide readonly" aria-hidden="true" style={{ left: x }} />
        ) : null}
        {max > 0 && !requested && (
          <div
            ref={slider}
            className="limit-thumb"
            role="slider"
            style={{ left: center }}
            tabIndex={fine ? -1 : 0}
            aria-disabled={!editable || fine}
            aria-label="自动换会话阈值"
            aria-orientation="horizontal"
            aria-describedby={keys}
            aria-valuemin={Math.min(1000, value)}
            aria-valuemax={Math.max(max, value)}
            aria-valuenow={value}
            aria-valuetext={`${fmt(value)}${outside(value)}，${modified ? '单独设置，默认 ' + fmt(baseline) + outside(baseline) : '跟随默认值'}${draft === null ? '' : '，预览'}，可调 1K 至 ${fmt(max)}`}
            onPointerDown={start}
            onPointerCancel={abort}
            onLostPointerCapture={abort}
            onPointerMove={(event) => {
              const next = move(event);
              if (next !== undefined) setPreview(next);
            }}
            onPointerUp={(event) => {
              if (drag.current?.id !== event.pointerId) return;
              const next = drag.current.active ? move(event) : undefined;
              if (next === undefined) cancelGesture();
              else submit(next);
            }}
            onBlur={() => {
              if (held.current) cancelGesture();
            }}
            onKeyDown={keyDown}
            onKeyUp={(event) => {
              if (held.current === event.key) submit(value);
            }}
          >
            <i style={{ transform: `translateX(${x - center}px)` }} />
          </div>
        )}
      </div>
      <span id={keys} className="sr-only">
        只对本条会话生效。方向键每次调整 1K，Home 和 End 移到两端，松键保存。Esc 取消，回车精确输入。
      </span>
      {fine && (
        <form
          className="limit-fine"
          onSubmit={(event) => {
            event.preventDefault();
            if (valid && typed !== saved) submit(typed);
          }}
        >
          <label>
            阈值{' '}
            <input
              ref={field}
              autoFocus
              aria-label="自动换会话阈值（K）"
              inputMode="numeric"
              value={input}
              aria-describedby={range}
              aria-invalid={!valid}
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => setInput(event.target.value)}
            />{' '}
            K
          </label>
          <span id={range} className={valid ? '' : 'red'}>
            请输入 1 至 {max / 1000} 的整数
          </span>
          <button type="button" className="pf-link" onClick={closeFine}>
            取消
          </button>
          <button type="submit" className="pf-link" disabled={!valid || typed === saved || locked}>
            保存
          </button>
        </form>
      )}
      {!requested && (
        <>
          {draft !== null &&
            (draft === saved ? (
              <p>与当前值相同，无需保存。</p>
            ) : (
              <p>
                预览 {fmt(draft)} · {fine ? '点保存生效' : held.current ? '松键保存' : '松手保存'} · 仅本条会话
              </p>
            ))}
          <div aria-live={command.failed ? undefined : 'polite'}>
            {draft === null && !fine && notice && (
              <p role={command.failed ? 'alert' : undefined} className={command.failed ? 'red' : undefined}>
                {notice}
                {command.retryRead && (
                  <button type="button" className="pf-link" onClick={command.retryRead}>
                    重新读取阈值
                  </button>
                )}
              </p>
            )}
          </div>
          {!command.pending && (
            <>
              {modified && value === baseline && <p>已单独设置，当前与默认值相同</p>}
              {hint && <p>{hint}</p>}
              {forecast && <p>{draft !== null ? '按此值，' : ''}空闲时收到下一批消息会自动换会话。</p>}
            </>
          )}
        </>
      )}
    </div>
  );
}
