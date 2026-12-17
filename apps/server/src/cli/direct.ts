import { ownerCommand } from '../relay/management.ts';
import { directCommandSchema, safeError } from '../relay/rpc.ts';
import { relayStateDir } from '../relay/state.ts';

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args[0] === '--') args.shift();
  const [action, option, url] = args;
  if (action === 'set' ? args.length !== 3 || option !== '--url' : args.length !== 1) throw Error('invalid_message');
  const input = directCommandSchema.safeParse({ command: 'direct_' + action, ...(action === 'set' ? { url } : {}) });
  if (!input.success) throw Error('invalid_message');
  const command = input.data;
  const result = await ownerCommand(relayStateDir(process.env), command, (host) => host.command(command));
  console.log(JSON.stringify(result));
}

main().catch((error) => {
  const code = safeError(error);
  console.error(JSON.stringify({ error: code, message: code }));
  process.exitCode = 1;
});
