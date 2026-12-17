import { describe, expect, it } from 'vitest';
import { agentName, groupAgents, activeHerdrViews } from '../src/features/herdr/group.ts';
import { device as listedDevice } from './support/items.ts';
import { herdrAgent as agent, herdrDevice as device } from './support/herdr.ts';
describe('herdr 列表', () => {
  it('重新读取设备列表后，不再展示已移除或关闭 herdr 的缓存', () => {
    const views = [device(), device({ deviceId: 'disabled' }), device({ deviceId: 'removed' })];
    const devices = [listedDevice({ id: 'dsp_1', herdr: views[0]!.status }), listedDevice({ id: 'disabled' })];
    expect(activeHerdrViews(views, devices)).toEqual([views[0]]);
    expect(activeHerdrViews(views, undefined)).toEqual([]);
  });
  it('在等你只在顶部出现一次，等得最久排前；离线和不可用不计数', () => {
    const result = groupAgents([device({ agents: [agent({ paneId: 'new', status: 'blocked', blockedSince: '2026-11-06T02:00:00Z' }), agent({ paneId: 'old', status: 'blocked', blockedSince: '2026-11-06T00:00:00Z' }), agent()] }), device({ deviceId: 'off', online: false, agents: [agent({ status: 'blocked' })] }), device({ deviceId: 'bad', status: { state: 'unavailable', reason: 'not_running', serverVersion: null, serverStale: false }, agents: [agent({ status: 'blocked' })] })]);
    expect(result.blockedCount).toBe(2);
    expect(result.waiting.map(r => r.agent.paneId)).toEqual(['old', 'new']);
    expect(result.groups.flatMap(g => g.rows).map(r => r.agent.paneId)).toEqual(['p:1']);
  });
  it('workspace 按 herdr 位置，已完成优先，其余最近变化在前；多设备带设备名', () => {
    const result = groupAgents([device({ workspaces: [{ id: 'w2', number: 2, label: '第二' }, { id: 'w1', number: 1, label: '第一' }], agents: [agent({ paneId: 'old' }), agent({ paneId: 'new', statusSince: '2026-11-06T03:00:00Z' }), agent({ paneId: 'done', status: 'done' }), agent({ paneId: 'two', workspaceId: 'w2' })] }), device({ deviceId: 'other', deviceName: 'Laptop' })]);
    expect(result.groups.map(g => g.title)).toEqual(['Mac mini · 第一', 'Mac mini · 第二']);
    expect(result.groups[0]!.rows.map(r => r.agent.paneId)).toEqual(['done', 'new', 'old']);
  });
  it('单设备标题不用设备名，名字按 name、title、tab 回退', () => {
    expect(groupAgents([device({ agents: [agent()] })]).groups[0]!.title).toBe('Vibench');
    expect(agentName(agent({ name: '名字', title: '标题' }), 'tab')).toBe('名字');
    expect(agentName(agent({ title: '标题' }), 'tab')).toBe('标题');
    expect(agentName(agent(), 'tab')).toBe('tab');
  });
});
