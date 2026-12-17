import { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { FitAddon } from '@xterm/addon-fit';
import type { HerdrFrame, HerdrTerminalMouseInput, HerdrTerminalScrollInput, HerdrTerminalSize } from '@vibench/http';
import { Button } from '@/components/ui/button.tsx';
import { terminalCell, type Zoom, zoomAt } from './pointer.ts';
import { terminalSize } from './size.ts';
import { textPresentation } from './presentation.ts';
import { ScrollQueue, scrollSender, swipeStep, wheelQueueCap } from './paging.ts';
import '@xterm/xterm/css/xterm.css';
import './terminal.css';

export type FrameWriter = (frames: HerdrFrame[], reset: boolean) => Promise<void>;
interface Props {
  disabled: boolean;
  kind?: string;
  onScroll: (input: string | HerdrTerminalScrollInput) => Promise<void>;
  onReady: (writer: FrameWriter | undefined) => void;
  onSize: (size: HerdrTerminalSize) => void;
  onInput: (text: string) => void;
  onMouse: (events: HerdrTerminalMouseInput[]) => void;
}
const initialZoom: Zoom = { scale: 1, x: 0, y: 0 };

export function TerminalView(props: Props) {
  const latest = useRef(props);
  latest.current = props;
  const viewport = useRef<HTMLDivElement>(null);
  const mount = useRef<HTMLDivElement>(null);
  const terminal = useRef<Terminal | undefined>(undefined);
  const touch = useRef(false);
  const [zoom, setZoom] = useState(initialZoom);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef({ x: 0, y: 0, paged: false, moved: false, multi: false, distance: 0, centerX: 0, centerY: 0 });

  const [hint, setHint] = useState<number>();
  const hintTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const waitingForFrame = useRef(false);
  const queues = useRef<{ pager: ScrollQueue; wheel: ScrollQueue } | undefined>(undefined);
  const wheelCap = wheelQueueCap(props.kind);
  const pageCell = useRef({ column: 0, row: 0 });
  const wheelCell = useRef({ column: 0, row: 0 });
  function hideHint() {
    clearTimeout(hintTimer.current);
    waitingForFrame.current = false;
    setHint(undefined);
  }

  useEffect(() => {
    const send = (unit: 'pages' | 'notches', amount: number) => scrollSender(latest.current.kind)({
      unit, amount, rows: terminal.current?.rows ?? 1,
      cell: unit === 'pages' ? pageCell.current : wheelCell.current,
      onScroll: latest.current.onScroll,
    });
    const pager = new ScrollQueue({ cap: 10, send: amount => send('pages', amount), onChange: state => {
      clearTimeout(hintTimer.current);
      waitingForFrame.current = false;
      setHint(state.net);
      if (!state.active && state.net !== undefined) {
        waitingForFrame.current = true;
        hintTimer.current = setTimeout(hideHint, 800);
      }
    } });
    const wheel = new ScrollQueue({ cap: wheelCap, send: amount => send('notches', amount), onChange: () => {} });
    queues.current = { pager, wheel };
    return () => {
      pager.clear(); wheel.clear();
      clearTimeout(hintTimer.current);
      queues.current = undefined;
    };
  }, [wheelCap]);

  useEffect(() => {
    const host = viewport.current!;
    const element = mount.current!;
    touch.current = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
    const term = new Terminal({
      allowProposedApi: true,
      cols: 62,
      rows: 20,
      fontSize: 14,
      fontFamily: '"Overpass Mono Variable", monospace',
      lineHeight: 1.2,
      scrollback: 0,
      disableStdin: touch.current || latest.current.disabled,
      screenReaderMode: true,
      cursorBlink: false,
      convertEol: false,
      minimumContrastRatio: 4.5,
    });
    terminal.current = term;
    term.loadAddon(new Unicode11Addon());
    term.unicode.activeVersion = '11';
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(element);
    if (touch.current && term.textarea) {
      term.textarea.inputMode = 'none';
      term.textarea.tabIndex = -1;
      term.textarea.readOnly = true;
    }
    let disposed = false;
    let buffer = '';
    let timer: ReturnType<typeof setTimeout> | undefined;
    const data = term.onData((text) => {
      if (latest.current.disabled || touch.current) return;
      buffer += text;
      timer ??= setTimeout(() => {
        const text = buffer;
        buffer = '';
        timer = undefined;
        if (!latest.current.disabled) latest.current.onInput(text);
      }, 30);
    });
    const applyTheme = () => {
      const css = getComputedStyle(host);
      const color = (token: string) => css.getPropertyValue(token).trim();
      term.options.theme = {
        background: color('--terminal-background'),
        foreground: color('--terminal-foreground'),
        cursor: color('--terminal-foreground'),
        selectionBackground: color('--terminal-selection'),
      };
    };
    applyTheme();
    let wanted: HerdrTerminalSize | undefined;
    const measure = () => {
      if (disposed || !host.clientWidth || !host.clientHeight) return;
      const screen = element.querySelector<HTMLElement>('.xterm-screen');
      const font = term.options.fontSize ?? 14;
      // offset dimensions ignore CSS zoom, unlike getBoundingClientRect.
      const ratio = screen?.offsetWidth ? screen.offsetWidth / term.cols / font : 0.6;
      const lineRatio = screen?.offsetHeight ? screen.offsetHeight / term.rows / font : 1.2;
      const original = term.cols < 62 ? { cols: term.cols, rows: Number.MAX_SAFE_INTEGER } : undefined;
      const size = terminalSize(host.clientWidth - 16, host.clientHeight - 16, original, ratio, lineRatio);
      term.options.fontSize = size.fontSize;
      // Measuring through the public addon accounts for renderer pixel rounding without fitting the PTY locally.
      const proposed = fit.proposeDimensions();
      const next = {
        cols: Math.max(Math.min(62, term.cols), Math.min(size.cols, proposed?.cols ?? size.cols)),
        rows: Math.max(1, Math.min(size.rows, proposed?.rows ?? size.rows)),
      };
      if (wanted?.cols === next.cols && wanted?.rows === next.rows) return;
      wanted = next;
      latest.current.onSize(next);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    void document.fonts.ready.then(() => {
      if (!disposed) measure();
    });
    measure();
    let decoder = new TextDecoder();
    let rendering = Promise.resolve();
    latest.current.onReady((frames, reset) => {
      // Serialize entire frame batches, including reset/resize, before resolving readiness.
      rendering = rendering.then(() => new Promise<void>(resolve => {
        if (disposed) { resolve(); return; }
        if (reset) { term.reset(); decoder = new TextDecoder(); }
        const write = (index: number) => {
          if (disposed) { resolve(); return; }
          const frame = frames[index];
          if (!frame) { measure(); term.scrollToBottom(); if (frames.length && waitingForFrame.current) hideHint(); resolve(); return; }
          if (frame.width !== term.cols || frame.height !== term.rows) term.resize(frame.width, frame.height);
          const bytes = Uint8Array.from(atob(frame.bytes), char => char.charCodeAt(0));
          term.write(textPresentation(decoder.decode(bytes, { stream: true })), () => write(index + 1));
        };
        write(0);
      }));
      return rendering;
    });
    return () => {
      disposed = true;
      clearTimeout(timer);
      observer.disconnect();
      data.dispose();
      latest.current.onReady(undefined);
      term.dispose();
      terminal.current = undefined;
    };
  }, []);
  useEffect(() => {
    if (terminal.current) terminal.current.options.disableStdin = props.disabled || touch.current;
    if (props.disabled) {
      queues.current?.pager.clear(); queues.current?.wheel.clear();
      pointers.current.clear();
    }
  }, [props.disabled]);

  function cell(x: number, y: number) {
    const term = terminal.current!;
    const screen = mount.current!.querySelector<HTMLElement>('.xterm-screen')!;
    return terminalCell(x, y, screen.getBoundingClientRect(), { cols: term.cols, rows: term.rows });
  }
  function pointerDown(event: React.PointerEvent) {
    if (props.disabled) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const g = gesture.current;
    if (pointers.current.size === 1) {
      Object.assign(g, { x: event.clientX, y: event.clientY, paged: false, moved: false, multi: false });
      pageCell.current = cell(event.clientX, event.clientY);
    }
    if (pointers.current.size === 2) {
      hideHint();
      const [a, b] = [...pointers.current.values()];
      Object.assign(g, {
        multi: true,
        distance: Math.hypot(a!.x - b!.x, a!.y - b!.y),
        centerX: (a!.x + b!.x) / 2,
        centerY: (a!.y + b!.y) / 2,
      });
    }
  }
  function pointerMove(event: React.PointerEvent) {
    if (!pointers.current.has(event.pointerId) || props.disabled) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const g = gesture.current;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const distance = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      const x = (a!.x + b!.x) / 2,
        y = (a!.y + b!.y) / 2;
      const rect = viewport.current!.getBoundingClientRect();
      const next = zoomAt(
        zoomRef.current,
        distance / Math.max(1, g.distance),
        g.centerX - rect.left,
        g.centerY - rect.top,
      );
      if (next.scale > 1) {
        next.x += x - g.centerX;
        next.y += y - g.centerY;
      }
      zoomRef.current = next;
      setZoom(next);
      Object.assign(g, { distance, centerX: x, centerY: y });
      return;
    }
    if (Math.hypot(event.clientX - g.x, event.clientY - g.y) <= 8 && !g.moved) return;
    g.moved = true;
    if (zoomRef.current.scale > 1) {
      const next = {
        ...zoomRef.current,
        x: zoomRef.current.x + event.clientX - g.x,
        y: zoomRef.current.y + event.clientY - g.y,
      };
      zoomRef.current = next;
      setZoom(next);
      g.x = event.clientX;
      g.y = event.clientY;
    } else if (!g.multi && !g.paged) {
      const step = swipeStep(event.clientX - g.x, event.clientY - g.y);
      if (step) {
        g.paged = true;
        queues.current?.pager.add(step);
      }
    }
  }
  function pointerUp(event: React.PointerEvent) {
    const was = pointers.current.delete(event.pointerId);
    if (!was || props.disabled || gesture.current.multi || gesture.current.moved || event.type === 'pointercancel')
      return;
    const point = cell(event.clientX, event.clientY);
    props.onMouse([
      { ...point, action: 'down', button: 'left' },
      { ...point, action: 'up', button: 'left' },
    ]);
    if (!touch.current) terminal.current?.focus();
  }
  return (
    <div
      ref={viewport}
      role="region"
      aria-label="终端画面"
      className="herdr-terminal relative min-h-0 flex-1 overflow-hidden bg-terminal"
      style={{ touchAction: 'none' }}
      onPointerDown={pointerDown}
      onPointerMove={pointerMove}
      onPointerUp={pointerUp}
      onPointerCancel={pointerUp}
      onWheelCapture={(event) => {
        // xterm otherwise converts wheel events into cursor keys or its own mouse report.
        event.stopPropagation();
        if (!props.disabled) {
          wheelCell.current = cell(event.clientX, event.clientY);
          queues.current?.wheel.add(Math.sign(event.deltaY) * Math.max(1, Math.min(8, Math.ceil(Math.abs(event.deltaY) / 30))));
        }
      }}
    >
      <div
        ref={mount}
        className="h-full w-full"
        data-terminal-transform
        style={{
          transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})`,
          transformOrigin: '0 0',
          padding: 8,
        }}
      />
      {hint !== undefined && zoom.scale === 1 && (
        <span role="status" aria-label="翻页"
          className="pointer-events-none absolute right-2 top-2 border border-[var(--terminal-foreground)] bg-terminal px-2 py-1 text-sm font-semibold tabular-nums text-[var(--terminal-foreground)]">
          {hint === 0 ? '0' : `${hint > 0 ? '↓' : '↑'} ${Math.abs(hint)}`}
        </span>
      )}
      {zoom.scale > 1 && (
        <Button
          type="button"
          variant="secondary"
          aria-label="恢复原大小"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => {
            zoomRef.current = initialZoom;
            setZoom(initialZoom);
          }}
          className="absolute right-2 top-2 min-h-10"
        >
          {Math.round(zoom.scale * 100)}% · 还原
        </Button>
      )}
    </div>
  );
}
