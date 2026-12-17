import { DRAFTS_UNSAVED } from './connection/version-notice.ts';

// The hosted page and its offline shell's new versions (kb/plans/2026-11-05-hosted-offline-shell.md PRD
// 功能 2 and 3). The service worker says which build it serves (lib/shell-protocol.ts's SHELL_READY)
// when it takes over, and again when the page asks; one other than this page's build, every file of
// it kept, is 新版本已就绪. The browser finds a new sw.js by itself when the page is opened, and when
// it comes back to the foreground (`check`); the version gate also asks the static site itself
// (`search`) and hears how the download ends. The worker behind an interface: the browser's in
// hosted/shell-worker.ts, a stand-in in the tests and the stories.

export interface ShellWorker {
  /** Registers /sw.js for the whole site. */
  register(): Promise<void>;
  /** Every build a worker says it serves. */
  listen(heard: (build: string) => void): void;
  /** Asks the worker controlling this page which build it serves (answered through `listen`). */
  ask(): void;
  /** A worker controls this page: what the page loads comes from the shell, not the network. */
  controlled(): boolean;
  /** Asks the static site for a newer sw.js: null when there is none, or how its install ends (true: kept whole and in charge). */
  update(): Promise<{ installed: Promise<boolean> } | null>;
}

/**
 * What asking the static site came to. idle: not asked, or a new build is ready. looking: asking.
 * downloading: there is a newer one, its files on their way. none: there is none, or it is this
 * page's build after all. failed: the site could not be asked, or the download did not complete.
 */
export type ShellSearch = 'idle' | 'looking' | 'downloading' | 'none' | 'failed';

export interface ShellView {
  /** The build the worker serves now, when it is not this page's: kept whole, a reload opens it. */
  ready: string | undefined;
  search: ShellSearch;
  /** Closed by the user: not shown again on this page. */
  dismissed: boolean;
  /** What the last 刷新 came to. */
  outcome: 'reloading' | 'drafts_unsaved' | undefined;
}

export interface ShellReloader {
  /** Writes the drafts down for after the reload (reload-drafts.ts's `flush`); false when one could not be. */
  flushDrafts: () => boolean;
  reload: () => void;
}

export class ShellUpdates {
  view: ShellView = { ready: undefined, search: 'idle', dismissed: false, outcome: undefined };
  private readonly worker: ShellWorker | undefined;
  private readonly build: string;
  private reloader: ShellReloader = { flushDrafts: () => true, reload: () => window.location.reload() };
  private readonly listeners = new Set<() => void>();
  /** Asked the worker that took over after a download: its answer says whether there was a newer build. */
  private askedAfterDownload = false;

  /** `build`: this page's own (src/lib/web-build.ts). No worker: a browser without service workers. */
  constructor(worker: ShellWorker | undefined, build: string) {
    this.worker = worker;
    this.build = build;
  }

  /** Hears the workers, and asks the one controlling this page now: first of all, so that no message is missed. */
  listen(): void {
    this.worker?.listen((build) => this.heard(build));
    if (this.worker?.controlled()) this.worker.ask();
  }

  register(): Promise<void> {
    return this.worker?.register() ?? Promise.resolve();
  }

  /** The app's drafts: 刷新 hands them over (app/runtime.ts). Nothing to hand over before the app. */
  useReloader(reloader: ShellReloader): void {
    this.reloader = reloader;
  }

  controlled(): boolean {
    return this.worker?.controlled() ?? false;
  }

  /** Back in the foreground: the browser looks for a new sw.js; whatever it finds is told through `listen`. */
  check(): void {
    void this.worker?.update().catch(() => undefined);
  }

  /** Asks the static site for a newer web and follows its download (the version gate waits for it). */
  search = async (): Promise<void> => {
    if (this.view.ready || this.view.search === 'looking' || this.view.search === 'downloading') return;
    if (!this.worker) return this.update({ search: 'failed' });
    this.update({ search: 'looking' });
    let installing: { installed: Promise<boolean> } | null;
    try {
      installing = await this.worker.update();
    } catch {
      return this.settle('failed');
    }
    if (!installing) return this.settle('none');
    this.update({ search: 'downloading' });
    if (!(await installing.installed)) return this.settle('failed');
    if (this.view.ready) return;
    // In charge now, its message not heard yet.
    this.askedAfterDownload = true;
    this.worker.ask();
  };

  refresh = (): void => {
    if (!this.reloader.flushDrafts()) {
      this.update({ outcome: 'drafts_unsaved' });
      return;
    }
    this.update({ outcome: 'reloading' });
    this.reloader.reload();
  };

  forceRefresh = (): void => {
    this.reloader.flushDrafts();
    this.update({ outcome: 'reloading' });
    this.reloader.reload();
  };

  dismiss = (): void => {
    this.update({ dismissed: true });
  };

  /** For useSyncExternalStore. */
  watch = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private heard(build: string): void {
    const asked = this.askedAfterDownload;
    this.askedAfterDownload = false;
    if (build !== this.build) this.update({ ready: build, search: 'idle' });
    else this.update({ ready: undefined, ...(asked ? { search: 'none' as const } : {}) });
  }

  private settle(search: ShellSearch): void {
    if (!this.view.ready) this.update({ search });
  }

  private update(changes: Partial<ShellView>): void {
    this.view = { ...this.view, ...changes };
    for (const listener of this.listeners) listener();
  }
}

/** The notice at the top while a new version is ready. */
export interface ShellNotice {
  title: string;
  body: string;
  action?: { kind: 'refresh' | 'force_refresh'; label: string };
}

/** What the page says about a new version of itself, or nothing (none ready, or closed). */
export function shellNotice({ ready, dismissed, outcome }: ShellView): ShellNotice | undefined {
  if (!ready || dismissed) return undefined;
  if (outcome === 'reloading') return { title: '正在刷新到新版本', body: '没发出的内容已存在这个标签页里。' };
  if (outcome === 'drafts_unsaved') {
    return { title: '新版本已就绪', body: DRAFTS_UNSAVED, action: { kind: 'force_refresh', label: '仍然刷新' } };
  }
  return {
    title: '新版本已就绪',
    body: '刷新后就是新版本，没发出的内容会留着。不刷新的话，下次打开时也是新版本。',
    action: { kind: 'refresh', label: '刷新' },
  };
}
