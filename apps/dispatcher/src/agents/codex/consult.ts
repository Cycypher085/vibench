import { mkdtempSync, rmSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { JsonObject } from '@vibench/protocol';
import { StdioRpc, type NativeMessage } from '../stdio-rpc.ts';
import type { RpcTransport } from './transport.ts';
import { initialize, openThread, modelDirectory } from './handshake.ts';

export function consultOnly(rpc: RpcTransport, cwd: string): RpcTransport {
  return {
    pid: rpc.pid,
    notification: () => {},
    close: () => rpc.close(),
    respond: async () => {
      throw Error('disabled');
    },
    async request(method, params, signal) {
      if (['getAuthStatus', 'model/list', 'config/read'].includes(method)) return rpc.request(method, params, signal);
      if (method !== 'thread/start') throw Error('disabled');
      const v = (await rpc.request(
        method,
        {
          ...params,
          cwd,
          ephemeral: true,
          approvalPolicy: 'never',
          environments: [],
          sandbox: 'read-only',
          dynamicTools: [],
        },
        signal,
      )) as { sandbox?: { type: string; networkAccess?: boolean }; cwd: string; approvalPolicy: string };
      if (
        v.sandbox?.type !== 'readOnly' ||
        v.sandbox.networkAccess === true ||
        v.cwd !== cwd ||
        v.approvalPolicy !== 'never'
      )
        throw Error('unsupported sandbox');
      return v;
    },
  };
}

export async function consultation(
  binary: string,
  finish: (text: string, status: string) => void,
  offline: () => void,
  systemPrompt = 'Answer only in text. You have no workspace, tools, or authority to perform actions.',
) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'consult-')));
  let thread = '',
    turn = '',
    output = '',
    active = false;
  const done = (status: string) => {
    if (active) finish(output, status);
    active = false;
    turn = '';
    output = '';
  };
  const message = ({ method, params: p, id }: NativeMessage) => {
    if (id !== undefined) {
      void rpc.close();
      return;
    }
    if (!p || !thread || p.threadId !== thread || !active) return;
    if (method === 'turn/started') turn = String((p.turn as JsonObject).id);
    if (method === 'item/completed') {
      const item = p.item as JsonObject;
      if (item?.type === 'agentMessage' && typeof item.text === 'string') output = (output + item.text).slice(0, 12000);
    }
    if (method === 'turn/completed') done(String((p.turn as JsonObject).status));
  };
  const { PATH, HOME, TMPDIR, LANG, USER } = process.env;
  const child = new StdioRpc(
    {
      agent: 'codex',
      name: 'Codex',
      command: binary,
      args: ['app-server', '--listen', 'stdio://'],
      env: { PATH, HOME, TMPDIR, LANG, USER, HTTPS_PROXY: process.env.HTTPS_PROXY, NO_PROXY: 'localhost,127.0.0.1' },
      cwd,
      jsonrpc: false,
      exitGraceMs: 0,
      timeoutMs: 25000,
    },
    {
      message,
      exit() {
        done('failed');
        rmSync(cwd, { recursive: true, force: true });
        offline();
      },
    },
  );
  const rpc: RpcTransport = {
    pid: child.pid,
    request: (m, p, signal) => child.request(m, p, { signal }),
    notification: (m) => child.notification(m),
    close: () => child.close(),
    respond: (id, r) => child.respond(id, r),
  };
  try {
    await initialize(rpc);
    const safe = consultOnly(rpc, cwd);
    const models = await modelDirectory(safe);
    const opened = await openThread(safe, {
      cwd,
      effort: 'low',
      permissions: 'read',
      planMode: false,
      mcpStrict: true,
      builtinTools: 'none',
      loadSettings: false,
      systemPrompt,
    });
    thread = opened.thread.id;
    return {
      models: models.map(({ id, efforts }) => ({ id, efforts })),
      model: opened.model,
      close: () => rpc.close(),
      async start(text: string) {
        if (active) throw Error('busy');
        active = true;
        try {
          await rpc.request('turn/start', { threadId: thread, input: [{ type: 'text', text, text_elements: [] }] });
        } catch {
          await rpc.close();
          throw Error('unconfirmed');
        }
      },
      async cancel() {
        if (!active || !turn) throw Error('stale');
        await rpc.request('turn/interrupt', { threadId: thread, turnId: turn });
      },
    };
  } catch (e) {
    await rpc.close();
    throw e;
  }
}
