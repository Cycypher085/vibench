import { eq } from 'drizzle-orm';
import type { PermissionCheck, PermissionRequest } from '@vibench/protocol';
import type { Db } from '../db/client.ts';
import { devices } from '../db/schema.ts';
import type { DispatcherGateway } from '../gateway/gateway.ts';
import { AppError, commandFailed } from '../errors.ts';
import type { DeviceService } from './devices.ts';

export type PermissionReport = PermissionCheck & { checkedAt: string };
export class DevicePermissions {
  private pending = new Map<string, Promise<PermissionReport>>();
  private db: Db;
  private gateway: DispatcherGateway;
  private devices: DeviceService;
  private now: () => Date;
  constructor(db: Db, gateway: DispatcherGateway, devices: DeviceService, now: () => Date) {
    this.db = db;
    this.gateway = gateway;
    this.devices = devices;
    this.now = now;
  }
  /** macOS alone has these permissions: any other device is asked nothing, and its page shows none. */
  applies(id: string): boolean {
    return this.devices.pick(id).os === 'darwin';
  }
  private assertApplies(id: string): void {
    if (!this.applies(id))
      throw new AppError(422, 'capability_unavailable', '这台设备不是 Mac，没有要查的系统授权');
  }
  invalidate(id: string) {
    this.pending.delete(id);
  }
  present(id: string) {
    const row = this.devices.pick(id);
    const report = row.permissionReport;
    if (!report || !this.applies(id)) return null;
    return {
      ...report,
      stale: !this.gateway.isOnline(id) || Date.parse(report.checkedAt) < Date.parse(row.lastConnectedAt ?? ''),
    };
  }
  async run(id: string): Promise<PermissionReport> {
    this.assertApplies(id);
    if (!this.gateway.isOnline(id)) throw new AppError(503, 'dispatcher_offline', '设备离线，无法查询授权');
    const pending = this.pending.get(id);
    if (pending) return pending;
    const task = this.gateway
      .sendCommand(id, 'permission.check', {}, 7000)
      .then((result) => {
        if (this.pending.get(id) !== task)
          throw new AppError(409, 'device_check_changed', '设备已重新连接，请重新检查');
        if (!result.ok) throw commandFailed(result.error);
        const report = { ...result.payload, checkedAt: this.now().toISOString() };
        this.db.update(devices).set({ permissionReport: report }).where(eq(devices.id, id)).run();
        this.devices.publish(id);
        return report;
      })
      .finally(() => {
        if (this.pending.get(id) === task) this.pending.delete(id);
      });
    this.pending.set(id, task);
    return task;
  }
  async request(id: string, input: PermissionRequest) {
    this.assertApplies(id);
    const result = await this.gateway.sendCommand(id, 'permission.request', input, 7000);
    if (!result.ok) throw commandFailed(result.error);
    return result.payload;
  }
}
