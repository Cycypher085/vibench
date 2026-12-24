import { describe, expect, it } from 'vitest';
import { fc } from '../../../packages/connection/test/support/property.ts';
import { createDraftStore, createKeptDraftStore, sendButton } from '../src/lib/coordinator-draft.ts';
import {
  mentionedAtStart,
  quotedMessages,
  replyHold,
  replyLabel,
  type ReplyTarget,
  replyTarget,
  replyTo,
} from '../src/lib/coordinator-refs.ts';
import type { ThreadEntry } from '../src/lib/coordinator-thread.ts';
import { mineNote, myMessages } from '../src/lib/coordinator-my-messages.ts';
import {
  routerReply,
  systemEvent,
  userReplies,
  userSays,
  userTalks,
  workerMessage,
  workerReply,
} from '../src/storybook/coordinator/build.ts';

const AT = '2026-12-22T06:00:00.000Z';
const CLI: ReplyTarget = { seq: 25, who: 'search-cli', words: '--json 要不要' };
const API: ReplyTarget = { seq: 40, who: 'search-api', words: 'plan 改好了' };
const session = { n: 1, id: 'as_1', who: 'search-cli' };

describe('哪些消息能回复，写成什么', () => {
  it('Coordinator 的回复、Worker 交回的、Worker 回合中发来的；开头一句去掉记号', () => {
    expect(replyTarget(routerReply(3, AT, 1, '\n**好**，`T1` 给它\n第二行'))).toEqual({
      seq: 3,
      who: null,
      words: '好，T1 给它',
    });
    expect(replyTarget(workerReply(4, AT, 'search-cli', '做完了'))).toEqual({
      seq: 4,
      who: 'search-cli',
      words: '做完了',
    });
    expect(replyTarget(workerMessage(5, AT, session, 1, '先问一句'))).toEqual({
      seq: 5,
      who: 'search-cli',
      words: '先问一句',
    });
  });

  it('自己的话、系统记录、Worker 之间的消息、只有你谈出来的回合：没有', () => {
    const hidden = { ...workerReply(6, AT, 'search-cli', '私下说的'), expects: null } as ThreadEntry;
    for (const entry of [
      userSays(1, AT, '话'),
      userTalks(2, AT, 'search-cli', '私下'),
      systemEvent(3, AT, { event: 'started' } as never),
      workerMessage(5, AT, session, 1, '给同伴', { n: 1, id: 'as_2', who: 'search-api' }),
      hidden,
    ])
      expect(replyTarget(entry)).toBeNull();
  });

  it('称呼：Router 写 Coordinator', () => {
    expect(replyLabel({ who: null })).toBe('回复 Coordinator');
    expect(replyLabel(CLI)).toBe('回复 search-cli');
  });
});

describe('回复的目标跟着输入框的草稿', () => {
  it('选了就在这份草稿里，不动字；换一条就换，取消就没有；别的草稿没有', () => {
    const store = createDraftStore();
    store.edit('a', '写了一半');
    store.reply('a', CLI);
    expect(store.get('a')).toMatchObject({ text: '写了一半', reply: CLI });
    store.reply('a', API);
    expect(store.get('a').reply).toEqual(API);
    expect(store.get('b').reply).toBeUndefined();
    store.reply('a', null);
    expect(store.get('a').reply).toBeUndefined();
    expect(store.get('a').text).toBe('写了一半');
  });

  it('和字一起取走，取走就离开草稿；下一句不再带着', () => {
    const store = createDraftStore();
    store.edit('a', '要');
    store.reply('a', CLI);
    expect(store.take('a')).toEqual({ text: '要', attachments: [], reply: CLI });
    expect(store.get('a').reply).toBeUndefined();
    store.edit('a', '再说');
    expect(store.take('a')).toEqual({ text: '再说', attachments: [] });
  });

  it('放回：字和目标都回来；其间又选了一条，留后选的', () => {
    const store = createDraftStore();
    const went = { text: '要', attachments: [], reply: CLI };
    store.putBack('a', went);
    expect(store.take('a')).toEqual(went);
    store.reply('a', API);
    store.putBack('a', went);
    expect(store.get('a')).toMatchObject({ text: '要', reply: API });
  });

  it('只选了目标没写字：不能发', () => {
    const store = createDraftStore();
    store.reply('a', CLI);
    expect(store.take('a')).toBeNull();
  });

  it('开头是 @名字：不发，写明原因；取消回复后照旧发', () => {
    const store = createDraftStore();
    store.edit('a', '@search-cli 要');
    expect(replyHold(store.get('a'))).toBeUndefined();
    store.reply('a', CLI);
    expect(replyHold(store.get('a'))).toBe('回复只发给 Coordinator。要直接对 search-cli 说，先取消回复');
    expect(store.take('a')).toBeNull();
    store.reply('a', null);
    expect(store.take('a')).toEqual({ text: '@search-cli 要', attachments: [] });
  });

  it('带附件时的发送按钮也一样按不动', () => {
    const file = { key: 'k', name: 'a.png', mime: 'image/png', size: 1, status: 'done' as const };
    const draft = { text: '@search-cli 看', attachments: [file], edit: 1, front: 0 };
    expect(sendButton(draft)).toEqual({ disabled: false });
    expect(sendButton({ ...draft, reply: CLI })).toEqual({ disabled: true });
  });

  it('版本刷新时一起交接：有字没字都在，形状不对的不收', () => {
    let current: (() => unknown) | undefined;
    const shelf = (kept?: unknown) => ({
      keep: (_key: string, read: () => unknown) => {
        current = read;
        return () => undefined;
      },
      take: <T,>(_key: string, recognise: (value: unknown) => T | undefined) => (kept ? recognise(kept) : undefined),
    });
    const store = createKeptDraftStore(shelf());
    store.edit('a', '写了一半');
    store.reply('a', CLI);
    store.reply('b', API);
    store.edit('c', '没有目标');
    const written = JSON.parse(JSON.stringify(current!()));
    expect(written.c).toBe('没有目标');
    const next = createKeptDraftStore(shelf(written));
    expect(next.get('a')).toMatchObject({ text: '写了一半', reply: CLI });
    expect(next.get('b')).toMatchObject({ text: '', reply: API });
    const bad = createKeptDraftStore(shelf({ a: { text: '字还在', attachments: [], reply: { seq: 'x' } } }));
    expect(bad.get('a').text).toBe('字还在');
    expect(bad.get('a').reply).toBeUndefined();
  });
});

describe('发出后指着谁', () => {
  it('从已读到的条目里找原消息；没读到的不在里面', () => {
    const entries = [
      workerReply(4, AT, 'search-cli', '做完了\n细节'),
      userReplies(7, AT, '好', 4),
      userReplies(8, AT, '更早那条', 2),
    ];
    expect(replyTo(entries[1]!)).toBe(4);
    expect(replyTo(entries[0]!)).toBeNull();
    expect(quotedMessages(entries)).toEqual({ 4: { seq: 4, who: 'search-cli', words: '做完了' } });
  });

  it('「我的消息」的附注写回复了谁；原消息没读到时不编名字', () => {
    const list = myMessages([
      workerReply(4, AT, 'search-cli', '做完了'),
      routerReply(5, AT, 1, '收到'),
      userReplies(7, AT, '好', 4),
      userReplies(8, AT, '嗯', 5),
      userReplies(9, AT, '更早那条', 2),
      userSays(10, AT, '普通的话'),
    ]);
    expect(list.map(mineNote)).toEqual(['回复 search-cli', '回复 Coordinator', '回复较早的一条消息', '']);
  });
});

it('开头的 @名字：和真实的 Coordinator 读得一样', async () => {
  const modulePath = new URL('../../../packages/coordinator/src/control/address.ts', import.meta.url).pathname;
  const { mentionedName } = await import(modulePath);
  const text = fc
    .tuple(
      fc.constantFrom('@', '@@', ' @', ''),
      fc.oneof(
        fc.constantFrom('search-api', 'a1', 'user', 'router', 'Search', 'x-', '9a', 'a'.repeat(33), 'b2b', '名字', ''),
        fc.string({ maxLength: 6 }),
      ),
      fc.constantFrom('', ' ', '\n', '：', ' 看看', ',', '\u00a0x'),
    )
    .map((parts) => parts.join(''));
  fc.assert(
    fc.property(text, (words) => {
      expect(mentionedAtStart(words)).toBe(mentionedName(words));
    }),
  );
});
