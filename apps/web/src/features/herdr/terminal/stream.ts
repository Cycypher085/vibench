import type { HerdrFrame, HerdrTerminalEvent, HerdrTerminalSize, HerdrTerminalView } from '@vibench/http';
import type { EventSourceLike, StreamGate } from '@/lib/stream.ts';
import { withVersionQuery } from '@/lib/connection/versions.ts';

interface Options {
  device: string;
  pane: string;
  size: HerdrTerminalSize;
  gate: StreamGate;
  createEventSource: (url: string) => EventSourceLike;
  release: (viewerId: string) => Promise<unknown>;
  onFrames: (frames: HerdrFrame[], reset: boolean) => void | Promise<void>;
  onChange: () => void;
}

/** A viewer has its own stream. Never retry an input; only the read connection is retried. */
export class TerminalStream {
  viewerId: string | undefined;
  terminal: HerdrTerminalView = { state: 'opening', detail: null, viewers: 0, size: null, serverStale: false };
  stale = false;
  private source: EventSourceLike | undefined;
  private running = false;
  private suspended = false;
  private confirmed = false;
  private hasFrame = false;
  private generation = 0;
  private backoff = 1000;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private silence: ReturnType<typeof setTimeout> | undefined;
  private background: ReturnType<typeof setTimeout> | undefined;
  private unwatch: (() => void) | undefined;

  constructor(private readonly options: Options) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.suspended = false;
    this.unwatch = this.options.gate.watch(() => {
      const status = this.options.gate.state.status;
      if (status === 'mismatch' || status === 'unreadable') this.block();
      else if (status === 'equal' && !this.source && !this.retry && !this.suspended) void this.connect();
    });
    void this.connect();
  }

  setSize(size: HerdrTerminalSize): void {
    this.options.size = size;
  }

  setHidden(hidden: boolean): void {
    clearTimeout(this.background);
    if (hidden) {
      this.background = setTimeout(() => {
        this.suspended = true;
        this.block();
        this.release();
      }, 60_000);
    } else if (this.suspended && this.running) {
      this.suspended = false;
      void this.connect();
    }
  }

  dispose(): void {
    this.running = false;
    this.block();
    clearTimeout(this.background);
    this.unwatch?.();
    this.unwatch = undefined;
    this.release();
  }

  private async connect(): Promise<void> {
    const generation = ++this.generation;
    const state = await this.options.gate.ready();
    if (generation !== this.generation || !this.running || this.suspended) return;
    if (state.status !== 'equal') {
      if (state.status === 'offline') this.lost();
      return;
    }
    const query = new URLSearchParams({
      device: this.options.device,
      pane: this.options.pane,
      cols: String(this.options.size.cols),
      rows: String(this.options.size.rows),
    });
    const source = this.options.createEventSource(
      withVersionQuery(`/api/herdr/terminal/stream?${query}`, this.options.gate.client),
    );
    this.source = source;
    this.confirmed = false;
    source.onmessage = (event) => {
      if (this.source !== source) return;
      // The event boundary owns parsing errors; corrupt data makes this picture stale.
      try {
        this.receive(JSON.parse(event.data) as HerdrTerminalEvent);
      } catch {
        this.lost();
      }
    };
    source.onerror = () => {
      if (this.source === source) this.lost();
    };
    this.watchSilence();
  }

  private receive(event: HerdrTerminalEvent): void {
    if (event.type === 'ready') {
      if (!this.options.gate.inspectReady(event.versions)) {
        this.block();
        return;
      }
      const oldViewer = this.viewerId;
      this.viewerId = event.viewerId;
      if (oldViewer && oldViewer !== event.viewerId) void this.options.release(oldViewer).catch(() => undefined);
      this.confirmed = true;
      this.backoff = 1000;
      this.terminal = event.terminal;
      this.hasFrame = false;
      this.stale = event.terminal.state === 'live';
      this.render(event.replay, true);
    } else {
      if (!this.confirmed) return;
      if (event.type === 'frame') {
        this.render([event.frame], event.frame.full);
      } else if (event.type === 'terminal') {
        this.terminal = event.terminal;
        this.stale = event.terminal.state === 'live' && !this.hasFrame;
      }
    }
    this.watchSilence();
    this.options.onChange();
  }

  private render(frames: HerdrFrame[], reset: boolean): void {
    const generation = this.generation;
    const recover = () => {
      if (generation !== this.generation || !this.running || !frames.some(frame => frame.full)) return;
      this.hasFrame = true;
      this.stale = false;
      this.options.onChange();
    };
    const rendered = this.options.onFrames(frames, reset);
    if (rendered) void rendered.then(recover).catch(() => { if (generation === this.generation) this.lost(); });
    else recover();
  }

  private lost(): void {
    this.block();
    if (!this.running || this.suspended) return;
    // EventSource cannot expose a refused HTTP response; ask the version endpoint too.
    void this.options.gate.check();
    this.retry = setTimeout(() => {
      this.retry = undefined;
      void this.connect();
    }, this.backoff);
    this.backoff = Math.min(15_000, this.backoff * 2);
  }

  private block(): void {
    this.generation++;
    this.source?.close();
    this.source = undefined;
    this.confirmed = false;
    clearTimeout(this.retry);
    this.retry = undefined;
    clearTimeout(this.silence);
    this.stale = true;
    this.options.onChange();
  }

  private release(): void {
    const viewer = this.viewerId;
    this.viewerId = undefined;
    if (viewer) void this.options.release(viewer).catch(() => undefined);
  }

  private watchSilence(): void {
    clearTimeout(this.silence);
    this.silence = setTimeout(() => this.lost(), 45_000);
  }
}
