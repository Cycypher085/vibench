import type { ShellSearch, ShellUpdates } from '../shell-update.ts';
import { reloadBarred, type ReloadOutcome, type Reloader, reloadOnce, type ReloadTarget } from './reload.ts';
import type { VersionGate } from './version-gate.ts';
import type { VersionState } from './versions.ts';

/**
 * Where the page is used from. local: served by the Mac itself (same origin as the server); it
 * only ever asks the user to reload. hosted: the published web at the relay, talking to `hostId`
 * through the tunnel (phase 3); `trusted` when the versions come over the authenticated tunnel,
 * the only ones that may make the page reload by itself.
 */
export type ConnectionMode =
  | { kind: 'local' }
  | { kind: 'hosted'; relayOrigin: string; hostId: string; trusted: boolean };

/** What the version notice is drawn from. */
export interface VersionView {
  state: VersionState;
  mode: ConnectionMode;
  /** What the last reload, by itself or by the user's button, came to; undefined before any. */
  outcome: ReloadOutcome | undefined;
}

/** What of the hosted page's offline shell the version gate uses (shell-update.ts). */
export type ShellControl = Pick<ShellUpdates, 'view' | 'watch' | 'search' | 'controlled'>;

/**
 * What the page does about the versions the gate found: a hosted page whose web is older reloads
 * once by itself for that host and version (reload.ts); a page the user reloads writes its drafts
 * down first, and does not reload when they could not be, unless the user says to anyway.
 *
 * A hosted page opened from its offline shell would reload into the same build: unless the shell has
 * a newer one ready, it asks the static site for it and reloads once it is (fetching_web), or says
 * there is none yet (no_newer_web) or it could not be had (web_download_failed), and reloads when it
 * turns up later all the same (kb/plans/2026-11-05-hosted-offline-shell.md PRD 功能 3).
 */
export class VersionControl {
  view: VersionView;
  private readonly gate: Pick<VersionGate, 'state' | 'watch' | 'check' | 'saved'>;
  private readonly reloader: Reloader;
  private readonly listeners = new Set<() => void>();
  private shell: ShellControl | undefined;
  private stopWatchingShell: (() => void) | undefined;
  /** The reload that waits for the shell's new build. */
  private awaiting: ReloadTarget | undefined;

  constructor(
    gate: Pick<VersionGate, 'state' | 'watch' | 'check' | 'saved'>,
    options: { mode: ConnectionMode; reloader: Reloader; shell?: ShellControl },
  ) {
    this.gate = gate;
    this.reloader = options.reloader;
    this.view = { state: gate.state, mode: options.mode, outcome: undefined };
    this.useShell(options.shell);
    gate.watch(() => this.changed());
  }

  /** 刷新: the drafts written down, then the reload; not when they could not be written. */
  refresh = (): void => {
    if (!this.reloader.flushDrafts()) {
      this.update({ outcome: 'drafts_unsaved' });
      return;
    }
    this.update({ outcome: 'reloading' });
    this.reloader.reload();
  };

  /** 仍然刷新: the user knows that what could not be written down is lost; whatever can be still is. */
  forceRefresh = (): void => {
    this.reloader.flushDrafts();
    this.update({ outcome: 'reloading' });
    this.reloader.reload();
  };

  /** The banner only subscribes while the Mac is behind. Recheck through the authenticated tunnel. */
  watchUpgrade(visible: () => boolean): () => void {
    const timer = setInterval(() => {
      if (visible()) this.recheck();
    }, 30000);
    return () => clearInterval(timer);
  }

  /** 重新检查; while waiting for the shell's new build, the static site is asked again too. */
  recheck = (): void => {
    const target = this.awaiting;
    void this.gate.check().then(() => {
      if (target && target === this.awaiting) void this.search(target);
    });
  };

  /** For useSyncExternalStore. */
  watch = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** The page in another mode (the hosted page once it has its tunnel; each story), with its offline shell if it has one. */
  reset(mode: ConnectionMode, shell?: ShellControl): void {
    this.view = { state: this.gate.state, mode, outcome: undefined };
    this.useShell(shell);
    this.notify();
  }

  private changed(): void {
    const { state } = this.gate;
    const { mode, state: before } = this.view;
    // The same difference told again (the headers first, then the full versions): what was done about it stands.
    if (sameDifference(before, state)) {
      this.update({ state });
      return;
    }
    this.awaiting = undefined;
    let outcome: ReloadOutcome | undefined;
    if (mode.kind === 'hosted' && mode.trusted && state.status === 'mismatch' && state.direction === 'web_older') {
      outcome = this.toNewerWeb({ relayOrigin: mode.relayOrigin, hostId: mode.hostId, ...pair(state.host) });
    }
    this.update({ state, outcome });
  }

  /** Reloads now (from the network, or into the shell's newer build), or waits for the shell to have it. */
  private toNewerWeb(target: ReloadTarget): ReloadOutcome {
    const { shell } = this;
    if (!shell?.controlled() || shell.view.ready) return reloadOnce(target, this.reloader);
    const barred = reloadBarred(target, this.reloader.marks);
    if (barred) return barred;
    this.awaiting = target;
    void this.search(target);
    return waitingOutcome(shell.view.search);
  }

  /** A worker started before the transaction commits would still see a matching old host. */
  private async search(target: ReloadTarget): Promise<void> {
    const result = this.gate.saved && (await this.gate.saved);
    if (this.awaiting !== target) return;
    if (result === 'failed' || result === 'stale') {
      this.update({ outcome: 'web_download_failed' });
      return;
    }
    await this.shell?.search();
  }

  private useShell(shell: ShellControl | undefined): void {
    this.stopWatchingShell?.();
    this.awaiting = undefined;
    this.shell = shell;
    this.stopWatchingShell = shell?.watch(() => this.shellChanged());
  }

  private shellChanged(): void {
    const target = this.awaiting;
    if (!target || !this.shell) return;
    if (this.shell.view.ready) {
      this.awaiting = undefined;
      this.update({ outcome: reloadOnce(target, this.reloader) });
      return;
    }
    const outcome = waitingOutcome(this.shell.view.search);
    if (outcome !== this.view.outcome) this.update({ outcome });
  }

  private update(changes: Partial<VersionView>): void {
    this.view = { ...this.view, ...changes };
    this.notify();
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}

function waitingOutcome(search: ShellSearch): ReloadOutcome {
  if (search === 'none') return 'no_newer_web';
  if (search === 'failed') return 'web_download_failed';
  return 'fetching_web';
}

function pair({ apiVersion, tunnelVersion }: { apiVersion: number; tunnelVersion: number }) {
  return { apiVersion, tunnelVersion };
}

function sameDifference(a: VersionState, b: VersionState): boolean {
  if (a.status !== 'mismatch' || b.status !== 'mismatch') return false;
  return (
    a.direction === b.direction &&
    a.host.apiVersion === b.host.apiVersion &&
    a.host.tunnelVersion === b.host.tunnelVersion
  );
}
