import { createHash, randomBytes } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { LoginThrottle } from '../auth/throttle.ts';
import type { Config } from '../config.ts';
import type { Db, Tx } from '../db/client.ts';
import { devices, pairingCodes } from '../db/schema.ts';
import type { PairingCode, PairingStatus } from '@vibench/http';
import { AppError, notFound } from '../errors.ts';
import { newId } from '../ids.ts';

function hashDeviceToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** A code for the host's own dispatcher (owner socket pair_code): no install command, so no public address needed. */
export type LocalPairingCode = Omit<PairingCode, 'installCommand'>;

export interface RedeemInput { code: string; name: string; version: string; os: string; arch: string }

export class PairingService {
  private readonly db: Db;
  private readonly config: Config;
  private readonly now: () => Date;
  /** The port the server listens on: what a dispatcher on this Mac is told to connect to. */
  private readonly port: () => number;
  private readonly failures = new Map<string, LoginThrottle>();
  constructor(db: Db, config: Config, now: () => Date, port: () => number = () => config.port) {
    this.db = db; this.config = config; this.now = now; this.port = port;
  }
  /** The device page's code: the install command names the server by its public address. */
  createCode(name?: string): PairingCode {
    const serverUrl = this.publicUrl();
    const created = this.insertCode(this.db, { name });
    const url = `${serverUrl}/dispatcher/install.sh`;
    return {...created,installCommand:`curl -fsSL '${url.replaceAll("'", "'\\''")}' | sh -s -- ${created.code}`};
  }
  /**
   * The code `vibench setup` pairs the host's own dispatcher with, over loopback. With adoptDeviceId, redeeming it
   * gives that existing device a token instead of making a new one (live's shared-secret device keeps its id).
   */
  createLocalCode(options: { name?: string; adoptDeviceId?: string } = {}): LocalPairingCode {
    return this.db.transaction((tx) => {
      if (options.adoptDeviceId !== undefined) adoptable(tx, options.adoptDeviceId, 'device_not_found');
      return this.insertCode(tx, options);
    });
  }
  status(id: string): PairingStatus {
    const row = this.db.select({ id: pairingCodes.id, expiresAt: pairingCodes.expiresAt,
      usedAt: pairingCodes.usedAt, deviceId: pairingCodes.deviceId })
      .from(pairingCodes).where(eq(pairingCodes.id, id)).get();
    if (!row) throw notFound('配对码');
    return row;
  }
  /**
   * A dispatcher on this Mac (loopback, http/loopback.ts) is told the loopback address, which needs no public one;
   * any other the public address.
   */
  redeem(input: RedeemInput, ip: string, loopback = false) {
    const throttle = this.failures.get(ip) ?? new LoginThrottle({maxFailures:this.config.loginMaxFailures,lockMs:this.config.loginLockMs,now:this.now});
    this.failures.set(ip,throttle);
    const locked=throttle.lockedForMs();
    if(locked>0) throw new AppError(429,'pairing_locked','配对失败次数过多，请稍后再试',undefined,{'Retry-After':String(Math.ceil(locked/1000))});
    const serverUrl = loopback ? `http://127.0.0.1:${this.port()}` : this.publicUrl();
    const result = this.db.transaction(tx=>{
      const code=tx.select().from(pairingCodes).where(eq(pairingCodes.codeHash,hashDeviceToken(input.code))).get();
      if(!code || code.usedAt || Date.parse(code.expiresAt)<=this.now().getTime()) return null;
      const token=randomBytes(32).toString('base64url'), timestamp=this.now().toISOString();
      if (code.adoptDeviceId) {
        const device = adoptable(tx, code.adoptDeviceId, 'device_not_adoptable');
        tx.update(devices).set({tokenHash:hashDeviceToken(token)}).where(eq(devices.id,device.id)).run();
        tx.update(pairingCodes).set({usedAt:timestamp,deviceId:device.id}).where(eq(pairingCodes.id,code.id)).run();
        return {deviceId:device.id,token,serverUrl,name:device.name};
      }
      const deviceId=newId('dsp');
      tx.insert(devices).values({id:deviceId,name:code.name ?? input.name,version:input.version,os:input.os,arch:input.arch,tokenHash:hashDeviceToken(token),createdAt:timestamp}).run();
      tx.update(pairingCodes).set({usedAt:timestamp,deviceId}).where(eq(pairingCodes.id,code.id)).run();
      return {deviceId,token,serverUrl,name:code.name ?? input.name};
    });
    if(!result) {throttle.recordFailure();throw new AppError(400,'invalid_pairing_code','配对码不存在、已过期或已使用，请重新生成');}
    throttle.recordSuccess(); this.failures.delete(ip);
    return result;
  }
  authenticate(token: string): string | undefined {
    return this.db.select({id:devices.id}).from(devices).where(and(eq(devices.tokenHash,hashDeviceToken(token)),isNull(devices.removedAt))).get()?.id;
  }
  private insertCode(tx: Tx, options: { name?: string; adoptDeviceId?: string }): LocalPairingCode {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    const raw = [...randomBytes(8)].map(b => alphabet[b & 31]).join('');
    const code = `${raw.slice(0,4)}-${raw.slice(4)}`;
    const createdAt = this.now().toISOString();
    const expiresAt = new Date(this.now().getTime()+15*60_000).toISOString();
    const id = newId('pair');
    tx.insert(pairingCodes).values({id,codeHash:hashDeviceToken(code),name:options.name,adoptDeviceId:options.adoptDeviceId,createdAt,expiresAt}).run();
    return {id,code,expiresAt};
  }
  private publicUrl(): string {
    if(!this.config.publicUrl) throw new AppError(503,'public_url_missing','Server 尚未配置 VIBENCH_PUBLIC_URL，无法生成设备接入地址');
    return this.config.publicUrl.replace(/\/$/,'');
  }
}

/**
 * The device a code may adopt: it exists, is not removed and has no token yet, i.e. it has only ever connected with
 * the shared secret. Checked when the code is made and again when it is redeemed.
 */
function adoptable(tx: Tx, deviceId: string, missing: 'device_not_found' | 'device_not_adoptable') {
  const device = tx.select().from(devices).where(eq(devices.id, deviceId)).get();
  if (!device) throw new AppError(missing === 'device_not_found' ? 404 : 409, missing, '要领养的设备不存在');
  if (device.removedAt || device.tokenHash)
    throw new AppError(409, 'device_not_adoptable', '这台设备已移除或已经配对过，不能领养');
  return device;
}
