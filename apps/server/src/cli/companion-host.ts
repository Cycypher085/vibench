// Dedicated companion host. Run from a private supervisor, never from the test harness.
// Only the parent pipe can request a link. No test clock, fixture login, or fake dispatcher.
import { randomBytes } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import type { PasskeyLink } from '@vibench/http';
import { loadConfig } from '../config.ts';
import { callManagement } from '../relay/rpc.ts';
import { readRegistration, type RelayStatus } from '../relay/state.ts';
import { mobileTransport } from '../relay/mobile-agent.ts';
import { createRuntime, startRuntime } from '../runtime.ts';

function owned(dir: string) {
  const st = lstatSync(dir);
  if (!st.isDirectory() || st.uid !== process.getuid!() || st.mode & 0o077 || realpathSync(dir) !== dir)
    throw Error('private directory required');
}
async function main() {
  process.umask(0o077);
  const env = process.env;
  const state = env.VIBENCH_RELAY_STATE_DIR!,
    adapters = env.VIBENCH_MOBILE_DIR!;
  if (
    !state ||
    !adapters ||
    !env.VIBENCH_COMPANION_EDGE ||
    env.VIBENCH_SYNTHETIC_EDGE ||
    process.stdin.isTTY ||
    process.stdout.isTTY ||
    state === adapters
  )
    throw Error('invalid supervisor');
  owned(state);
  owned(adapters);
  const registration = readRegistration(state);
  if (
    !registration ||
    registration.relayUrl !== env.VIBENCH_RELAY_URL ||
    !registration.enabled ||
    registration.membership !== 'joined' ||
    mobileTransport(registration.relayUrl) === registration.relayUrl
  )
    throw Error('invalid registration');
  const runtime = createRuntime(
    {
      ...loadConfig({
        VIBENCH_DISPATCHER_SECRET: randomBytes(32).toString('hex'),
        VIBENCH_DB_PATH: join(state, 'companion.sqlite'),
        VIBENCH_RELAY_STATE_DIR: state,
        VIBENCH_WEB_ORIGIN: env.VIBENCH_WEB_ORIGIN,
      }),
      host: '127.0.0.1',
      hostName: 'Mac',
      passkeyDisplayName: env.VIBENCH_COMPANION_NAME,
      port: 0,
    },
    { logger: { info() {}, warn() {}, error() {} } },
  );
  try {
    if (!runtime.auth.username()) await runtime.auth.setUser('mobile', randomBytes(48).toString('hex'));
    await startRuntime(runtime);
    const commands = createInterface({ input: process.stdin });
    const stop = () => commands.close();
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    console.log('started');
    for await (const line of commands) {
      if (line === 'stop') break;
      if (line !== 'status' && line !== 'pair') break;
      const status = (await callManagement(state, { command: 'status' })) as RelayStatus;
      if (line === 'status' || status.connection !== 'connected') {
        console.log(status.connection === 'connected' ? 'online' : status.lastError === 'http_429' ? 'limited' : 'waiting');
        continue;
      }
      const pair = (await callManagement(state, { command: 'pair_link' })) as PasskeyLink;
      console.log(pair.url);
    }
  } finally {
    await runtime.close();
  }
}
if (import.meta.main)
  main().then(
    () => process.exit(0),
    () => process.exit(1),
  );
