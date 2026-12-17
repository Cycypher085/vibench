// The old name of `relay pair-link`: prints a pairing link of the new format.
import { safeError } from '../relay/rpc.ts';
import { pairLink, printPairLink } from './owner.ts';

pairLink(process.env)
  .then(printPairLink)
  .catch((error: unknown) => {
    console.error(JSON.stringify({ error: safeError(error) }));
    process.exitCode = 1;
  });
