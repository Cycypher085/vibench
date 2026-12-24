// An Agent's command line that can be updated, and the place that publishes its latest version. Real processes, no
// network: fake-cli.sh and a server on this machine.
import { existsSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const PROGRAM = join(import.meta.dirname, 'fake-cli.sh');

export interface Call {
  command: string;
  pid: number;
  httpsProxy: string;
  noProxy: string;
  path: string[];
  /** Names of the VIBENCH_ variables it was started with. */
  vibench: string;
  agyNoAutoUpdate: string;
  anthropicKey: string;
}

export class FakeCli {
  readonly path: string;
  constructor(
    readonly dir: string,
    name: string,
    version: string,
    /** What `update` does: sh, with $dir. */
    update = 'exit 0',
  ) {
    this.path = join(dir, name);
    symlinkSync(PROGRAM, this.path);
    this.install(version);
    this.onUpdate(update);
  }

  install(version: string): void {
    writeFileSync(join(this.dir, 'version'), version);
  }

  onUpdate(script: string): void {
    writeFileSync(join(this.dir, 'update.sh'), script);
  }

  get calls(): Call[] {
    const file = join(this.dir, 'calls');
    if (!existsSync(file)) return [];
    return readFileSync(file, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [command, pid, httpsProxy, noProxy, path, vibench, agyNoAutoUpdate, anthropicKey] = line.split('\t');
        return {
          command: command!,
          pid: Number(pid),
          httpsProxy: httpsProxy!,
          noProxy: noProxy!,
          path: path!.split(':'),
          vibench: vibench!,
          agyNoAutoUpdate: agyNoAutoUpdate!,
          anthropicKey: anthropicKey!,
        };
      });
  }
}

/** Answers every request with `body`; as a proxy too, for the http:// addresses of any host. */
export function publisher(body: string, status = 200) {
  const asked: string[] = [];
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: (request) => {
      asked.push(request.url);
      return new Response(body, { status });
    },
  });
  return { asked, url: `http://127.0.0.1:${server.port}`, stop: () => server.stop(true) };
}
