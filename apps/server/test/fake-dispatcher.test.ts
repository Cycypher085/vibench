import { describe, expect, it } from '@vibench/test-kit';
import { timedOut } from './support/fake-dispatcher.ts';
import { startTestServer } from './support/harness.ts';

const DEVICE_ID = 'dsp_macmini';

/**
 * The fake dispatcher of the tests itself. hold() keeps a command in flight without waiting out the command timeout:
 * a long timeout here, so only release() can settle a held command.
 */
describe('FakeDispatcher.hold', () => {
  async function setUp() {
    const server = await startTestServer({ commandTimeoutMs: 60_000 });
    const dispatcher = await server.connectDispatcher();
    const send = (path: string) => server.runtime.gateway.sendCommand(DEVICE_ID, 'repo.validate', { path });
    /** Answered after any earlier reply on the same connection: once it settles, a reply sent before it has arrived too. */
    const roundTrip = () => server.runtime.gateway.sendCommand(DEVICE_ID, 'agent.inspect', { agent: 'claude' });
    return { server, dispatcher, send, roundTrip };
  }

  it('收下的命令先不回复，release() 之后按原来的规则回复', async () => {
    const { dispatcher, send, roundTrip } = await setUp();
    const release = dispatcher.hold('repo.validate');
    let settled = false;
    const pending = send('/a').then((outcome) => ((settled = true), outcome));
    await dispatcher.waitForCommand('repo.validate');
    await roundTrip();
    expect(settled).toBe(false);

    release();

    expect(await pending).toMatchObject({ ok: true, payload: { path: '/a' } });
  });

  it('release(reply) 用给定的结果回复', async () => {
    const { dispatcher, send } = await setUp();
    const release = dispatcher.hold('repo.validate');
    const pending = send('/a');
    await dispatcher.waitForCommand('repo.validate');

    release({ kind: 'result', name: 'repo.validate', ok: false, error: { code: 'path_not_found', message: '目录不存在' } });

    expect(await pending).toEqual({ ok: false, error: { code: 'path_not_found', message: '目录不存在' } });
  });

  it('hold 期间到的同名命令都留着，release 时按到达顺序回复；之后的同名命令照常回复', async () => {
    const { dispatcher, send } = await setUp();
    const release = dispatcher.hold('repo.validate');
    const order: string[] = [];
    const first = send('/a').then((outcome) => (order.push('/a'), outcome));
    const second = send('/b').then((outcome) => (order.push('/b'), outcome));
    await dispatcher.waitForCommand('repo.validate', 1);

    release();

    expect(await first).toMatchObject({ ok: true, payload: { path: '/a' } });
    expect(await second).toMatchObject({ ok: true, payload: { path: '/b' } });
    expect(order).toEqual(['/a', '/b']);
    expect(await send('/c')).toMatchObject({ ok: true, payload: { path: '/c' } });
  });

  it('hold 期间用 on() 改的规则在 release 时生效', async () => {
    const { dispatcher, send } = await setUp();
    const release = dispatcher.hold('repo.validate');
    const pending = send('/a');
    await dispatcher.waitForCommand('repo.validate');
    dispatcher.replyWith('repo.validate', 'result.repo.validate.detached');

    release();

    expect(await pending).toMatchObject({ ok: true, payload: { path: '/Users/me/Code/demo', currentBranch: null } });
  });

  it('只留住这个名字的命令', async () => {
    const { dispatcher, roundTrip } = await setUp();
    dispatcher.hold('repo.validate');

    expect(await roundTrip()).toMatchObject({ ok: true });
  });

  it('release(timedOut(name))：Server 得到的结果和真的超时一样', async () => {
    const { dispatcher, send } = await setUp();
    const release = dispatcher.hold('repo.validate');
    const pending = send('/a');
    await dispatcher.waitForCommand('repo.validate');

    release(timedOut('repo.validate'));

    expect(await pending).toEqual(await realTimeout());
  });
});

describe('FakeDispatcher.timeOut', () => {
  it('同名命令立即以超时的结果回复，和真的超时一样', async () => {
    const server = await startTestServer({ commandTimeoutMs: 60_000 });
    const dispatcher = await server.connectDispatcher();
    dispatcher.timeOut('repo.validate');

    const outcome = await server.runtime.gateway.sendCommand(DEVICE_ID, 'repo.validate', { path: '/a' });

    expect(outcome).toEqual(await realTimeout());
    expect(dispatcher.commandsNamed('repo.validate')).toHaveLength(1);
  });
});

/**
 * What the Server gets when a command really times out. The only command here is the unanswered one, so a short
 * timeout cannot cut off any other answer.
 */
async function realTimeout() {
  const server = await startTestServer({ commandTimeoutMs: 20 });
  const dispatcher = await server.connectDispatcher();
  dispatcher.ignore('repo.validate');
  const outcome = await server.runtime.gateway.sendCommand(DEVICE_ID, 'repo.validate', { path: '/a' });
  expect(outcome).toMatchObject({ ok: false, error: { code: 'command_timeout' } });
  return outcome;
}
