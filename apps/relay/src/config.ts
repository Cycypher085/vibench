export const defaults = {
  pendingPerIp: 8, pendingGlobal: 1024, firstMessageMs: 5000,
  joinPerMinute: 5, joinBurst: 5, joinGlobalPerMinute: 60,
  hostPerMinute: 30, hostBurst: 10, devicePerMinute: 10, deviceBurst: 5, deviceIpPerMinute: 60,
  anonymousPerIpHost: 2, anonymousPerIp: 4, anonymousPerHost: 16, anonymousGlobal: 128,
  authenticatedPerHost: 16, authenticatedGlobal: 256,
  controlPerSecond: 30, controlBurst: 60, bytesPerSecond: 4 * 1024 * 1024, byteBurst: 1024 * 1024,
  pingPerSecond: 1, pingBurst: 5, pongBufferBytes: 512 * 1024,
  directionQueueRecords: 1024, socketGlobal: 2048,
  directionQueueBytes: 256 * 1024, pairQueueBytes: 512 * 1024, totalQueueBytes: 64 * 1024 * 1024,
  highWaterBytes: 256 * 1024, lowWaterBytes: 64 * 1024, slowMs: 30000,
  attachMs: 10000, anonymousMs: 60000, closeDrainMs: 5000, heartbeatMs: 20000, heartbeatTimeoutMs: 60000,
  flushMs: 5000, seenMs: 30000, logMs: 60000, rateKeys: 8192,
  // A relay with a hard limit takes joins one at a time: at most joinQueue wait, each at most joinCheckMs from the start.
  joinQueue: 16, joinCheckMs: 8000,
};
export type Limits = typeof defaults;
/** counts: failures by code since the previous summary line (code 'failures'). */
interface LogEvent { code: string; host?: string; counts?: Record<string, number> }
export type RelayConfig = Partial<Limits> & { log?: (event: LogEvent) => void };
