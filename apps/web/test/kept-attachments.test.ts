import { describe, expect, it } from 'vitest';
import { keptAttachments } from '../src/features/attachments/use-attachment-draft.ts';

// What a reload hands over of the issue form's attachments (app/use-reload-draft.ts): only a list
// of well-formed attachments is taken back; anything else is dropped, never half taken.

describe('刷新后接回的附件', () => {
  it('每一项都有 id、名称、类型和大小才接回，尺寸缺了就是 null', () => {
    expect(
      keptAttachments([
        { id: 'att_1', name: 'screen.png', mime: 'image/png', size: 1200, width: 390, height: 844, extra: 'x' },
        { id: 'att_2', name: 'log.txt', mime: 'text/plain', size: 40 },
      ]),
    ).toEqual([
      { id: 'att_1', name: 'screen.png', mime: 'image/png', size: 1200, width: 390, height: 844 },
      { id: 'att_2', name: 'log.txt', mime: 'text/plain', size: 40, width: null, height: null },
    ]);
  });

  it('有一项不完整，整份都不接', () => {
    expect(keptAttachments([{ id: 'att_1', name: 'a.png', mime: 'image/png', size: 1 }, { id: 'att_2', name: 'b.png' }])).toBeUndefined();
    expect(keptAttachments([null])).toBeUndefined();
  });

  it('不是列表就不接，空列表照接', () => {
    expect(keptAttachments(undefined)).toBeUndefined();
    expect(keptAttachments({ id: 'att_1' })).toBeUndefined();
    expect(keptAttachments([])).toEqual([]);
  });
});
