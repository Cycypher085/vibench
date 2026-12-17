import { record, verify, verifyHistory, repositoryRoot } from '../packages/connection/src/contract.ts';
import { API_VERSION } from '../packages/connection/src/version.ts';

try {
  const args = process.argv.slice(2);
  const baseIndex = args.indexOf('--base');
  const base = baseIndex < 0 ? undefined : args[baseIndex + 1];
  if (baseIndex >= 0 && (!base || base.startsWith('--'))) throw new Error('--base requires a Git ref');
  if (base) verifyHistory(repositoryRoot, base);
  if (args.includes('--record')) record(repositoryRoot, API_VERSION);
  verify(repositoryRoot, API_VERSION);
  console.log(`API ${API_VERSION}: fingerprint verified; ${base ? `history protected against ${base}` : 'history NOT checked (pass --base HEAD or CI merge-base)'}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
