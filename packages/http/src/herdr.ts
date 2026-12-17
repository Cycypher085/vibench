import type { Device } from './common.ts';
import type { VersionInfo } from './version.ts';

/** Server-normalized status; raw herdr values are not part of the HTTP boundary. */
export type HerdrStatusValue = 'blocked' | 'done' | 'working' | 'idle' | 'unknown';

/** A herdr Agent is identified by its device and pane, independently of Vibench sessions. */
export interface HerdrAgentView {
  paneId: string;
  workspaceId: string;
  tabId: string;
  kind: string;
  name: string | null;
  title: string | null;
  cwd: string | null;
  status: HerdrStatusValue;
  statusSince: string;
  blockedSince: string | null;
}

/** GET /api/herdr returns { devices: HerdrDeviceView[] }, only for devices with herdr enabled. */
export interface HerdrDeviceView {
  deviceId: string;
  deviceName: string;
  online: boolean;
  status: Device['herdr'];
  /** A newer revision replaces this device's entire cached view. */
  revision: number;
  workspaces: { id: string; number: number; label: string }[];
  tabs: { id: string; workspaceId: string; label: string }[];
  /** Empty when the device is offline or herdr is unavailable. */
  agents: HerdrAgentView[];
}

/** Shared control state. Browser reconnect/staleness is local UI state, not an extra Server state. */
export type HerdrTerminalState =
  | 'opening'
  | 'live'
  | 'busy'
  | 'taken_over'
  | 'released'
  | 'exited'
  | 'offline'
  | 'failed';

/** Positive integer columns and rows. Server clamps the shared size to the original snapshot size. */
export interface HerdrTerminalSize {
  cols: number;
  rows: number;
}

export interface HerdrTerminalView {
  state: HerdrTerminalState;
  /** Original diagnostic or close reason, null when there is none. */
  detail: string | null;
  viewers: number;
  size: HerdrTerminalSize | null;
  serverStale: boolean;
}

/** ANSI frame with base64 bytes; seq belongs to the current control stream, not the session outbox. */
export interface HerdrFrame {
  seq: number;
  full: boolean;
  width: number;
  height: number;
  bytes: string;
}

/** GET /api/herdr/terminal/stream, before URL encoding. Version query is added by withVersionQuery. */
export interface HerdrTerminalStreamQuery {
  device: string;
  pane: string;
  cols: number;
  rows: number;
}

/** Dedicated SSE: unnamed data events, separate from the global /api/stream PushEvent channel. */
export type HerdrTerminalEvent =
  | { type: 'ready'; versions: VersionInfo; viewerId: string; terminal: HerdrTerminalView; replay: HerdrFrame[] }
  | { type: 'frame'; frame: HerdrFrame }
  | { type: 'terminal'; terminal: HerdrTerminalView }
  | { type: 'ping' };

/** POST /api/herdr/terminal/:viewerId/input. Preserve text, including whitespace and escape bytes. */
export interface HerdrTerminalTextInput {
  /** Web wraps multiline text in bracketed paste. SGR wheel bytes also use this field, without submit. */
  text: string;
  /** Append a separate input containing CR, written as the next control stdin line without a fixed delay. */
  submit?: boolean;
}

/** POST /api/herdr/terminal/:viewerId/mouse. Cell coordinates are zero-based nonnegative integers. */
export interface HerdrTerminalMouseInput {
  action: 'down' | 'up' | 'drag' | 'move';
  button: 'left' | 'right' | 'middle';
  column: number;
  row: number;
  modifiers?: number;
}

/** POST /api/herdr/terminal/:viewerId/scroll. Steps are single-line scroll events at a zero-based cell. */
export interface HerdrTerminalScrollInput {
  direction: 'up' | 'down';
  steps: number;
  column: number;
  row: number;
}

/** POST /api/herdr/terminal/:viewerId/size: the size this viewer requests, before Server clamps it. */
export type HerdrTerminalSizeInput = HerdrTerminalSize;

/** POST /api/herdr/terminal/:viewerId/takeover with an empty JSON body. DELETE :viewerId has no body. */
export type HerdrTerminalTakeoverInput = Record<string, never>;

/** Terminal route errors: respectively HTTP 404, 409 (not live), 410 (Agent gone), 503 (device offline). */
export type HerdrTerminalErrorCode =
  | 'herdr_viewer_not_found'
  | 'herdr_terminal_not_live'
  | 'herdr_agent_gone'
  | 'dispatcher_offline';
