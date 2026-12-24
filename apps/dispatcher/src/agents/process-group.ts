/** A process group this dispatcher started: ended with SIGTERM, then SIGKILL, and only done once no member is left. */
export class ProcessGroup {
  private stopping?: Promise<void>;
  constructor(
    private readonly pid: number | undefined,
    /** Whose it is, for the error when it does not end. */
    private readonly name: string,
    private readonly graceMs = 3000,
  ) {}
  stop(): Promise<void> {
    return (this.stopping ??= this.terminate());
  }
  private async terminate(): Promise<void> {
    if (!this.pid) return;
    await this.signal('SIGTERM');
    const deadline = Date.now() + this.graceMs;
    while (this.alive() && Date.now() < deadline) await Bun.sleep(25);
    if (this.alive()) await this.signal('SIGKILL');
    const killedDeadline = Date.now() + 3000;
    while (this.alive() && Date.now() < killedDeadline) await Bun.sleep(25);
    if (this.alive()) throw new Error(`${this.name} process group ${this.pid} did not exit`);
  }
  private alive(): boolean {
    // macOS can briefly report EPERM for a group whose terminating children are being reaped.
    const probe = Bun.spawnSync(['/bin/kill', '-0', '--', `-${this.pid}`], {
      env: { LC_ALL: 'C' },
      stdout: 'ignore',
      stderr: 'pipe',
    });
    if (probe.exitCode === 0) return true;
    if (probe.stderr.toString().includes('Operation not permitted')) return true;
    if (probe.stderr.toString().includes('No such process')) return false;
    throw new Error(`Cannot inspect ${this.name} process group ${this.pid}: ${probe.stderr.toString()}`);
  }
  private async signal(signal: 'SIGTERM' | 'SIGKILL'): Promise<void> {
    const command = Bun.spawn(['/bin/kill', `-${signal.slice(3)}`, '--', `-${this.pid}`], {
      env: { LC_ALL: 'C' },
      stdout: 'ignore',
      stderr: 'ignore',
    });
    // An already exiting group may reject the signal; final liveness confirmation is authoritative.
    await command.exited;
  }
}
