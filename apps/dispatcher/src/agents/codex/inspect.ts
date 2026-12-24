// agent.inspect of Codex: the login, its account and the models. Everything but the plan is on this device. Only
// account/read has the plan, and only it knows that ChatGPT no longer takes the stored login; Codex answers it once
// it has fetched its workspace routing over the network, which takes seconds or fails (KI-05). So an inspection goes
// by the device, and what account/read says after that is remembered for the next one.
import type { AgentInspection } from '@vibench/protocol';
import { CommandError } from '../../errors.ts';
import {
  asked,
  initialize,
  modelDirectory,
  readAccount,
  signedIn,
  storedAccount,
  type AccountAnswer,
} from './handshake.ts';
import type { RpcTransport, TransportFactory } from './transport.ts';

/** How long an inspection waits for account/read when this dispatcher has not heard of the login yet. */
const ACCOUNT_WAIT_MS = 3000;

export class CodexInspector {
  /** The app-servers of inspections, until their end is confirmed: an answered one may still be ending. */
  private readonly running = new Set<RpcTransport>();
  /** What account/read said last, and the label of the login on the device it said it of. */
  private last?: AccountAnswer & { of: string | undefined };

  constructor(
    private readonly path: () => string | undefined,
    private readonly factory: TransportFactory,
    private readonly accountWaitMs = ACCOUNT_WAIT_MS,
  ) {}

  async inspect(signal: AbortSignal): Promise<AgentInspection> {
    const path = this.path();
    if (!path) return notInstalled('codex was not found; set codex_path');
    let rpc: RpcTransport | undefined;
    /** Set once there is an answer: the process then stays until account/read has its own, 25 s at most. */
    let account: Promise<AccountAnswer> | undefined;
    try {
      rpc = this.factory(path, { message: () => {}, exit: () => {} });
      this.running.add(rpc);
      const version = await initialize(rpc, signal);
      const { read, ...found } = await this.directory(rpc, signal);
      account = read;
      return {
        agent: 'codex',
        installed: true,
        version,
        ...found,
        ...(!found.authenticated
          ? { error: { code: 'agent_not_authenticated', message: 'Run codex login on the device' } }
          : {}),
      };
    } catch (error) {
      if (error instanceof CommandError && error.code === 'agent_not_found') return notInstalled(error.message);
      throw error;
    } finally {
      if (rpc) this.endAfter(rpc, account);
    }
  }

  /** The questions go out together. Of several failures the first in this order is thrown: login, account, models. */
  private async directory(rpc: RpcTransport, signal: AbortSignal) {
    const isSignedIn = asked(signedIn(rpc, signal));
    const stored = asked(storedAccount(rpc, signal));
    const directory = asked(modelDirectory(rpc, signal));
    const read = asked(this.remember(readAccount(rpc, signal), stored));
    const hasLogin = await isSignedIn;
    const account = await stored;
    const models = await directory;
    const login = hasLogin ? await this.login(account, read) : { authenticated: false, account: null };
    return { authenticated: login.authenticated, account: login.account, models, read };
  }

  private async remember(read: Promise<AccountAnswer>, stored: Promise<AgentInspection['account']>) {
    const answer = await read;
    this.last = { ...answer, of: (await stored)?.label };
    return answer;
  }

  /** The login on the device as account/read sees it, or as far as it is known without. */
  private async login(stored: AgentInspection['account'], read: Promise<AccountAnswer>): Promise<AccountAnswer> {
    const known = this.last?.of === stored?.label ? this.last : undefined;
    // Codex does not say whose login it is, or it was refused and may still be: account/read decides.
    if (stored === undefined || known?.authenticated === false) return read;
    if (known) return known;
    const answer = await within(this.accountWaitMs, read.catch(unlessUnreadable));
    return answer ?? { authenticated: true, account: stored };
  }

  /**
   * Nobody waits for it: ending a process can take seconds and changes nothing about the answer. One whose end is not
   * confirmed stays in running, where close() ends it again.
   */
  private endAfter(rpc: RpcTransport, account: Promise<unknown> | undefined): void {
    const end = () => {
      if (this.running.has(rpc)) this.end(rpc).catch(() => {});
    };
    if (account) account.then(end, end);
    else end();
  }

  private async end(rpc: RpcTransport): Promise<void> {
    await rpc.close();
    this.running.delete(rpc);
  }

  /** Ends the processes of inspections, answered or not, and waits until they are gone. Rejects when one is not. */
  async close(): Promise<void> {
    await Promise.all([...this.running].map((rpc) => this.end(rpc)));
  }
}

/** A failure to answer says nothing of the login. An answer that cannot be read fails the inspection. */
function unlessUnreadable(error: unknown): undefined {
  if (error instanceof CommandError && error.code === 'agent_protocol_error') throw error;
  return undefined;
}

/** The answer if it is there within ms. */
async function within<T>(ms: number, answer: Promise<T>): Promise<T | undefined> {
  const late = Promise.withResolvers<undefined>();
  const timer = setTimeout(() => late.resolve(undefined), ms);
  const first = await Promise.race([answer, late.promise]);
  clearTimeout(timer);
  return first;
}

function notInstalled(message: string): AgentInspection {
  return {
    agent: 'codex',
    installed: false,
    authenticated: false,
    models: [],
    error: { code: 'agent_not_found', message },
  };
}
