import { describe, expect, it } from 'vitest';
import type { RequestItem } from '../src/lib/api/types.ts';
import { checkDenyReason } from '../src/lib/forms.ts';
import { denyDecision, permissionView } from '../src/lib/permission.ts';

// A tool claude asked to use, for example a file to write in plan mode: the card says what it is,
// whether it can still be decided here, and what came of it.

function request(fields: Partial<RequestItem> = {}): RequestItem {
  return {
    id: 7,
    sessionId: 'ses_1',
    seq: 12,
    issueItemVersionId: null,
    createdAt: '2026-11-06T08:20:01.000Z',
    updatedAt: '2026-11-06T08:20:01.000Z',
    kind: 'request',
    requestId: 'req_write',
    toolName: 'Write',
    request: { kind: 'permission', native: true },
    state: 'pending',
    input: { file_path: '/repo/kb/plans/spec.md', content: '# spec\n' },
    toolUseId: 'toolu_write',
    ...fields,
  };
}

describe('权限请求的卡片', () => {
  it.each([
    ['dead', '设备上已没有这条会话，这个请求不能再允许或拒绝。'],
    ['legacy', '这条会话建于 Vibench 升级前，这个请求不能再允许或拒绝。'],
  ] as const)('只读的会话（%s）里还在等的：不能决定，牌子写只能查看，说明为什么', (readOnly, note) => {
    const expected = { title: 'Agent 请求使用 Write', plate: '只能查看', decidable: false, note };
    expect(permissionView(request(), readOnly)).toEqual(expected);
    // Over a call left by a restart: sending a message, which that note asks for, is not possible either.
    expect(permissionView(request({ detached: true }), readOnly)).toEqual(expected);
  });

  it('只读的会话里决定过的照旧显示', () => {
    const answered = request({ state: 'answered', decision: { allow: true } });
    expect(permissionView(answered, 'dead')).toEqual(permissionView(answered));
  });

  it('等待中：标题写明工具，可以允许或拒绝', () => {
    expect(permissionView(request())).toEqual({
      title: 'Agent 请求使用 Write',
      plate: '等你决定',
      decidable: true,
      note: '允许就按上面的内容执行这一次；拒绝时可以告诉它该怎么做。',
    });
  });

  it('Dispatcher 重启后留下的：那次调用已经没了，不能决定，告诉用户发消息', () => {
    expect(permissionView(request({ detached: true }))).toEqual({
      title: 'Agent 请求使用 Write',
      plate: '已作废',
      decidable: false,
      note: 'Agent 的进程重启过，这次调用已经不在了。要它重新做，发消息告诉它。',
    });
  });

  it('允许了', () => {
    expect(permissionView(request({ state: 'answered', decision: { allow: true } }))).toMatchObject({
      plate: '已允许',
      decidable: false,
      note: undefined,
    });
  });

  it('Server 自动允许的（KI-101）', () => {
    expect(permissionView(request({ state: 'answered', decision: { allow: true, auto: true } }))).toMatchObject({
      plate: '已自动允许',
      decidable: false,
      note: undefined,
    });
  });

  it('拒绝了，带着写给 Agent 的理由', () => {
    const view = permissionView(request({ state: 'answered', decision: { allow: false, reason: '  先贴给我看\n' } }));
    expect(view).toMatchObject({ plate: '已拒绝', decidable: false, reason: '  先贴给我看\n', note: undefined });
  });

  it('拒绝了，没写理由', () => {
    const view = permissionView(request({ state: 'answered', decision: { allow: false } }));
    expect(view).toMatchObject({ plate: '已拒绝', decidable: false, note: undefined });
    expect(view).not.toHaveProperty('reason');
  });

  it('已回答但不知道怎么决定的（Server 重启时送到的）', () => {
    expect(permissionView(request({ state: 'answered' }))).toMatchObject({ plate: '已回答', note: '这个请求已回答。' });
  });

  it('已作废；会话继续之后作废的说明原因', () => {
    expect(permissionView(request({ state: 'cancelled' }))).toMatchObject({
      plate: '已作废',
      decidable: false,
      note: '这个请求已作废。',
    });
    expect(permissionView(request({ state: 'cancelled', closedReason: 'continued' }))).toMatchObject({
      note: '会话已经继续，这个请求已作废。',
    });
  });

  it('不认识的状态：显示原值，不能决定', () => {
    expect(permissionView(request({ state: 'expired' }))).toMatchObject({ plate: 'expired', decidable: false });
  });
});

describe('拒绝的理由', () => {
  it('不写就是没有理由', () => {
    expect(checkDenyReason('')).toEqual({ ok: true, invalid: [], hint: undefined });
    expect(denyDecision('')).toEqual({ allow: false });
  });

  it('写了就原样发送，不裁剪首尾空白', () => {
    expect(checkDenyReason('\n 先贴给我看 ').ok).toBe(true);
    expect(denyDecision('\n 先贴给我看 ')).toEqual({ allow: false, reason: '\n 先贴给我看 ' });
  });

  it.each([' ', '\n', ' \n\t', '　'])('只有空白（%j）：不能提交，提示不填就清空', (text) => {
    expect(checkDenyReason(text)).toEqual({ ok: false, invalid: ['reason'], hint: '理由不能只有空白，不填就清空。' });
  });
});
