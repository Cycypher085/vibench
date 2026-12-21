import { parseArgs } from 'node:util';
import { adminRequest, dispatchAdmin, safeAdminError } from './admin.ts';
import { Store } from './store.ts';

async function main() {
  let store: Store | undefined;
  try {
    const args = process.argv.slice(2).filter((v, i) => !(v === '--' && i === 0));
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        socket: { type: 'string', default: '/run/vibench-relay/admin.sock' },
        db: { type: 'string' },
        offline: { type: 'boolean' },
        note: { type: 'string' },
        json: { type: 'boolean' },
        revision: { type: 'string' },
        from: { type: 'string' },
        to: { type: 'string' },
      },
    });
    const [category, action, id] = positionals;
    if (positionals.length > 3) throw new Error('invalid_command');
    const command = ['health', 'stats'].includes(category ?? '') ? category : `${category}.${action}`;
    if (values.revision !== undefined && !/^(0|[1-9]\d*)$/.test(values.revision)) throw new Error('invalid_revision');
    for (const value of [values.from, values.to])
      if (value !== undefined && !/^[1-9]\d*$/.test(value)) throw new Error('capacity_invalid');
    const input = {
      command,
      ...(id ? { id } : {}),
      ...(values.note !== undefined ? { note: values.note } : {}),
      ...(values.revision !== undefined ? { revision: Number(values.revision) } : {}),
      ...(values.from !== undefined ? { from: Number(values.from) } : {}),
      ...(values.to !== undefined ? { to: Number(values.to) } : {}),
    };
    let result: unknown;
    if (values.offline) {
      if (!values.db) throw new Error('db_required');
      store = Store.open(values.db);
      result = dispatchAdmin(store, undefined, input);
    } else result = await adminRequest(values.socket!, input);
    process.stdout.write(JSON.stringify(result) + '\n');
  } catch (error) {
    process.stderr.write(safeAdminError(error) + '\n');
    process.exitCode = 1;
  } finally {
    store?.close();
  }
}
await main();
