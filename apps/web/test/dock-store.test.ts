import { expect, it, vi } from 'vitest';
import { createFormDock } from '../src/features/form-dock/dock-store.ts';
import { createDraftHandle } from '../src/features/form-dock/draft-handle.ts';
import { seedDraft } from '../src/lib/form-dock.ts';
import type { IssueChoices } from '../src/lib/api/types.ts';

const CHOICES: IssueChoices = {
  initialKind: 'planning',
  planMode: true,
  designSkills: true,
  agent: 'claude',
  provider: 'subscription',
  model: 'claude-opus-5-5',
  effort: 'xhigh',
  executeAgent: null,
  executeProvider: null,
  executeModel: null,
  executeEffort: null,
  autoReview: false,
  reviewAgent: null,
  reviewProvider: null,
  reviewModel: null,
  reviewEffort: null,
  verificationMode: 'auto',
  verificationAgent: null,
  verificationProvider: null,
  verificationModel: null,
  verificationEffort: null,
  mergeAgent: null,
  mergeProvider: null,
  mergeModel: null,
  mergeEffort: null,
};

it('接手页面 handle，保存后留在 dock，取消后写墓碑，刷新恢复宽度', () => {
  vi.useFakeTimers();
  const values = new Map<string, string>();
  const storage = {
    removeItem: (key: string) => {
      values.delete(key);
    },
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
  const dock = createFormDock(() => storage);
  dock.start('local');
  const handle = createDraftHandle(seedDraft());
  const id = dock.pin({ projectId: 'p', handle });
  expect(dock.handle(id)).toBe(handle);
  dock.open(id);
  expect(dock.get().active).toBe(id);
  handle.set((current) => ({ ...current, input: { ...current.input, title: '后来写的' } }));
  dock.toDetail(id, 'issue-1');
  expect(dock.get().entries[0]).toMatchObject({ issueId: 'issue-1', view: 'detail' });
  dock.resize(640);
  dock.flush();
  const restored = createFormDock(() => storage);
  restored.start('local');
  expect(restored.get().width).toBe(640);
  expect(restored.get().entries).toHaveLength(1);
  dock.unpin(id);
  dock.flush();
  expect(JSON.parse(values.values().next().value!).tombstones[id]).toBeGreaterThan(0);
  dock.clear();
  vi.runAllTimers();
  expect(dock.get().entries).toEqual([]);
  vi.useRealTimers();
});

it('隔离主机；重置故事同时清空内存和持久记录，存储失败保留内存并提醒', () => {
  const values = new Map<string, string>();
  const storage = {
    removeItem: (key: string) => {
      values.delete(key);
    },
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
  const dock = createFormDock(() => storage, false);
  dock.start('host:one');
  dock.pin({ projectId: 'p', handle: createDraftHandle(seedDraft()) });
  dock.flush();
  dock.start('host:two');
  expect(dock.get().entries).toEqual([]);
  dock.start('host:one');
  expect(dock.get().entries).toHaveLength(1);
  dock.reset();
  expect(dock.get().entries).toEqual([]);
  expect(dock.get().tombstones).toEqual({});
  const localId = dock.pin({ projectId: 'p', handle: createDraftHandle(seedDraft()) });
  dock.flush();
  dock.reset();
  expect(dock.get().entries).toEqual([]);
  expect(dock.get().tombstones[localId]).toBeUndefined();
  expect(values.has('vibench.form-dock.v1:local')).toBe(false);
  const unavailable = createFormDock(() => {
    throw new Error('denied');
  }, false);
  unavailable.start('local');
  unavailable.pin({ projectId: 'p', handle: createDraftHandle(seedDraft()) });
  unavailable.flush();
  expect(unavailable.get().entries).toHaveLength(1);
  expect(unavailable.get().storageError).toBe(true);
  unavailable.clear();
});

it('钉住即展开它的窗口，焦点给窗口标题；再钉一份换成新的那份', () => {
  const dock = createFormDock(() => undefined, false);
  const first = dock.pin({ projectId: 'p', handle: createDraftHandle(seedDraft()) });
  expect(dock.get()).toMatchObject({ active: first, focus: { target: 'title', id: first } });
  const second = dock.pin({ projectId: 'p', handle: createDraftHandle(seedDraft()) });
  expect(dock.get()).toMatchObject({ active: second, focus: { target: 'title', id: second } });
  expect(dock.get().entries.map((item) => item.id)).toEqual([second, first]);
  dock.clear();
});

it('保存、编辑、启动被拒和外部启动的转换，只有展开的条目拒绝远端更新', () => {
  const dock = createFormDock(() => undefined, false);
  const handle = createDraftHandle(seedDraft());
  const id = dock.pin({ projectId: 'p', handle });
  dock.open(id);
  dock.receive(JSON.stringify({ entries: [], tombstones: { [id]: Date.now() + 100 }, width: 480 }));
  expect(dock.handle(id)).toBe(handle);
  dock.toDetail(id, 'iss_1');
  expect(dock.get().entries[0]?.view).toBe('detail');
  dock.clear();
});

it('顶栏 ＋ 新开一份：按上次的选择建条目，展开时焦点给标题框；最新的选择读到后换上；存好或没写就关时拿掉', () => {
  const dock = createFormDock(() => undefined, false);
  const id = dock.compose('p', null);
  const entry = dock.get().entries[0]!;
  expect(entry).toMatchObject({ id, projectId: 'p', view: 'form' });
  expect(entry.issueId).toBeUndefined();
  expect(dock.handle(id)?.get().input.initialKind).toBe('planning');
  // Composing alone opens nothing: the sheet on a phone shows it, the desktop opens the window.
  expect(dock.get().active).toBeUndefined();
  dock.open(id, 'field');
  expect(dock.get()).toMatchObject({ active: id, focus: { target: 'field', id } });
  dock.handle(id)!.set((current) => ({ ...current, input: { ...current.input, title: '速记' } }));
  dock.reseed(id, { ...CHOICES, initialKind: 'design', planMode: false });
  expect(dock.handle(id)!.get().input).toMatchObject({ title: '速记', initialKind: 'design' });
  expect(dock.get().entries[0]!.form?.input.initialKind).toBe('design');
  // Taken out even while a submission holds the dock: the saved issue is no longer a note.
  dock.busy(true);
  dock.drop(id);
  expect(dock.get().entries).toEqual([]);
  expect(dock.get().active).toBeUndefined();
  expect(dock.get().tombstones[id]).toBeGreaterThan(0);
  expect(dock.handle(id)).toBeUndefined();
});

it('换项目：同一个条目挪到新项目，写好的内容留着，设备和依赖回到默认；提交中不动', () => {
  vi.useFakeTimers();
  const values = new Map<string, string>();
  const storage = {
    removeItem: (key: string) => values.delete(key),
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
  const dock = createFormDock(() => storage, false);
  dock.start('local');
  const id = dock.compose('p', CHOICES);
  const handle = dock.handle(id)!;
  handle.set((current) => ({
    ...current,
    input: { ...current.input, title: '速记', description: '写了几句', deviceId: 'dsp_atlas', dependsOn: ['iss_1'] },
  }));
  const before = dock.get().entries[0]!;

  dock.busy(true);
  dock.retarget(id, 'q');
  expect(dock.get().entries[0]!.projectId).toBe('p');
  dock.busy(false);

  vi.advanceTimersByTime(5);
  dock.retarget(id, 'q');
  const moved = dock.get().entries[0]!;
  expect(moved).toMatchObject({ id, projectId: 'q', view: 'form' });
  expect(moved.updatedAt).toBeGreaterThan(before.updatedAt);
  expect(dock.handle(id)).toBe(handle);
  expect(handle.get().input).toMatchObject({ title: '速记', description: '写了几句', dependsOn: [] });
  expect(handle.get().input.deviceId).toBeUndefined();
  expect(moved.form).toBe(handle.get());

  dock.flush();
  const restored = createFormDock(() => storage, false);
  restored.start('local');
  expect(restored.get().entries[0]).toMatchObject({ id, projectId: 'q' });
  expect(restored.get().entries[0]!.form?.input.title).toBe('速记');
  vi.useRealTimers();
});
