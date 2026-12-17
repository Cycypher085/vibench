// Agent selection uses the same draft and start endpoints as the browser.
import { mkdirSync, symlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { readCodexTranscript } from './codex-transcript.ts';
import type { Run } from './run.ts';
import type { Api } from './api.ts';
import type { AgentSelection, Issue, Project, StartResult } from './types.ts';
export type AgentConfig = AgentSelection;
export const CODEX_CONFIG:AgentConfig={agent:'codex',model:'gpt-6.1-sol',effort:'low'};
export function isolatedCodexHome(run:Run):string {
  const home=join(run.root,'codex-home');mkdirSync(home,{recursive:true});
  symlinkSync(join(homedir(),'.codex','auth.json'),join(home,'auth.json'));
  return home;
}
export async function startWithAgent(api:Api,_run:Run,_project:Project,issue:Issue,config:AgentConfig):Promise<StartResult> {
  const saved = await api.ok<{ issue: Issue }>('PATCH', `/api/issues/${issue.id}`, { ...config, expectedRevision: issue.revision });
  return api.startIssue(issue.id, saved.issue.revision);
}
export function codexUserTexts(path:string):string[] {
  return readCodexTranscript(path).texts;
}
