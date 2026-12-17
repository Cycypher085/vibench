// claude's own record of a session: <config dir>/projects/<project>/<session id>.jsonl, one JSON
// object per line. What claude received is taken from here, not from the server or the dispatcher.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';

export const DEFAULT_CLAUDE_DIR = join(homedir(), '.claude');

export interface TranscriptEntry {
  type: string;
  uuid?: string;
  attachment?: { type: string; commandMode?: string; prompt?: unknown; source_uuid?: string };
  sessionId?: string;
  cwd?: string;
  isMeta?: boolean;
  isSidechain?: boolean;
  permissionMode?: string;
  promptSource?: string;
  isApiErrorMessage?: boolean;
  /** model is '<synthetic>' for what Claude Code writes itself, e.g. "Not logged in · Please run /login". */
  message?: { role?: string; model?: string; content?: string | ContentBlock[] };
}

interface ContentBlock {
  type: string;
  text?: string;
  /** Of a tool_use block. */
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  /** Of a tool_result block. */
  tool_use_id?: string;
  is_error?: boolean;
  content?: string | { type: string; text?: string }[];
}

export interface ToolUse {
  id: string;
  name: string;
  input: Record<string, unknown>;
}

export interface ToolResult {
  toolUseId: string;
  isError: boolean;
  text: string;
}

export function findTranscript(claudeSessionId: string, claudeDir = DEFAULT_CLAUDE_DIR): string | undefined {
  const projects = join(claudeDir, 'projects');
  if (!existsSync(projects)) return undefined;
  for (const project of readdirSync(projects)) {
    const path = join(projects, project, `${claudeSessionId}.jsonl`);
    if (existsSync(path)) return path;
  }
  return undefined;
}

export function readTranscript(path: string): TranscriptEntry[] {
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as TranscriptEntry);
}

/**
 * The messages claude got from the user, in order: user entries made of text, leaving out tool
 * results and what claude adds itself (meta entries, sub agents).
 * Mid-turn additions are not user entries; use userInputs for those.
 */
export function userMessages(entries: TranscriptEntry[]): TranscriptEntry[] {
  return entries.filter(isUserMessage);
}

function isUserMessage(entry: TranscriptEntry): boolean {
  return entry.type === 'user' && !entry.isMeta && !entry.isSidechain && textOf(entry) !== undefined;
}

export interface UserInput {
  text: string;
  midTurn: boolean;
}

/**
 * User inputs in record order, including queued_command prompt attachments (2.1.283–2.1.311).
 * See the 2026-11-05 claude-input-receipt evidence and behavior H3. Notifications are not user
 * input; unknown queued shapes fail closed. Prefer a normal user entry for the same input UUID.
 */
export function userInputs(entries: TranscriptEntry[]): UserInput[] {
  const seen = new Set(
    userMessages(entries)
      .map((entry) => entry.uuid)
      .filter((uuid) => uuid !== undefined),
  );
  const inputs: UserInput[] = [];
  for (const entry of entries) {
    if (entry.isSidechain) continue;
    if (isUserMessage(entry)) {
      inputs.push({ text: textOf(entry)!, midTurn: false });
      continue;
    }
    if (entry.type !== 'attachment' || entry.attachment?.type !== 'queued_command') continue;
    const { commandMode, prompt, source_uuid } = entry.attachment;
    if (commandMode === 'task-notification') continue;
    if (
      commandMode !== 'prompt' ||
      typeof prompt !== 'string' ||
      typeof source_uuid !== 'string' ||
      source_uuid.length === 0
    ) {
      throw new Error(
        `认不出的 queued_command 记录：commandMode=${JSON.stringify(commandMode)}，prompt 是 ${typeof prompt}，source_uuid=${JSON.stringify(source_uuid)}`,
      );
    }
    if (seen.has(source_uuid)) continue;
    seen.add(source_uuid);
    inputs.push({ text: prompt, midTurn: true });
  }
  return inputs;
}

export function userTexts(entries: TranscriptEntry[]): string[] {
  return userInputs(entries).map((input) => input.text);
}

/**
 * The text of an entry, or undefined when it is not all text (e.g. a tool result). The images sent
 * with a message (an issue's attachments) come before its text and are not part of it.
 */
export function textOf(entry: TranscriptEntry): string | undefined {
  const content = entry.message?.content;
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return undefined;
  const texts = content.filter((block) => block.type !== 'image');
  if (texts.length === 0 || !texts.every((block) => block.type === 'text')) return undefined;
  return texts.map((block) => block.text ?? '').join('');
}

/** How many images came with the entry. */
export function imagesOf(entry: TranscriptEntry): number {
  const content = entry.message?.content;
  return Array.isArray(content) ? content.filter((block) => block.type === 'image').length : 0;
}

/** The results claude received for its tool calls, in order. */
export function toolResults(entries: TranscriptEntry[]): ToolResult[] {
  return entries
    .filter((entry) => entry.type === 'user' && !entry.isSidechain)
    .flatMap((entry) => (Array.isArray(entry.message?.content) ? entry.message.content : []))
    .filter((block) => block.type === 'tool_result')
    .map((block) => ({
      toolUseId: block.tool_use_id ?? '',
      isError: block.is_error === true,
      text:
        typeof block.content === 'string'
          ? block.content
          : (block.content ?? []).map((part) => part.text ?? '').join('\n'),
    }));
}

/** The tool calls claude made, in order. */
export function toolUses(entries: TranscriptEntry[]): ToolUse[] {
  return entries
    .filter((entry) => entry.type === 'assistant' && !entry.isSidechain)
    .flatMap((entry) => (Array.isArray(entry.message?.content) ? entry.message.content : []))
    .filter((block) => block.type === 'tool_use')
    .map((block) => ({ id: block.id ?? '', name: block.name ?? '', input: block.input ?? {} }));
}

export function assistantTexts(entries: TranscriptEntry[]): string[] {
  return entries
    .filter((entry) => entry.type === 'assistant' && !entry.isSidechain)
    .map((entry) => {
      const content = entry.message?.content;
      if (typeof content === 'string') return content;
      return (content ?? [])
        .filter((block) => block.type === 'text')
        .map((block) => block.text ?? '')
        .join('');
    })
    .filter((text) => text !== '');
}

/**
 * claude names a project directory after the working directory, with every character other than
 * letters and digits replaced by '-'.
 */
export function projectDirName(cwd: string): string {
  return cwd.replace(/[^a-zA-Z0-9]/g, '-');
}

/**
 * Moves the records of every session that ran below root out of claude's directory and into dest.
 * Returns the project directories that were moved.
 */
export function archiveTranscripts(root: string, dest: string, claudeDir = DEFAULT_CLAUDE_DIR): string[] {
  const projects = join(claudeDir, 'projects');
  if (!existsSync(projects)) return [];
  const name = projectDirName(root);
  const moved: string[] = [];
  for (const project of readdirSync(projects)) {
    if (project !== name && !project.startsWith(`${name}-`)) continue;
    cpSync(join(projects, project), join(dest, project), { recursive: true });
    rmSync(join(projects, project), { recursive: true, force: true });
    moved.push(project);
  }
  return moved;
}

/**
 * Moves the plan files that the sessions in records wrote (a path in <claude dir>/plans/ that appears
 * in their records) out of claude's directory and into dest. A plan file nothing in records mentions
 * is the user's and stays. Returns the files that were moved.
 */
export function archivePlans(records: string, dest: string, claudeDir = DEFAULT_CLAUDE_DIR): string[] {
  if (!existsSync(records)) return [];
  const plans = join(claudeDir, 'plans');
  const mentioned = new Set<string>();
  for (const file of readdirSync(records, { recursive: true, encoding: 'utf8' })) {
    if (!file.endsWith('.jsonl')) continue;
    const text = readFileSync(join(records, file), 'utf8');
    for (const match of text.matchAll(/"([^"\\]+\.md)"/g)) {
      if (match[1]!.startsWith(`${plans}/`)) mentioned.add(match[1]!);
    }
  }
  const moved = [...mentioned].filter((path) => existsSync(path));
  if (moved.length > 0) mkdirSync(dest, { recursive: true });
  for (const path of moved) renameSync(path, join(dest, basename(path)));
  return moved;
}
