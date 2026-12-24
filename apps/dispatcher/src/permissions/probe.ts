import { dlopen, ptr, read, type Pointer } from 'bun:ffi';
import { spawnSync } from 'node:child_process';
import { closeSync, openSync, mkdtempSync, readFileSync, rmSync, writeSync } from 'node:fs';
import { basename, join } from 'node:path';
import { tmpdir } from 'node:os';
import { isIPv4 } from 'node:net';
import {
  permissionId,
  permissionProbeInput,
  type PermissionId,
  type PermissionRequest,
  type PermissionResult,
} from '@vibench/protocol';
import { agentEnvironment } from '../agents/environment.ts';
import { localNetworkStatus } from './local-network.ts';

const pages = {
  full_disk_access: 'AllFiles',
  accessibility: 'Accessibility',
  screen_recording: 'ScreenCapture',
  automation_system_events: 'Automation',
  automation_finder: 'Automation',
  local_network: 'LocalNetwork',
  developer_tools: 'DevTools',
};
const targets: Partial<Record<PermissionId, string>> = {
  automation_system_events: 'com.apple.systemevents',
  automation_finder: 'com.apple.finder',
};
const cstr = (s: string) => Buffer.from(s + '\0');

function native() {
  const sys = dlopen('/usr/lib/libSystem.B.dylib', {
    dlsym: { args: ['i64', 'ptr'], returns: 'ptr' },
    alarm: { args: ['u32'], returns: 'u32' },
    proc_pidpath: { args: ['i32', 'ptr', 'u32'], returns: 'i32' },
  }).symbols;
  const api = dlopen('/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices', {
    AXIsProcessTrusted: { returns: 'bool' },
    AXIsProcessTrustedWithOptions: { args: ['ptr'], returns: 'bool' },
    CGPreflightScreenCaptureAccess: { returns: 'bool' },
    CGRequestScreenCaptureAccess: { returns: 'bool' },
    CGSessionCopyCurrentDictionary: { returns: 'ptr' },
    CFStringCreateWithCString: { args: ['ptr', 'ptr', 'u32'], returns: 'ptr' },
    CFDictionaryGetValue: { args: ['ptr', 'ptr'], returns: 'ptr' },
    CFDictionaryCreate: { args: ['ptr', 'ptr', 'ptr', 'i64', 'ptr', 'ptr'], returns: 'ptr' },
    AECreateDesc: { args: ['u32', 'ptr', 'i64', 'ptr'], returns: 'i32' },
    AEDeterminePermissionToAutomateTarget: { args: ['ptr', 'u32', 'u32', 'bool'], returns: 'i32' },
  }).symbols;
  function symbol(name: string) {
    const address = sys.dlsym(-2, cstr(name));
    if (!address) throw Error(name);
    return address;
  }
  const value = (name: string) => read.ptr(symbol(name)) as Pointer;
  // CF exports callbacks as structs, keys and booleans as pointers.
  const keys = new BigUint64Array([BigInt(value('kAXTrustedCheckOptionPrompt'))]);
  const yes = value('kCFBooleanTrue');
  const values = new BigUint64Array([BigInt(yes)]);
  const options = api.CFDictionaryCreate(
    null,
    ptr(keys),
    ptr(values),
    1,
    symbol('kCFTypeDictionaryKeyCallBacks'),
    symbol('kCFTypeDictionaryValueCallBacks'),
  );
  const session = api.CGSessionCopyCurrentDictionary();
  const key = api.CFStringCreateWithCString(null, cstr('CGSSessionScreenIsLocked'), 0x08000100);
  return { ...sys, ...api, options, locked: !session || api.CFDictionaryGetValue(session, key) === yes };
}
type Native = ReturnType<typeof native>;

function run(...cmd: string[]) {
  const p = spawnSync(cmd[0]!, cmd.slice(1), {
    encoding: 'utf8',
    env: agentEnvironment(),
    timeout: 2000,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  return p.status === 0 ? p.stdout.trim() : undefined;
}
export function holderPath(chain: string[]) {
  for (const path of chain) {
    const app = path.match(/^(.+\.app)\/Contents\/MacOS\//);
    if (app) return app[1]!;
  }
  return chain.at(-1) ?? process.execPath;
}
function holder(api: Native) {
  const chain = [process.execPath];
  const buf = Buffer.alloc(4096);
  for (let pid = process.ppid; pid > 1 && chain.length < 64; ) {
    const length = api.proc_pidpath(pid, buf, buf.length);
    if (length <= 0) break;
    chain.push(buf.toString('utf8', 0, length).replace(/\0.*$/, ''));
    if (chain.at(-1)!.includes('.app/Contents/MacOS/')) break;
    pid = Number(run('/bin/ps', '-p', String(pid), '-o', 'ppid='));
  }
  const path = holderPath(chain);
  const info = (key: string) =>
    path.endsWith('.app')
      ? run('/usr/bin/plutil', '-extract', key, 'raw', '-o', '-', join(path, 'Contents/Info.plist'))
      : undefined;
  return {
    path,
    name: info('CFBundleDisplayName') || info('CFBundleName') || basename(path, '.app'),
    bundleId: info('CFBundleIdentifier') ?? null,
  };
}

export function aeStatus(code: number) {
  return code === 0 ? 'granted' : code === -1743 ? 'denied' : code === -1744 ? 'not_determined' : 'unknown';
}
function automation(api: Native, target: string, ask: boolean) {
  const desc = Buffer.alloc(16);
  const raw = Buffer.from(target);
  if (api.AECreateDesc(0x62756e64, raw, raw.length, desc) !== 0) return 'unknown';
  return aeStatus(api.AEDeterminePermissionToAutomateTarget(desc, 0x2a2a2a2a, 0x2a2a2a2a, ask));
}
export function fullDiskAccessStatus(open: (path: string, flags: 'r') => number = openSync) {
  // macOS 27 may have no per-user TCC.db. Only test access, never read the records.
  try {
    closeSync(open('/Library/Application Support/com.apple.TCC/TCC.db', 'r'));
    return 'granted';
  } catch {
    return 'not_determined';
  }
}
export function localNetwork(
  bundleId: string | null,
  read: () => Uint8Array = () => readFileSync('/Library/Preferences/com.apple.networkextension.plist'),
) {
  // Every user can read this file, and reading it neither prompts nor connects.
  try {
    return localNetworkStatus(read(), bundleId);
  } catch {
    return 'unknown';
  }
}
/** What a query or request reads from this Mac and does to it. Tests pass their own. */
const mac = {
  holder,
  localNetwork: (bundleId: string | null) => localNetwork(bundleId),
  gateway,
  open: (...args: string[]) => void run('/usr/bin/open', ...args),
  emit,
  connect: runNetwork,
};
function status(api: Native, id: PermissionId, on: Pick<typeof mac, 'holder' | 'localNetwork'>) {
  const target = targets[id];
  if (target) return automation(api, target, false);
  if (id === 'accessibility') return api.AXIsProcessTrusted() ? 'granted' : 'not_determined';
  if (id === 'screen_recording') return api.CGPreflightScreenCaptureAccess() ? 'granted' : 'not_determined';
  if (id === 'full_disk_access') return fullDiskAccessStatus();
  if (id === 'local_network') return on.localNetwork(on.holder(api).bundleId);
  return 'unknown';
}
function gateway() {
  const iface = run('/sbin/route', '-n', 'get', 'default')?.match(/interface:\s*(\w+)/)?.[1];
  const ip = iface && run('/usr/sbin/ipconfig', 'getoption', iface, 'router');
  return ip && privateRouter(ip) ? ip : null;
}
export function privateRouter(ip: string) {
  return isIPv4(ip) && /^(10|172\.(1[6-9]|2\d|3[01])|192\.168)\./.test(ip);
}
function emit(outcome: PermissionResult['outcome']) {
  writeSync(1, JSON.stringify({ outcome }) + '\n');
}
function capture() {
  const dir = mkdtempSync(join(tmpdir(), 'vb-screen-'));
  try {
    run('/usr/sbin/screencapture', '-x', '-R0,0,8,8', join(dir, 'capture.png'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
export function preflight({ id, mode }: PermissionRequest, state: ReturnType<typeof status>) {
  const target = targets[id];
  if (state === 'granted' && id !== 'screen_recording') return 'already_granted';
  if (
    mode === 'settings' ||
    state === 'denied' ||
    id === 'full_disk_access' ||
    id === 'developer_tools' ||
    (target && state === 'unknown')
  )
    return 'settings_opened';
  return 'prompted';
}
export async function request(
  { id, mode }: PermissionRequest,
  locked: boolean,
  api?: Native,
  on = mac,
): Promise<PermissionResult['outcome'] | void> {
  if (locked) return 'screen_locked';
  if (!api) throw Error('missing system interfaces');
  const target = targets[id];
  if (target && mode !== 'settings') on.open('-gj', '-b', target);
  const state = status(api, id, on);
  const action = preflight({ id, mode }, state);
  if (action === 'already_granted') return action;
  if (action === 'settings_opened') {
    on.open('x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_' + pages[id]);
    if (id === 'full_disk_access' || id === 'developer_tools') on.open('-R', on.holder(api).path);
    return 'settings_opened';
  }
  const hostname = id === 'local_network' ? on.gateway() : null;
  if (id === 'local_network' && !hostname) return 'unavailable';
  on.emit('prompted');
  if (target) automation(api, target, true);
  else if (id === 'accessibility') api.AXIsProcessTrustedWithOptions(api.options);
  else if (id === 'screen_recording') {
    if (state === 'granted') capture();
    else api.CGRequestScreenCaptureAccess();
  } else if (hostname) on.connect(hostname);
}
function runNetwork(host: string) {
  spawnSync('/usr/bin/nc', ['-nz', '-G', '20', host, '80'], {
    timeout: 20000,
    stdio: 'ignore',
    env: agentEnvironment(),
  });
}
export function parseInput(data: Buffer) {
  if (data.length > 4096) return null;
  try {
    return permissionProbeInput.safeParse(JSON.parse(data.toString())).data ?? null;
  } catch {
    return null;
  }
}
export function lifetime(child: boolean, schedule: (ms: number) => void) {
  schedule(child ? 120000 : 125000);
}
export async function probe() {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of process.stdin) {
    size += part.length;
    if (size > 4096) return 64;
    parts.push(part);
  }
  const input = parseInput(Buffer.concat(parts));
  if (!input) return 64;
  const api = native();
  if (input.op === 'check') {
    api.alarm(5);
    const who = holder(api);
    const on = { ...mac, holder: () => who };
    writeSync(
      1,
      JSON.stringify({
        holder: who,
        screenLocked: api.locked,
        items: permissionId.options.map((id) => ({ id, status: status(api, id, on) })),
      }) + '\n',
    );
  } else {
    lifetime(true, (ms) => api.alarm(ms / 1000));
    const outcome = await request(input, api.locked, api);
    if (outcome) emit(outcome);
  }
  return 0;
}
