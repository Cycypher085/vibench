// KI-94: the claude of a run gets the user's own HOME back from its wrapper (for the login), so a
// command an Agent writes itself with ~/.vibench/bin/vibench runs the production command line, which
// upgrades itself to the version under test. The session note points at the run's own copy; this finds
// the commands that named the production one instead, in every claude record of the run.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { type TranscriptEntry, projectDirName } from './transcript.ts';

export interface ToolCommand {
  tool: string;
  command: string;
}

/**
 * The production command line in a command: its real path under `production` (productionHome()), or
 * the ~, $HOME and ${HOME} spellings, which are the same file in a shell with the user's HOME. Not when
 * the path goes on (vibench-dispatcher, ~/.vibench.dev/bin/vibench).
 */
export function productionCliPattern(production: string): RegExp {
  const spellings = [
    join(production, 'bin', 'vibench'),
    ...['~', '$HOME', '${HOME}'].map((home) => `${home}/.vibench/bin/vibench`),
  ];
  return new RegExp(`(?:${spellings.map((path) => path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\w.-])`);
}

/**
 * claude's records of every session that worked below root (the issues' sessions, the Reporter's, side
 * agents'), with their sub-agents' records (<session>/subagents/*.jsonl), in each config directory.
 * The project directories are the ones archiveTranscripts moves at the end.
 */
export function runRecords(root: string, claudeDirs: string[]): string[] {
  const name = projectDirName(root);
  const records: string[] = [];
  for (const dir of claudeDirs) {
    const projects = join(dir, 'projects');
    if (!existsSync(projects)) continue;
    for (const project of readdirSync(projects)) {
      if (project !== name && !project.startsWith(`${name}-`)) continue;
      for (const file of readdirSync(join(projects, project), { recursive: true, encoding: 'utf8' }))
        if (file.endsWith('.jsonl')) records.push(join(projects, project, file));
    }
  }
  return records.sort();
}

/** The command of every tool call that has one (Bash, Monitor, …), sub-agents' calls included. */
export function toolCommands(entries: TranscriptEntry[]): ToolCommand[] {
  return entries
    .filter((entry) => entry.type === 'assistant')
    .flatMap((entry) => (Array.isArray(entry.message?.content) ? entry.message.content : []))
    .flatMap((block) =>
      block.type === 'tool_use' && typeof block.input?.command === 'string'
        ? [{ tool: block.name ?? '', command: block.input.command }]
        : [],
    );
}
