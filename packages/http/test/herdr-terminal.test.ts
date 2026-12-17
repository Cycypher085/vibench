import { describe, expectTypeOf, it } from '@vibench/test-kit';
import type {
  HerdrFrame,
  HerdrTerminalEvent,
  HerdrTerminalView,
  HerdrTerminalState,
  HerdrTerminalSize,
  HerdrTerminalStreamQuery,
  HerdrTerminalTextInput,
  HerdrTerminalMouseInput,
  HerdrTerminalSizeInput,
  HerdrTerminalTakeoverInput,
  HerdrTerminalErrorCode,
  PushEvent,
  VersionInfo,
} from '../src/index.ts';

describe('herdr terminal HTTP contract (API 17)', () => {
  it('reports every takeover state, current shared size and viewer count', () => {
    expectTypeOf<HerdrTerminalState>().toEqualTypeOf<
      'opening' | 'live' | 'busy' | 'taken_over' | 'released' | 'exited' | 'offline' | 'failed'
    >();
    expectTypeOf<HerdrTerminalSize>().toEqualTypeOf<{ cols: number; rows: number }>();
    expectTypeOf<HerdrTerminalView>().toEqualTypeOf<{
      state: HerdrTerminalState;
      detail: string | null;
      viewers: number;
      size: HerdrTerminalSize | null;
      serverStale: boolean;
    }>();
  });

  it('carries ANSI base64 frames without the Dispatcher stream envelope', () => {
    expectTypeOf<HerdrFrame>().toEqualTypeOf<{
      seq: number;
      full: boolean;
      width: number;
      height: number;
      bytes: string;
    }>();
  });

  it('opens a dedicated stream with versions, viewer identity and replay, followed by frames, state or ping', () => {
    expectTypeOf<HerdrTerminalStreamQuery>().toEqualTypeOf<{
      device: string;
      pane: string;
      cols: number;
      rows: number;
    }>();
    expectTypeOf<HerdrTerminalEvent>().toEqualTypeOf<
      | { type: 'ready'; versions: VersionInfo; viewerId: string; terminal: HerdrTerminalView; replay: HerdrFrame[] }
      | { type: 'frame'; frame: HerdrFrame }
      | { type: 'terminal'; terminal: HerdrTerminalView }
      | { type: 'ping' }
    >();
    expectTypeOf<Extract<PushEvent, { type: 'frame' | 'terminal' }>>().toEqualTypeOf<never>();
  });

  it('sends text verbatim, optionally submitting with a separate CR; scroll also uses this request', () => {
    expectTypeOf<HerdrTerminalTextInput>().toEqualTypeOf<{ text: string; submit?: boolean }>();
  });

  it('uses zero-based mouse cells, an optional modifier mask and explicit size or takeover bodies', () => {
    expectTypeOf<HerdrTerminalMouseInput>().toEqualTypeOf<{
      action: 'down' | 'up' | 'drag' | 'move';
      button: 'left' | 'right' | 'middle';
      column: number;
      row: number;
      modifiers?: number;
    }>();
    expectTypeOf<HerdrTerminalSizeInput>().toEqualTypeOf<{ cols: number; rows: number }>();
    expectTypeOf<HerdrTerminalTakeoverInput>().toEqualTypeOf<Record<string, never>>();
  });

  it('distinguishes a missing viewer, non-live control, departed Agent and offline device', () => {
    expectTypeOf<HerdrTerminalErrorCode>().toEqualTypeOf<
      'herdr_viewer_not_found' | 'herdr_terminal_not_live' | 'herdr_agent_gone' | 'dispatcher_offline'
    >();
  });
});
