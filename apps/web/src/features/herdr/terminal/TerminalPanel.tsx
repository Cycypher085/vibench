import { useCallback, useEffect, useRef, useState } from 'react';
import type { HerdrTerminalScrollInput, HerdrTerminalSize, HerdrTerminalView } from '@vibench/http';
import { api, createEventSource, version } from '@/app/runtime.ts';
import { Button } from '@/components/ui/button.tsx';
import { CautionBox } from '@/components/signals.tsx';
import { useKeyboardInset } from '@/components/use-keyboard-inset.ts';
import { Composer } from './Composer.tsx';
import { KeyBar } from './KeyBar.tsx';
import { controlKey } from './keys.ts';
import { TerminalStream } from './stream.ts';
import { type FrameWriter, TerminalView } from './TerminalView.tsx';

const initial: HerdrTerminalView = { state: 'opening', detail: null, viewers: 0, size: null, serverStale: false };
const labels: Record<HerdrTerminalView['state'], string> = {
  opening: '正在连接',
  live: '已接管',
  busy: '这个终端正在被别处操作',
  taken_over: '已被别处接管',
  released: '已释放',
  exited: '这个 Agent 已经退出',
  offline: '设备离线',
  failed: '终端连接失败',
};

export default function TerminalPanel({
  device,
  pane,
  kind,
  serverStale = false,
}: {
  device: string;
  pane: string;
  kind?: string;
  serverStale?: boolean;
}) {
  const model = useRef<TerminalStream | undefined>(undefined);
  const writer = useRef<FrameWriter | undefined>(undefined);
  const wanted = useRef<HerdrTerminalSize>({ cols: 62, rows: 20 });
  const [snapshot, setSnapshot] = useState({ terminal: initial, stale: false });
  const [error, setError] = useState<string>();
  const [taking, setTaking] = useState(false);
  const [ctrl, setCtrl] = useState(false);
  const inset = useKeyboardInset();
  const { terminal, stale } = snapshot;
  const disabled = stale || terminal.state !== 'live';

  useEffect(() => {
    const stream = new TerminalStream({
      device,
      pane,
      size: wanted.current,
      gate: version,
      createEventSource,
      release: (viewer) => api.herdrTerminalRelease(viewer),
      onFrames: (frames, reset) => writer.current?.(frames, reset),
      onChange: () =>
        setSnapshot((before) =>
          before.terminal === stream.terminal && before.stale === stream.stale
            ? before
            : { terminal: stream.terminal, stale: stream.stale },
        ),
    });
    model.current = stream;
    const visibility = () => stream.setHidden(document.visibilityState === 'hidden');
    const leave = () => stream.dispose();
    document.addEventListener('visibilitychange', visibility);
    const restore = (event: PageTransitionEvent) => { if (event.persisted) stream.start(); };
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', restore);
    stream.start();
    visibility();
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('pageshow', restore);
      stream.dispose();
      model.current = undefined;
    };
  }, [device, pane]);

  const onReady = useCallback((next: FrameWriter | undefined) => {
    writer.current = next;
  }, []);
  const onSize = useCallback((size: HerdrTerminalSize) => {
    wanted.current = size;
    const stream = model.current;
    stream?.setSize(size);
    if (stream?.viewerId && !stream.stale)
      void api.herdrTerminalSize(stream.viewerId, size).catch((error) => setError(String(error)));
  }, []);

  function inputViewerId() {
    const stream = model.current;
    if (!stream?.viewerId || stream.stale || stream.terminal.state !== 'live')
      throw new Error('终端当前不能输入，请等待重新连接或重新接管');
    return stream.viewerId;
  }
  async function send(text: string, submit = false) {
    await api.herdrTerminalInput(inputViewerId(), { text, submit });
  }
  function key(text: string) {
    const bytes = ctrl ? controlKey(text.slice(0, 1)) + text.slice(1) : text;
    setCtrl(false);
    setError(undefined);
    void send(bytes).catch((error) => setError(error instanceof Error ? error.message : String(error)));
  }
  async function scroll(input: string | HerdrTerminalScrollInput) {
    setError(undefined);
    try {
      if (typeof input === 'string') await send(input);
      else await api.herdrTerminalScroll(inputViewerId(), input);
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
      throw error;
    }
  }
  async function takeover() {
    const viewer = model.current?.viewerId;
    if (!viewer || taking) return;
    setTaking(true);
    setError(undefined);
    try {
      await api.herdrTerminalTakeover(viewer);
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setTaking(false);
    }
  }
  const canTakeover = ['busy', 'taken_over', 'released', 'failed'].includes(terminal.state) && !stale;
  return (
    <section
      aria-label="herdr 终端"
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      style={{ marginBottom: inset }}
    >
      {(serverStale || terminal.serverStale) && (
        <div className="shrink-0 p-2">
          <CautionBox>herdr server 需要重启，否则离开后桌面上这个 pane 不会恢复原来的尺寸</CautionBox>
        </div>
      )}
      <div className="flex shrink-0 items-center justify-between gap-2 border-y border-panel-edge px-3 py-2 text-xs text-muted-foreground">
        <span role="status" aria-label="终端连接状态">
          {stale ? '画面已过期，正在重连' : labels[terminal.state]}
        </span>
        <span className="shrink-0 tabular-nums">
          {terminal.size ? `${terminal.size.cols} × ${terminal.size.rows} · ` : ''}
          {terminal.viewers} 个页面
        </span>
      </div>
      <div className="relative flex min-h-0 flex-1">
        <TerminalView
          disabled={disabled}
          kind={kind}
          onScroll={scroll}
          onReady={onReady}
          onSize={onSize}
          onInput={key}
          onMouse={(events) => {
            const viewer = model.current?.viewerId;
            if (!viewer || disabled) return;
            void (async () => {
              try {
                for (const event of events) await api.herdrTerminalMouse(viewer, event);
              } catch (error) {
                setError(String(error));
              }
            })();
          }}
        />
        {disabled && (
          <div className="absolute inset-0 flex items-center justify-center bg-card/90 p-5">
            <div className="max-w-sm space-y-3 text-center">
              <p className="text-sm">{stale ? '画面已过期，正在重连' : labels[terminal.state]}</p>
              {terminal.detail && (
                <p className="whitespace-pre-wrap break-all font-mono text-xs text-muted-foreground">
                  {terminal.detail}
                </p>
              )}
              {canTakeover && (
                <Button type="button" disabled={taking} onClick={() => void takeover()}>
                  {taking ? '接管中…' : '重新接管'}
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
      {error && (
        <p
          role="alert"
          className="whitespace-pre-wrap break-words border-t border-panel-edge bg-danger-ground px-3 py-2 text-[0.8125rem] text-danger-ink"
        >
          {error}
        </p>
      )}
      <KeyBar ctrl={ctrl} disabled={disabled} onCtrl={() => setCtrl((value) => !value)} onKey={key} />
      <Composer draftKey={`herdr:${device}:${pane}`} disabled={disabled} ctrl={ctrl} onControl={key} send={send} />
    </section>
  );
}
