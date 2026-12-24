import { startedBy } from './support/engine.ts';
import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect, createServer, type AddressInfo } from 'node:net';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CLOSE_CODES, type Hello } from '@vibench/protocol';
import { expect, it, vi } from '@vibench/test-kit';
import { loadConfig } from '../src/config.ts';
import { claudeApiCredentials, devices } from '../src/db/schema.ts';
import { hardware } from '../src/relay/machine.ts';
import { createRuntime } from '../src/runtime.ts';
import { issueService, settles } from './support/engine.ts';
import { FakeDispatcher } from './support/fake-dispatcher.ts';
import { loadFixture } from './support/fixtures.ts';
import { createProject, memoryDatabase, SECRET, startSession, startTestServer } from './support/harness.ts';
import { stateDir } from './support/host.ts';
import { stopsSessions, turnEnds } from './support/queue.ts';

const KEY = 'synthetic-provider-test-key';
const KEY_PATH = '/api/claude-api-credentials';

it('uses a Claude API credential on an otherwise logged-out device and snapshots the choice', async () => {
  const server = await startTestServer({ claudeApiLoopback: true });
  const dispatcher = await server.connectDispatcher({
    prepare: (peer) =>
      peer.on('agent.inspect', (command) => ({
        kind: 'result',
        name: command.name,
        ok: true,
        payload: {
          agent: command.payload.agent,
          installed: true,
          authenticated: command.payload.claudeAuth?.mode === 'api_key',
          models: [{ id: 'claude-opus-5-5', displayName: 'Opus', isDefault: true, efforts: [] }],
        },
      })),
  });
  const project = await createProject(server);
  await server.api.put(KEY_PATH, { apiKey: KEY });
  const path = `/api/projects/${project.id}/issues`;
  const body = { title: 'Provider', description: 'Run the task', workspace: 'main', start: true };
  const subscription = await server.api.post(path, body);
  expect(subscription.body.startError?.code).toBe('agent_not_authenticated');
  const started = await startedBy(server, server.api.post(path, { ...body, provider: 'api' }));
  expect(started.status).toBe(201);
  expect(started.body.startError).toBeNull();
  const {
    id,
    run: { session },
  } = started.body.issue;
  expect(session.provider).toBe('api');
  expect(dispatcher.commandsNamed('session.start').at(-1)?.payload.claudeAuth).toEqual({
    mode: 'api_key',
    apiKey: KEY,
  });
  expect(JSON.stringify(started.body)).not.toContain(KEY);

  await dispatcher.waitForAck(session.id, 1);
  const badInit = dispatcher.emitMessage(session.id, { type: 'system', subtype: 'init', apiKeySource: 'none' });
  await dispatcher.waitForAck(session.id, badInit.seq);
  expect((await server.api.get(`/api/issues/${id}`)).body.issue.run.session).toMatchObject({
    authSource: 'none',
    authMismatch: true,
  });
  const init = dispatcher.emitMessage(session.id, { type: 'system', subtype: 'init', apiKeySource: 'apiKeyHelper' });
  await dispatcher.waitForAck(session.id, init.seq);
  server.clock.advance(10);
  const error = dispatcher.emitMessage(session.id, {
    type: 'assistant',
    error: 'billing_error',
    message: { content: [] },
  });
  await dispatcher.waitForAck(session.id, error.seq);
  const failed = dispatcher.emitMessage(session.id, {
    type: 'result',
    subtype: 'success',
    is_error: true,
    terminal_reason: 'api_error',
  });
  await dispatcher.waitForAck(session.id, failed.seq);
  expect((await server.api.get(KEY_PATH)).body.balanceLowAt).toEqual(expect.any(String));
  server.clock.advance(10);
  const completed = dispatcher.emitMessage(session.id, { type: 'result', subtype: 'success', is_error: false });
  await dispatcher.waitForAck(session.id, completed.seq);
  expect((await server.api.get(KEY_PATH)).body.balanceLowAt).toBeNull();
  await server.api.put(KEY_PATH, { apiKey: `${KEY}-replaced` });
  const old = dispatcher.emitMessage(session.id, {
    type: 'assistant',
    error: 'billing_error',
    message: { content: [] },
  });
  await dispatcher.waitForAck(session.id, old.seq);
  expect((await server.api.get(KEY_PATH)).body.balanceLowAt).toBeNull();
});

it('checks the current Dispatcher listener before sending a credential-bearing command', async () => {
  const server = await startTestServer({
    claudeApiLoopback: true,
    claudeApiProtectedDeviceEntry: true,
    deviceBind: '127.0.0.1',
    devicePort: 0,
  });
  const peer = await server.connectDispatcher();
  const id = (await server.api.get('/api/devices')).body.devices[0].id;
  const claudeAuth = { mode: 'api_key', apiKey: KEY } as const;
  const gateway = server.runtime.gateway;
  expect((await gateway.sendCommand(id, 'agent.inspect', { agent: 'claude', claudeAuth })).ok).toBe(true);
  await peer.close();
  const { port } = server.runtime.deviceServer!.address() as AddressInfo;
  const other = await server.connectDispatcher({ url: `ws://127.0.0.1:${port}` });
  const denied = { ok: false, error: { code: 'claude_api_transport_unprotected' } };
  expect(await gateway.sendCommand(id, 'agent.inspect', { agent: 'claude', claudeAuth })).toMatchObject(denied);
  expect((await gateway.sendCommand(id, 'agent.inspect', { agent: 'codex' })).ok).toBe(true);
  expect(other.commandsNamed('agent.inspect').every(({ payload }) => payload.claudeAuth === undefined)).toBe(true);
  await other.close();
  await server.connectDispatcher({ url: server.wsUrl, headers: { 'X-Forwarded-For': '127.0.0.1' } });
  expect(await gateway.sendCommand(id, 'agent.inspect', { agent: 'claude', claudeAuth })).toMatchObject(denied);
});

it('takes the local Dispatcher on the owner socket from the moment its port opens, whatever the hardware identifier takes', async () => {
  // A Dispatcher that finds the port but not the socket stays on TCP, without Claude API keys (#164).
  const reading = Promise.withResolvers<undefined>();
  vi.spyOn(hardware, 'read').mockReturnValue(reading.promise);
  const relayStateDir = stateDir();
  const runtime = createRuntime(
    { ...loadConfig({ VIBENCH_DISPATCHER_SECRET: SECRET, VIBENCH_PORT: '0' }), dbPath: ':memory:', relayStateDir, claudeApiLoopback: true },
    { openDatabase: memoryDatabase, logger: { info() {}, warn() {}, error() {} } },
  );
  const connecting = once(runtime.server, 'listening').then(() =>
    FakeDispatcher.connect({ url: 'ws://127.0.0.1:1', secret: SECRET, ownerSocket: join(relayStateDir, 'control.sock') }),
  );
  try {
    await runtime.listen();
    const dispatcher = await connecting;
    expect(runtime.gateway.supportsClaudeApi(loadFixture<Hello>('hello').dispatcher.id)).toBe(true);
    await dispatcher.close();
  } finally {
    reading.resolve(undefined);
    await runtime.close();
  }
});

it('does not give local Claude API eligibility to loopback TCP or a TCP forward', async () => {
  const server = await startTestServer({ claudeApiLoopback: true });
  const gateway = server.runtime.gateway;
  const invalid = await server.connectDispatcher({ url: server.wsUrl });
  const id = (await server.api.get('/api/devices')).body.devices[0].id;
  expect(gateway.supportsClaudeApi(id)).toBe(false);
  await invalid.close();
  await using forward = createServer((socket) => {
    const upstream = connect((server.runtime.server.address() as AddressInfo).port, '127.0.0.1');
    socket.on('error', () => upstream.destroy());
    upstream.on('error', () => socket.destroy());
    socket.pipe(upstream).pipe(socket);
  });
  forward.listen(0, '127.0.0.1');
  await once(forward, 'listening');
  const peer = await server.connectDispatcher({ url: `ws://127.0.0.1:${(forward.address() as AddressInfo).port}` });
  try {
    expect(gateway.supportsClaudeApi(id)).toBe(false);
    expect((await gateway.sendCommand(id, 'agent.inspect', { agent: 'codex' })).ok).toBe(true);
  } finally {
    await peer.close();
  }
});

it('does not carry local Claude API eligibility over to a replacement network connection', async () => {
  const server = await startTestServer({ claudeApiLoopback: true, publicUrl: 'https://device.example.test:4631' });
  const { code } = (await server.api.post('/api/devices/pairings', { name: 'Local test device' })).body;
  const { status, body } = await server.api.post('/dispatcher/pair', {
    code,
    name: 'Local test device',
    version: '0.16.0',
    os: 'darwin',
    arch: 'arm64',
  });
  expect(status).toBe(200);
  const { deviceId, token } = body;
  const options = {
    secret: token,
    hello: { dispatcher: { id: deviceId, name: 'Local test device', version: '0.16.0', os: 'darwin', arch: 'arm64' } },
  };
  const gateway = server.runtime.gateway;
  const claudeAuth = { mode: 'api_key', apiKey: KEY } as const;
  const inspect = { agent: 'claude', claudeAuth } as const;

  const local = await server.connectDispatcher(options);
  expect(gateway.supportsClaudeApi(deviceId)).toBe(true);
  expect((await gateway.sendCommand(deviceId, 'agent.inspect', inspect)).ok).toBe(true);

  const obsoleteProof = createHmac('sha256', server.runtime.config.agentKey)
    .update('vibench-local-dispatcher-v1\0')
    .update(token)
    .digest('base64url');
  const network = await server.connectDispatcher({
    ...options,
    url: server.wsUrl,
    headers: { 'X-Vibench-Local-Dispatcher': obsoleteProof },
  });
  const denied = { ok: false, error: { code: 'claude_api_transport_unprotected' } };
  expect(await gateway.sendCommand(deviceId, 'agent.inspect', inspect)).toMatchObject(denied);
  expect(network.commandsNamed('agent.inspect')).toHaveLength(0);
  expect((await gateway.sendCommand(deviceId, 'agent.inspect', { agent: 'codex' })).ok).toBe(true);
  expect(local.commandsNamed('agent.inspect')).toHaveLength(1);
  await expect(local.waitForClose()).resolves.toMatchObject({ code: CLOSE_CODES.replaced });
  const reconnected = await server.connectDispatcher(options);
  expect(gateway.supportsClaudeApi(deviceId)).toBe(true);
  expect((await gateway.sendCommand(deviceId, 'agent.inspect', inspect)).ok).toBe(true);
  expect(reconnected.commandsNamed('agent.inspect')).toHaveLength(1);
});

it('requires a paired device on the opted-in TLS listener', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vibench-device-tls-'));
  try {
    const deviceTlsCert = join(dir, 'cert.pem');
    const deviceTlsKey = join(dir, 'key.pem');
    const config = join(dir, 'openssl.cnf');
    writeFileSync(
      config,
      '[req]\nprompt=no\ndistinguished_name=dn\nx509_extensions=ext\n[dn]\nCN=vibench-device-test\n[ext]\nsubjectAltName=IP:127.0.0.1\n',
    );
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '1',
        '-config',
        config,
        '-keyout',
        deviceTlsKey,
        '-out',
        deviceTlsCert,
      ],
      { stdio: 'ignore' },
    );
    const ca = readFileSync(deviceTlsCert);
    for (const enabled of [false, true]) {
      const server = await startTestServer({
        deviceBind: '127.0.0.1',
        devicePort: 0,
        deviceTlsCert,
        deviceTlsKey,
        publicUrl: 'https://device.example.test:4631',
        claudeApiProtectedDeviceEntry: enabled,
      });
      const { port } = server.runtime.deviceServer!.address() as AddressInfo;
      const url = `wss://127.0.0.1:${port}`;
      await expect(server.connectDispatcher({ url })).rejects.toThrow();
      const shared = await server.connectDispatcher({ url, ca });
      const gateway = server.runtime.gateway;
      const sharedId = (await server.api.get('/api/devices')).body.devices[0].id;
      expect(gateway.supportsClaudeApi(sharedId)).toBe(false);
      await shared.close();

      const { code } = (await server.api.post('/api/devices/pairings', { name: 'TLS device' })).body;
      const { status, body } = await server.api.post('/dispatcher/pair', {
        code,
        name: 'TLS device',
        version: '0.16.0',
        os: 'darwin',
        arch: 'arm64',
      });
      expect(status).toBe(200);
      const peer = await server.connectDispatcher({
        url,
        ca,
        secret: body.token,
        hello: {
          dispatcher: { id: body.deviceId, name: 'TLS device', version: '0.16.0', os: 'darwin', arch: 'arm64' },
        },
      });
      const claudeAuth = { mode: 'api_key', apiKey: KEY } as const;
      expect(gateway.supportsClaudeApi(body.deviceId)).toBe(enabled);
      expect((await gateway.sendCommand(body.deviceId, 'agent.inspect', { agent: 'claude', claudeAuth })).ok).toBe(
        enabled,
      );
      expect(peer.commandsNamed('agent.inspect')).toHaveLength(enabled ? 1 : 0);
      expect((await gateway.sendCommand(body.deviceId, 'agent.inspect', { agent: 'codex' })).ok).toBe(true);
      await peer.close();
      await server.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('only materializes the key for a new model probe', async () => {
  const server = await startTestServer({ claudeApiLoopback: true });
  await server.connectDispatcher();
  const project = await createProject(server);
  await server.api.put(KEY_PATH, { apiKey: KEY });
  const resolve = vi.spyOn(server.runtime.claudeApiCredentials, 'resolveKey');
  const path = `/api/devices/${project.deviceId}/agents`;
  expect(
    (await server.api.get(path)).body.agents.some((entry: { provider?: string }) => entry.provider === 'api'),
  ).toBe(true);
  expect(resolve).toHaveBeenCalledTimes(1);
  await server.api.get(path);
  expect(resolve).toHaveBeenCalledTimes(1);

  server.runtime.db.update(claudeApiCredentials).set({ apiKeyEncrypted: 'invalid' }).run();
  expect((await server.api.get(KEY_PATH)).body).toMatchObject({ configured: true, unreadable: true });
  const unreadable = (await server.api.get(path)).body.agents.find(
    (entry: { provider?: string }) => entry.provider === 'api',
  );
  expect(unreadable).toMatchObject({
    inspection: null,
    error: { code: 'claude_api_key_missing', message: 'Claude API 凭证无法读取，请重新录入' },
  });
  expect(resolve).toHaveBeenCalledTimes(1);
});

it('resumes with the same account, refuses a cleared key and resolves its replacement', async () => {
  const server = await startTestServer({ claudeApiLoopback: true, autoResume: false });
  await server.api.put(KEY_PATH, { apiKey: KEY });
  const { dispatcher, sessionId } = await startSession(server, { provider: 'api' });
  // Its turn over, the user stops it (a process that exits by itself comes back on the device engine).
  stopsSessions(dispatcher);
  await turnEnds(dispatcher, sessionId);
  await issueService(server).stopSession(sessionId);
  await server.api.delete(KEY_PATH);
  const path = `/api/sessions/${sessionId}/resume`;
  expect((await server.api.post(path, { text: '继续' })).body.startError.code).toBe('claude_api_key_missing');
  expect(dispatcher.commandsNamed('session.start')).toHaveLength(1);
  const replacement = `${KEY}-replaced`;
  await server.api.put(KEY_PATH, { apiKey: replacement });
  expect((await startedBy(server, server.api.post(path, { text: '继续' }))).body.startError).toBeNull();
  expect(dispatcher.commandsNamed('session.start').at(-1)?.payload).toMatchObject({
    sessionId,
    claudeAuth: { mode: 'api_key', apiKey: replacement },
  });
});

it('starts Reporter using the subject Provider while Side settings retain their own Provider', async () => {
  const server = await startTestServer({ claudeApiLoopback: true }, undefined, { testReporter: (real) => real });
  const dispatcher = await server.connectDispatcher();
  await server.api.put(KEY_PATH, { apiKey: KEY });
  await server.api.put('/api/side-agent-settings', {
    agent: 'claude',
    model: 'claude-opus-5-5',
    provider: 'subscription',
  });
  const { sessionId } = await startSession(server, { provider: 'api' }, dispatcher);
  server.runtime.db.update(devices).set({ home: '/Users/me' }).run();
  dispatcher.files.set('/Users/me/.vibench/bin/vibench', {
    bytes: new Uint8Array([1]),
    modifiedAt: server.clock.now().toISOString(),
  });
  dispatcher.emitMessage(sessionId, {
    type: 'assistant',
    message: { content: [{ type: 'tool_use', id: 'work', name: 'Read', input: { file_path: '/repo/file' } }] },
  });
  const ended = dispatcher.emit('event.session.message.result', { sessionId });
  await dispatcher.waitForAck(sessionId, ended.seq);
  settles(server, dispatcher);
  const reporter = await dispatcher.waitForCommand('session.start', 1);
  expect(reporter.payload).toMatchObject({
    permissions: 'read_with_cli',
    claudeAuth: { mode: 'api_key', apiKey: KEY },
  });
  expect((await server.api.get('/api/side-agent-settings')).body.settings.provider).toBe('subscription');
});
