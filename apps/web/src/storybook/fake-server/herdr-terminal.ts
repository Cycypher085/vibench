import type { HerdrFrame, HerdrTerminalEvent, HerdrTerminalView } from '@vibench/http';
import type { ApiClient } from '@/lib/api/client.ts';
import type { EventSourceLike } from '@/lib/stream.ts';
import defaultFrames from '../data/herdr-claude-frames.json';
import type { Stage } from './stage.ts';
import { STORY_VERSIONS, streamAdmitted, versionsOf } from './version.ts';

export interface TerminalScene {
  terminal?: Partial<HerdrTerminalView>;
  disconnected?: boolean;
  resizeToViewer?: boolean;
  frames?: { at: number; frame: HerdrFrame }[];
}
type Calls = Pick<
  ApiClient,
  | 'herdrTerminalInput'
  | 'herdrTerminalMouse'
  | 'herdrTerminalScroll'
  | 'herdrTerminalSize'
  | 'herdrTerminalTakeover'
  | 'herdrTerminalRelease'
>;
type CallName = keyof Calls;
export class HerdrTerminals {
  readonly received: { call: CallName; viewer: string; input?: unknown }[] = [];
  readonly urls: string[] = [];
  private sources = new Map<string, TerminalSource>();
  constructor(private readonly stage: Stage) {}

  reset(): void {
    for (const source of this.sources.values()) source.close();
    this.sources.clear();
    this.received.length = 0;
    this.urls.length = 0;
  }

  createEventSource = (url: string): EventSourceLike => {
    this.urls.push(url);
    const viewer = `htv_story_${this.urls.length}`;
    const frames = this.stage.world.herdrTerminal?.frames ?? defaultFrames;
    const query = new URL(url, 'http://storybook').searchParams;
    const agent = this.stage.world.herdr
      ?.find((device) => device.deviceId === query.get('device'))
      ?.agents.find((agent) => agent.paneId === query.get('pane'));
    const view: HerdrTerminalView = {
      state: 'live',
      detail: null,
      size: { cols: 45, rows: 30 },
      viewers: 1,
      serverStale: false,
      ...this.stage.world.herdrTerminal?.terminal,
    };
    if (this.stage.world.herdrTerminal?.resizeToViewer)
      view.size = { cols: Number(query.get('cols')), rows: Number(query.get('rows')) };
    const first = frames[0]!.frame;
    const replay = this.stage.world.herdrTerminal?.resizeToViewer
      ? { ...first, width: view.size!.cols, height: view.size!.rows }
      : first;
    if (this.stage.world.herdr && !agent) view.state = 'exited';
    const source = new TerminalSource(view, () => this.sources.delete(viewer));
    this.sources.set(viewer, source);
    this.stage.later(30, () => {
      if (source.closed) return;
      if (!streamAdmitted(this.stage, url)) {
        source.fail();
        return;
      }
      source.emit({
        type: 'ready',
        viewerId: viewer,
        versions: versionsOf(this.stage) as typeof STORY_VERSIONS,
        terminal: view,
        replay: view.state === 'opening' ? [] : [replay],
      });
      if (this.stage.world.herdrTerminal?.disconnected) {
        this.stage.later(50, () => source.fail());
        return;
      }
      if (view.state === 'live')
        for (const item of frames.slice(1))
          this.stage.later(item.at, () => source.emit({ type: 'frame', frame: item.frame }));
      const ping = () => {
        if (!source.closed) {
          source.emit({ type: 'ping' });
          this.stage.later(15_000, ping);
        }
      };
      this.stage.later(15_000, ping);
    });
    return source;
  };

  // Stories can advance a recorded frame explicitly, without racing a timer during measurements.
  pushFrame(frame: HerdrFrame): void {
    for (const source of this.sources.values()) source.emit({ type: 'frame', frame });
  }

  readonly calls: Calls = {
    herdrTerminalInput: (viewer, input) => this.answer('herdrTerminalInput', viewer, input),
    herdrTerminalMouse: (viewer, input) => this.answer('herdrTerminalMouse', viewer, input),
    herdrTerminalScroll: (viewer, input) => this.answer('herdrTerminalScroll', viewer, input),
    herdrTerminalSize: (viewer, input) => this.answer('herdrTerminalSize', viewer, input, () => {
      if (!this.stage.world.herdrTerminal?.resizeToViewer) return;
      const source = this.sources.get(viewer);
      if (!source) return;
      source.view = { ...source.view, size: input };
      source.emit({ type: 'terminal', terminal: source.view });
      const frame = (this.stage.world.herdrTerminal.frames ?? defaultFrames)[0]!.frame;
      source.emit({ type: 'frame', frame: { ...frame, seq: ++source.sequence, width: input.cols, height: input.rows } });
    }),
    herdrTerminalRelease: (viewer) =>
      this.answer('herdrTerminalRelease', viewer, undefined, () => this.sources.get(viewer)?.close()),
    herdrTerminalTakeover: (viewer) =>
      this.answer('herdrTerminalTakeover', viewer, undefined, () => {
        const source = this.sources.get(viewer);
        if (!source) return;
        source.view = { ...source.view, state: 'live', detail: null };
        source.emit({ type: 'terminal', terminal: source.view });
        source.emit({ type: 'frame', frame: (this.stage.world.herdrTerminal?.frames ?? defaultFrames)[0]!.frame });
      }),
  };

  private answer(call: CallName, viewer: string, input?: unknown, work?: () => void): Promise<void> {
    this.received.push({ call, viewer, input: structuredClone(input) });
    return this.stage.answer(call, () => {
      work?.();
    });
  }
}

class TerminalSource implements EventSourceLike {
  sequence = 1;
  readyState = 0;
  closed = false;
  onmessage: EventSourceLike['onmessage'] = null;
  onerror: EventSourceLike['onerror'] = null;
  constructor(
    public view: HerdrTerminalView,
    private readonly onClose: () => void,
  ) {}
  emit(event: HerdrTerminalEvent): void {
    if (this.closed) return;
    this.readyState = 1;
    this.onmessage?.(new MessageEvent('message', { data: JSON.stringify(event) }));
  }
  fail(): void {
    if (!this.closed) {
      this.close();
      this.onerror?.(new Event('error'));
    }
  }
  close(): void {
    this.readyState = 2;
    this.closed = true;
    this.onClose();
  }
}
