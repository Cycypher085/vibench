#!/usr/bin/env bun
import { appendFileSync, existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const dir = process.env.FAKE_HERDR_DIR!;
const args = process.argv.slice(2);
const pane = args[args.indexOf('control') + 1]!;
const owner = join(dir, `${pane}.owner`);
const record = (value: object) => appendFileSync(join(dir, `${process.pid}.jsonl`), JSON.stringify(value) + '\n');
const send = (value: object) => process.stdout.write(JSON.stringify(value) + '\n');
let seq = 0;
let cols = Number(args[args.indexOf('--cols') + 1]) || 120;
let rows = Number(args[args.indexOf('--rows') + 1]) || 40;
function frame() { send({ type: 'terminal.frame', seq: seq++, full: true, width: cols, height: rows, encoding: 'ansi', bytes: '5Lit5paH' }); }
function closed(reason: string) { send({ type: 'terminal.closed', reason }); process.exit(0); }
async function main() {
  if (args.includes('--child')) { process.on('SIGTERM', () => {}); record({ event: 'ready' }); setInterval(() => {}, 1000); return; }
  if (args.includes('--version')) { console.log('herdr 0.9.5'); return; }
  if (args.includes('process-info')) { console.log(JSON.stringify({ result: { process_info: { shell_pid: null } } })); return; }
  // Reproduces a control that starts late (KI-107): nothing below happens before the delay. Unset in the tests.
  const startDelay = Number(process.env.FAKE_HERDR_START_DELAY_MS ?? 0);
  if (startDelay > 0) await Bun.sleep(startDelay);
  record({ event: 'spawn', args, envKeys: Object.keys(process.env).filter((key) => /^(HERDR_|VIBENCH_)/.test(key)), pid: process.pid });
  if (existsSync(owner)) {
    if (!args.includes('--takeover')) return closed('terminal attach failed: pane already has an attached client; retry with --takeover');
    process.kill(Number(readFileSync(owner, 'utf8')), 'SIGUSR1');
  }
  writeFileSync(owner, String(process.pid));
  process.on('exit', () => { if (existsSync(owner) && readFileSync(owner, 'utf8') === String(process.pid)) unlinkSync(owner); });
  process.on('SIGUSR1', () => closed('terminal attach taken over'));
  process.on('SIGTERM', () => { record({ event: 'TERM' }); if (pane !== 'stubborn') process.exit(0); });
  if (pane === 'crash') process.exit(9);
  if (pane === 'invalid') process.stdout.write('{broken}\n');
  else if (pane !== 'silent') frame();
  if (pane === 'stubborn') {
    const child = Bun.spawn([process.execPath, process.argv[1]!, '--child'], { stdout: 'ignore', stderr: 'ignore' });
    record({ event: 'child', pid: child.pid });
  }
  const hold = setInterval(() => {}, 1000);
  let buffer = '';
  const decoder = new TextDecoder();
  for await (const chunk of Bun.stdin.stream()) {
    buffer += decoder.decode(chunk, { stream: true });
    let end: number;
    while ((end = buffer.indexOf('\n')) >= 0) {
      const message = JSON.parse(buffer.slice(0, end)); buffer = buffer.slice(end + 1); record(message);
      if (message.type === 'terminal.release' && pane !== 'stubborn') closed('detached');
      if (message.type === 'terminal.resize') { cols = message.cols; rows = message.rows; frame(); }
      if (message.type === 'terminal.input' && message.text === 'exit') process.exit(9);
    }
  }
  record({ event: 'stdin.end' });
  if (pane !== 'stubborn') clearInterval(hold);
}
await main();
