import {fileURLToPath} from 'node:url';
import {TUNNEL_VERSION} from '../src/version.ts';
import {recordTunnel,verifyTunnel,verifyTunnelHistory} from '../src/tunnel-contract.ts';
const root = fileURLToPath(new URL('../../..',import.meta.url));
const baseIndex = process.argv.indexOf('--base');
const base = baseIndex < 0 ? undefined : process.argv[baseIndex+1];
if (process.argv.includes('--record')) {
  if (!base) throw Error('--record requires an explicit --base');
  recordTunnel(root,TUNNEL_VERSION,base);
} else {
  verifyTunnel(root,TUNNEL_VERSION);
  if (base) verifyTunnelHistory(root,base);
  else console.log('Structure verified; no Git history check without --base');
}
