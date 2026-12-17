/**
 * herdr 升级后的真实终端探针（只用 Bun / node 内置 API）。从仓库根运行：
 *   mise exec -- bun apps/dispatcher/scripts/herdr-probe.ts
 *   mise exec -- bun apps/dispatcher/scripts/herdr-probe.ts --through P3 --out tmp/herdr/work/hd2-probe/mechanics
 *   mise exec -- bun apps/dispatcher/scripts/herdr-probe.ts --submit-only --out tmp/herdr/work/hd2-fix-submit/probe
 *
 * P1: 无尺寸 control 的首帧、stty 与 layout（可见/隐藏 tab）。两种原尺寸来源都失败就停止。
 * P2: SIGKILL control 后的尺寸恢复。P3: 同尺寸 resize 是否产生 full 帧。
 * P4: 真实 Claude/Codex 长输出的 terminal.scroll 与 SGR wheel；Claude 两路都失败就停止。
 * P5: 单行、多行和斜杠命令，纯文字/paste、零等待/150ms 后另发 CR。P6: 工具栏字节在真实 TUI 的效果。
 * --paging-research: 只跑 P1–P4 和 P7 调研（早期线性测量、按键、间隔、批量曲线），不作翻页方案判定。
 * P7: 守决定 13：Claude 按键翻页/草稿与桌面 4 格、Codex 24/40 行滚轮半屏；默认跑完 P1–P7。
 *
 * 默认使用 vb-hd2-probe；--submit-only 使用 vb-fix-submit，只跑完整 P5 矩阵。拒绝复用已有目录。全部子进程去掉继承的 HERDR_* / VIBENCH_*。
 * 真实 TUI 由独立 herdr server 的 PTY 启动，使用临时 cwd；不修改用户 Agent 配置。
 * finally 停 server、关闭 control/client，核对所有观测到的后代 PID，删除 session 目录。
 * 输出 result.json、control NDJSON、每步读屏；任何未通过的断言返回非零，不把超时算成功。
 */
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { claudeProxy } from '../test/support/claude-proxy.ts';

type Json = Record<string, any>;
type Message = {
  type: string;
  seq?: number;
  full?: boolean;
  width?: number;
  height?: number;
  bytes?: string;
  reason?: string;
};
const submitOnly = process.argv.includes('--submit-only');
const session = submitOnly ? 'vb-fix-submit' : 'vb-hd2-probe';
const sessionDir = join(homedir(), '.config/herdr/sessions', session);
const arg = (name: string) => {
  const index = process.argv.indexOf(name);
  return index < 0 ? undefined : process.argv[index + 1];
};
const out = resolve(arg('--out') ?? `tmp/herdr/work/hd2-probe/${new Date().toISOString().replaceAll(':', '-')}`);
const through = submitOnly ? 'P5' : (arg('--through') ?? 'P7');
const pagingResearchOnly = process.argv.includes('--paging-research');
const historyCount = through === 'P7' ? 400 : 100;
const herdr = Bun.which('herdr')!;
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(HERDR_|VIBENCH_|CLAUDE)/.test(key)));
const results: Json = { session, started: new Date().toISOString(), probes: {} };
const controls: Control[] = [];
const ownedPids = new Set<number>();
let client: ReturnType<typeof Bun.spawn> | undefined;
let owned = false;
let evidenceOwned = false;
let halted = false;
let haltTimer: ReturnType<typeof setInterval> | undefined;
let haltStop: Promise<string> | undefined;
let commands = 0;

function save(name: string, value: unknown) {
  if (!evidenceOwned) return;
  writeFileSync(join(out, name), typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`);
}
function check(ok: unknown, detail: string): asserts ok {
  if (!ok) throw new Error(detail);
}
function report(id: string, value: Json) {
  results.probes[id] = value;
  save('result.json', results);
  const summary = ['P4', 'P5', 'P6', 'P7'].includes(id)
    ? Object.fromEntries(
        Object.entries(value).map(([kind, entry]) => [kind, { pass: entry.pass, branch: entry.branch }]),
      )
    : value;
  const line = `${id}: ${JSON.stringify(summary)}`;
  writeFileSync(join(out, 'probe.log'), `${line}\n`, { flag: 'a' });
  console.log(line);
}
async function waitFor(test: () => Promise<boolean> | boolean, detail: string, ms = 10000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    check(!halted, 'Probe cancelled or Claude halted');
    if (await test()) return;
    await Bun.sleep(100);
  }
  throw new Error(`Timeout: ${detail}`);
}
async function cli(args: string[], allowFailure = false) {
  const proc = Bun.spawn([herdr, '--session', session, ...args], { env, stdout: 'pipe', stderr: 'pipe' });
  const timer = setTimeout(() => proc.kill('SIGKILL'), 65000);
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  clearTimeout(timer);
  save(`cli-${++commands}.json`, { args, stdout, stderr, code });
  check(allowFailure || code === 0, `${args.join(' ')}: ${stderr || stdout}`);
  return stdout;
}
async function api(args: string[]): Promise<Json> {
  const response = JSON.parse(await cli(args));
  check(!response.error, JSON.stringify(response.error));
  return response.result;
}
async function screen(pane: string, label: string) {
  const text = await cli(['pane', 'read', pane, '--source', 'visible']);
  save(`${label}.txt`, text);
  return text;
}
async function shell(pane: string, command: string) {
  await cli(['pane', 'run', pane, command]);
  await Bun.sleep(400);
}
const quote = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;
async function size(pane: string, label: string) {
  const file = join(out, `${label}.size`);
  await shell(pane, `stty size > ${quote(file)}`);
  await waitFor(() => existsSync(file), `stty ${label}`);
  const [rows, cols] = readFileSync(file, 'utf8').trim().split(/\s+/).map(Number);
  check(rows && cols, `Invalid stty ${label}`);
  return { cols: cols!, rows: rows! };
}
function same(a: Json, b: Json) {
  return a.cols === b.cols && a.rows === b.rows;
}
async function topology(pane: string) {
  const snapshot = (await api(['api', 'snapshot'])).snapshot;
  const layout = snapshot.layouts.find((entry: Json) => entry.panes.some((item: Json) => item.pane_id === pane));
  return {
    rect: layout.panes.find((entry: Json) => entry.pane_id === pane).rect,
    pane: snapshot.panes.find((entry: Json) => entry.pane_id === pane),
  };
}

class Control {
  readonly child;
  readonly messages: Message[] = [];
  private buffer = '';
  readonly reading: Promise<void>;
  constructor(
    readonly pane: string,
    readonly label: string,
    args: string[] = [],
  ) {
    this.child = Bun.spawn([herdr, '--session', session, 'terminal', 'session', 'control', pane, ...args], {
      env,
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: Bun.file(join(out, `${label}.stderr`)),
    });
    ownedPids.add(this.child.pid);
    controls.push(this);
    this.reading = this.consume();
  }
  private async consume() {
    const decoder = new TextDecoder();
    for await (const chunk of this.child.stdout) {
      this.buffer += decoder.decode(chunk, { stream: true });
      let newline: number;
      while ((newline = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, newline);
        this.buffer = this.buffer.slice(newline + 1);
        if (line) {
          this.messages.push(JSON.parse(line));
          writeFileSync(join(out, `${this.label}.ndjson`), `${line}\n`, { flag: 'a' });
        }
      }
    }
  }
  async ready() {
    await waitFor(() => this.messages.length > 0, `control ${this.label}`);
    check(this.messages[0]!.type === 'terminal.frame', JSON.stringify(this.messages[0]));
    return this.messages[0]!;
  }
  send(value: Json) {
    this.child.stdin.write(`${JSON.stringify(value)}\n`);
    this.child.stdin.flush();
  }
  input(text: string) {
    this.send({ type: 'terminal.input', text });
  }
  async release() {
    if (this.child.exitCode === null) {
      this.send({ type: 'terminal.release' });
      this.child.stdin.end();
    }
    await this.child.exited;
    await this.reading;
  }
  async kill() {
    if (this.child.exitCode === null) this.child.kill('SIGKILL');
    await this.child.exited;
    await this.reading;
  }
}

async function mechanics(panes: string[]) {
  const observations = [];
  for (const [index, pane] of panes.entries()) {
    const label = index === 0 ? 'visible' : 'hidden';
    const before = await size(pane, `P1-${label}-before`);
    const layout = await topology(pane);
    const control = new Control(pane, `P1-${label}`);
    const frame = await control.ready();
    const during = await size(pane, `P1-${label}-during`);
    await control.release();
    const after = await size(pane, `P1-${label}-after`);
    observations.push({
      label,
      before,
      frame: { cols: frame.width, rows: frame.height },
      during,
      after,
      layout,
      noSizeReliable: same(before, during) && same(before, { cols: frame.width, rows: frame.height }),
      rectReliable: same(before, { cols: layout.rect.width - 1, rows: layout.rect.height }),
    });
  }
  const noSizeReliable = observations.every((item) => item.noSizeReliable);
  const rectReliable = observations.every((item) => item.rectReliable);
  report('P1', {
    observations,
    branch: noSizeReliable ? 'control-first-frame' : rectReliable ? 'layout-minus-one' : 'STOP',
    pass: noSizeReliable || rectReliable,
  });
  check(noSizeReliable || rectReliable, 'STOP P1: both original-size methods unreliable');
  if (through === 'P1') return;
  const pane = panes[0]!;
  const before = await size(pane, 'P2-before');
  const killed = new Control(pane, 'P2-kill', ['--cols', '62', '--rows', '20']);
  await killed.ready();
  const during = await size(pane, 'P2-during');
  await killed.kill();
  await Bun.sleep(700);
  const after = await size(pane, 'P2-after');
  report('P2', {
    before,
    during,
    after,
    pass: same(before, after),
    branch: same(before, after) ? 'herdr-restores-after-kill' : 'manual-recovery-needed',
  });
  if (through === 'P2') return;
  const control = new Control(pane, 'P3-same-size', ['--cols', '62', '--rows', '20']);
  const first = await control.ready();
  const start = control.messages.length;
  control.send({ type: 'terminal.resize', cols: first.width, rows: first.height });
  await Bun.sleep(700);
  const full = control.messages.slice(start).filter((item) => item.full);
  report('P3', { fullFrames: full.length, pass: true, branch: full.length ? 'same-size-resize' : 'takeover-reopen' });
  await control.release();
}

function frameText(message: Message) {
  return Buffer.from(message.bytes ?? '', 'base64')
    .toString('utf8')
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '');
}
async function fullScreen(control: Control, label: string) {
  const start = control.messages.length;
  control.send({ type: 'terminal.resize', cols: 100, rows: 30 });
  await waitFor(() => control.messages.slice(start).some((message) => message.full), label);
  const text = frameText(control.messages.slice(start).findLast((message) => message.full)!);
  save(`${label}.frame.txt`, text);
  return text;
}
async function settle(pane: string, label: string, ms = 120000) {
  let previous = '';
  let stable = 0;
  await Bun.sleep(1000);
  await waitFor(
    async () => {
      const text = await cli(['pane', 'read', pane, '--source', 'visible']);
      stable = text === previous ? stable + 1 : 0;
      previous = text;
      await Bun.sleep(600);
      return stable >= 3;
    },
    label,
    ms,
  );
  return screen(pane, label);
}
async function prompt(control: Control, text: string, delay = 150) {
  check(!halted, 'Claude halted');
  control.input(`\x1b[200~${text}\x1b[201~`);
  if (delay) await Bun.sleep(delay);
  control.input('\r');
}
async function scrollProbe(pane: string, kind: string, control: Control) {
  await prompt(
    control,
    `Do not use tools. Output exactly ${historyCount} separate lines, numbered PROBE-HISTORY-001 through PROBE-HISTORY-${historyCount}. Each line contains only its number. No other text.`,
  );
  await waitFor(
    async () => {
      const text = await cli(['pane', 'read', pane, '--source', 'visible']);
      await Bun.sleep(400);
      return text.includes(`PROBE-HISTORY-${String(historyCount - 1).padStart(3, '0')}`) && text.includes(`PROBE-HISTORY-${historyCount}`);
    },
    `${kind} complete ${historyCount}-line history`,
    180000,
  );
  await settle(pane, `P4-${kind}-history`, 180000);
  await fullScreen(control, `P4-${kind}-bottom`);
  const bottom = await screen(pane, `P4-${kind}-bottom`);
  // Ignore the user's pinned prompt, which also names 001 and 100.
  const minHistory = (text: string) =>
    Math.min(...[...text.matchAll(/^\s*[⏺•]?\s*PROBE-HISTORY-(\d{3})\s*$/gm)].map((match) => Number(match[1])));
  const attempts = [];
  let native = false;
  for (const fields of [
    { direction: 'up', lines: 1 },
    { direction: 'up', lines: 5 },
    { direction: 'up', lines: 20 },
    { direction: 'down', lines: 65535 },
  ]) {
    const start = control.messages.length;
    control.send({ type: 'terminal.scroll', ...fields });
    await Bun.sleep(600);
    const frames = control.messages.slice(start).filter((message) => message.type === 'terminal.frame');
    const text = frames.map(frameText).join('\n');
    const viewport = await screen(pane, `P4-${kind}-native-${attempts.length}`);
    const topologyAfter = await topology(pane);
    attempts.push({
      fields,
      frames: frames.length,
      text,
      viewport,
      scroll: topologyAfter.pane.scroll,
      stderr: readFileSync(join(out, `${control.label}.stderr`), 'utf8'),
    });
    save(`P4-${kind}-scroll-attempts.json`, attempts);
    native ||= minHistory(viewport) < minHistory(bottom) && !readFileSync(join(out, `${control.label}.stderr`), 'utf8');
    if (control.child.exitCode !== null) break;
  }
  let wheelUp = false;
  let wheelDown = false;
  if (control.child.exitCode === null) {
    const start = control.messages.length;
    for (let n = 0; n < 30; n++) {
      control.input('\x1b[<64;2;2M');
      await Bun.sleep(35);
    }
    await Bun.sleep(500);
    const text = control.messages.slice(start).map(frameText).join('\n');
    save(`P4-${kind}-wheel.frame.txt`, text);
    const viewport = await screen(pane, `P4-${kind}-wheel`);
    wheelUp = minHistory(viewport) < minHistory(bottom);
    await fullScreen(control, `P4-${kind}-wheel-full`);
    for (let n = 0; n < 30; n++) {
      control.input('\x1b[<65;2;2M');
      await Bun.sleep(35);
    }
    await Bun.sleep(500);
    const newer = await screen(pane, `P4-${kind}-wheel-down`);
    wheelDown = minHistory(newer) > minHistory(viewport) && newer.includes(`PROBE-HISTORY-${historyCount}`);
  }
  const wheel = wheelUp && wheelDown;
  const conclusion = {
    native,
    wheel,
    wheelUp,
    wheelDown,
    attempts,
    branch: wheel ? 'SGR-wheel' : native ? 'terminal.scroll' : 'STOP',
    pass: native || wheel,
  };
  results.probes.P4 ??= {};
  results.probes.P4[kind] = conclusion;
  report('P4', results.probes.P4);
  check(native || wheel, `STOP P4: neither scroll route reveals ${kind} history`);
}

function pagingMinHistory(text: string) {
  // Whole numbered output rows only: exclude the pinned user prompt.
  const numbers = [...text.matchAll(/^\s*[⏺•]?\s*PROBE-HISTORY-(\d{3})\s*$/gm)]
    .map((match) => Number(match[1]));
  check(numbers.length > 0, 'P7: no numbered history visible');
  return Math.min(...numbers);
}
async function pagingTrial(pane: string, control: Control, label: string, writes: number, notches: number) {
  // Spaced down events saturate at the bottom even if a TUI coalesces bursts.
  for (let n = 0; n < 40; n++) {
    control.input('\x1b[<65;2;2M');
    await Bun.sleep(35);
  }
  const bottom = await settle(pane, `${label}-bottom`);
  check(historyRows(bottom).some((point) => point.number === historyCount), `P7: ${label} did not reach bottom`);
  const bottomMin = pagingMinHistory(bottom);
  for (let n = 0; n < writes; n++) {
    control.input('\x1b[<64;2;2M'.repeat(notches));
    if (n < writes - 1) await Bun.sleep(150);
  }
  const after = await settle(pane, `${label}-after`);
  const afterMin = pagingMinHistory(after);
  check(afterMin > 1, `P7: ${label} hit history boundary; measurement clipped`);
  return { bottomMin, afterMin, lines: bottomMin - afterMin, ...historyDisplacement(bottom, after), writes, notches, intervalMs: writes > 1 ? 150 : 0 };
}
function historyRows(text: string) {
  return text.split('\n').flatMap((line, row) => {
    const match = /^\s*[⏺•]?\s*PROBE-HISTORY-(\d{3})\s*$/.exec(line);
    return match ? [{ number: Number(match[1]), row }] : [];
  });
}
function historyDisplacement(before: string, after: string) {
  const a = historyRows(before);
  const b = historyRows(after);
  check(a.length >= 2 && b.length >= 2, 'P7: insufficient unoccluded numbered rows');
  const offsets = [a, b].map((points) => new Set(points.map((point) => point.row - point.number)));
  check(offsets.every((values) => values.size === 1), 'P7: numbered rows are not contiguous; cannot infer displacement');
  const anchors = a.flatMap((point) => {
    const other = b.find((candidate) => candidate.number === point.number);
    return other ? [{ number: point.number, beforeRow: point.row, afterRow: other.row }] : [];
  });
  const displacement = [...offsets[1]!][0]! - [...offsets[0]!][0]!;
  check(anchors.every((point) => point.afterRow - point.beforeRow === displacement), 'P7: anchor displacement disagrees');
  return { displacement, anchors, method: anchors.length ? 'shared-number-row' : 'contiguous-number-row-offset',
    minimumDifference: Math.min(...a.map((point) => point.number)) - Math.min(...b.map((point) => point.number)) };
}
async function pagingResize(control: Control, rows: number) {
  const start = control.messages.length;
  control.send({ type: 'terminal.resize', cols: 62, rows });
  await waitFor(() => control.messages.slice(start).some((message) =>
    message.full && message.width === 62 && message.height === rows), `P7 62x${rows} frame`);
}
async function pagingStart(pane: string, control: Control, label: string, middle: boolean) {
  for (let n = 0; n < historyCount + 10; n++) {
    control.input('\x1b[<65;2;2M');
    await Bun.sleep(10);
  }
  const bottom = await settle(pane, `${label}-reset-bottom`);
  check(historyRows(bottom).some((point) => point.number === historyCount), 'P7: reset did not reach bottom');
  if (middle) {
    for (let n = 0; n < 60; n++) {
      control.input('\x1b[<64;2;2M');
      await Bun.sleep(150);
    }
  }
  const before = await settle(pane, `${label}-before`);
  check(!middle || (pagingMinHistory(before) > 40 && pagingMinHistory(before) < historyCount - 50),
    'P7: middle start lacks headroom');
  return before;
}
async function pagingMeasure(pane: string, control: Control, label: string, before: string, writes: number, notches: number) {
  save(`${label}-before.txt`, before);
  for (let n = 0; n < writes; n++) {
    control.input('\x1b[<64;2;2M'.repeat(notches));
    if (n < writes - 1) await Bun.sleep(150);
  }
  const after = await settle(pane, `${label}-after`);
  check(pagingMinHistory(after) > 1, `P7: ${label} hit history boundary`);
  return { label, writes, notches, intervalMs: writes > 1 ? 150 : 0,
    ...historyDisplacement(before, after), after };
}
async function pagingExtra(pane: string, kind: string, control: Control) {
  const extra: Json = { middle: [], pages: [], bottomSingles: [] };
  const record = () => save(`P7-${kind}-extra.json`, extra);
  await pagingResize(control, 24);
  for (const [name, writes, notches] of [['L1', 1, 1], ['L3', 1, 3], ['L1x3', 3, 1]] as const) {
    const label = `P7-${kind}-24-middle-${name}`;
    const before = await pagingStart(pane, control, label, true);
    extra.middle.push(await pagingMeasure(pane, control, label, before, writes, notches));
    record();
  }
  const singleLabel = `P7-${kind}-24-bottom-consecutive`;
  let before = await pagingStart(pane, control, singleLabel, false);
  for (let n = 1; n <= 2; n++) {
    const trial = await pagingMeasure(pane, control, `${singleLabel}-${n}`, before, 1, 1);
    extra.bottomSingles.push(trial);
    before = trial.after;
    record();
  }
  for (const rows of [24, 40]) {
    await pagingResize(control, rows);
    for (const middle of [true, false]) {
      for (const spaced of [false, true]) {
        const label = `P7-${kind}-${rows}-${middle ? 'middle' : 'bottom'}-page-${spaced ? 'spaced' : 'batch'}`;
        const before = await pagingStart(pane, control, label, middle);
        const trial = await pagingMeasure(pane, control, label, before, spaced ? rows / 2 : 1, spaced ? 1 : rows / 2);
        extra.pages.push({ rows, start: middle ? 'middle' : 'bottom', spaced, ...trial });
        record();
      }
    }
  }
  extra.pageWithinTolerance = extra.pages.every((trial: Json) => Math.abs(trial.displacement - trial.rows / 2) <= 2);
  extra.batchSpacedEqual = extra.pages.filter((trial: Json) => !trial.spaced).every((trial: Json) =>
    trial.displacement === extra.pages.find((other: Json) => other.rows === trial.rows && other.start === trial.start && other.spaced).displacement);
  extra.wheelLines = extra.middle[0].displacement;
  extra.pass = extra.pageWithinTolerance && extra.batchSpacedEqual && extra.wheelLines > 0;
  record();
  return extra;
}

function pagingComposer(text: string) {
  const value = [...text.matchAll(/^[❯›][ \u00a0]*(.*)$/gm)].at(-1)?.[1]?.trim() ?? '';
  return value === 'Ask Codex to do anything' ? '' : value;
}
async function researchStart(pane: string, control: Control, label: string, middle: boolean) {
  for (let n = 0; n < 80; n++) {
    control.input('\x1b[<65;2;2M'.repeat(20));
    await Bun.sleep(350);
    const text = await screen(pane, `${label}-reset-${n}`);
    if (historyRows(text).some((point) => point.number === historyCount)) break;
  }
  const bottom = await settle(pane, `${label}-reset-bottom`);
  check(historyRows(bottom).some((point) => point.number === historyCount), 'P7 research: reset did not reach bottom');
  if (middle) {
    // Preparation is observed, not calibrated: stop around the center regardless
    // of how the agent accelerates this small batch. Never include it in a trial.
    for (let n = 0; n < 35; n++) {
      control.input('\x1b[<64;2;2M'.repeat(12));
      await Bun.sleep(350);
      const text = await screen(pane, `${label}-prepare-${n}`);
      if (pagingMinHistory(text) <= 220) break;
    }
  }
  const before = await settle(pane, `${label}-before`);
  const numbers = historyRows(before).map((point) => point.number);
  check(!middle || (Math.min(...numbers) > 130 && Math.max(...numbers) < historyCount - 130),
    'P7 research: insufficient room for three full pages in either direction');
  return before;
}
async function researchInput(pane: string, control: Control, label: string, before: string, bytes: string, writes: number, intervalMs: number) {
  save(`${label}-before.txt`, before);
  const sentAt: number[] = [];
  for (let n = 0; n < writes; n++) {
    sentAt.push(performance.now());
    control.input(bytes);
    if (n < writes - 1 && intervalMs > 0) await Bun.sleep(intervalMs);
  }
  const after = await settle(pane, `${label}-after`);
  const measurable = historyRows(after).length >= 2;
  return { label, writes, intervalMs, sentAt,
    measurement: measurable ? historyDisplacement(before, after) : null,
    beforeMin: pagingMinHistory(before), afterMin: measurable ? pagingMinHistory(after) : null,
    atHistoryTop: measurable && pagingMinHistory(after) === 1,
    atBottom: historyRows(after).some((point) => point.number === historyCount), after };
}
async function pagingResearch(pane: string, kind: string, control: Control) {
  const research: Json = { keys: [], intervals: [], curve: [] };
  const record = () => save(`P7-${kind}-research.json`, research);
  const draft = 'P7-DRAFT-unchanged';
  for (const rows of [24, 40]) {
    await pagingResize(control, rows);
    for (const middle of [true, false]) {
      for (const [key, bytes] of [['PageUp', '\x1b[5~'], ['PageDown', '\x1b[6~']] as const) {
        for (const count of [1, 3]) {
          const label = `P7-${kind}-keys-${rows}-${middle ? 'middle' : 'bottom'}-${key}-${count}`;
          control.input('\x15');
          control.input(`\x1b[200~${draft}\x1b[201~`);
          await settle(pane, `${label}-draft`);
          const before = await researchStart(pane, control, label, middle);
          check(pagingComposer(before) === draft, `P7 research: draft missing before ${label}`);
          const trial = await researchInput(pane, control, label, before, bytes.repeat(count), 1, 0);
          research.keys.push({ rows, start: middle ? 'middle' : 'bottom', key, count, ...trial,
            draftBefore: draft, draftAfter: pagingComposer(trial.after), draftUnchanged: pagingComposer(trial.after) === draft });
          record();
          if (!trial.measurement) control.input('\x1b');
          control.input('\x15');
          const cleared = await settle(pane, `${label}-cleared`);
          check(pagingComposer(cleared) === '', `P7 research: could not clear draft after ${label}`);
        }
      }
    }
  }
  if (kind === 'claude') {
    await pagingResize(control, 24);
    for (const intervalMs of [0, 16, 33, 50, 80, 120]) {
      for (let repeat = 1; repeat <= 2; repeat++) {
        const label = `P7-${kind}-interval-${intervalMs}-${repeat}`;
        const before = await researchStart(pane, control, label, true);
        const trial = await researchInput(pane, control, label, before, '\x1b[<64;2;2M', 12, intervalMs);
        check(trial.measurement && !trial.atHistoryTop && !trial.atBottom, `P7 research: invalid interval trial ${label}`);
        research.intervals.push({ repeat, notches: 12, ...trial });
        record();
      }
    }
    for (const notches of [1, 2, 3, 4, 6, 8, 10, 12]) {
      for (let repeat = 1; repeat <= 3; repeat++) {
        const label = `P7-${kind}-batch-${notches}-${repeat}`;
        const before = await researchStart(pane, control, label, true);
        const trial = await researchInput(pane, control, label, before, '\x1b[<64;2;2M'.repeat(notches), 1, 0);
        check(trial.measurement && !trial.atHistoryTop && !trial.atBottom, `P7 research: invalid batch trial ${label}`);
        research.curve.push({ repeat, notches, ...trial });
        record();
      }
    }
  }
  results.probes.P7 ??= {};
  results.probes.P7[kind] = { research, pass: true, branch: 'research-complete-not-a-paging-approval' };
  report('P7', results.probes.P7);
}

async function pagingLegacyResearch(pane: string, kind: string, control: Control) {
  const start = control.messages.length;
  control.send({ type: 'terminal.resize', cols: 62, rows: 24 });
  await waitFor(() => control.messages.slice(start).some((message) =>
    message.full && message.width === 62 && message.height === 24), `P7 ${kind} 62x24 frame`);
  const trials = {
    L1: await pagingTrial(pane, control, `P7-${kind}-24-L1`, 1, 1),
    L3: await pagingTrial(pane, control, `P7-${kind}-24-L3`, 1, 3),
    L1x3: await pagingTrial(pane, control, `P7-${kind}-24-L1x3`, 3, 1),
  };
  check(new Set(Object.values(trials).map((trial) => trial.bottomMin)).size === 1,
    `P7 ${kind}: bottom baseline changed between trials`);
  const { L1, L3, L1x3 } = Object.fromEntries(Object.entries(trials).map(([name, trial]) => [name, trial.lines]));
  const linear = Math.abs(L3! - 3 * L1!) <= 1;
  const spacedLinear = Math.abs(L1x3! - 3 * L1!) <= 1;
  results.probes.P7 ??= {};
  const conclusion: Json = {
    cols: 62, rows: 24, L1, L3, L1x3, trials, linear, spacedLinear,
    pass: linear && L1! > 0,
    branch: linear ? 'linear' : spacedLinear ? 'STOP-batch-nonlinear-spaced-linear' : 'STOP-both-nonlinear',
  };
  results.probes.P7[kind] = conclusion;
  report('P7', results.probes.P7);
  // Optional height check is small and uses the same history and measurement.
  const tallerStart = control.messages.length;
  control.send({ type: 'terminal.resize', cols: 62, rows: 40 });
  await waitFor(() => control.messages.slice(tallerStart).some((message) =>
    message.full && message.width === 62 && message.height === 40), `P7 ${kind} 62x40 frame`);
  conclusion.rows40 = await pagingTrial(pane, control, `P7-${kind}-40-L1`, 1, 1);
  report('P7', results.probes.P7);
  conclusion.extra = await pagingExtra(pane, kind, control);
  conclusion.pass = conclusion.extra.pass;
  conclusion.branch = conclusion.pass ? 'page-measurements-pass' : 'STOP-page-measurements';
  report('P7', results.probes.P7);
  // Restore the original dimensions for the existing P5/P6 probes.
  await fullScreen(control, `P7-${kind}-restore`);
}

async function pagingProbe(pane: string, kind: string, control: Control) {
  const conclusion: Json = { keys: [], wheel: [], pass: false, branch: 'decision-13-paging' };
  const record = () => save(`P7-${kind}-paging.json`, conclusion);
  const draft = 'P7-DRAFT-unchanged';
  for (const rows of [24, 40]) {
    await pagingResize(control, rows);
    if (kind === 'claude') {
      for (const [key, bytes, direction] of [['PageUp', '\x1b[5~', 1], ['PageDown', '\x1b[6~', -1]] as const) {
        let single = 0;
        for (const count of [1, 3]) {
          const label = `P7-${kind}-paging-${rows}-${key}-${count}`;
          control.input('\x15');
          control.input(`\x1b[200~${draft}\x1b[201~`);
          await settle(pane, `${label}-draft`);
          const before = await researchStart(pane, control, label, true);
          check(pagingComposer(before) === draft, `P7: draft missing before ${label}`);
          const trial = await researchInput(pane, control, label, before, bytes.repeat(count), 1, 0);
          const displacement = trial.measurement?.displacement;
          if (count === 1) single = displacement ?? 0;
          const draftUnchanged = pagingComposer(trial.after) === draft;
          const pass = displacement !== undefined && !trial.atHistoryTop && !trial.atBottom && draftUnchanged &&
            (count === 1 ? displacement * direction > 0 && displacement * direction <= rows / 2
              : single * direction > 0 && Math.abs(displacement - 3 * single) <= 1);
          conclusion.keys.push({ rows, key, count, ...trial, draftBefore: draft,
            draftAfter: pagingComposer(trial.after), draftUnchanged, pass });
          record();
          control.input('\x15');
          const cleared = await settle(pane, `${label}-cleared`);
          check(pagingComposer(cleared) === '', `P7: could not clear draft after ${label}`);
        }
      }
    } else {
      for (const [direction, code, sign] of [['up', 64, 1], ['down', 65, -1]] as const) {
        const notches = Math.floor(rows / 2);
        const label = `P7-${kind}-paging-${rows}-${direction}`;
        const before = await researchStart(pane, control, label, true);
        const trial = await researchInput(pane, control, label, before, `\x1b[<${code};2;2M`.repeat(notches), 1, 0);
        const expected = sign * notches;
        const pass = trial.measurement !== null && !trial.atHistoryTop && !trial.atBottom &&
          Math.abs(trial.measurement.displacement - expected) <= 1;
        conclusion.wheel.push({ rows, direction, notches, expected, ...trial, pass });
        record();
      }
    }
  }
  if (kind === 'claude') {
    await pagingResize(control, 24);
    for (const notches of [4, 8]) {
      const label = `P7-${kind}-desktop-${notches}`;
      const before = await researchStart(pane, control, label, true);
      const trial = await researchInput(pane, control, label, before, '\x1b[<64;2;2M'.repeat(notches), 1, 0);
      conclusion.wheel.push({ rows: 24, notches, expected: notches, ...trial,
        ...(notches === 8 ? { recordOnly: true } : { pass: trial.measurement !== null &&
          !trial.atHistoryTop && !trial.atBottom && Math.abs(trial.measurement.displacement - 4) <= 1 }) });
      record();
    }
  }
  conclusion.pass = [...conclusion.keys, ...conclusion.wheel].filter((trial: Json) => !trial.recordOnly)
    .every((trial: Json) => trial.pass);
  record();
  results.probes.P7 ??= {};
  results.probes.P7[kind] = conclusion;
  report('P7', results.probes.P7);
  await fullScreen(control, `P7-${kind}-restore`);
}

async function transcript(pane: string, kind: string): Promise<string | undefined> {
  const agent = (await api(['agent', 'get', pane])).agent;
  if (kind === 'claude' && agent.agent_session?.value) {
    return join(
      homedir(),
      '.claude/projects',
      agent.cwd.replace(/[^a-zA-Z0-9]/g, '-'),
      `${agent.agent_session.value}.jsonl`,
    );
  }
  const directory = join(homedir(), '.codex/sessions', ...new Date().toISOString().slice(0, 10).split('-'));
  if (!existsSync(directory)) return;
  for (const name of readdirSync(directory).filter((name) => name.endsWith('.jsonl'))) {
    const path = join(directory, name);
    const first = JSON.parse(readFileSync(path, 'utf8').split('\n')[0]!);
    if (first.payload?.cwd === agent.cwd) return path;
  }
}
function userTexts(path: string, kind: string) {
  return readFileSync(path, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
    .flatMap((record) => {
      if (kind === 'claude' && record.type === 'user') {
        const content = record.message.content;
        return typeof content === 'string'
          ? [content]
          : content.filter((item: Json) => item.type === 'text').map((item: Json) => item.text);
      }
      if (kind === 'codex' && record.type === 'event_msg' && record.payload.type === 'user_message')
        return [record.payload.message];
      if (
        kind === 'codex' &&
        record.type === 'response_item' &&
        record.payload.type === 'message' &&
        record.payload.role === 'user'
      )
        return record.payload.content.filter((item: Json) => item.type === 'input_text').map((item: Json) => item.text);
      return [];
    }) as string[];
}
async function pasteTrial(
  pane: string,
  kind: string,
  control: Control,
  path: string,
  { content, format, delay }: { content: string; format: string; delay: number },
) {
  const label = `P5-${kind}-${content}-${format}-${delay}`;
  const marker = `P5-ACK-${content}-${format}-${delay}`;
  const text = content === 'slash'
    ? '/permissions'
    : content === 'single'
      ? `不要使用工具。只回复 ${marker}。`
      : `不要使用工具。只回复 ${marker}。以下两行是测试数据：\n中文甲-${delay}-ALPHA\n中文乙-${delay}-BETA`;
  const previous = userTexts(path, kind);
  const before = await screen(pane, `${label}-before`);
  control.input(format === 'paste' ? `\x1b[200~${text}\x1b[201~` : text);
  if (delay) {
    await Bun.sleep(delay);
    await screen(pane, `${label}-before-enter`);
    check(userTexts(path, kind).length === previous.length, `${kind}: submitted before Enter`);
  }
  control.input('\r');
  await Bun.sleep(5000);
  const receivedAtDeadline = userTexts(path, kind).slice(previous.length);
  const after = await screen(pane, `${label}-after`);
  const nativeSubmitted = receivedAtDeadline.includes(text);
  // /permissions is a local command: Codex may not persist it as a user message.
  // Preserve both the transcript result and the actual dialog, never claim a
  // native user message exists merely because the command left the composer.
  const dialogPattern = kind === 'codex'
    ? /Select.*(?:permission|approval)|Choose.*(?:permission|approval)|Read.only|Full Access|Default.*(?:permission|approval)/i
    : /Manage.*permissions|Add a new rule|Permission rules|Allowed tools|Permissions:/i;
  const localDialog = content === 'slash' && dialogPattern.test(after) && before !== after;
  const submitted = content === 'slash' ? localDialog : nativeSubmitted;
  const trial: Json = {
    content, format, delay, text, submitted, nativeSubmitted,
    receivedAtDeadline, localDialog, recoveredWithExtraEnter: false,
  };
  save(`${label}-trial.json`, trial);
  console.log(`${label}: ${JSON.stringify({ submitted, nativeSubmitted, localDialog })}`);
  // Recover a missed Enter only to isolate the next trial. This cannot turn
  // the failed initial submission into a passing observation.
  if (!submitted) {
    control.input('\r');
    trial.recoveredWithExtraEnter = true;
    await Bun.sleep(1500);
    await screen(pane, `${label}-extra-enter`);
  }
  if (content === 'slash') {
    await screen(pane, `${label}-dialog`);
    control.input('\x1b');
    await Bun.sleep(300);
    // User Claude config can enable Vim; Esc may switch back to NORMAL.
    const closed = await screen(pane, `${label}-closed`);
    if (kind === 'claude' && closed.includes('-- NORMAL --')) control.input('i');
    control.input('\x15');
    await Bun.sleep(300);
  } else {
    await waitFor(
      () => userTexts(path, kind).slice(previous.length).includes(text),
      `${kind} exact ${content} user record`,
      20000,
    );
    trial.received = userTexts(path, kind).slice(previous.length);
    await waitFor(async () => {
      const viewport = await cli(['pane', 'read', pane, '--source', 'visible']);
      return viewport.split(marker).length >= 3;
    }, `${kind} ${content} answer`, 90000);
    await settle(pane, `${label}-answered`);
  }
  save(`${label}-trial.json`, trial);
  return trial;
}
async function pasteProbe(pane: string, kind: string, control: Control) {
  if (submitOnly) {
    await prompt(control, 'Do not use tools. Reply only P5-READY.', 150);
    await waitFor(async () => {
      const viewport = await cli(['pane', 'read', pane, '--source', 'visible']);
      return viewport.split('P5-READY').length >= 3;
    }, `${kind} warmup answer`, 90000);
    await settle(pane, `P5-${kind}-ready`);
  }
  const path = await transcript(pane, kind);
  check(path && existsSync(path), `${kind}: own transcript not found`);
  const trials: Json[] = [];
  for (const content of ['single', 'multiline', 'slash']) {
    for (const format of content === 'multiline' ? ['paste'] : ['plain', 'paste']) {
      for (const delay of [0, 150]) {
        trials.push(await pasteTrial(pane, kind, control, path, { content, format, delay }));
        save(`P5-${kind}-trials.json`, trials);
      }
    }
  }
  save(`P5-${kind}-native.jsonl`, readFileSync(path, 'utf8'));
  results.probes.P5 ??= {};
  results.probes.P5[kind] = {
    trials,
    pass: trials.filter((trial) => trial.format === 'paste').every((trial) => trial.submitted),
    branch: trials.filter((trial) => trial.format === 'paste').every((trial) => trial.submitted)
      ? 'all-composer-text-bracketed-paste-then-CR-no-delay'
      : 'STOP-review-fixed-delay-requirement',
  };
  report('P5', results.probes.P5);
}

async function keyProbe(pane: string, kind: string, control: Control) {
  const observations: Json[] = [];
  const checks: Json = {};
  const composer = (text: string) => {
    const value = [...text.matchAll(/^[❯›][ \u00a0]*(.*)$/gm)].at(-1)?.[1]?.trim() ?? '';
    return value === 'Ask Codex to do anything' ? '' : value;
  };
  const press = async (name: string, text: string) => {
    const before = await screen(pane, `P6-${kind}-${observations.length}-${name}-before`);
    control.input(text);
    await Bun.sleep(500);
    const after = await screen(pane, `P6-${kind}-${observations.length}-${name}-after`);
    observations.push({ name, text, before, after, changed: before !== after });
    save(`P6-${kind}-keys.json`, observations);
    return after;
  };
  await press('shift-tab', '\x1b[Z');
  await press('shift-tab-restore', '\x1b[Z');
  await press('up', '\x1b[A');
  await press('down', '\x1b[B');
  await press('ctrl-u', '\x15');
  checks.digits = composer(await press('digits', '123456789')) === '123456789';
  await press('left', '\x1b[D');
  checks.leftBackspace = composer(await press('backspace', '\x7f')) === '12345679';
  await press('right', '\x1b[C');
  checks.right = composer(await press('right-witness', 'X')) === '12345679X';
  await press('ctrl-a', '\x01');
  checks.ctrlA = composer(await press('ctrl-a-witness', 'L')) === 'L12345679X';
  await press('ctrl-e', '\x05');
  checks.ctrlE = composer(await press('ctrl-e-witness', 'R')) === 'L12345679XR';
  checks.ctrlU = composer(await press('ctrl-u-clear', '\x15')) === '';
  await press('autocomplete-prefix', '/mod');
  checks.tab = composer(await press('tab-complete', '\t')).startsWith('/model');
  await press('clear-completion', '\x15');
  await press('model-command', '/model');
  await press('enter', '\r');
  await press('model-down', '\x1b[B');
  await press('model-up', '\x1b[A');
  await press('tab', '\t');
  await press('escape', '\x1b');
  // Claude's user configuration can enable Vim: Esc is allowed to enter NORMAL.
  const afterEscape = observations.at(-1)!.after as string;
  if (kind === 'claude' && afterEscape.includes('-- NORMAL --')) await press('vim-insert', 'i');
  await press('ctrl-u-after-dialog', '\x15');
  await prompt(control, 'Do not use tools. Count from 1 to 1000 on separate lines.');
  // Interrupt actual output: cancelling during initial thinking can restore the
  // draft without an interruption marker, which cannot witness this assertion.
  await waitFor(async () => {
    const text = await screen(pane, `P6-${kind}-await-output`);
    return /^\s*[⏺•]?\s*1\s*$/m.test(text);
  }, `${kind} count output before Ctrl+C`, 90000);
  const ctrlC = await press('ctrl-c-interrupt', '\x03');
  const needsCancel = /Task is still running/.test(ctrlC);
  if (needsCancel) await press('ctrl-c-confirm-cancel', '\r');
  const interrupted = await settle(pane, `P6-${kind}-interrupted`);
  checks.ctrlC = needsCancel ? !interrupted.includes('Task is still running') : /interrupt|stopped/i.test(interrupted);
  checks.upDown =
    observations.find((item) => item.name === 'model-down')?.changed &&
    observations.find((item) => item.name === 'model-up')?.changed;
  checks.shiftTab = observations.find((item) => item.name === 'shift-tab')?.changed;
  checks.esc = observations.find((item) => item.name === 'escape')?.changed;
  results.probes.P6 ??= {};
  results.probes.P6[kind] = {
    observations,
    checks,
    ctrlCEffect: needsCancel ? 'opens-task-menu-Enter-cancels' : 'interrupts-directly',
    pass: Object.values(checks).every(Boolean),
    branch: 'raw-CSI-and-control-bytes',
  };
  report('P6', results.probes.P6);
  check(Object.values(checks).every(Boolean), `${kind}: key regression ${JSON.stringify(checks)}`);
}
async function agentProbes(pane: string, kind: string) {
  console.log(`Starting real ${kind} TUI in ${session}/${pane}`);
  const args = kind === 'claude' ? ['--dangerously-skip-permissions'] : ['--yolo'];
  await cli(['agent', 'start', `hd2-${kind}`, '--kind', kind, '--pane', pane, '--timeout', '60000', '--', ...args]);
  collectPids();
  await screen(pane, `P4-${kind}-startup`);
  const control = new Control(pane, `P4-${kind}-control`, ['--cols', '100', '--rows', '30']);
  await control.ready();
  await Bun.sleep(1500);
  if (!submitOnly) await scrollProbe(pane, kind, control);
  // P7 needs the numbered history before P5/P6 change it. A failed paging
  // assertion is reported after both agents; it must not skip P5/P6.
  if (through === 'P7') {
    if (pagingResearchOnly) {
      await pagingLegacyResearch(pane, kind, control);
      await pagingResearch(pane, kind, control);
    } else await pagingProbe(pane, kind, control);
  }
  if (!pagingResearchOnly && ['P5', 'P6', 'P7'].includes(through)) await pasteProbe(pane, kind, control);
  if (!pagingResearchOnly && ['P6', 'P7'].includes(through)) await keyProbe(pane, kind, control);
  await control.release();
}

function collectPids() {
  const processList = Bun.spawnSync(['ps', '-axo', 'pid=,ppid=,command='], { stdout: 'pipe' }).stdout.toString();
  const rows = processList
    .split('\n')
    .map((line) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line))
    .filter(Boolean);
  const current = new Set<number>();
  for (const row of rows) if (row![3]!.startsWith(`${herdr} --session ${session}`)) current.add(Number(row![1]));
  let changed = true;
  while (changed) {
    changed = false;
    for (const row of rows)
      if (current.has(Number(row![2])) && !current.has(Number(row![1]))) {
        current.add(Number(row![1]));
        changed = true;
      }
  }
  for (const pid of current) ownedPids.add(pid);
  save(
    'owned-processes.json',
    rows
      .filter((row) => current.has(Number(row![1])))
      .map((row) => ({ pid: Number(row![1]), ppid: Number(row![2]), command: row![3] })),
  );
}

async function cleanup() {
  clearInterval(haltTimer);
  await haltStop;
  if (owned) collectPids();
  for (const control of controls) await control.kill();
  if (!owned) return;
  const stopped = await cli(['server', 'stop'], true);
  if (client) {
    client.kill();
    await client.exited;
    client.terminal?.close();
  }
  await Bun.sleep(2000);
  const pgrep = Bun.spawnSync(['pgrep', '-f', `herdr.*--session ${session}`], { stdout: 'pipe', stderr: 'pipe' });
  const alive = [...ownedPids].filter(
    (pid) => Bun.spawnSync(['/bin/kill', '-0', String(pid)], { stdout: 'ignore', stderr: 'ignore' }).exitCode === 0,
  );
  save('cleanup.json', {
    stopped,
    pgrepCode: pgrep.exitCode,
    pgrep: pgrep.stdout.toString(),
    trackedPids: [...ownedPids],
    alive,
  });
  check(!alive.length && pgrep.exitCode === 1, 'Owned process survived cleanup');
  rmSync(sessionDir, { recursive: true });
  check(!existsSync(sessionDir), 'Session directory survived cleanup');
}
async function main() {
  check(!existsSync(out), `Refusing existing evidence directory: ${out}`);
  mkdirSync(out, { recursive: true });
  evidenceOwned = true;
  check(['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'].includes(through), 'Invalid --through');
  check(!pagingResearchOnly || through === 'P7', '--paging-research requires --through P7');
  check(herdr, 'herdr not found');
  check(!existsSync(sessionDir), `Refusing existing session directory: ${sessionDir}`);
  check(!lstatSync(join(homedir(), '.halt.claude'), { throwIfNoEntry: false }), 'Claude halted');
  const cwd = join(out, 'workspace');
  mkdirSync(cwd, { recursive: true });
  // The outer VIBENCH_CLAUDE_PROXY, else the dev Dispatcher's (P1, D6); read before env drops VIBENCH_*.
  const proxy = claudeProxy();
  const agentEnv = {
    ...env,
    TERM: 'xterm-256color',
    HTTP_PROXY: proxy,
    HTTPS_PROXY: proxy,
    http_proxy: proxy,
    https_proxy: proxy,
    ALL_PROXY: '',
    all_proxy: '',
    NO_PROXY: '',
    no_proxy: '',
  };
  client = Bun.spawn([herdr, '--session', session], {
    cwd,
    env: agentEnv,
    terminal: { cols: 150, rows: 45, data() {} },
  });
  ownedPids.add(client.pid);
  owned = true;
  haltTimer = setInterval(() => {
    if (!halted && lstatSync(join(homedir(), '.halt.claude'), { throwIfNoEntry: false })) {
      halted = true;
      haltStop = cli(['server', 'stop'], true);
    }
  }, 1000);
  await waitFor(() => existsSync(join(sessionDir, 'herdr.sock')), 'server socket');
  await Bun.sleep(1500);
  save('version.txt', await cli(['status']));
  const visible = (await api(['pane', 'list'])).panes[0].pane_id as string;
  const hidden = (await api(['tab', 'create', '--cwd', cwd, '--label', 'hidden', '--no-focus'])).root_pane
    .pane_id as string;
  await Bun.sleep(800);
  if (!submitOnly) await mechanics([visible, hidden]);
  if (['P1', 'P2', 'P3'].includes(through)) return;
  await agentProbes(visible, 'claude');
  check(!halted, 'Claude halted during probe');
  await agentProbes(hidden, 'codex');
  if (results.probes.P7) {
    check(Object.values(results.probes.P7).every((probe: any) => probe.pass),
      'STOP P7: decision 13 paging regression; review key, draft and wheel evidence');
  }
  if (results.probes.P5) {
    check(Object.values(results.probes.P5).every((probe: any) => probe.pass),
      'STOP P5: paste submission needs investigation; do not add Dispatcher delays automatically');
  }
}
try {
  await main();
} catch (error) {
  results.error = String(error);
  process.exitCode = 1;
  console.error(error);
} finally {
  try {
    await cleanup();
  } catch (error) {
    results.cleanupError = String(error);
    process.exitCode = 1;
    console.error(error);
  }
  results.finished = new Date().toISOString();
  save('result.json', results);
}
