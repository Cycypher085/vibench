import type { HerdrAgentView, HerdrDeviceView, HerdrStatusValue, PushNoticeContent } from '@vibench/http';
import type { HerdrAgent, HerdrStateMessage, HerdrStatus } from '@vibench/protocol';
import type { WebEventBus } from '../bus.ts';
import type { DeviceService } from './devices.ts';

export type HerdrNotice = Extract<PushNoticeContent, { kind: 'herdr' }>;
export interface HerdrPush {
  notifyHerdr(notice: HerdrNotice): void;
  /** Terminal takeover will suppress notifications for panes currently being controlled. */
  suppress(deviceId: string, paneId: string): boolean;
}
interface Entry {
  revision: number;
  baseline: boolean;
  snapshot?: HerdrStateMessage;
  agents: Map<string, { raw: HerdrAgent; view: HerdrAgentView }>;
}

/** Latest device facts, independent of Issues, sessions and their durable event history. */
export class HerdrDirectory {
  changed: (deviceId: string) => void = () => {};
  private readonly devices: DeviceService;
  private readonly bus: WebEventBus;
  private readonly now: () => Date;
  private readonly push: HerdrPush;
  private readonly entries = new Map<string, Entry>();
  private readonly initialRevision: number;

  constructor(devices: DeviceService, bus: WebEventBus, now: () => Date, push: HerdrPush) {
    this.devices = devices;
    this.bus = bus;
    this.now = now;
    this.push = push;
    this.initialRevision = now().getTime();
  }

  recordHello(deviceId: string, status: HerdrStatus | undefined): void {
    this.devices.recordHerdr(deviceId, status ?? null);
    if (!status) {
      // Keep revision monotonic across disabling/re-enabling while clearing pane facts and baseline.
      const entry = this.entries.get(deviceId);
      if (entry) {
        entry.snapshot = undefined;
        entry.agents.clear();
        entry.baseline = false;
        this.changed(deviceId);
        this.publish(deviceId);
      }
      return;
    }
    this.publish(deviceId);
  }

  recordState(deviceId: string, message: HerdrStateMessage): void {
    this.devices.recordHerdr(deviceId, message.status);
    const entry = this.entry(deviceId);
    // A missing herdr socket is not an observation that every pane has exited. Retaining the
    // last connected snapshot avoids notifying the same blocked pane when herdr comes back.
    if (message.status.state === 'connected') {
      const at = this.now().toISOString();
      const next: Entry['agents'] = new Map();
      const blocked: HerdrAgent[] = [];
      for (const raw of message.agents) {
        const previous = entry.agents.get(raw.paneId);
        const status = normalizeStatus(raw.status);
        const changed = previous?.view.status !== status;
        const statusSince = changed ? at : previous.view.statusSince;
        next.set(raw.paneId, {
          raw,
          view: {
            paneId: raw.paneId,
            workspaceId: raw.workspaceId,
            tabId: raw.tabId,
            kind: raw.agent,
            name: raw.name ?? null,
            title: raw.title ?? null,
            cwd: raw.cwd ?? null,
            status,
            statusSince,
            blockedSince: status === 'blocked' ? (changed ? at : previous.view.blockedSince) : null,
          },
        });
        if (entry.baseline && status === 'blocked' && (changed || previous?.raw.stateChangeSeq !== raw.stateChangeSeq))
          blocked.push(raw);
      }
      entry.agents = next;
      entry.snapshot = message;
      entry.baseline = true;
      this.changed(deviceId);
      for (const raw of blocked) this.notify(deviceId, raw, message);
    }
    if (message.status.state !== 'connected') this.changed(deviceId);
    this.publish(deviceId);
  }

  disconnect(deviceId: string): void {
    const device = this.devices.list().find((d) => d.id === deviceId);
    if (device?.herdr) this.publish(deviceId);
  }

  remove(deviceId: string): void {
    this.entries.delete(deviceId);
  }

  list(): HerdrDeviceView[] {
    return this.devices
      .list()
      .filter((device) => device.herdr !== null)
      .map((device) => this.view(device.id)!);
  }

  view(deviceId: string): HerdrDeviceView | undefined {
    const device = this.devices.list().find((device) => device.id === deviceId);
    if (!device) return undefined;
    const entry = this.entry(deviceId);
    return {
      deviceId,
      deviceName: device.name,
      online: device.online,
      status: device.herdr,
      revision: entry.revision,
      workspaces: entry.snapshot?.workspaces ?? [],
      tabs: entry.snapshot?.tabs ?? [],
      agents:
        device.online && device.herdr?.state === 'connected'
          ? [...entry.agents.values()].map((agent) => agent.view)
          : [],
    };
  }

  agent(deviceId: string, paneId: string): HerdrAgentView | undefined {
    return this.view(deviceId)?.agents.find((agent) => agent.paneId === paneId);
  }

  /** Raw pane dimensions belong to control policy, not the HTTP Agent list. */
  size(deviceId: string, paneId: string): HerdrAgent['size'] {
    return this.agent(deviceId, paneId) ? this.entries.get(deviceId)?.agents.get(paneId)?.raw.size : undefined;
  }

  private entry(deviceId: string): Entry {
    let entry = this.entries.get(deviceId);
    if (!entry) {
      entry = { revision: this.initialRevision, baseline: false, agents: new Map() };
      this.entries.set(deviceId, entry);
    }
    return entry;
  }

  private publish(deviceId: string): void {
    this.entry(deviceId).revision++;
    const device = this.view(deviceId);
    if (device) this.bus.publish([{ type: 'herdr.updated', device }]);
  }

  private notify(deviceId: string, agent: HerdrAgent, message: HerdrStateMessage): void {
    if (this.push.suppress(deviceId, agent.paneId)) return;
    const device = this.devices.get(deviceId);
    const tab = message.tabs.find((tab) => tab.id === agent.tabId)?.label ?? '';
    this.push.notifyHerdr({
      kind: 'herdr',
      device: { id: deviceId, name: device.name },
      showDevice: this.devices.list().filter((device) => device.herdr !== null).length > 1,
      agent: {
        paneId: agent.paneId,
        kind: agent.agent,
        name: agent.name || agent.title || tab || null,
        workspace: message.workspaces.find((workspace) => workspace.id === agent.workspaceId)?.label ?? '',
        tab,
      },
    });
  }
}

function normalizeStatus(status: string): HerdrStatusValue {
  switch (status) {
    case 'blocked':
    case 'done':
    case 'working':
    case 'idle':
      return status;
    default:
      return 'unknown';
  }
}
