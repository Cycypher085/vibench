import { eq } from 'drizzle-orm';
import type { Clock } from './clocks/index.ts';
import type { RouterRun } from './control/router.ts';
import { type CoordinatorsHost, type CoordinatorsLog, DEFAULTS, type Tx } from './host.ts';
import { type CoordinatorRow, crdCoordinators } from './schema.ts';
import type { ToolDef } from './tools/table.ts';

// What the parts of the package share: the host, the limits, the Router's run, the tools, and the
// "look in a moment" (kick) that every write registers (K11).

/** A file operation on a device: its value, or why not (retryable: waiting may help). Never throws. */
export type FilesResult<T> = { ok: true; value: T } | { ok: false; error: FileError };
export interface FileError {
  code: string;
  retryable: boolean;
  message: string;
  /** deliverFiles: the name of the file that failed. */
  file?: string;
  detail?: string;
}
export interface DeliverableFile {
  id: string;
  name: string;
  mime: string;
  size: number;
  sha256: string;
  read(): Uint8Array | Promise<Uint8Array>;
}
export interface DeliveredFile {
  itemId: string;
  name: string;
  mime: string;
  size: number;
  path: string;
  native: false;
}

/**
 * The files of a device (B1 of kb/reviews/2026-12-08-rl-att-rev.md): the sessions package's deliverFiles,
 * statFile and readFile, nothing of a session's life. The control layer reaches them only here.
 */
export interface DeviceFiles {
  deliverFiles(deviceId: string, scope: string, files: DeliverableFile[]): Promise<FilesResult<DeliveredFile[]>>;
  statFile(deviceId: string, path: string, options?: { timeoutMs?: number }): Promise<FilesResult<{ size: number; modifiedAt: string }>>;
  readFile(
    deviceId: string,
    path: string,
    options: { maxBytes: number; deadlineMs: number },
  ): Promise<FilesResult<{ bytes: Uint8Array; size: number; sha256: string; modifiedAt: string }>>;
}

// Independent of the Web bubble thresholds and the configurable total brief budget.
export const BRIEF_FOLD = { maxBytes: 1000, maxLines: 20, headBytes: 200, tailBytes: 600, tailLines: 10 };

export interface Limits {
  truncate: number;
  batch: number;
  artifactMaxBytes: number;
  artifactReadMs: number;
  mentionLimit: number;
  attachmentRetryMs: number;
  replyFilesWaitMs: number;
  replyFilesRetryMs: number;
  replyFilesGiveUpMs: number;
  contextLimit: number;
  advisorContextLimit: number;
  advisorCacheContextLimit: number;
  briefRecentEntries: number;
  briefBudgetChars: number;
  routerTurnTimeoutMs: number;
  uncertainGraceMs: number;
  workerFailureCap: number;
  stallSilentMs: number;
  stallTurnMs: number;
  idleRemindMs: number;
  conversationIdleMs: number;
  questionRemindMs: number;
  noticeGraceMs: number;
  noticePresenceMs: number;
  noticeConfirmMs: number;
  quietMs: number;
  backoffCapMs: number;
  clockEveryMs: number;
}

/**
 * 10a's and 10b's options: whole numbers where they count something, all positive but clockEveryMs (0: every
 * tick), the spans at most MAX_SPAN_MS, the cache threshold below the other.
 */
/**
 * The longest span: 100 years. A span is added to a time to make the next due one; longer ones (configurable as
 * any finite number) would make a date past what a Date holds, and the clock that made it would throw every round.
 */
export const MAX_SPAN_MS = 100 * 365.25 * 24 * 60 * 60 * 1000;

const WHOLE = ['contextLimit', 'advisorCacheContextLimit', 'briefRecentEntries', 'briefBudgetChars', 'workerFailureCap'] as const;
const SPANS = [
  'routerTurnTimeoutMs',
  'uncertainGraceMs',
  'stallSilentMs',
  'stallTurnMs',
  'idleRemindMs',
  'conversationIdleMs',
  'questionRemindMs',
  'noticeGraceMs',
  'noticePresenceMs',
  'noticeConfirmMs',
  'quietMs',
  'backoffCapMs',
] as const;

function checkLimits(limits: Limits): Limits {
  for (const name of [...WHOLE, ...SPANS]) {
    const value = limits[name];
    if (name === 'noticeGraceMs' && value === 0) continue;
    const whole = (WHOLE as readonly string[]).includes(name);
    if (!Number.isFinite(value) || value <= 0 || (whole && !Number.isInteger(value)))
      throw new RangeError(`${name} must be a positive ${whole ? 'whole number' : 'number'}, not ${value}`);
  }
  for (const name of SPANS)
    if (limits[name] > MAX_SPAN_MS)
      throw new RangeError(`${name} must be at most ${MAX_SPAN_MS} ms (100 years), not ${limits[name]}`);
  if (!Number.isFinite(limits.clockEveryMs) || limits.clockEveryMs < 0)
    throw new RangeError(`clockEveryMs must be 0 or a positive number, not ${limits.clockEveryMs}`);
  if (limits.advisorCacheContextLimit >= limits.contextLimit)
    throw new RangeError(
      `advisorCacheContextLimit (${limits.advisorCacheContextLimit}) must be below contextLimit (${limits.contextLimit})`,
    );
  return limits;
}

export function routerContextLimit(ctx: Ctx, row: Pick<CoordinatorRow, 'preference'>, overrideTokens: number | null) {
  const defaultTokens = row.preference?.router.contextLimit ?? ctx.limits.contextLimit;
  return { defaultTokens, overrideTokens, tokens: overrideTokens ?? defaultTokens };
}

export interface Ctx {
  host: CoordinatorsHost;
  db: Tx;
  log: CoordinatorsLog;
  limits: Limits;
  /** The device's files (B1); unavailable without the sessions package or a test's. */
  files: DeviceFiles;
  /** In memory: what is in flight or waits to be tried again (attachments, reply files). */
  pending: Pending;
  /** After close(): no look, no event. */
  closed: boolean;
  /** Synchronous commands collect in-memory effects until their transaction commits. */
  afterCommit(effect: () => void): void;
  /** Registers a look at the coordinator after the current synchronous code (queueMicrotask). */
  kick(coordinatorId: string): void;
  /** Registers only a change notice (onChange), for a write with nothing for a look to decide. */
  changed(coordinatorId: string): void;
  router: RouterRun;
  /** The clocks of 10b, in the order they run (clocks/index.ts CLOCKS; a test's own). */
  clocks: readonly Clock[];
  /**
   * When the clocks last ran a round (ms since the epoch); null: not yet. In memory, this instance's own: lost
   * on a restart, which only runs a round early (the clocks keep their next times in the data, K12).
   */
  clocksRanAt: number | null;
  tools: Map<string, ToolDef>;
  workerTools: Map<string, ToolDef>;
  fullContextTools: Map<string, ToolDef>;
  /** Now, as stored. */
  now(): string;
}

const silent: CoordinatorsLog = { info() {}, warn() {}, error() {} };

/** What is in flight, by key; and when a key may be tried again (ms since the epoch). */
interface Pending {
  /** An attachment delivery in flight: its key (coordinator and seq) and generation. end clears a coordinator's. */
  deliveries: Map<string, number>;
  /** A reply's paths being looked up, by key (coordinator and seq). */
  lookups: Set<string>;
  /** When a reply's paths may be looked up again, by key. */
  lookupAfter: Map<string, number>;
  generation: number;
}

const unavailable = async () =>
  ({ ok: false, error: { code: 'unavailable', retryable: false, message: 'no device files' } }) as const;
const NO_FILES: DeviceFiles = { deliverFiles: unavailable, statFile: unavailable, readFile: unavailable };

export function makeCtx(host: CoordinatorsHost): Omit<Ctx, 'kick' | 'changed' | 'router' | 'clocks'> {
  return {
    host,
    db: host.db,
    log: host.log ?? silent,
    limits: checkLimits({
      truncate: host.truncateLimit ?? DEFAULTS.truncateLimit,
      batch: host.batchLimit ?? DEFAULTS.batchLimit,
      artifactMaxBytes: host.artifactMaxBytes ?? DEFAULTS.artifactMaxBytes,
      artifactReadMs: host.artifactReadMs ?? DEFAULTS.artifactReadMs,
      mentionLimit: host.mentionLimit ?? DEFAULTS.mentionLimit,
      attachmentRetryMs: host.attachmentRetryMs ?? DEFAULTS.attachmentRetryMs,
      replyFilesWaitMs: host.replyFilesWaitMs ?? DEFAULTS.replyFilesWaitMs,
      replyFilesRetryMs: host.replyFilesRetryMs ?? DEFAULTS.replyFilesRetryMs,
      replyFilesGiveUpMs: DEFAULTS.replyFilesGiveUpMs,
      contextLimit: host.contextLimit ?? DEFAULTS.contextLimit,
      advisorContextLimit: host.contextLimit ?? DEFAULTS.advisorContextLimit,
      advisorCacheContextLimit: host.advisorCacheContextLimit ?? DEFAULTS.advisorCacheContextLimit,
      briefRecentEntries: host.briefRecentEntries ?? DEFAULTS.briefRecentEntries,
      briefBudgetChars: host.briefBudgetChars ?? DEFAULTS.briefBudgetChars,
      routerTurnTimeoutMs: host.routerTurnTimeoutMs ?? DEFAULTS.routerTurnTimeoutMs,
      uncertainGraceMs: host.uncertainGraceMs ?? DEFAULTS.uncertainGraceMs,
      workerFailureCap: host.workerFailureCap ?? DEFAULTS.workerFailureCap,
      stallSilentMs: host.stallSilentMs ?? DEFAULTS.stallSilentMs,
      stallTurnMs: host.stallTurnMs ?? DEFAULTS.stallTurnMs,
      idleRemindMs: host.idleRemindMs ?? DEFAULTS.idleRemindMs,
      conversationIdleMs: host.conversationIdleMs ?? DEFAULTS.conversationIdleMs,
      questionRemindMs: host.questionRemindMs ?? DEFAULTS.questionRemindMs,
      noticeGraceMs: host.noticeGraceMs ?? DEFAULTS.noticeGraceMs,
      noticePresenceMs: host.noticePresenceMs ?? DEFAULTS.noticePresenceMs,
      noticeConfirmMs: host.noticeConfirmMs ?? DEFAULTS.noticeConfirmMs,
      quietMs: host.quietMs ?? DEFAULTS.quietMs,
      backoffCapMs: host.backoffCapMs ?? DEFAULTS.backoffCapMs,
      clockEveryMs: host.clockEveryMs ?? DEFAULTS.clockEveryMs,
    }),
    clocksRanAt: null,
    files: NO_FILES,
    pending: { deliveries: new Map(), lookups: new Set(), lookupAfter: new Map(), generation: 0 },
    closed: false,
    afterCommit: effect => effect(),
    tools: new Map(),
    workerTools: new Map(),
    fullContextTools: new Map(),
    now: () => host.now().toISOString(),
  };
}

export function coordinatorRow(tx: Tx, id: string): CoordinatorRow | undefined {
  return tx.select().from(crdCoordinators).where(eq(crdCoordinators.id, id)).get();
}
