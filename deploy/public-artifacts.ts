import { chmodSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

// Only directories created for this build get public modes. Existing parents may be private by choice.
export function makePublicOutputDirectory(directory: string): void {
  const firstCreated = mkdirSync(directory, { recursive: true, mode: 0o755 });
  if (firstCreated === undefined) return;
  const first = resolve(firstCreated);
  for (let path = resolve(directory); ; path = dirname(path)) {
    chmodSync(path, 0o755);
    if (path === first) break;
  }
}
