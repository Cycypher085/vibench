import type { AgentEntry, AgentId, AgentVersion, ProtocolError } from './api/types.ts';
import {
  checkFault,
  faultWords,
  mainEntry,
  notInstalled,
  type PageDevice,
  type RefreshOutcome,
  refreshOutcome,
} from './agent-models.ts';
import { AGENT_NAMES } from './devices.ts';
import { clockOn } from './format.ts';

// What the model page says of an agent's version and of updating it (kb/plans/2026-12-22-model-refresh/index.md,
// 「界面」, 第二期). Texts mark `code` and **bold** as Markdown does.

export interface UpdateOffer {
  label: string;
  primary: boolean;
  /** Asked before the update is run. */
  title: string;
  text: string;
  sessions: string;
  note: string;
  action: string;
}

export interface VersionCell {
  /** null: it could not be read. */
  version: string | null;
  words: string;
  tone: 'quiet' | 'new' | 'running';
  /** Since when it is being updated. */
  since: string | null;
  /** null: it cannot be updated now, or there is nothing to update to. */
  update: UpdateOffer | null;
}

export interface UpdateFault {
  /** When it failed, which tells it from another one. */
  at: string;
  title: string;
  tail: string;
  reason: string | null;
  /** The end of what the update command printed. */
  output: string | null;
}

/** Below 0 when a is the older release, 0 when neither is newer: the order of semver. */
export function compareReleases(a: string, b: string): number {
  const [left, right] = [releaseOf(a), releaseOf(b)];
  for (let i = 0; i < Math.max(left.numbers.length, right.numbers.length); i++) {
    const diff = (left.numbers[i] ?? 0) - (right.numbers[i] ?? 0);
    if (diff) return diff;
  }
  // 1.2.0-beta comes before 1.2.0.
  if (!left.pre.length || !right.pre.length) return right.pre.length - left.pre.length;
  for (let i = 0; i < Math.max(left.pre.length, right.pre.length); i++) {
    const diff = comparePart(left.pre[i], right.pre[i]);
    if (diff) return diff;
  }
  return 0;
}

function releaseOf(text: string) {
  const [core = '', ...pre] = text.split('+')[0]!.split('-');
  return {
    numbers: core.split('.').map((part) => Number.parseInt(part, 10) || 0),
    pre: pre.length ? pre.join('-').split('.') : [],
  };
}

function comparePart(a: string | undefined, b: string | undefined): number {
  if (a === undefined || b === undefined) return Number(b === undefined) - Number(a === undefined);
  const numeric = [a, b].map((part) => /^\d+$/.test(part));
  if (numeric[0] && numeric[1]) return Number(a) - Number(b);
  if (numeric[0] !== numeric[1]) return numeric[0] ? -1 : 1;
  return a === b ? 0 : a < b ? -1 : 1;
}

const OUTCOME_UNKNOWN = ['dispatcher_disconnected', 'command_timeout'];

const commandOf = (agent: AgentId) => `${agent} update`;

/** The catalog and the versions are checked apart: the one that looked last knows. */
function versionOf(entry: AgentEntry | undefined, release: AgentVersion | undefined): string | null {
  const listed = entry?.inspection?.version;
  const asked = release?.current;
  if (!listed || !asked) return asked ?? listed ?? null;
  return Date.parse(entry.checkedAt ?? '') > Date.parse(release.checkedAt ?? '') ? listed : asked;
}

/** Between the end of an update command and the reading of its models the Server holds no version: the ones before stand. */
export function keepWhileRunning(held: readonly AgentVersion[] | undefined, read: AgentVersion[]): AgentVersion[] {
  return read.map((release) => {
    if (release.update.state !== 'running' || release.current !== null) return release;
    const before = held?.find(({ agent }) => agent === release.agent);
    return before ? { ...before, sessions: release.sessions, update: release.update } : release;
  });
}

export function agentUpdate({
  agent,
  entries,
  release,
  unread,
  device,
  now,
}: {
  agent: AgentId;
  entries: readonly AgentEntry[] | undefined;
  /** undefined until the versions are read. */
  release: AgentVersion | undefined;
  /** Why the versions could not be read. */
  unread?: string;
  device: PageDevice;
  now: Date;
}): { cell: VersionCell | null; notice: string | null; fault: UpdateFault | null } {
  const entry = mainEntry(entries);
  const offline = !device.online || release?.error?.code === 'dispatcher_offline';
  const halted = [release?.error, checkFault(entry)].some((error) => error?.code === 'claude_halted');
  const cell = cellOf({ agent, entry, release, unread, device, offline, halted });
  return {
    cell,
    notice:
      release?.update.state === 'running'
        ? `正在 ${device.name} 上运行 \`${commandOf(agent)}\`。可以离开这个页面，回来仍能看到进度；完成后会自动刷新模型目录。`
        : null,
    fault:
      release && !isLatest(cell, release) ? faultOf({ agent, entry, release, device, offline, halted, now }) : null,
  };
}

/** Whatever became of an update, the version is the newest now. */
const isLatest = (cell: VersionCell | null, { latest, error }: AgentVersion) =>
  !error && !!cell?.version && latest !== null && compareReleases(latest, cell.version) <= 0;

interface Known {
  agent: AgentId;
  entry: AgentEntry | undefined;
  device: PageDevice;
  offline: boolean;
  halted: boolean;
}

function cellOf({
  agent,
  entry,
  release,
  unread,
  device,
  offline,
  halted,
}: Known & { release: AgentVersion | undefined; unread?: string }): VersionCell | null {
  if (notInstalled(entry)) return null;
  const version = versionOf(entry, release);
  const says = (words: string, more: Partial<VersionCell> = {}): VersionCell => ({
    version,
    words,
    tone: 'quiet',
    since: null,
    update: null,
    ...more,
  });
  const latest = release?.latest ?? null;
  const newer = latest !== null && (version === null || compareReleases(latest, version) > 0) ? latest : null;
  if (release?.update.state === 'running')
    return says(newer ? `正在更新到 ${newer}` : '正在更新', { tone: 'running', since: release.update.startedAt });
  if (version && offline) return says(`${device.name} 离线，查不了最新版本，也不能更新`);
  if (version && halted) return says('Claude 保护暂停期间不检查，也不能更新');
  if (!release) return version ? says(unread ? unknown(unread) : '正在查最新版本…') : null;
  // An entry that broke off as well has nothing newer to say than the version it was found with.
  if (!version || (release.current === null && release.error && checkFault(entry)))
    return release.error && !offline && !halted ? says('检查失败，读不到版本', { version: null }) : null;
  const again = release.update.state === 'failed' ? '再试一次' : null;
  const offer = { agent, device, version, sessions: release.sessions };
  if (release.error?.code === APP_UPDATES_IT) {
    const app = appOf(release.error);
    return says(`随${app ? ` ${app} ` : '所在的'}应用更新，不能在这里更新`);
  }
  if (newer)
    return says(`有新版本 ${newer}`, {
      tone: 'new',
      update: offerOf({ ...offer, latest: newer, label: again ?? `更新到 ${newer}` }),
    });
  if (latest !== null && !release.error) return says('已是最新');
  return says(unknown(release.error && latestFault(release.error, agent, device.name)), {
    update: offerOf({ ...offer, latest: null, label: again ?? '运行更新' }),
  });
}

/** The command line is inside an app: only an update of the app brings another version. */
const APP_UPDATES_IT = 'agent_update_unsupported';
const appOf = ({ message }: ProtocolError) => /comes with (.+)\.app,/.exec(message)?.[1];

const unknown = (reason?: string) => `查不到最新版本${reason ? `（${reason}）` : ''}`;

/** Why the latest version is not known. */
function latestFault(error: ProtocolError, agent: AgentId, device: string): string {
  if (error.code === 'agent_latest_unreachable') return '发布新版本的地址没有正常答复';
  if (error.code !== 'agent_latest_unsupported') return faultWords(error, agent, device);
  const manager = /installed by ([^\s,]+)/.exec(error.message)?.[1];
  return `用${manager ? ` ${manager} ` : '包管理器'}装的，版本由它决定`;
}

function offerOf({
  agent,
  device,
  version,
  latest,
  sessions,
  label,
}: {
  agent: AgentId;
  device: PageDevice;
  version: string;
  latest: string | null;
  sessions: number;
  label: string;
}): UpdateOffer {
  const name = AGENT_NAMES[agent] ?? agent;
  const run = `会在 ${device.name} 上运行 \`${commandOf(agent)}\``;
  return {
    label,
    primary: latest !== null,
    title: latest ? `把 ${name} 更新到 ${latest}？` : `运行 ${name} 的更新？`,
    text: latest
      ? `${run}，从 ${version} 更新到 ${latest}。`
      : `查不到最新版本。${run}：有新版本就装上，没有就保持 ${version}。`,
    sessions:
      sessions > 0
        ? `这台设备上现在有 **${sessions} 条 ${name} 会话**的进程在运行，Vibench 不会停掉它们。`
        : `这台设备上现在没有 ${name} 会话的进程在运行。`,
    note: '更新完成后会自动刷新模型目录，之后按别名开的会话就用新模型。可能要下载几百 MB，最长等 10 分钟。',
    action: latest ? `更新到 ${latest}` : '运行更新',
  };
}

function faultOf({
  agent,
  entry,
  release,
  device,
  offline,
  halted,
  now,
}: Known & { release: AgentVersion; now: Date }): UpdateFault | null {
  const { update } = release;
  if (update.state !== 'failed') return null;
  const { at, error } = update;
  const when = `（${clockOn(at, now)}）`;
  const output = update.output.trim() || null;
  if (OUTCOME_UNKNOWN.includes(error.code)) {
    const why =
      error.code === 'command_timeout'
        ? `${device.name} 10 分钟没有答复`
        : `和 ${device.name} 的连接${offline ? '断了' : '断过'}`;
    const look = `${offline ? '连上以后' : ''}点「刷新模型目录」看现在的版本，也可以再试`;
    return {
      at,
      title: '不知道更新有没有成功',
      tail: when,
      reason: `${why}，更新可能还在上面继续。${look}。`,
      output,
    };
  }
  const asBefore = release.current !== null && release.current === entry?.inspection?.version;
  const later = offline ? '连上以后可以再试' : halted ? '保护解除以后可以再试' : '可以再试';
  const rest = [asBefore && '版本和模型目录保持原样', error.code !== APP_UPDATES_IT && later].filter(Boolean);
  return {
    at,
    title: '更新没有成功',
    tail: rest.length ? `${when}· ${rest.join('，')}。` : when,
    reason: updateReason(error, agent, device.name, output !== null),
    output,
  };
}

/** Why an update failed, in a sentence; null when what the command printed says it. */
function updateReason(error: ProtocolError, agent: AgentId, device: string, printed: boolean): string | null {
  switch (error.code) {
    case 'agent_update_failed':
      if (/does not run/.test(error.message))
        return `更新以后 \`${agent}\` 运行不起来了，要到 ${device} 的终端里看一下。`;
      return printed ? null : `\`${commandOf(agent)}\` 没有正常结束，也没有输出。`;
    case 'agent_timeout': {
      const seconds = Number(/within (\d+) s\b/.exec(error.message)?.[1]);
      return `${seconds ? `${elapsedWords(seconds * 1000)}还` : '太久'}没有完成，已经停掉了。`;
    }
    case 'shutting_down':
      return `${device} 上的 Dispatcher 停止了，更新中途被结束。`;
    case 'claude_halted':
      return 'Claude 保护暂停，更新中途被结束。';
    case 'agent_update_running':
      return `${device} 上还有一次 ${AGENT_NAMES[agent] ?? agent} 的更新没有结束，等它结束再试。`;
    case 'agent_not_found':
      return `${device} 上没有找到 \`${agent}\`。`;
    case APP_UPDATES_IT: {
      const app = appOf(error);
      const own = `这份 ${AGENT_NAMES[agent] ?? agent} 是`;
      return app ? `${own} ${app} 应用自带的，要更新就更新 ${app} 应用。` : `${own}别的应用自带的，要更新就更新那个应用。`;
    }
    case 'internal_error':
      return '更新过程中出了意外错误。';
    default:
      return `${faultWords(error, agent, device, '更新一次')}。`;
  }
}

/** 「12 秒」, 「1 分 12 秒」: how long an update has been running. */
export function elapsedWords(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return seconds < 60 ? `${seconds} 秒` : `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
}

/** What the page held when it saw an update running. */
export interface UpdateStart {
  version: string | null;
  entries: readonly AgentEntry[] | undefined;
}

export const updateStart = (entries: readonly AgentEntry[] | undefined, release: AgentVersion): UpdateStart => ({
  version: versionOf(mainEntry(entries), release),
  entries,
});

/** What an update that went through brought: the version, and the models as a refresh says them. null: cannot tell. */
export function updateOutcome({
  agent,
  start,
  release,
  after,
  device,
  keyPreview,
}: {
  agent: AgentId;
  start: UpdateStart;
  /** Read once it was done. */
  release: AgentVersion;
  /** undefined: the entries could not be read. */
  after: readonly AgentEntry[] | undefined;
  device: string;
  keyPreview: string | null;
}): Exclude<RefreshOutcome, { kind: 'failed' }> | null {
  const to = release.current ?? versionOf(mainEntry(after), undefined);
  if (start.version === null || to === null) return null;
  const refreshed = after && refreshOutcome({ agent, before: start.entries, after, device, keyPreview });
  const found = refreshed && refreshed.kind !== 'failed' ? refreshed : null;
  const changed = found?.kind === 'changed' ? found : null;
  const brought = changed
    ? { kind: 'changed' as const, text: changed.text, note: changed.note, added: changed.added }
    : { kind: 'same' as const, added: [] };
  if (start.version !== to) {
    // Logged out, there was nothing to read.
    const read = found && ['changed', 'same', 'read'].includes(found.kind) ? '，并刷新了模型目录' : '';
    return { ...brought, title: `刚刚更新到 ${to}${read}${changed ? ' · 模型目录有变化' : ''}` };
  }
  const behind = release.latest !== null && compareReleases(release.latest, to) > 0;
  const upToDate = !behind && !['agent_latest_unsupported', APP_UPDATES_IT].includes(release.error?.code ?? '');
  return {
    ...brought,
    title: `刚刚运行了 ${commandOf(agent)} · ${upToDate ? '已经是最新' : '版本没有变'}`,
    tail: `，${upToDate ? '版本还是' : '还是'} ${to}。${found?.kind === 'same' ? '模型目录没有变化。' : ''}`,
  };
}
