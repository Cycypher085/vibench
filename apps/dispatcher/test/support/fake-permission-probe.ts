#!/usr/bin/env bun
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { permissionId, permissionProbeInput } from '@vibench/protocol';
const file = process.env.VIBENCH_FAKE_PERMISSIONS;
const read = () => (file && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {});
const state = read();
const input = permissionProbeInput.parse(JSON.parse(await Bun.stdin.text()));
if (state.crash) process.exit(1);
if (state.timeout) await Bun.sleep(130000);
if (state.invalid) {
  console.log('bad');
  process.exit(0);
}
if (input.op === 'check') {
  console.log(
    JSON.stringify({
      holder: state.holder ?? {
        name: 'Test Terminal',
        path: '/Applications/Test Terminal.app',
        bundleId: 'test.terminal',
      },
      screenLocked: state.screenLocked ?? false,
      items: permissionId.options.map((id) => ({ id, status: state.items?.[id] ?? 'not_determined' })),
    }),
  );
} else {
  const outcome = state.screenLocked
    ? 'screen_locked'
    : state.items?.[input.id] === 'granted'
      ? 'already_granted'
      : input.mode === 'settings'
        ? 'settings_opened'
        : (state.outcome ?? 'prompted');
  console.log(JSON.stringify({ outcome }));
  if (file && (outcome === 'prompted' || outcome === 'settings_opened')) {
    await Bun.sleep(state.delayMs ?? 0);
    const next = read();
    next.items = { ...next.items, [input.id]: 'granted' };
    const temp = file + '.' + process.pid;
    writeFileSync(temp, JSON.stringify(next));
    renameSync(temp, file);
  }
}
