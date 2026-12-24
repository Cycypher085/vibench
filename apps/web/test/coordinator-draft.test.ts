import { describe, expect, it, vi } from 'vitest';
import { fc } from '../../../packages/connection/test/support/property.ts';
import type { DraftAttachment } from '../src/features/attachments/use-attachment-draft.ts';
import {
  createDraftStore,
  createKeptDraftStore,
  type DraftContent,
  sendButton,
  sendHold,
  workerDraftKey,
} from '../src/lib/coordinator-draft.ts';

const said = (text: string) => ({ text, attachments: [] });

describe('createDraftStore：每条 Coordinator 一份草稿，发出的当场离开草稿', () => {
  it('取走就清空，按住 Enter 的下一次没有东西可取', () => {
    const store = createDraftStore();
    store.edit('a', '原稿');
    expect(store.take('a')).toEqual(said('原稿'));
    expect(store.get('a')).toMatchObject({ text: '', attachments: [], edit: 2 });
    expect(store.take('a')).toBeNull();
  });

  it('接着写的是新的一稿，马上能发，不用等上一条；别的草稿不受影响', () => {
    const store = createDraftStore();
    store.edit('a', '原稿');
    store.edit('b', 'B 的稿');
    store.take('a');
    store.edit('a', '新稿');
    expect(store.take('a')).toEqual(said('新稿'));
    expect(store.get('b').text).toBe('B 的稿');
  });

  it('取走后又冒出一个字母再撤掉：没有东西可发', () => {
    const store = createDraftStore();
    store.edit('a', '原稿');
    store.take('a');
    store.edit('a', 'l');
    store.edit('a', '');
    expect(store.take('a')).toBeNull();
  });

  it('putBack：空草稿里一字不差放回，有字时排在前面、隔一行，附件也在前面；说得出前面多了几个字', () => {
    const store = createDraftStore();
    store.putBack('a', { text: '旧话\n', attachments: [tile('a.png')] });
    expect(store.get('a')).toMatchObject({ text: '旧话\n', front: 3 });
    store.putBack('a', { text: '更早的话', attachments: [tile('b.png')] });
    store.putBack('a', said(''));
    expect(store.get('a')).toMatchObject({ text: '更早的话\n旧话\n', front: 8 });
    expect(store.get('a').attachments.map((item) => item.name)).toEqual(['b.png', 'a.png']);
    store.edit('a', store.get('a').text + '新写的');
    expect(store.get('a').front).toBe(8);
  });

  describe('输入法正在选字（compose）：放回的话等选完才回来', () => {
    const picking = () => {
      const store = createDraftStore();
      const done = store.compose('a');
      store.edit('a', 'shi');
      store.putBack('a', { text: '原话', attachments: [tile('a.png')] });
      return { store, done };
    };

    it('选完才放回；刷新交接时原话也在', () => {
      const { store, done } = picking();
      expect(store.get('a')).toMatchObject({ text: 'shi', attachments: [], front: 0 });
      expect(store.unsent()).toMatchObject({ a: { text: '原话\nshi', attachments: [{ id: 'upl_a.png' }] } });
      store.edit('a', '是');
      done();
      expect(store.get('a')).toMatchObject({ text: '原话\n是', front: 3 });
      // Told twice that it is done: the words are back once.
      done();
      expect(store.get('a').text).toBe('原话\n是');
    });

    it('一次选完紧接着又开始一次：等后一次也选完；放回两条，后放回的在前', () => {
      const { store, done } = picking();
      const again = store.compose('a');
      done();
      expect(store.get('a').text).toBe('shi');
      store.putBack('a', said('更早'));
      again();
      expect(store.get('a').text).toBe('更早\n原话\nshi');
    });

    it('选字时清空：原话不再回来；别的草稿不受选字影响', () => {
      const { store, done } = picking();
      store.putBack('b', said('B 的话'));
      expect(store.get('b').text).toBe('B 的话');
      store.clear();
      store.edit('a', '新身份的话');
      done();
      expect(store.get('a').text).toBe('新身份的话');
    });
  });

  it('空白不发；没写过的 Coordinator 是空草稿；有变化才通知、快照才换', () => {
    const store = createDraftStore();
    let calls = 0;
    const stop = store.subscribe(() => {
      calls += 1;
    });
    const before = store.snapshot();
    store.edit('a', '  \n');
    expect(store.take('a')).toBeNull();
    expect(store.get('z')).toEqual({ text: '', attachments: [], edit: 0, front: 0 });
    expect(calls).toBe(1);
    expect(store.snapshot()).not.toBe(before);
    const same = store.snapshot();
    expect(store.take('a')).toBeNull();
    expect(store.snapshot()).toBe(same);
    stop();
    store.edit('a', 'x');
    expect(calls).toBe(1);
  });
});

/** A file of the draft, uploaded (upl_<name>) unless told otherwise. */
function tile(name: string, status: DraftAttachment['status'] = 'done'): DraftAttachment {
  return {
    key: `local-${name}`,
    name,
    mime: 'image/png',
    size: 3,
    status,
    upload: status === 'done' ? { id: `upl_${name}`, name, mime: 'image/png', size: 3, width: 4, height: 3 } : undefined,
  };
}

// The user's words to the Router can carry files (coordinator-interactions.md「附件（9b）」): they are
// part of the same draft, go with the words, and only the ones that went leave it.
describe('workerDraftKey：在 Worker 的会话里写的，按（Coordinator，Worker）各一份', () => {
  it('和 Router 的草稿、别的 Worker、别的 Coordinator 的都不是同一份', () => {
    const store = createDraftStore();
    store.edit('c1', '给 Router');
    store.edit(workerDraftKey('c1', 'builder'), '给 builder');
    store.edit(workerDraftKey('c1', 'helper'), '给 helper');
    store.edit(workerDraftKey('c2', 'builder'), '另一条的 builder');
    expect(store.get('c1').text).toBe('给 Router');
    expect(store.get(workerDraftKey('c1', 'builder')).text).toBe('给 builder');
    expect(store.get(workerDraftKey('c1', 'helper')).text).toBe('给 helper');
    expect(store.get(workerDraftKey('c2', 'builder')).text).toBe('另一条的 builder');
    expect(new Set([workerDraftKey('c1', 'b'), workerDraftKey('c1b', ''), workerDraftKey('c', '1b')]).size).toBe(3);
  });
});

describe('草稿带附件', () => {
  const names = (store: ReturnType<typeof createDraftStore>) => store.get('a').attachments.map((item) => item.name);

  it('只有附件、文字是空白也能发；附件和文字一起离开，按加的先后', () => {
    const store = createDraftStore();
    store.edit('a', '  ');
    store.attach('a', () => [tile('a.png'), tile('b.png')]);
    expect(store.take('a')).toEqual({ text: '  ', attachments: [tile('a.png'), tile('b.png')] });
    expect(store.get('a')).toMatchObject({ text: '', attachments: [] });
    store.attach('a', (items) => [...items, tile('c.png')]);
    expect(names(store)).toEqual(['c.png']);
  });

  it('还在上传、或者上传失败了：不发，说为什么', () => {
    const store = createDraftStore();
    store.edit('a', '看图');
    store.attach('a', () => [tile('a.png'), tile('b.png', 'uploading')]);
    expect(sendHold(store.get('a'))).toBe('附件上传中，传完才能发');
    expect(store.take('a')).toBeNull();
    store.attach('a', (items) => items.map((item) => (item.name === 'b.png' ? { ...item, status: 'failed' } : item)));
    expect(sendHold(store.get('a'))).toBe('有附件上传失败：重试或删掉之后才能发');
    expect(store.take('a')).toBeNull();
    store.attach('a', (items) => items.filter((item) => item.name !== 'b.png'));
    expect(sendHold(store.get('a'))).toBeUndefined();
    expect(store.take('a')).toEqual({ text: '看图', attachments: [tile('a.png')] });
  });

  it('附件在页面里的预览：取走不释放，清空才释放，等着放回的也算', () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const shown = (name: string) => ({ ...tile(name), url: `blob:${name}` });
    const store = createDraftStore();
    store.attach('a', () => [shown('a.png')]);
    const went = store.take('a')!;
    store.attach('a', () => [shown('b.png')]);
    store.compose('a');
    store.putBack('a', went);
    expect(revoke).not.toHaveBeenCalled();
    store.clear();
    expect(revoke.mock.calls.flat().sort()).toEqual(['blob:a.png', 'blob:b.png']);
    revoke.mockRestore();
  });

  it('附件的改动只动那一条草稿；什么都没改时不通知', () => {
    const store = createDraftStore();
    store.attach('a', () => [tile('a.png')]);
    let calls = 0;
    store.subscribe(() => {
      calls += 1;
    });
    const before = store.snapshot();
    store.attach('a', (items) => items.map((item) => (item.key === 'nobody' ? { ...item, status: 'failed' } : item)));
    store.attach('z', (items) => items);
    expect(calls).toBe(0);
    expect(store.snapshot()).toBe(before);
    expect(store.get('z').attachments).toEqual([]);
  });

  it('清空之前的上传晚到了：不把附件写回清空后的草稿', () => {
    const store = createDraftStore();
    store.attach('a', () => [tile('a.png', 'uploading')]);
    store.clear();
    store.attach('a', (items) => items.map((item) => (item.key === 'local-a.png' ? { ...item, status: 'done' } : item)));
    expect(store.get('a').attachments).toEqual([]);
  });
});

// KI-162: on the desktop the words go with Enter and there was no button; with files nobody could tell how
// to send them. The input shows 发送 while it has files, held back as Enter is.
describe('桌面输入框带附件时有看得见的发送按钮', () => {
  const draft = (text: string, attachments: DraftAttachment[]) => ({ text, attachments, edit: 1, front: 0 });

  it('只有文字：没有按钮，照旧按回车发', () => {
    expect(sendButton(draft('接着做', []))).toBeUndefined();
    expect(sendButton(draft('', []))).toBeUndefined();
  });

  it('带附件（只有附件也算）：有按钮，能点', () => {
    expect(sendButton(draft('看图', [tile('a.png')]))).toEqual({ disabled: false });
    expect(sendButton(draft('  ', [tile('a.png')]))).toEqual({ disabled: false });
  });

  it('还在上传、上传失败：按钮在，点不了', () => {
    expect(sendButton(draft('', [tile('a.png', 'uploading')]))).toEqual({ disabled: true });
    expect(sendButton(draft('', [tile('a.png', 'failed')]))).toEqual({ disabled: true });
  });
});

describe('刷新前交接：文字和上传完的附件', () => {
  function handover(kept?: Record<string, unknown>) {
    let current: (() => unknown) | undefined;
    return {
      keep: (_key: string, read: () => unknown) => {
        current = read;
        return () => undefined;
      },
      take: <T,>(_key: string, recognise: (value: unknown) => T | undefined) => (kept ? recognise(kept) : undefined),
      written: () => current?.(),
    };
  }

  it('只有文字的照旧写成字符串；有上传完的附件时一起写下，上传中和失败的不写', () => {
    const shelf = handover();
    const store = createKeptDraftStore(shelf);
    store.edit('a', '只有字');
    store.edit('b', '');
    store.attach('b', () => [tile('a.png'), tile('b.png', 'uploading'), tile('c.png', 'failed')]);
    expect(shelf.written()).toEqual({
      a: '只有字',
      b: { text: '', attachments: [{ id: 'upl_a.png', name: 'a.png', mime: 'image/png', size: 3, width: 4, height: 3 }] },
    });
  });

  it('刷新后放回：旧版写下的字符串、带附件的、形状不对的（只回来文字或什么都不回来）', () => {
    const store = createKeptDraftStore(
      handover({
        old: '旧版的稿',
        files: { text: '看图 ![[a.png]]', attachments: [{ id: 'upl_1', name: 'a.png', mime: 'image/png', size: 3 }] },
        bad: { text: '字还在', attachments: [{ id: 'upl_2' }] },
        junk: { attachments: [] },
      }),
    );
    expect(store.get('old')).toMatchObject({ text: '旧版的稿', attachments: [] });
    expect(store.get('files').text).toBe('看图 ![[a.png]]');
    expect(store.get('files').attachments).toEqual([
      {
        key: 'upl_1',
        name: 'a.png',
        mime: 'image/png',
        size: 3,
        status: 'done',
        upload: { id: 'upl_1', name: 'a.png', mime: 'image/png', size: 3, width: null, height: null },
      },
    ]);
    expect(store.get('bad')).toMatchObject({ text: '字还在', attachments: [] });
    expect(store.get('junk')).toMatchObject({ text: '', attachments: [] });
  });
});

// Every word and file written is a token of its own, so where each one ended up can be counted: in the
// input, waiting to be put back in it, or gone to be sent. Edits only add, as a person writing on.
describe('property：任意先后的写、加附件、发送、放回、选字', () => {
  const step = fc.constantFrom('write', 'attach', 'take', 'take', 'back', 'pick');
  it('写过的都在，各在一处；放回的排在前面，正在写的接在最后', () => {
    fc.assert(
      fc.property(fc.array(step, { maxLength: 30 }), (steps) => {
        const store = createDraftStore();
        const gone: DraftContent[] = [];
        const written: string[] = [];
        let picking: (() => void) | undefined;
        for (const [index, what] of steps.entries()) {
          const now = store.get('a').text;
          if (what === 'write') {
            store.edit('a', `${now}<w${index}>`);
            written.push(`<w${index}>`);
          } else if (what === 'attach') {
            store.attach('a', (items) => [...items, tile(`<f${index}>`)]);
            written.push(`<f${index}>`);
          } else if (what === 'take') {
            const content = store.take('a');
            if (content) gone.push(content);
          } else if (what === 'back') {
            const content = gone.pop();
            if (content) store.putBack('a', content);
            expect(store.get('a').text.endsWith(now)).toBe(true);
          } else if (picking) {
            picking();
            picking = undefined;
            expect(store.get('a').text.endsWith(now)).toBe(true);
          } else picking = store.compose('a');
          const held = store.unsent()?.a ?? '';
          const { text, attachments } = typeof held === 'string' ? { text: held, attachments: [] } : held;
          const tokens = [...gone, { text, attachments }].flatMap((each) => [
            ...(each.text.match(/<w\d+>/g) ?? []),
            ...each.attachments.map((item) => item.name),
          ]);
          expect(tokens.sort()).toEqual([...written].sort());
        }
      }),
    );
  });
});
