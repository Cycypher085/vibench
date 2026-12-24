import { describe, expect, it } from '@vibench/test-kit';
import { PUSH_INPUT_LIMIT, PUSH_PAYLOAD_LIMIT, readPushEnvelope } from '../src/push.ts';
import { pushEnvelopes, pushMalformed, pushOtherVersions } from '../fixtures/push.ts';
import { API_VERSION } from '../src/version.ts';

describe('推送的固定信封', () => {
  it('herdr 通知在本机和托管入口携带同一份设备与 pane 信息', () => {
    expect(pushEnvelopes.localHerdr.hostId).toBeNull();
    expect(pushEnvelopes.hostedHerdr.hostId).toBe(pushEnvelopes.hostedEnabled.hostId);
    expect(pushEnvelopes.hostedHerdr.apiVersion).toBe(API_VERSION);
    expect(pushEnvelopes.localHerdr.notice).toEqual(pushEnvelopes.hostedHerdr.notice);
    expect(pushEnvelopes.hostedHerdr.notice).toEqual({
      kind: 'herdr',
      device: { id: 'dsp_macmini', name: 'Mac mini' },
      showDevice: true,
      agent: { paneId: 'w1:p1', kind: 'claude', name: 'backend', workspace: 'Vibench', tab: 'Server' },
    });
  });

  it('Coordinator 的每种通知本机和托管同一份内容；顶着上限的那条托管信封正好 3000 字节', () => {
    const pairs = [
      [pushEnvelopes.localCoordinatorQuestion, pushEnvelopes.hostedCoordinatorQuestion],
      [pushEnvelopes.localCoordinatorReply, pushEnvelopes.hostedCoordinatorReply],
      [pushEnvelopes.localCoordinatorFlag, pushEnvelopes.hostedCoordinatorFlag],
      [pushEnvelopes.localCoordinatorRouter, pushEnvelopes.hostedCoordinatorRouter],
      [pushEnvelopes.localCoordinatorReview, pushEnvelopes.hostedCoordinatorReview],
      [pushEnvelopes.localCoordinatorReminder, pushEnvelopes.hostedCoordinatorReminder],
    ] as const;
    expect(pairs.map(([local]) => local.notice.event)).toEqual([
      'question',
      'reply',
      'flag',
      'router_stopped',
      'review',
      'question_reminder',
    ]);
    for (const [local, hosted] of pairs) {
      expect([local.hostId, hosted.hostId]).toEqual([null, pushEnvelopes.hostedEnabled.hostId]);
      expect(local.notice).toEqual(hosted.notice);
    }
    const limit = JSON.stringify(pushEnvelopes.hostedCoordinatorAtLimit);
    expect(new TextEncoder().encode(limit).length).toBe(PUSH_PAYLOAD_LIMIT);
  });

  it('当前版本的每种通知原样读出三个字段，示例的最终 JSON 不超过 3000 字节', () => {
    expect([PUSH_PAYLOAD_LIMIT, PUSH_INPUT_LIMIT]).toEqual([3000, 8192]);
    for (const envelope of Object.values(pushEnvelopes)) {
      const text = JSON.stringify(envelope);
      expect(new TextEncoder().encode(text).length).toBeLessThanOrEqual(PUSH_PAYLOAD_LIMIT);
      expect(readPushEnvelope(text)).toEqual(envelope);
    }
  });

  it('别的版本照样读出外壳，notice 原样交出、不解释', () => {
    for (const envelope of pushOtherVersions) expect(readPushEnvelope(JSON.stringify(envelope))).toEqual(envelope);
  });

  it.each(pushMalformed)('不是信封：$name', ({ text }) => {
    expect(readPushEnvelope(text)).toBeNull();
  });

  it('按 UTF-8 字节数限长：8 KiB 以内的多字节内容可读，超出一个字节就不读', () => {
    const shell = JSON.stringify({ apiVersion: 1, hostId: null, notice: '' });
    const fill = (bytes: number) => '中'.repeat(Math.floor(bytes / 3)) + 'a'.repeat(bytes % 3);
    const exact = JSON.stringify({ apiVersion: 1, hostId: null, notice: fill(PUSH_INPUT_LIMIT - shell.length) });
    expect(new TextEncoder().encode(exact).length).toBe(PUSH_INPUT_LIMIT);
    expect(readPushEnvelope(exact)).not.toBeNull();
    const over = JSON.stringify({ apiVersion: 1, hostId: null, notice: fill(PUSH_INPUT_LIMIT - shell.length + 1) });
    expect(readPushEnvelope(over)).toBeNull();
  });
});
