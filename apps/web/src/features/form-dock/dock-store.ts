import {
  DOCK_KEY,
  emptyDock,
  forProject,
  mergeDock,
  readDock,
  seedDraft,
  writeDock,
  type DockData,
  type DockEntry,
} from '@/lib/form-dock.ts';
import { localId } from '@/lib/local-id.ts';
import { needsReopen } from '@/lib/workflow-state.ts';
import { withFreshChoices } from '@/lib/quick-issue.ts';
import type { Issue, IssueChoices, ProtocolError } from '@/lib/api/types.ts';
import { createDraftHandle, type DraftHandle } from './draft-handle.ts';

type StorageAccess = () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined;
/** Where the focus goes: an entry's chip, its window's title, the title field of its form, or back to before the window opened. */
type FocusTarget = 'chip' | 'title' | 'field' | 'restore';
type Snapshot = DockData & {
  active?: string;
  focus?: { id?: string; target: FocusTarget; serial: number };
  storageError: boolean;
  busy: boolean;
};
export function createFormDock(storage: StorageAccess, listen = true) {
  let state: Snapshot = { ...emptyDock(), storageError: false, busy: false };
  let key = `${DOCK_KEY}:local`;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopListening: (() => void) | undefined;
  let clock = 0;
  const handles = new Map<string, DraftHandle>();
  const releases = new Map<string, () => void>();
  const watchers = new Set<() => void>();
  const emit = () => {
    for (const watcher of watchers) watcher();
  };
  const stamp = () => (clock = Math.max(Date.now(), clock + 1));
  const change = (patch: Partial<Snapshot>, persist = true) => {
    state = { ...state, ...patch };
    emit();
    if (persist) {
      clearTimeout(timer);
      timer = setTimeout(flush, 250);
    }
  };
  const focus = (target: FocusTarget, id?: string) => ({ target, id, serial: stamp() });
  const detach = (id: string) => {
    releases.get(id)?.();
    releases.delete(id);
    handles.delete(id);
  };
  const attach = (id: string, handle: DraftHandle) => {
    detach(id);
    handles.set(id, handle);
    const release = handle.retain();
    const unwatch = handle.watch(() =>
      change({
        entries: state.entries.map((item) =>
          item.id === id ? { ...item, form: handle.get(), updatedAt: stamp() } : item,
        ),
      }),
    );
    releases.set(id, () => {
      unwatch();
      release();
    });
  };
  const reconcile = () => {
    for (const id of handles.keys())
      if (!state.entries.some((item) => item.id === id && item.view === 'form')) detach(id);
    for (const item of state.entries)
      if (item.form && item.view === 'form' && handles.get(item.id)?.get() !== item.form)
        attach(item.id, createDraftHandle(item.form));
  };
  function flush() {
    clearTimeout(timer);
    try {
      const store = storage();
      if (!store) throw new Error('浏览器存储不可用');
      const merged = mergeDock(readDock(store.getItem(key)), state);
      store.setItem(key, writeDock({ ...merged, width: state.width }));
      if (state.storageError) change({ storageError: false }, false);
    } catch {
      if (!state.storageError) change({ storageError: true }, false);
    }
  }
  const update = (id: string, patch: Partial<DockEntry>) =>
    change({
      entries: state.entries.map((item) => (item.id === id ? { ...item, ...patch, updatedAt: stamp() } : item)),
    });
  const store = {
    get: () => state,
    watch(watcher: () => void) {
      watchers.add(watcher);
      return () => {
        watchers.delete(watcher);
      };
    },
    start(scope: string) {
      clearTimeout(timer);
      stopListening?.();
      key = `${DOCK_KEY}:${scope}`;
      try {
        state = { ...emptyDock(), ...readDock(storage()?.getItem(key) ?? null), storageError: false, busy: false };
      } catch {
        state = { ...emptyDock(), storageError: true, busy: false };
      }
      reconcile();
      emit();
      if (!listen || typeof window === 'undefined') return;
      const storageChanged = (event: StorageEvent) => {
        if (event.key === key) store.receive(event.newValue);
      };
      const hidden = () => {
        if (document.visibilityState === 'hidden') flush();
      };
      window.addEventListener('storage', storageChanged);
      window.addEventListener('pagehide', flush);
      document.addEventListener('visibilitychange', hidden);
      stopListening = () => {
        window.removeEventListener('storage', storageChanged);
        window.removeEventListener('pagehide', flush);
        document.removeEventListener('visibilitychange', hidden);
      };
    },
    receive(text: string | null) {
      change(mergeDock(state, readDock(text), state.active), false);
      reconcile();
    },
    handle: (id: string) => handles.get(id),
    find: (issueId: string) => state.entries.find((item) => item.issueId === issueId),
    owns: (handle: DraftHandle) => [...handles.values()].includes(handle),
    pin({ projectId, issueId, handle }: { projectId: string; issueId?: string; handle: DraftHandle }) {
      const id =
        (issueId ? store.find(issueId)?.id : [...handles.entries()].find(([, held]) => held === handle)?.[0]) ??
        localId();
      attach(id, handle);
      change({
        entries: [
          { id, projectId, issueId, view: 'form', form: handle.get(), updatedAt: stamp() },
          ...state.entries.filter((item) => item.id !== id),
        ],
        active: id,
        focus: focus('title', id),
      });
      return id;
    },
    open(id: string, target: 'title' | 'field' = 'title') {
      if (!state.busy) change({ active: id, focus: focus(target, id) }, false);
    },
    /** A new issue's form from the last new issue's choices, pinned but not opened (the ＋ in the top bar). */
    compose(projectId: string, choices: IssueChoices | null) {
      const id = localId();
      const form = seedDraft(undefined, choices);
      attach(id, createDraftHandle(form));
      change({ entries: [{ id, projectId, view: 'form', form, updatedAt: stamp() }, ...state.entries] });
      return id;
    },
    /** The latest choices, read after `compose`: they replace the form's settings while none was changed. */
    reseed(id: string, choices: IssueChoices | null) {
      const handle = handles.get(id);
      if (!handle) return;
      const fresh = withFreshChoices(handle.get(), choices);
      if (fresh !== handle.get()) handle.set(fresh);
    },
    /**
     * A new issue moved to another project, the same entry: what is written and the files' uploads
     * stay, the device and the dependencies go back to the new project's defaults (`forProject`).
     * Not while a submission holds the dock.
     */
    retarget(id: string, projectId: string) {
      if (state.busy || !state.entries.some((item) => item.id === id)) return;
      const handle = handles.get(id);
      const form = handle ? forProject(handle.get()) : undefined;
      update(id, { projectId, ...(form ? { form } : {}) });
      if (handle && form) handle.set(form);
    },
    /**
     * Takes an entry out without asking, even while a submission holds the dock: a quick note saved
     * as an issue, or closed with nothing written.
     */
    drop(id: string) {
      detach(id);
      change({
        entries: state.entries.filter((item) => item.id !== id),
        active: state.active === id ? undefined : state.active,
        tombstones: { ...state.tombstones, [id]: stamp() },
      });
    },
    minimize() {
      if (!state.busy) change({ active: undefined, focus: focus('chip', state.active) }, false);
    },
    unpin(id: string) {
      if (state.busy) return;
      const entries = state.entries.filter((item) => item.id !== id);
      detach(id);
      change({
        entries,
        active: undefined,
        tombstones: { ...state.tombstones, [id]: stamp() },
        focus: entries[0] ? focus('chip', entries[0].id) : focus('restore'),
      });
    },
    toDetail(id: string, issueId?: string) {
      detach(id);
      update(id, { view: 'detail', form: undefined, ...(issueId ? { issueId } : {}) });
    },
    toForm(id: string, issue: Issue, startError: ProtocolError | null = null) {
      if (needsReopen(issue)) return;
      const form = { ...seedDraft(issue), startError };
      attach(id, createDraftHandle(form));
      update(id, { issueId: issue.id, form, view: 'form', recovered: undefined });
    },
    busy(busy: boolean) {
      if (state.busy !== busy) change({ busy }, false);
    },
    resize(width: number) {
      change({ width });
    },
    flush,
    clear() {
      const tombstones = { ...state.tombstones };
      for (const item of state.entries) {
        tombstones[item.id] = stamp();
        detach(item.id);
      }
      change({ ...emptyDock(), tombstones, active: undefined, focus: undefined, busy: false });
      flush();
    },
    reset() {
      clearTimeout(timer);
      for (const id of handles.keys()) detach(id);
      stopListening?.();
      stopListening = undefined;
      state = { ...emptyDock(), storageError: false, busy: false };
      try {
        storage()?.removeItem(key);
        storage()?.removeItem(`${DOCK_KEY}:local`);
      } catch {
        state = { ...state, storageError: true };
      }
      key = `${DOCK_KEY}:local`;
      store.start('local');
    },
  };
  return store;
}
