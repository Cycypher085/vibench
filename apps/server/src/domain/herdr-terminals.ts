import type { HerdrFrame, HerdrTerminalEvent, HerdrTerminalMouseInput, HerdrTerminalScrollInput, HerdrTerminalSize, HerdrTerminalState, HerdrTerminalTextInput, HerdrTerminalView } from '@vibench/http';
import type { HerdrTerminalClosedMessage, HerdrTerminalFrameMessage, HerdrTerminalInput } from '@vibench/protocol';
import type { HerdrDirectory } from './herdr.ts';
import type { DispatcherGateway } from '../gateway/gateway.ts';
import type { Logger } from '../logger.ts';
import { AppError, commandFailed, errorText } from '../errors.ts';
import { newId } from '../ids.ts';

export interface TerminalIdentity { loginHash: string; source: 'local' | 'tunnel' }
type Send = (event: HerdrTerminalEvent) => void;
interface Viewer {
  id: string;
  identity: TerminalIdentity;
  terminal: Terminal;
  size: HerdrTerminalSize;
  send?: Send;
  grace?: NodeJS.Timeout;
}
interface Terminal {
  deviceId: string;
  paneId: string;
  source: TerminalIdentity['source'];
  state: HerdrTerminalState;
  detail: string | null;
  streamId?: string;
  size: HerdrTerminalSize | null;
  original?: HerdrTerminalSize;
  viewers: Map<string, Viewer>;
  replay: HerdrFrame[];
  bytes: number;
  lastSeq: number;
  refreshing: boolean;
  idle?: NodeJS.Timeout;
}
const CACHE_LIMIT = 512 * 1024;
const GRACE_MS = 60_000;
const IDLE_MS = 10 * 60_000;
const WRITE_TIMEOUT_MS = 5000;

/** Owns shared controls and viewer lifetimes. Frames are ephemeral and never enter the database. */
export class TerminalHub {
  private readonly directory: HerdrDirectory;
  private readonly gateway: DispatcherGateway;
  private readonly logger: Logger;
  private readonly terminals = new Map<string, Terminal>();
  private readonly viewers = new Map<string, Viewer>();
  private readonly streams = new Map<string, Terminal>();
  private readonly awaitingSnapshot = new Set<string>();

  constructor(directory: HerdrDirectory, gateway: DispatcherGateway, logger: Logger) {
    this.directory = directory;
    this.gateway = gateway;
    this.logger = logger;
  }

  join(identity: TerminalIdentity, deviceId: string, paneId: string, size: HerdrTerminalSize, send?: Send) {
    this.requireAgent(deviceId, paneId);
    const key = JSON.stringify([deviceId, paneId]);
    let terminal = this.terminals.get(key);
    if (!terminal) {
      terminal = { deviceId, paneId, source: identity.source, state: 'released', detail: null, size: null,
        viewers: new Map(), replay: [], bytes: 0, lastSeq: -1, refreshing: false };
      this.terminals.set(key, terminal);
    }
    const viewer: Viewer = { id: newId('hv'), identity, terminal, size, send };
    this.viewers.set(viewer.id, viewer);
    terminal.viewers.set(viewer.id, viewer);
    // A new page shares a live/opening control, but never silently takes over a busy pane.
    if (terminal.state === 'released' && terminal.viewers.size === 1) void this.open(terminal, false);
    else if (terminal.state === 'live') this.resizeInBackground(terminal);
    this.publish(terminal);
    return { viewerId: viewer.id, terminal: this.view(terminal), replay: [...terminal.replay] };
  }

  /** Called synchronously by createEventStream after its ready event is queued. */
  subscribe(identity: TerminalIdentity, viewerId: string, send: Send): () => void {
    const viewer = this.viewer(identity, viewerId);
    viewer.send = send;
    return () => { if (this.viewers.get(viewerId) === viewer) this.leave(identity, viewerId, { immediate: false }); };
  }

  leave(identity: TerminalIdentity, viewerId: string, options: { immediate: boolean }): void {
    const viewer = this.viewer(identity, viewerId);
    viewer.send = undefined;
    clearTimeout(viewer.grace);
    if (options.immediate) this.removeViewer(viewer);
    else {
      viewer.grace = setTimeout(() => this.removeViewer(viewer), GRACE_MS);
      viewer.grace.unref();
      this.publish(viewer.terminal);
    }
  }

  async input(identity: TerminalIdentity, viewerId: string, body: HerdrTerminalTextInput): Promise<void> {
    const terminal = this.liveViewer(identity, viewerId).terminal;
    const inputs: HerdrTerminalInput[] = [{ type: 'input', text: body.text }];
    if (body.submit) inputs.push({ type: 'input', text: '\r' });
    this.armIdle(terminal);
    await this.write(terminal, inputs);
  }

  async mouse(identity: TerminalIdentity, viewerId: string, body: HerdrTerminalMouseInput): Promise<void> {
    const terminal = this.liveViewer(identity, viewerId).terminal;
    this.armIdle(terminal);
    await this.write(terminal, [{ type: 'mouse', ...body }]);
  }

  async scroll(
    identity: TerminalIdentity,
    viewerId: string,
    { steps, ...scroll }: HerdrTerminalScrollInput,
  ): Promise<void> {
    const terminal = this.liveViewer(identity, viewerId).terminal;
    const input: HerdrTerminalInput = { type: 'scroll', lines: 1, ...scroll };
    this.armIdle(terminal);
    await this.write(terminal, Array<HerdrTerminalInput>(steps).fill(input));
  }

  async size(identity: TerminalIdentity, viewerId: string, size: HerdrTerminalSize): Promise<void> {
    const viewer = this.viewer(identity, viewerId);
    viewer.size = size;
    if (viewer.terminal.state === 'live') await this.resize(viewer.terminal);
  }

  async takeover(identity: TerminalIdentity, viewerId: string): Promise<void> {
    const terminal = this.viewer(identity, viewerId).terminal;
    this.requireAgent(terminal.deviceId, terminal.paneId);
    // Duplicate taps while opening must not create two controllers.
    if (terminal.state === 'opening' || terminal.state === 'live') return;
    terminal.source = identity.source;
    await this.open(terminal, true);
  }

  frame(deviceId: string, message: HerdrTerminalFrameMessage): void {
    const terminal = this.streams.get(message.streamId);
    if (!terminal || terminal.deviceId !== deviceId || message.seq <= terminal.lastSeq) return;
    terminal.lastSeq = message.seq;
    const { seq, full, width, height, bytes } = message;
    const frame: HerdrFrame = { seq, full, width, height, bytes };
    const refreshing = terminal.refreshing;
    if (full) {
      terminal.replay = [];
      terminal.bytes = 0;
      terminal.refreshing = false;
    }
    // A new viewer can only replay a complete screen, never an orphaned delta.
    if (full || terminal.replay.length) {
      const size = Buffer.byteLength(JSON.stringify(frame)) + 1;
      if (terminal.bytes + size <= CACHE_LIMIT) {
        terminal.replay.push(frame);
        terminal.bytes += size;
      } else {
        terminal.replay = [];
        terminal.bytes = 0;
        terminal.refreshing = true;
        if (!refreshing && terminal.size) {
          this.backgroundWrite(terminal, [{ type: 'resize', ...terminal.size }]);
        }
      }
    }
    this.broadcast(terminal, { type: 'frame', frame });
  }

  closed(deviceId: string, message: HerdrTerminalClosedMessage): void {
    const terminal = this.streams.get(message.streamId);
    if (!terminal || terminal.deviceId !== deviceId) return;
    this.forgetStream(terminal);
    const state = !this.directory.agent(deviceId, terminal.paneId) ? 'exited'
      : message.reason.includes('already has an attached client') ? 'busy'
      : message.reason === 'detached' ? 'released'
      : message.reason.includes('taken over') ? 'taken_over' : 'failed';
    this.setState(terminal, state, message.reason);
    this.log(terminal, state, message.reason);
  }

  /** A connected snapshot is the evidence that an offline pane is still an Agent. */
  syncDevice(deviceId: string): void {
    this.awaitingSnapshot.delete(deviceId);
    for (const terminal of this.terminals.values()) {
      if (terminal.deviceId !== deviceId) continue;
      if (!this.directory.agent(deviceId, terminal.paneId)) this.release(terminal, 'exited', 'agent_gone');
      else if (terminal.state === 'offline' && terminal.viewers.size) void this.open(terminal, false);
    }
  }

  disconnect(deviceId: string): void {
    this.awaitingSnapshot.add(deviceId);
    for (const terminal of this.terminals.values()) if (terminal.deviceId === deviceId) {
      this.forgetStream(terminal);
      this.setState(terminal, 'offline', 'dispatcher_offline');
      this.log(terminal, 'offline', 'dispatcher_offline');
    }
  }

  ready(deviceId: string): void {
    // Do not reopen from the previous connection's retained directory snapshot.
    if ([...this.terminals.values()].some(t => t.deviceId === deviceId && t.state === 'offline'))
      this.awaitingSnapshot.add(deviceId);
  }

  removeDevice(deviceId: string): void {
    for (const terminal of this.terminals.values()) if (terminal.deviceId === deviceId)
      this.release(terminal, 'exited', 'device_removed');
    this.awaitingSnapshot.delete(deviceId);
  }

  watched(deviceId: string, paneId: string): boolean {
    const terminal = this.terminals.get(JSON.stringify([deviceId, paneId]));
    return terminal?.state === 'live' && [...terminal.viewers.values()].some(v => !v.grace);
  }

  close(): void {
    for (const terminal of this.terminals.values()) {
      this.release(terminal, 'released', 'server_shutdown');
      for (const viewer of terminal.viewers.values()) clearTimeout(viewer.grace);
    }
    this.terminals.clear(); this.viewers.clear(); this.streams.clear();
  }

  private async open(terminal: Terminal, takeover: boolean): Promise<void> {
    const original = this.directory.size(terminal.deviceId, terminal.paneId);
    if (!original) {
      this.setState(terminal, 'failed', 'herdr snapshot has no pane size');
      return;
    }
    const previous = terminal.streamId;
    this.forgetStream(terminal);
    if (previous) void this.gateway.sendCommand(terminal.deviceId, 'herdr.terminal.close', { streamId: previous });
    terminal.original = original;
    terminal.size = this.targetSize(terminal);
    terminal.replay = []; terminal.bytes = 0; terminal.lastSeq = -1; terminal.refreshing = false;
    const streamId = newId('ht');
    terminal.streamId = streamId;
    this.streams.set(streamId, terminal);
    this.setState(terminal, 'opening', null);
    this.armIdle(terminal);
    this.log(terminal, 'open', takeover ? 'takeover' : 'join');
    const outcome = await this.gateway.sendCommand(terminal.deviceId, 'herdr.terminal.open', {
      streamId, paneId: terminal.paneId, ...terminal.size!, takeover,
    });
    if (terminal.streamId !== streamId) return;
    if (!outcome.ok) {
      this.forgetStream(terminal);
      this.setState(terminal, outcome.error.code === 'herdr_terminal_busy' ? 'busy' : 'failed', errorText(outcome.error));
      this.log(terminal, terminal.state, errorText(outcome.error));
      return;
    }
    this.setState(terminal, 'live', null);
    // Another page may have joined or resized while the open command was in flight.
    this.resizeInBackground(terminal);
  }

  private requireAgent(deviceId: string, paneId: string): void {
    if (!this.gateway.isOnline(deviceId)) throw new AppError(503, 'dispatcher_offline', '设备离线');
    if (this.awaitingSnapshot.has(deviceId)) throw new AppError(409, 'herdr_terminal_not_live', '正在等待设备快照');
    if (!this.directory.agent(deviceId, paneId)) throw new AppError(410, 'herdr_agent_gone', '这个 Agent 已经退出');
  }

  private viewer(identity: TerminalIdentity, id: string): Viewer {
    const viewer = this.viewers.get(id);
    if (!viewer || viewer.identity.loginHash !== identity.loginHash || viewer.identity.source !== identity.source)
      throw new AppError(404, 'herdr_viewer_not_found', '终端页面不存在');
    return viewer;
  }

  private liveViewer(identity: TerminalIdentity, id: string): Viewer {
    const viewer = this.viewer(identity, id);
    this.requireAgent(viewer.terminal.deviceId, viewer.terminal.paneId);
    if (viewer.terminal.state !== 'live') throw new AppError(409, 'herdr_terminal_not_live', '终端接管已结束');
    return viewer;
  }

  private targetSize(terminal: Terminal): HerdrTerminalSize {
    const sizes = [...terminal.viewers.values()].filter(v => !v.grace).map(v => v.size);
    return { cols: Math.min(terminal.original!.cols, ...sizes.map(s => s.cols)), rows: Math.min(terminal.original!.rows, ...sizes.map(s => s.rows)) };
  }

  private async resize(terminal: Terminal): Promise<void> {
    const size = this.targetSize(terminal);
    if (terminal.size?.cols === size.cols && terminal.size.rows === size.rows) return;
    const previous = terminal.size;
    const streamId = terminal.streamId;
    if (!streamId) return;
    terminal.size = size;
    this.publish(terminal);
    const outcome = await this.gateway.sendCommand(terminal.deviceId, 'herdr.terminal.write', {
      streamId, inputs: [{ type: 'resize', ...size }],
    }, WRITE_TIMEOUT_MS);
    if (!outcome.ok) {
      // A failed resize must not hide a later explicit attempt at the same requested size.
      // Never roll back another viewer's newer resize or a replacement control.
      if (terminal.streamId === streamId && terminal.size === size) {
        terminal.size = previous;
        this.publish(terminal);
      }
      throw commandFailed(outcome.error);
    }
  }

  private resizeInBackground(terminal: Terminal): void {
    void this.resize(terminal).catch(error => this.backgroundFailure(terminal, error));
  }

  private async write(terminal: Terminal, inputs: HerdrTerminalInput[]): Promise<void> {
    if (!terminal.streamId) throw new AppError(409, 'herdr_terminal_not_live', '终端接管已结束');
    const outcome = await this.gateway.sendCommand(terminal.deviceId, 'herdr.terminal.write', { streamId: terminal.streamId, inputs }, WRITE_TIMEOUT_MS);
    if (!outcome.ok) throw commandFailed(outcome.error);
  }

  private backgroundWrite(terminal: Terminal, inputs: HerdrTerminalInput[]): void {
    void this.write(terminal, inputs).catch(error => this.backgroundFailure(terminal, error));
  }

  private backgroundFailure(terminal: Terminal, error: unknown): void {
    this.logger.warn('herdr terminal write failed', { deviceId: terminal.deviceId, paneId: terminal.paneId, error: String(error) });
  }

  private removeViewer(viewer: Viewer): void {
    clearTimeout(viewer.grace);
    const terminal = viewer.terminal;
    if (!terminal.viewers.delete(viewer.id)) return;
    this.viewers.delete(viewer.id);
    if (!terminal.viewers.size) {
      this.release(terminal, 'released', 'last_viewer_left');
      this.terminals.delete(JSON.stringify([terminal.deviceId, terminal.paneId]));
    } else {
      if (terminal.state === 'live') this.resizeInBackground(terminal);
      this.publish(terminal);
    }
  }

  private release(terminal: Terminal, state: HerdrTerminalState, reason: string): void {
    const streamId = terminal.streamId;
    this.forgetStream(terminal);
    terminal.replay = []; terminal.bytes = 0;
    this.setState(terminal, state, reason);
    if (streamId) {
      void this.gateway.sendCommand(terminal.deviceId, 'herdr.terminal.close', { streamId });
      this.log(terminal, 'release', reason);
    }
  }

  private forgetStream(terminal: Terminal): void {
    if (terminal.streamId) this.streams.delete(terminal.streamId);
    terminal.streamId = undefined;
    clearTimeout(terminal.idle); terminal.idle = undefined;
  }

  private armIdle(terminal: Terminal): void {
    clearTimeout(terminal.idle);
    terminal.idle = setTimeout(() => this.release(terminal, 'released', 'idle_timeout'), IDLE_MS);
    terminal.idle.unref();
  }

  private view(terminal: Terminal): HerdrTerminalView {
    return { state: terminal.state, detail: terminal.detail, viewers: [...terminal.viewers.values()].filter(v => !v.grace).length,
      size: terminal.size, serverStale: this.directory.view(terminal.deviceId)?.status?.serverStale ?? false };
  }
  private setState(terminal: Terminal, state: HerdrTerminalState, detail: string | null): void {
    terminal.state = state; terminal.detail = detail; this.publish(terminal);
  }
  private publish(terminal: Terminal): void { this.broadcast(terminal, { type: 'terminal', terminal: this.view(terminal) }); }
  private broadcast(terminal: Terminal, event: HerdrTerminalEvent): void {
    for (const viewer of terminal.viewers.values()) viewer.send?.(event);
  }
  private log(terminal: Terminal, action: string, reason: string): void {
    this.logger.info('herdr terminal', { deviceId: terminal.deviceId, paneId: terminal.paneId, source: terminal.source, action, reason });
  }
}
