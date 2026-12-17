import { describe, expect, it } from 'vitest';
import { API_VERSION } from '@vibench/connection/version';
import { v1 } from '../src/app/paths.ts';
import { contentDisplay, LOCAL_OWNER, pushDisplay } from '../src/lib/push-notice.ts';
import { clickEntry, noticeEntryUrl, noticeRoute, readNoticeEntry } from '../src/lib/notice-intent.ts';
const notice = { kind: 'herdr', device: { id: 'dsp_1', name: 'Mac mini' }, showDevice: false, agent: { paneId: 'p:42', kind: 'claude', name: '修复登录', workspace: 'Vibench', tab: 'Web' } };
describe('herdr 通知', () => {
  it('文案、每 pane 的替换 tag 和编码路径；多设备加设备名，缺名字回退 tab', () => {
    expect(contentDisplay(notice, 'local', 0)).toEqual({ title: '修复登录 在等你', body: 'Vibench · Web', tag: 'vibench:local:herdr:dsp_1:p:42', renotify: true, path: '/v1/herdr/dsp_1/p%3A42' });
    expect(contentDisplay({ ...notice, showDevice: true, agent: { ...notice.agent, name: null } }, 'host', 0)).toMatchObject({ title: 'Web 在等你', body: 'Mac mini · Vibench · Web', tag: 'vibench:host:herdr:dsp_1:p:42' });
  });
  it.each(['../x', 'a/b', '', 'a'.repeat(65), 'x?y', '中'])('不接受非法 id %s', id => {
    expect(contentDisplay({ ...notice, device: { ...notice.device, id } }, 'local', 0)).toBeNull();
    expect(contentDisplay({ ...notice, agent: { ...notice.agent, paneId: id } }, 'local', 0)).toBeNull();
  });
  it('从推送经过点击入口和主机验证到 Agent 详情，主机不同不跳转', () => {
    const display = pushDisplay(JSON.stringify({ apiVersion: API_VERSION, hostId: null, notice }), LOCAL_OWNER, 0);
    const entry = clickEntry(display.data, LOCAL_OWNER);
    const search = entry.slice(entry.indexOf('?'));
    expect(readNoticeEntry(search)?.target).toEqual({ kind: 'herdr', deviceId: 'dsp_1', paneId: 'p:42' });
    expect(noticeRoute(search, 'local')).toEqual({ kind: 'go', to: v1.herdrAgent('dsp_1', 'p:42') });
    expect(noticeRoute(search, 'other')).toEqual({ kind: 'other_host' });
  });
  it('入口只能带一种目标，设备和 pane 必须成对且合法', () => {
    const base = '?host=local&version=' + API_VERSION;
    for (const tail of ['&device=dsp_1', '&pane=p:1', '&device=dsp_1&pane=p:1&issue=iss_1', '&device=dsp_1&pane=../x', '&device=dsp_1&pane=p:1&page=account']) expect(readNoticeEntry(base + tail)).toBeNull();
    expect(noticeEntryUrl({ host: 'local', version: API_VERSION, target: { kind: 'herdr', deviceId: 'dsp_1', paneId: 'p:42' } })).toContain('pane=p%3A42');
  });
});
