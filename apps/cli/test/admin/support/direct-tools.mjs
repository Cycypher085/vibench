// One interpreted executable stands in for tailscale and the installed Server's scripts.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const file = join(process.cwd(), 'direct-test.json');
const state = JSON.parse(readFileSync(file, 'utf8'));
const save = () => writeFileSync(file, JSON.stringify(state));
const fail = (error) => {
  console.error(JSON.stringify({ error, message: error }));
  process.exit(1);
};
appendFileSync(join(process.cwd(), 'direct-test.log'), JSON.stringify(args) + '\n');

if (args[0] === '__server-cli') {
  const [, script, action, option, url] = args;
  if (script === 'relay' && action === 'status') console.log(JSON.stringify(state.relay));
  else if (script === 'relay' && action === 'leave') {
    if (option !== '--yes') fail('confirmation_required');
    if (state.leaveError) fail(state.leaveError);
    state.direct = { ...state.direct, url: null, enabled: false, listening: false, devices: 0 };
    save();
    console.log('已离开中转');
  } else if (script === 'direct' && action === 'status') console.log(JSON.stringify(state.direct));
  else if (script === 'direct' && ['clear', 'set'].includes(action)) {
    if (state[action + 'Error']) fail(state[action + 'Error']);
    const enabled = action === 'set';
    state.direct = { ...state.direct, url: enabled ? url : null, enabled, listening: enabled, devices: 0 };
    save();
    console.log(JSON.stringify(state.direct));
  } else fail('unexpected_server_command');
} else if (args.join(' ') === 'status --json') {
  console.log(JSON.stringify(state.tailscale));
} else if (args.join(' ') === 'serve status --json') {
  console.log(JSON.stringify(state.serve));
} else {
  const [, , https, mount, target] = args;
  if (args[0] !== 'serve' || args[1] !== '--bg' || https !== '--https=443' || !mount?.startsWith('--set-path=') || !target)
    fail('unexpected_tailscale_command');
  const path = mount.slice('--set-path='.length);
  const host = state.tailscale.Self.DNSName.replace(/\.$/, '') + ':443';
  const handlers = (state.serve.Web[host] ??= { Handlers: {} }).Handlers;
  if (target === 'off') {
    if (state.offError) { console.error(state.offError); process.exit(1); }
    delete handlers[path];
  } else {
    if (state.serveError) { console.error(state.serveError); process.exit(1); }
    handlers[path] = { Proxy: target };
  }
  save();
}
