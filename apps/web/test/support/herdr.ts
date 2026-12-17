import type { HerdrAgentView, HerdrDeviceView } from '@vibench/http';
export function herdrAgent(parts: Partial<HerdrAgentView> = {}): HerdrAgentView {
  return { paneId: 'p:1', workspaceId: 'w1', tabId: 't1', kind: 'claude', name: null, title: null, cwd: '/code/app', status: 'working', statusSince: '2026-11-06T01:00:00Z', blockedSince: null, ...parts };
}
export function herdrDevice(parts: Partial<HerdrDeviceView> = {}): HerdrDeviceView {
  return { deviceId: 'dsp_1', deviceName: 'Mac mini', online: true, status: { state: 'connected', reason: null, serverVersion: '0.9.5', serverStale: false }, revision: 1, workspaces: [{ id: 'w1', number: 1, label: 'Vibench' }], tabs: [{ id: 't1', workspaceId: 'w1', label: '实现' }], agents: [], ...parts };
}
