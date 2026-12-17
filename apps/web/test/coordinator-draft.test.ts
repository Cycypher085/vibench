import { afterEach, describe, expect, it, vi } from 'vitest';
import { fc } from '../../../packages/connection/test/support/property.ts';
import type { DraftAttachment } from '../src/features/attachments/use-attachment-draft.ts';
import {
  createDraftStore,
  createKeptDraftStore,
  type DraftContent,
  heldAttachments,
  sendButton,
  sendHold,
  workerDraftKey,
} from '../src/lib/coordinator-draft.ts';

/** A send whose receipt the test holds and lets go of. */
function held() {
  const sent: string[] = [];
  const receipts: { ok: () => void; fail: () => void }[] = [];
  const deliver = (text: string) => {
    sent.push(text);
    return new Promise<void>((resolve, reject) => receipts.push({ ok: resolve, fail: () => reject(new Error('refused')) }));
  };
  return { sent, receipts, deliver };
}

/** Lets every promise callback already queued run. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve));

describe('createDraftStore：每条 Coordinator 一份草稿，发出的当场离开草稿，失败才回来', () => {
  it('一发就清空，回执到了仍是空的', async () => {
    const store = createDraftStore();
    const send = held();
    store.edit('a', '原稿');
    store.send('a', send.deliver);
    expect(store.get('a')).toEqual({ text: '', attachments: [], edit: 2, sending: { text: '原稿', attachments: [] } });
    send.receipts[0]!.ok();
    await settle();
    expect(store.get('a')).toMatchObject({ text: '', sending: null });
    expect(send.sent).toEqual(['原稿']);
  });

  it('回执到之前改成了新稿：新稿留着，旧稿只发一次，等回执期间不能再发', async () => {
    const store = createDraftStore();
    const send = held();
    store.edit('a', '原稿');
    store.send('a', send.deliver);
    store.edit('b', 'B 的稿');
    store.edit('a', '新稿');
    store.send('a', send.deliver);
    expect(send.sent).toEqual(['原稿']);
    send.receipts[0]!.ok();
    await settle();
    expect(store.get('a')).toMatchObject({ text: '新稿', sending: null });
    expect(store.get('b')).toMatchObject({ text: 'B 的稿', sending: null });
    // Free again: the new words go now.
    store.send('a', send.deliver);
    expect(send.sent).toEqual(['原稿', '新稿']);
  });

  it('等回执时写了同样的字：是新的一稿，回执不清它', async () => {
    const store = createDraftStore();
    const send = held();
    store.edit('a', '原稿');
    store.send('a', send.deliver);
    store.edit('a', 'x');
    store.edit('a', '原稿');
    send.receipts[0]!.ok();
    await settle();
    expect(store.get('a')).toMatchObject({ text: '原稿', sending: null });
  });

  it('同步抛错：原稿回来，可以马上重试', () => {
    const store = createDraftStore();
    const sent: string[] = [];
    let fail = true;
    store.edit('a', '原稿');
    const deliver = (text: string) => {
      sent.push(text);
      if (fail) throw new Error('refused');
    };
    store.send('a', deliver);
    expect(store.get('a')).toMatchObject({ text: '原稿', sending: null });
    fail = false;
    store.send('a', deliver);
    expect(sent).toEqual(['原稿', '原稿']);
  });

  it('输入框清空后又冒出一个字母再撤掉：没有东西可发', async () => {
    const store = createDraftStore();
    const send = held();
    store.edit('a', '原稿');
    store.send('a', send.deliver);
    store.edit('a', 'l');
    store.edit('a', '');
    send.receipts[0]!.ok();
    await settle();
    store.send('a', send.deliver);
    expect(send.sent).toEqual(['原稿']);
  });

  for (const [name, written, after] of [
    ['没写别的', undefined, '原稿\n'],
    ['又写了', '新稿', '原稿\n\n新稿'],
  ] as const)
    it(`失败时${name}：原稿一字不差回到最前面，能再发`, async () => {
      const store = createDraftStore();
      const send = held();
      store.edit('a', '原稿\n');
      store.send('a', send.deliver);
      if (written) store.edit('a', written);
      send.receipts[0]!.fail();
      await settle();
      expect(store.get('a')).toMatchObject({ text: after, sending: null });
      store.send('a', send.deliver);
      expect(send.sent).toEqual(['原稿\n', after]);
    });

  it('putBack：空草稿里原样放回，有字时排在前面、隔一行，附件也在前面', () => {
    const store = createDraftStore();
    store.putBack('a', { text: '旧话', attachments: [tile('a.png')] });
    expect(store.get('a')).toMatchObject({ text: '旧话', sending: null });
    store.putBack('a', { text: '更早的话', attachments: [tile('b.png')] });
    store.putBack('a', { text: '', attachments: [] });
    expect(store.get('a').text).toBe('更早的话\n旧话');
    expect(store.get('a').attachments.map((item) => item.name)).toEqual(['b.png', 'a.png']);
  });

  describe('输入法正在选字（compose）：失败的原话等选完才回来', () => {
    const failing = async () => {
      const store = createDraftStore();
      const send = held();
      store.edit('a', '原话');
      store.send('a', send.deliver);
      const done = store.compose('a');
      store.edit('a', 'shi');
      send.receipts[0]!.fail();
      await settle();
      return { store, send, done };
    };

    it('选完才放回；之前不能再发，刷新交接时原话也在', async () => {
      const { store, send, done } = await failing();
      expect(store.get('a')).toMatchObject({ text: 'shi', sending: { text: '原话' } });
      expect(store.unsent()).toEqual({ a: '原话\nshi' });
      store.send('a', send.deliver);
      expect(send.sent).toEqual(['原话']);
      store.edit('a', '是');
      done();
      expect(store.get('a')).toMatchObject({ text: '原话\n是', sending: null });
      // Told twice that it is done: the words are back once.
      done();
      expect(store.get('a').text).toBe('原话\n是');
    });

    it('一次选完紧接着又开始一次：等后一次也选完', async () => {
      const { store, done } = await failing();
      const again = store.compose('a');
      done();
      expect(store.get('a').text).toBe('shi');
      again();
      expect(store.get('a').text).toBe('原话\nshi');
    });

    it('选字时清空：原话不再回来；别的草稿不受选字影响', async () => {
      const { store, done } = await failing();
      const send = held();
      store.edit('b', 'B 的话');
      store.send('b', send.deliver);
      send.receipts[0]!.fail();
      await settle();
      expect(store.get('b')).toMatchObject({ text: 'B 的话', sending: null });
      store.clear();
      store.edit('a', '新身份的话');
      done();
      expect(store.get('a')).toMatchObject({ text: '新身份的话', sending: null });
    });

    it('选字时发送成功：不用等，选完也没有东西回来', async () => {
      const store = createDraftStore();
      const send = held();
      store.edit('a', '原话');
      store.send('a', send.deliver);
      const done = store.compose('a');
      store.edit('a', 'shi');
      send.receipts[0]!.ok();
      await settle();
      expect(store.get('a')).toMatchObject({ text: 'shi', sending: null });
      done();
      expect(store.get('a').text).toBe('shi');
    });
  });

  it('异步拒绝：原稿回来，可以重试', async () => {
    const store = createDraftStore();
    const send = held();
    store.edit('a', '原稿');
    store.send('a', send.deliver);
    send.receipts[0]!.fail();
    await settle();
    expect(store.get('a')).toMatchObject({ text: '原稿', sending: null });
    store.send('a', send.deliver);
    expect(send.sent).toEqual(['原稿', '原稿']);
  });

  // `clear` is another account or host: a send made before it says nothing about what is written after.
  // The same key comes back (a Coordinator's input, `#Q<n>` of an answer card) and edits count from 0.
  for (const [name, key, options] of [
    ['给 Router 的输入', 'crd_1', {}],
    ['答题卡', 'crd_1#Q1', {}],
    ['只选了选项的答题卡', 'crd_1#Q1', { blank: true }],
  ] as const)
    for (const outcome of ['ok', 'fail'] as const)
      it(`${name}：清空之前发的那笔${outcome === 'ok' ? '成功' : '失败'}回来，新写的同键草稿原样`, async () => {
        const store = createDraftStore();
        const send = held();
        store.edit(key, 'blank' in options ? '' : '旧身份的话');
        store.send(key, send.deliver, options);
        store.clear();
        store.edit(key, '新身份的话');
        const before = store.snapshot();
        send.receipts[0]![outcome]();
        await settle();
        expect(store.get(key)).toEqual({ text: '新身份的话', attachments: [], edit: 1, sending: null });
        expect(store.snapshot()).toBe(before);
      });

  for (const outcome of ['ok', 'fail'] as const)
    it(`清空后同键又发了一笔：旧的那笔${outcome === 'ok' ? '成功' : '失败'}不解开它的在途，它自己的回执照常清`, async () => {
      const store = createDraftStore();
      const old = held();
      const now = held();
      store.edit('crd_1#Q1', '旧');
      store.send('crd_1#Q1', old.deliver);
      store.clear();
      store.edit('crd_1#Q1', '新');
      store.send('crd_1#Q1', now.deliver);
      old.receipts[0]![outcome]();
      await settle();
      expect(store.get('crd_1#Q1')).toMatchObject({ text: '', sending: { text: '新' } });
      store.send('crd_1#Q1', now.deliver);
      expect(now.sent).toEqual(['新']);
      now.receipts[0]!.ok();
      await settle();
      expect(store.get('crd_1#Q1')).toMatchObject({ text: '', sending: null });
    });

  it('清空之后什么都没写：旧回执不把那个键写回来，也不通知', async () => {
    const store = createDraftStore();
    const send = held();
    store.edit('a', '旧');
    store.send('a', send.deliver);
    store.clear();
    let calls = 0;
    store.subscribe(() => {
      calls += 1;
    });
    send.receipts[0]!.ok();
    await settle();
    expect(store.snapshot()).toEqual({});
    expect(calls).toBe(0);
  });

  // A fixed-seed draw of edits, sends and clears with receipts landing in any order: a receipt of a
  // send made before the latest clear never changes anything.
  it('property：任意先后里，清空之前的回执什么都不改', async () => {
    let seed = 20261204;
    const next = (below: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % below;
    };
    const keys = ['crd_1', 'crd_1#Q1'];
    for (let run = 0; run < 300; run += 1) {
      const store = createDraftStore();
      const waiting: { cleared: number; ok: () => void; fail: () => void }[] = [];
      let cleared = 0;
      for (let step = 0; step < 20; step += 1) {
        const key = keys[next(keys.length)]!;
        const what = next(5);
        if (what === 0) store.edit(key, `稿 ${next(3)}`);
        else if (what === 1)
          store.send(key, () => new Promise<void>((ok, fail) => waiting.push({ cleared, ok, fail: () => fail() })));
        else if (what === 2) {
          store.clear();
          cleared += 1;
        } else if (waiting.length > 0) {
          const [receipt] = waiting.splice(next(waiting.length), 1);
          const before = store.snapshot();
          receipt![what === 3 ? 'ok' : 'fail']();
          await settle();
          if (receipt!.cleared !== cleared) expect(store.snapshot(), `run ${run} step ${step}`).toBe(before);
        }
      }
    }
  });

  it('空白不发；没写过的 Coordinator 是空草稿；有变化才通知、快照才换', () => {
    const store = createDraftStore();
    const send = held();
    let calls = 0;
    const stop = store.subscribe(() => {
      calls += 1;
    });
    const before = store.snapshot();
    store.edit('a', '  \n');
    store.send('a', send.deliver);
    expect(send.sent).toEqual([]);
    expect(store.get('z')).toEqual({ text: '', attachments: [], edit: 0, sending: null });
    expect(calls).toBe(1);
    expect(store.snapshot()).not.toBe(before);
    const same = store.snapshot();
    store.send('a', send.deliver);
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

/** A send that records the upload ids it was given too. */
function heldWithFiles() {
  const sent: { text: string; attachments: string[] }[] = [];
  const receipts: { ok: () => void; fail: () => void }[] = [];
  const deliver = (text: string, attachments: string[]) => {
    sent.push({ text, attachments });
    return new Promise<void>((resolve, reject) => receipts.push({ ok: resolve, fail: () => reject(new Error('refused')) }));
  };
  return { sent, receipts, deliver };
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
  it('只有附件、文字是空白也能发；发出的是上传 ID，按加的先后', async () => {
    const store = createDraftStore();
    const send = heldWithFiles();
    store.edit('a', '  ');
    store.attach('a', () => [tile('a.png'), tile('b.png')]);
    store.send('a', send.deliver);
    expect(send.sent).toEqual([{ text: '  ', attachments: ['upl_a.png', 'upl_b.png'] }]);
    send.receipts[0]!.ok();
    await settle();
    expect(store.get('a')).toMatchObject({ text: '', attachments: [], sending: null });
  });

  it('没有附件时照旧：空白不发，发出的附件是空的', () => {
    const store = createDraftStore();
    const send = heldWithFiles();
    store.edit('a', ' \n');
    store.send('a', send.deliver);
    store.edit('a', '接着做');
    store.send('a', send.deliver);
    expect(send.sent).toEqual([{ text: '接着做', attachments: [] }]);
  });

  it('还在上传、或者上传失败了：不发，说为什么', () => {
    const store = createDraftStore();
    const send = heldWithFiles();
    store.edit('a', '看图');
    store.attach('a', () => [tile('a.png'), tile('b.png', 'uploading')]);
    expect(sendHold(store.get('a'))).toBe('附件上传中，传完才能发');
    store.send('a', send.deliver);
    store.attach('a', (items) => items.map((item) => (item.name === 'b.png' ? { ...item, status: 'failed' } : item)));
    expect(sendHold(store.get('a'))).toBe('有附件上传失败：重试或删掉之后才能发');
    store.send('a', send.deliver);
    expect(send.sent).toEqual([]);
    store.attach('a', (items) => items.filter((item) => item.name !== 'b.png'));
    expect(sendHold(store.get('a'))).toBeUndefined();
    store.send('a', send.deliver);
    expect(send.sent).toEqual([{ text: '看图', attachments: ['upl_a.png'] }]);
  });

  it('附件和文字一起离开草稿；等回执时又加的留着', async () => {
    const store = createDraftStore();
    const send = heldWithFiles();
    store.edit('a', '先看这张');
    store.attach('a', () => [tile('a.png')]);
    store.send('a', send.deliver);
    expect(store.get('a')).toMatchObject({ text: '', attachments: [] });
    // What a file added now is named against: the one on its way may come back.
    store.attach('a', (items) => [...items, tile('b.png')]);
    expect(heldAttachments(store.get('a')).map((item) => item.name)).toEqual(['a.png', 'b.png']);
    send.receipts[0]!.ok();
    await settle();
    expect(store.get('a').text).toBe('');
    expect(heldAttachments(store.get('a')).map((item) => item.name)).toEqual(['b.png']);
    expect(store.get('a').attachments.map((item) => item.name)).toEqual(['b.png']);
  });

  describe('附件在页面里的预览', () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    afterEach(() => revoke.mockClear());
    const shown = (name: string) => ({ ...tile(name), url: `blob:${name}` });
    const sending = () => {
      const store = createDraftStore();
      const send = heldWithFiles();
      store.attach('a', () => [shown('a.png')]);
      store.send('a', send.deliver);
      store.attach('a', () => [shown('b.png')]);
      return { store, receipt: send.receipts[0]! };
    };

    it('成功才释放，只释放发出去的', async () => {
      const { receipt } = sending();
      expect(revoke).not.toHaveBeenCalled();
      receipt.ok();
      await settle();
      expect(revoke.mock.calls).toEqual([['blob:a.png']]);
    });

    it('失败不释放；等回执时清空，两边的都释放', async () => {
      const failed = sending();
      failed.receipt.fail();
      await settle();
      expect(revoke).not.toHaveBeenCalled();
      expect(failed.store.get('a').attachments.map((item) => item.url)).toEqual(['blob:a.png', 'blob:b.png']);
      const cleared = sending();
      cleared.store.clear();
      expect(revoke.mock.calls.flat().sort()).toEqual(['blob:a.png', 'blob:b.png']);
    });
  });

  it('发送失败：文字和附件都回来，排在新加的前面，可以再发', async () => {
    const store = createDraftStore();
    const send = heldWithFiles();
    store.edit('a', '看图');
    store.attach('a', () => [tile('a.png')]);
    store.send('a', send.deliver);
    store.attach('a', () => [tile('b.png')]);
    send.receipts[0]!.fail();
    await settle();
    expect(store.get('a')).toMatchObject({ text: '看图', sending: null });
    store.send('a', send.deliver);
    expect(send.sent[1]).toEqual({ text: '看图', attachments: ['upl_a.png', 'upl_b.png'] });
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
  const draft = (text: string, attachments: DraftAttachment[], sending: DraftContent | null = null) => ({
    text,
    attachments,
    edit: 1,
    sending,
  });

  it('只有文字：没有按钮，照旧按回车发', () => {
    expect(sendButton(draft('接着做', []))).toBeUndefined();
    expect(sendButton(draft('', []))).toBeUndefined();
  });

  it('带附件（只有附件也算）：有按钮，能点', () => {
    expect(sendButton(draft('看图', [tile('a.png')]))).toEqual({ disabled: false });
    expect(sendButton(draft('  ', [tile('a.png')]))).toEqual({ disabled: false });
  });

  it('还在上传、上传失败、正在发：按钮在，点不了', () => {
    expect(sendButton(draft('', [tile('a.png', 'uploading')]))).toEqual({ disabled: true });
    expect(sendButton(draft('', [tile('a.png', 'failed')]))).toEqual({ disabled: true });
    expect(sendButton(draft('', [tile('a.png')], { text: '前一句', attachments: [] }))).toEqual({ disabled: true });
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

  it('正在发的那份也交出去，排在新写的前面；回执到了就不再交', async () => {
    const shelf = handover();
    const store = createKeptDraftStore(shelf);
    const send = held();
    store.edit('a', '正在发');
    store.send('a', send.deliver);
    expect(shelf.written()).toEqual({ a: '正在发' });
    store.edit('a', '新写的');
    store.attach('a', () => [tile('a.png')]);
    expect(shelf.written()).toMatchObject({ a: { text: '正在发\n新写的', attachments: [{ id: 'upl_a.png' }] } });
    send.receipts[0]!.ok();
    await settle();
    expect(shelf.written()).toMatchObject({ a: { text: '新写的' } });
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
// input, on its way, or with the reader. Edits only add, as a person writing on; the answers come in any order
// with them.
describe('property：任意先后的写、加附件、发送、成功、失败', () => {
  const step = fc.constantFrom('write', 'attach', 'send', 'send', 'ok', 'fail');
  it('写过的都在，各在一处；送到的不会再发', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(step, { maxLength: 30 }), async (steps) => {
        const store = createDraftStore();
        const send = heldWithFiles();
        const delivered: { text: string; attachments: string[] }[] = [];
        const written: string[] = [];
        let answered = 0;
        for (const [index, what] of steps.entries()) {
          if (what === 'write') {
            const now = store.get('a').text;
            store.edit('a', now === '' ? `<w${index}>` : `${now}<w${index}>`);
            written.push(`<w${index}>`);
          } else if (what === 'attach') {
            store.attach('a', (items) => [...items, tile(`<f${index}>`)]);
            written.push(`upl_<f${index}>`);
          } else if (what === 'send') store.send('a', send.deliver);
          else if (answered < send.receipts.length) {
            if (what === 'ok') delivered.push(send.sent[answered]!);
            send.receipts[answered]![what]();
            answered += 1;
            await settle();
          }
          expect(send.receipts.length - answered).toBeLessThanOrEqual(1);
          const { text, attachments, sending } = store.get('a');
          const tokens = (content: string, files: readonly string[]) => [...(content.match(/<w\d+>/g) ?? []), ...files];
          const ids = (files: readonly DraftAttachment[]) => files.map((item) => item.upload!.id);
          expect(sending !== null).toBe(send.receipts.length > answered);
          expect(
            [
              ...tokens(text, ids(attachments)),
              ...(sending ? tokens(sending.text, ids(sending.attachments)) : []),
              ...delivered.flatMap((each) => tokens(each.text, each.attachments)),
            ].sort(),
          ).toEqual([...written].sort());
        }
      }),
    );
  });
});
