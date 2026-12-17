import { expect } from '@vibench/test-kit';
import type { Config } from '../../src/config.ts';
import type { RuntimeOptions } from '../../src/runtime.ts';
import { startTestServer, type TestServer } from './harness.ts';
import { joinedHost, tokenOf } from './host.ts';
import { SoftAuthenticator } from './soft-authenticator.ts';
import { TunnelClient } from './tunnel-client.ts';

export const ORIGIN = 'https://i.vibench.dev';
export const PASSKEY = '/api/auth/passkey';
export const HOST_NAME = 'Atlas';

/** A Server whose host has joined the relay, with a web origin: pairing links can be made. */
export function hostedServer(
  overrides: Partial<Config> = {},
  options: Omit<RuntimeOptions, 'now' | 'logger' | 'agents'> = {},
): Promise<TestServer> {
  return startTestServer({ webOrigin: ORIGIN, hostName: HOST_NAME, relayStateDir: joinedHost(), ...overrides }, undefined, options);
}

/** A pairing link made from the logged-in local client; returns its token. */
export async function makeLink(server: TestServer): Promise<string> {
  const result = await server.api.post('/api/passkey-links');
  expect(result.status, JSON.stringify(result.body)).toBe(200);
  return tokenOf(result.body.url);
}

/** A new device channel adds a passkey with a fresh link and is logged in by it. */
export async function registerDevice(server: TestServer, authenticator = new SoftAuthenticator(), name = 'phone') {
  const token = await makeLink(server);
  const device = new TunnelClient(server);
  expect((await device.json('POST', `${PASSKEY}/link`, { token })).status).toBe(200);
  const options = await device.json('POST', `${PASSKEY}/register/options`, { token });
  expect(options.status, JSON.stringify(options.body)).toBe(200);
  const result = await device.json('POST', `${PASSKEY}/register`, {
    token,
    name,
    response: authenticator.register(options.body),
  });
  expect(result.status, JSON.stringify(result.body)).toBe(200);
  return { device, authenticator, token };
}

/** Logs a new device channel in with a passkey it already has. */
export async function loginDevice(server: TestServer, authenticator: SoftAuthenticator, counter = 0) {
  const device = new TunnelClient(server);
  const result = await passkeyLogin(device, authenticator, counter);
  return { device, result };
}

export async function passkeyLogin(device: TunnelClient, authenticator: SoftAuthenticator, counter = 0, override = {}) {
  const options = await device.json('POST', `${PASSKEY}/login/options`);
  expect(options.status, JSON.stringify(options.body)).toBe(200);
  return device.json(
    'POST',
    `${PASSKEY}/login`,
    authenticator.login({ challenge: options.body.challenge, counter, ...override }),
  );
}

export function count(server: TestServer, table: string, where = '1'): number {
  return Number(server.runtime.db.$client.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).get()?.n);
}
