// The release workflow, before the approval: the install command on the website still leads to the app site in one
// hop. `step public --dry-run` has checked the app site and the sandbox by then. A release tried out in another
// repository is not what the website installs, so there is nothing to check for one.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fetchInstaller } from '../app-site.ts';
import { runScript } from '../outputs.ts';
import { landing, trialRepository } from '../published.ts';

function preflight() {
  if (trialRepository) return { installer: null };
  const scratch = mkdtempSync(join(tmpdir(), 'vibench-preflight-'));
  try {
    fetchInstaller(join(scratch, 'install.sh'));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  return { installer: landing };
}

if (import.meta.main) await runScript(preflight);
