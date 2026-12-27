// Local dispatcher only. Do not connect the consultation RPC or phone payloads to the owner methods.
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { agentEnvironment } from './agents/environment.ts';
import { worktreeCreate } from './commands/worktree.ts';

type Scope = { device: string; project: string; thread: string; generation: string };
type Preview = { id: string; file: string; before: string; after: string; expires: number };
const hash = (v: string) => createHash('sha256').update(v).digest('hex');
const refuse = (): never => {
  throw Error('Project review required');
};
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', ...args], {
    cwd,
    env: agentEnvironment({ GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' }),
    timeout: 5000,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
export class ProjectSession {
  #pending?: Preview;
  #written?: Preview;
  #permit?: string;
  #closed = false;
  private constructor(
    private readonly dir: string,
    private readonly head: string,
    private readonly scope: Scope,
    private readonly files: Set<string>,
    private readonly expires: number,
    private readonly granted: () => boolean,
    private readonly now: () => number,
  ) {}
  static async open(
    repo: string,
    root: string,
    device: string,
    project: string,
    files: string[],
    expires: number,
    granted: () => boolean,
    now = Date.now,
  ) {
    if (
      !granted() ||
      !Number.isSafeInteger(expires) ||
      expires <= now() ||
      expires - now() > 86400000 ||
      !/^[a-f0-9]{64}$/.test(device) ||
      !/^[\w-]{1,128}$/.test(project) ||
      !files.length ||
      files.some((f) => !/^\w[\w.-]{0,80}\.(md|txt|ts|js|css)$/.test(f))
    )
      refuse();
    const scope = { device, project, generation: randomUUID(), thread: randomUUID() };
    const tree = await worktreeCreate({ repoPath: repo, branch: 'review/' + scope.thread, mode: 'new' }, root);
    const dir = realpathSync(tree.path);
    if (!dir.startsWith(realpathSync(root) + '/') || !granted()) refuse();
    return new ProjectSession(dir, tree.baseCommit, scope, new Set(files), expires, granted, now);
  }
  resume(device: string, generation: string) {
    if (device !== this.scope.device || generation !== this.scope.generation) refuse();
    this.check(this.scope);
    return { project: this.scope.project, thread: this.scope.thread, generation, changed: !!this.#written };
  }
  // The Mac owns this handle. Only the opaque scope is returned to an approved client.
  get handle() {
    return { ...this.scope };
  }
  private check(s: Scope) {
    if (this.#closed || this.now() >= this.expires || !this.granted()) {
      this.revoke();
      return refuse();
    }
    if (
      Object.keys(s).length !== 4 ||
      s.device !== this.scope.device ||
      s.thread !== this.scope.thread ||
      s.project !== this.scope.project ||
      s.generation !== this.scope.generation ||
      realpathSync(this.dir) !== this.dir ||
      git(this.dir, 'rev-parse', 'HEAD') !== this.head ||
      git(this.dir, 'symbolic-ref', '--short', 'HEAD') !== 'review/' + s.thread
    )
      refuse();
  }
  private read(file: string) {
    if (!this.files.has(file)) refuse();
    const path = join(this.dir, file);
    if (lstatSync(path).isSymbolicLink() || git(this.dir, 'ls-files', '--error-unmatch', '--', file) !== file) refuse();
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const st = fstatSync(fd);
      if (!st.isFile() || st.nlink !== 1 || st.size > 32768 || st.mode & 0o111) refuse();
      const data = readFileSync(fd);
      const text = data.toString('utf8');
      if (text.includes('\0') || !Buffer.from(text).equals(data)) refuse();
      return text;
    } finally {
      closeSync(fd);
    }
  }
  inspect(s: Scope) {
    this.check(s);
    const files = [...this.files].filter((file) => {
      try {
        this.read(file);
        return true;
      } catch {
        return false;
      }
    });
    return {
      thread: s.thread,
      generation: s.generation,
      project: s.project,
      branch: 'review/' + s.thread,
      files,
      changed: !!this.#written,
    };
  }
  preview(s: Scope, file: string, after: string) {
    this.check(s);
    if (
      this.#written ||
      typeof after !== 'string' ||
      Buffer.from(after).toString('utf8') !== after ||
      Buffer.byteLength(after) > 32768 ||
      after.includes('\0') ||
      git(this.dir, 'status', '--porcelain')
    )
      refuse();
    const before = this.read(file);
    if (before === after) refuse();
    this.#permit = undefined;
    const row = (this.#pending = {
      id: randomUUID(),
      file,
      before,
      after,
      expires: Math.min(this.expires, this.now() + 60000),
    });
    return {
      id: row.id,
      file,
      before,
      after,
      expires: row.expires,
      digest: hash(JSON.stringify([this.head, this.scope, row])),
    };
  }
  approveOnMac(id: string, digest: string) {
    this.check(this.scope);
    const r = this.#pending;
    if (
      this.#permit ||
      !r ||
      r.id !== id ||
      r.expires <= this.now() ||
      hash(JSON.stringify([this.head, this.scope, r])) !== digest
    )
      return refuse();
    return (this.#permit = randomUUID());
  }
  private replace(file: string, before: string, after: string) {
    const path = join(this.dir, file),
      tmp = join(this.dir, '.review-' + randomUUID());
    if (this.read(file) !== before) refuse();
    writeFileSync(tmp, after, { flag: 'wx', mode: 0o600 });
    try {
      this.check(this.scope);
      if (this.read(file) !== before) refuse();
      renameSync(tmp, path);
    } catch (e) {
      unlinkSync(tmp);
      throw e;
    }
  }
  apply(s: Scope, permit: string) {
    const r = this.#pending,
      allowed = this.#permit;
    this.disconnect();
    this.check(s);
    if (!r || !allowed || permit !== allowed || r.expires <= this.now() || git(this.dir, 'status', '--porcelain'))
      return refuse();
    this.replace(r.file, r.before, r.after);
    this.#written = r;
    const diff = git(this.dir, 'diff', '--no-ext-diff', '--no-textconv', '--', r.file);
    if (this.read(r.file) !== r.after || !diff) return refuse();
    return diff;
  }
  rollbackOnMac() {
    const r = this.#written;
    if (!r) return refuse();
    this.replace(r.file, r.after, r.before);
    this.#written = undefined;
    return !git(this.dir, 'status', '--porcelain');
  }
  disconnect() {
    this.#pending = undefined;
    this.#permit = undefined;
  }
  revoke() {
    this.disconnect();
    this.#closed = true;
  }
}
