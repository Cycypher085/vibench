// session.start images (protocol v12): the server picks the images of the first message; the drivers
// only translate them into the Agent's own input. Without images the input is what it always was.
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SessionImage } from '@vibench/protocol';
import { SdkDriver } from '../src/agents/claude/sdk-driver.ts';
import { CodexDriver } from '../src/agents/codex/driver.ts';
import { RpcError } from '../src/agents/codex/transport.ts';
import { CommandError } from '../src/errors.ts';
import { createLogger } from '../src/log.ts';
import { FakeCodex } from './support/fake-codex.ts';
import { FakeSdk } from './support/fake-sdk.ts';

const dir = mkdtempSync(join(tmpdir(), 'vibench-images-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const png = join(dir, 'design.png');
const jpeg = join(dir, 'photo.jpg');
writeFileSync(png, Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]));
writeFileSync(jpeg, Buffer.from([0xff, 0xd8, 0xff, 4, 5]));
const images: SessionImage[] = [
  { path: png, mime: 'image/png' },
  { path: jpeg, mime: 'image/jpeg' },
];
const text = `  看这两张 [Image #1: ${png}] [Image #2: ${jpeg}]\n`;

async function failure(promise: Promise<unknown>): Promise<CommandError> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  if (!(error instanceof CommandError)) throw new Error(`expected a CommandError, got ${error}`);
  return error;
}

describe('Claude', () => {
  async function open() {
    const sdk = new FakeSdk();
    const driver = new SdkDriver(() => process.execPath, createLogger('error'), 'test', sdk.factory, undefined, 'none');
    const session = await driver.create({ permissions: 'full', cwd: dir, planMode: false }, () => {});
    return { sdk, session };
  }

  test('images go first as base64 image blocks in the given order, then the text byte for byte', async () => {
    const { sdk, session } = await open();
    await session.send(text, images);
    expect(sdk.inputs[0]!.message.content).toEqual([
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBORwECAw==' } },
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: '/9j/BAU=' } },
      { type: 'text', text },
    ]);
    await session.stop();
  });

  test('without images the content is the plain string, as before', async () => {
    const { sdk, session } = await open();
    await session.send(text);
    await session.send('next', []);
    expect(sdk.inputs.map((input) => input.message.content)).toEqual([text, 'next']);
    await session.stop();
  });

  test('an image that cannot be read fails the send with path_not_found, and nothing is sent', async () => {
    const { sdk, session } = await open();
    const error = await failure(session.send(text, [{ path: join(dir, 'gone.png'), mime: 'image/png' }]));
    expect(error.code).toBe('path_not_found');
    expect(sdk.inputs).toHaveLength(0);
    await session.stop();
  });
});

describe('Codex', () => {
  const options = { permissions: 'full' as const, cwd: dir, planMode: false, model: 'gpt-6.1-sol', effort: 'low' };
  async function open(rpc = new FakeCodex()) {
    const session = await new CodexDriver(() => '/codex', rpc.factory).create(options, () => {});
    return { rpc, session };
  }
  const turnInput = (rpc: FakeCodex) => rpc.calls.filter((c) => c.method === 'turn/start').map((c) => c.params.input);

  test('the text comes first, then one localImage per image by path', async () => {
    const { rpc, session } = await open();
    await session.send(text, images);
    expect(turnInput(rpc)).toEqual([
      [
        { type: 'text', text },
        { type: 'localImage', path: png },
        { type: 'localImage', path: jpeg },
      ],
    ]);
    await session.stop();
  });

  test('without images the input is the single text item, as before', async () => {
    const { rpc, session } = await open();
    await session.send(text);
    expect(turnInput(rpc)).toEqual([[{ type: 'text', text }]]);
    await session.stop();
  });

  test('an image that is not there fails with path_not_found before any turn starts', async () => {
    const { rpc, session } = await open();
    const error = await failure(session.send(text, [{ path: join(dir, 'gone.png'), mime: 'image/png' }]));
    expect(error.code).toBe('path_not_found');
    expect(turnInput(rpc)).toHaveLength(0);
    await session.stop();
  });

  test('a Codex that does not take localImage fails definitely; the text is not resent without the images', async () => {
    const rpc = new FakeCodex();
    rpc.handle = async (method, params) => {
      if (method === 'turn/start') throw new RpcError(-32600, 'Invalid request: unknown variant `localImage`');
      return rpc.result(method, params);
    };
    const { session } = await open(rpc);
    const error = await failure(session.send(text, images));
    expect(error.code).not.toBe('send_unknown');
    expect(turnInput(rpc)).toHaveLength(1);
    await session.stop();
  });
});
