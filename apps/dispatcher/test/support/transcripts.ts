// claude keeps a record of every session in ~/.claude/projects/<working directory>/. The checks
// that run the real claude work in throwaway directories; this moves the records they leave
// behind out of the user's ~/.claude and into the check's own log directory, as apps/e2e does.
import { cpSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const PROJECTS = join(homedir(), '.claude', 'projects');

/** Moves the records of the sessions that worked in one of dirs, or below one of them, into dest. */
export function archiveTranscripts(dirs: string[], dest: string): string[] {
  if (!existsSync(PROJECTS)) return [];
  const names = dirs.map(projectDirName);
  const moved: string[] = [];
  for (const project of readdirSync(PROJECTS)) {
    if (!names.some((name) => project === name || project.startsWith(`${name}-`))) continue;
    cpSync(join(PROJECTS, project), join(dest, project), { recursive: true });
    rmSync(join(PROJECTS, project), { recursive: true, force: true });
    moved.push(project);
  }
  return moved;
}

/** claude names the directory after the working directory, every character but letters and digits turned into '-'. */
function projectDirName(cwd: string): string {
  return cwd.replace(/[^a-zA-Z0-9]/g, '-');
}
