import { expect, it, vi } from 'vitest';
import { createDraftHandle } from '../src/features/form-dock/draft-handle.ts';
import { seedDraft } from '../src/lib/form-dock.ts';

it('同一份 handle 接受 updater，接手后不会在页面卸载时回收缩略图', () => {
  vi.useFakeTimers();
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  const handle = createDraftHandle({
    ...seedDraft(),
    attachments: [{ key: 'a', name: 'a', mime: 'image/png', size: 1, status: 'uploading', url: 'blob:a' }],
  });
  const changed = vi.fn();
  handle.watch(changed);
  const releasePage = handle.retain();
  releasePage();
  const releaseDock = handle.retain();
  handle.set((current) => ({ ...current, input: { ...current.input, title: '共享文字' } }));
  vi.runAllTimers();
  expect(revoke).not.toHaveBeenCalled();
  expect(handle.get().input.title).toBe('共享文字');
  expect(changed).toHaveBeenCalledTimes(1);
  releaseDock();
  vi.runAllTimers();
  expect(revoke).toHaveBeenCalledWith('blob:a');
  revoke.mockRestore();
  vi.useRealTimers();
});
