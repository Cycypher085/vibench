// What every management command works with: the installed home and its paths, the terminal, how a
// version's programs run, the services, and the few facts about the Mac that status asks. realContext
// builds the real one; tests build their own (test/admin/support/context.ts).
import { hostname, userInfo } from 'node:os';
import { adminPaths, type AdminPaths } from './home.ts';
import { terminalIO, type AdminIO } from './io.ts';
import { launchctl, type Launchctl } from './launchd.ts';
import { realRuntime, type Runtime } from './node-admin.ts';
import { launchdServices, pathSnapshot, type ServiceControl } from './services.ts';
import { codesignFile, type FileSignature } from './signature.ts';
import { macosRefusal } from '../macos.ts';

/** What status and setup read from the Mac; tests answer with fixed text. */
export interface SystemFacts {
  /** Standard output of a command that exits 0, else null (pmset, defaults, launchctl print-disabled). */
  output(command: string[]): string | null;
  /** The executable called `name` on `path`, or null. */
  which(name: string, path: string): string | null;
  /** Exit code and standard output; code null when it could not run or did not finish within `timeoutMs`. */
  run(command: string[], timeoutMs: number): { code: number | null; stdout: string };
  username(): string;
  /** The Mac's name as the Server shows it by default (os.hostname() without .local). */
  hostname(): string;
  /** What codesign says about `file`: `--verify --strict` and `-dv` (upgrade's signer check, P19). */
  signature(file: string): FileSignature;
}

/** Test-only: stops an upgrade or rollback right after its marker reaches a phase, as if the process died there. */
export interface Hooks {
  phase?(phase: string): 'crash' | void;
}

export interface AdminContext {
  home: string;
  paths: AdminPaths;
  osHome: string;
  /** The environment the command runs in (the terminal's). */
  env: Record<string, string | undefined>;
  io: AdminIO;
  runtime: Runtime;
  services: ServiceControl;
  launchctl: Launchctl;
  system: SystemFacts;
  hooks?: Hooks;
}

/** Before setup or upgrade changes or downloads anything. */
export function requireMacos(system: SystemFacts): void {
  const refusal = macosRefusal(system.output(['/usr/bin/sw_vers', '-productVersion']));
  if (refusal) throw new Error(refusal);
}

const realSystem: SystemFacts = {
  output: (command) => {
    const result = Bun.spawnSync(command, { stdout: 'pipe', stderr: 'ignore', stdin: 'ignore' });
    return result.exitCode === 0 ? result.stdout.toString().trim() : null;
  },
  which: (name, path) => Bun.which(name, { PATH: path }),
  run: (command, timeoutMs) => {
    try {
      const result = Bun.spawnSync(command, { stdout: 'pipe', stderr: 'ignore', stdin: 'ignore', timeout: timeoutMs });
      return { code: result.signalCode ? null : result.exitCode, stdout: result.stdout.toString() };
    } catch {
      return { code: null, stdout: '' };
    }
  },
  username: () => userInfo().username,
  hostname: () => hostname().replace(/\.local$/, ''),
  signature: (file) => codesignFile(file),
};

export function realContext(home: string, osHome: string, env: Record<string, string | undefined>): AdminContext {
  const ctl = launchctl({ env });
  return {
    home,
    paths: adminPaths(home),
    osHome,
    env,
    io: terminalIO(),
    runtime: realRuntime,
    services: launchdServices({ home, osHome, launchctl: ctl, path: pathSnapshot(env.PATH, osHome) }),
    launchctl: ctl,
    system: realSystem,
  };
}
