import type { Device, HerdrAgentView, HerdrDeviceView } from '@vibench/http';

export interface AgentRowView {
  device: HerdrDeviceView;
  agent: HerdrAgentView;
  workspace: string;
  tab: string;
  name: string;
}
export interface AgentGroup {
  key: string;
  title: string;
  rows: AgentRowView[];
}

/** The device list also catches removals missed while the push connection was down. */
export function activeHerdrViews(views: HerdrDeviceView[], devices: Device[] | undefined): HerdrDeviceView[] {
  const ids = new Set(devices?.filter(device => !device.removed && device.herdr !== null).map(device => device.id));
  return views.filter(view => ids.has(view.deviceId));
}

export function agentName(agent: Pick<HerdrAgentView, 'name' | 'title'>, tab: string): string {
  return agent.name || agent.title || tab;
}

export function groupAgents(devices: HerdrDeviceView[]) {
  const waiting: AgentRowView[] = [];
  const groups: AgentGroup[] = [];
  for (const device of devices) {
    if (!device.online || device.status?.state !== 'connected') continue;
    const tabs = new Map(device.tabs.map(tab => [tab.id, tab.label]));
    const workspaces = [...device.workspaces].sort((a, b) => a.number - b.number);
    for (const workspace of workspaces) {
      const rows: AgentRowView[] = [];
      for (const agent of device.agents.filter(agent => agent.workspaceId === workspace.id)) {
        const tab = tabs.get(agent.tabId) ?? agent.tabId;
        const row = { device, agent, workspace: workspace.label, tab, name: agentName(agent, tab) };
        if (agent.status === 'blocked') waiting.push(row);
        else rows.push(row);
      }
      rows.sort((a, b) =>
        Number(b.agent.status === 'done') - Number(a.agent.status === 'done') ||
        b.agent.statusSince.localeCompare(a.agent.statusSince),
      );
      if (rows.length) groups.push({
        key: `${device.deviceId}/${workspace.id}`,
        title: devices.length > 1 ? `${device.deviceName} · ${workspace.label}` : workspace.label,
        rows,
      });
    }
  }
  waiting.sort((a, b) =>
    (a.agent.blockedSince ?? a.agent.statusSince).localeCompare(b.agent.blockedSince ?? b.agent.statusSince),
  );
  return { waiting, groups, blockedCount: waiting.length };
}

export function findAgent(devices: HerdrDeviceView[], deviceId: string, paneId: string): AgentRowView | undefined {
  const device = devices.find(device => device.deviceId === deviceId);
  if (!device?.online || device.status?.state !== 'connected') return undefined;
  const agent = device.agents.find(agent => agent.paneId === paneId);
  if (!agent) return undefined;
  const tab = device.tabs.find(tab => tab.id === agent.tabId)?.label ?? agent.tabId;
  return {
    device,
    agent,
    tab,
    workspace: device.workspaces.find(workspace => workspace.id === agent.workspaceId)?.label ?? agent.workspaceId,
    name: agentName(agent, tab),
  };
}
