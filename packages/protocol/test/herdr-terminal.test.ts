import { describe, expect, it } from '@vibench/test-kit';
import {
  COMMAND_NAMES,
  ERROR_CODES,
  commandSchema,
  dispatcherMessageSchema,
  parseDispatcherMessage,
  parseServerMessage,
  serverMessageSchema,
} from '../src/index.ts';
import { loadFixtures } from './fixtures.ts';

function fixture(name: string): any {
  return structuredClone(loadFixtures('valid').find((item) => item.name === `${name}.json`)!.message);
}

describe('herdr terminal control (v14)', () => {
  it('opens, writes and closes a stream independently of Vibench sessions', () => {
    expect(COMMAND_NAMES.filter((name) => name.startsWith('herdr.terminal.'))).toEqual([
      'herdr.terminal.open',
      'herdr.terminal.write',
      'herdr.terminal.close',
    ]);
    for (const action of ['open', 'write', 'close']) {
      const message = fixture(`command.herdr.terminal.${action}`);
      expect(parseServerMessage(JSON.stringify(message))).toEqual(message);
      expect(dispatcherMessageSchema.safeParse(message).success).toBe(false);
      const result = fixture(`result.herdr.terminal.${action}`);
      expect(dispatcherMessageSchema.parse(result)).toEqual(result);
    }
  });

  it('keeps multiline paste, a separate CR and SGR wheel bytes in their original order', () => {
    const message = fixture('command.herdr.terminal.write');
    const parsed = commandSchema.parse(message);
    expect(parsed.payload).toEqual(message.payload);
    expect(
      message.payload.inputs.filter((input: any) => input.type === 'input').map((input: any) => input.text),
    ).toEqual(['\x1b[200~  中文\n第二行  \x1b[201~', '\r', '\x1b[<64;2;2M']);
  });

  it('can explicitly take over a busy pane, leaving size selection to Server', () => {
    const message = fixture('command.herdr.terminal.open');
    message.payload.takeover = true;
    expect(serverMessageSchema.parse(message)).toEqual(message);
    delete message.payload.cols;
    delete message.payload.rows;
    expect(serverMessageSchema.parse(message)).toEqual(message);
  });

  it.each(['streamId', 'paneId', 'takeover'])('rejects open without %s', (field) => {
    const message = fixture('command.herdr.terminal.open');
    delete message.payload[field];
    expect(serverMessageSchema.safeParse(message).success).toBe(false);
  });

  it.each([
    { type: 'resize', cols: 0, rows: 30 },
    { type: 'resize', cols: 62, rows: 1.5 },
    { type: 'mouse', action: 'wheel', button: 'left', column: 0, row: 0 },
    { type: 'mouse', action: 'down', button: 'other', column: 0, row: 0 },
    { type: 'mouse', action: 'down', button: 'left', column: 0.5, row: 0 },
    { type: 'mouse', action: 'down', button: 'left', column: 0, row: -1 },
    { type: 'mouse', action: 'down', button: 'left', column: 0, row: 0, modifiers: -1 },
    { type: 'scroll', direction: 'up', lines: 5, column: 0, row: 0 },
    { type: 'scroll', direction: 'left', lines: 1, column: 0, row: 0 },
    { type: 'scroll', direction: 'down', lines: 1, column: -1, row: 0 },
    { type: 'scroll', direction: 'down', lines: 1, column: 0 },
    { type: 'release' },
    { type: 'input', text: 42 },
  ])('rejects invalid control input %j', (input) => {
    const message = fixture('command.herdr.terminal.write');
    message.payload.inputs = [input];
    expect(serverMessageSchema.safeParse(message).success).toBe(false);
  });

  it.each(['down', 'up', 'drag', 'move'])('passes zero-based %s mouse coordinates and optional modifiers', (action) => {
    const message = fixture('command.herdr.terminal.write');
    message.payload.inputs = ['left', 'middle', 'right'].map((button) => ({
      type: 'mouse',
      action,
      button,
      column: 0,
      row: 0,
    }));
    expect(serverMessageSchema.parse(message)).toEqual(message);
  });

  it.each(['full', 'delta'])(
    'carries the real %s frame with ANSI base64 unchanged, without an outbox envelope',
    (kind) => {
      const message = fixture(`herdr.terminal.frame.${kind}`);
      expect(parseDispatcherMessage(JSON.stringify(message))).toEqual(message);
      expect(serverMessageSchema.safeParse(message).success).toBe(false);
      const decoded = Buffer.from(message.bytes, 'base64').toString('utf8');
      expect(decoded).toContain('\x1b[');
      expect(decoded).not.toMatch(/reorx|Atlas|Orbit|\/Users\/|~\/|\/evidence\/|\/Code\//);
    },
  );

  it.each([
    { streamId: '' },
    { seq: -1 },
    { seq: 1.5 },
    { full: 'true' },
    { width: 0 },
    { height: 1.5 },
    { encoding: 'utf8' },
    { bytes: 'bad base64' },
  ])('rejects a malformed frame %j', (patch) => {
    expect(dispatcherMessageSchema.safeParse({ ...fixture('herdr.terminal.frame.full'), ...patch }).success).toBe(
      false,
    );
  });

  it('preserves all closed reasons, including future reasons and whitespace', () => {
    for (const suffix of ['detached', 'taken-over', 'busy']) {
      const message = fixture(`herdr.terminal.closed.${suffix}`);
      expect(parseDispatcherMessage(JSON.stringify(message))).toEqual(message);
      expect(serverMessageSchema.safeParse(message).success).toBe(false);
      message.reason = '  future reason\n';
      expect(dispatcherMessageSchema.parse(message)).toEqual(message);
    }
  });

  it('names disabled, busy and failed command errors and preserves the raw detail', () => {
    expect(ERROR_CODES).toEqual(
      expect.arrayContaining(['herdr_disabled', 'herdr_terminal_busy', 'herdr_terminal_failed']),
    );
    for (const code of ['herdr_disabled', 'herdr_terminal_busy', 'herdr_terminal_failed']) {
      const result = fixture(`result.herdr.terminal.open.${code}`);
      expect(dispatcherMessageSchema.parse(result)).toEqual(result);
    }
  });
});
