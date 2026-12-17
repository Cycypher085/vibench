// Everything the scenarios share: one run directory, the real server, the compiled dispatcher
// connected through a relay that can be cut, the compiled vibench command line, a logged-in API
// client and a recorder of the push channel.
import { PushSink } from './hosted/push-sink.ts';
import { join } from 'node:path';
import { configureReporter } from './reporter.ts';
import { Api } from './api.ts';
import { keepArtifacts } from './artifacts.ts';
import { buildCli } from './cli.ts';
import { buildDispatcher, startDispatcher } from './dispatcher.ts';
import type { ProcessInfo } from './processes.ts';
import { TcpProxy } from './proxy.ts';
import { type Child, type Cleanup, Run } from './run.ts';
import { type ServerHandle, USERNAME, startServer } from './server.ts';
import { PushRecorder } from './stream.ts';
import type { Project } from './types.ts';

export const MAIN_DISPATCHER = 'dsp_e2e_main';

interface Parts {
  run: Run;
  server: ServerHandle;
  binary: string;
  cli: string;
  proxy: TcpProxy;
  api: Api;
  push: PushRecorder;
  pushSink: PushSink;
}

export class Harness {
  readonly run: Run;
  readonly server: ServerHandle;
  readonly binary: string;
  /**
   * The vibench command line, in the run directory; the server hands out the same file. The session
   * note and Reporter both point to this copy under the Dispatcher's isolated HOME.
   */
  readonly cli: string;
  /** Between the main dispatcher and the server. */
  readonly proxy: TcpProxy;
  readonly api: Api;
  readonly push: PushRecorder;
  readonly pushSink: PushSink;
  /** The dispatcher most scenarios use. Replaced when a scenario restarts it. */
  dispatcher!: Child;
  private cleanup?: Cleanup;
  private tornDown = false;

  private constructor(parts: Parts) {
    this.run = parts.run;
    this.server = parts.server;
    this.binary = parts.binary;
    this.cli = parts.cli;
    this.proxy = parts.proxy;
    this.api = parts.api;
    this.push = parts.push;
    this.pushSink = parts.pushSink;
  }

  static async start(): Promise<Harness> {
    const run = new Run({ logsIn: process.env.VIBENCH_E2E_LOGS });
    const pushSink = await new PushSink().start();
    try {
      const binary = buildDispatcher(run);
      const cli = buildCli(run);
      const server = await startServer(run, undefined, cli, {
        VIBENCH_E2E_PUSH_SINK: pushSink.url,
        BUN_OPTIONS: `--preload=${join(import.meta.dirname, 'hosted/push-hook.ts')}`,
      });
      const proxy = await TcpProxy.start(server.port);
      const api = new Api(server.url, run.root);
      await api.login(USERNAME, server.password);
      const push = new PushRecorder(server.url, api.cookie);
      await push.open();
      const harness = new Harness({ run, server, binary, cli, proxy, api, push, pushSink });
      await harness.startMainDispatcher();
      await configureReporter(api);
      return harness;
    } catch (error) {
      await pushSink.close();
      await run.stopAll();
      run.remove();
      throw error;
    }
  }

  /** Starts the main dispatcher (again), connected through the relay, and waits until the server sees it online. */
  async startMainDispatcher(): Promise<Child> {
    this.dispatcher = this.startDispatcher(MAIN_DISPATCHER, { serverUrl: this.proxy.url });
    await this.api.waitForDevice(MAIN_DISPATCHER, true);
    return this.dispatcher;
  }

  /** Observe the old connection closing before waiting for the replacement's online state. */
  async restartMainDispatcher({ signal = 'SIGTERM', env }: { signal?: NodeJS.Signals; env?: Record<string, string> } = {}): Promise<Child> {
    await this.dispatcher.stop(signal);
    await this.api.waitForDevice(MAIN_DISPATCHER, false);
    this.dispatcher = this.startDispatcher(MAIN_DISPATCHER, { serverUrl: this.proxy.url, env });
    await this.api.waitForDevice(MAIN_DISPATCHER, true);
    return this.dispatcher;
  }

  /** Any other dispatcher, e.g. one with a different environment or secret. Connects to the server directly by default. */
  startDispatcher(
    id: string,
    {
      serverUrl = this.server.url,
      token = this.server.secret,
      env,
    }: { serverUrl?: string; token?: string; env?: Record<string, string> } = {},
  ): Child {
    return startDispatcher(this.run, this.binary, { id, serverUrl, token, env });
  }

  /** A fresh repository added as a project on the given dispatcher's device. */
  async project(name: string, deviceId = MAIN_DISPATCHER): Promise<Project> {
    return this.api.addProject(this.run.repo(name), deviceId);
  }

  /**
   * Stops everything the run started, checks that nothing is left, keeps the logs, the database
   * and claude's session records, and removes the run directory. Returns what the check found.
   */
  async teardown(): Promise<Cleanup> {
    if (this.tornDown) return this.cleanup!;
    this.tornDown = true;
    this.push.close();
    await this.pushSink.close();
    this.cleanup = await this.run.stopAll();
    await this.proxy.close();
    keepArtifacts(this.run.root, this.run.logDir);
    this.run.remove();
    return this.cleanup;
  }
}

export function describeProcesses(processes: ProcessInfo[]): string[] {
  return processes.map((p) => `${p.pid} ${p.command.slice(0, 120)} (cwd ${p.cwd})`);
}
