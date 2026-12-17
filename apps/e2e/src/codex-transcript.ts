// Codex rollout shapes measured on 0.162.1, images in user input on 0.166.0. Unknown user input formats must not pass silently.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { ToolResult } from './transcript.ts';

type Row = { type: string; payload: Record<string, any> };
export interface CodexTranscript {
  threadId: string | undefined;
  texts: string[];
  answers: string[];
  results: ToolResult[];
  executionMode: boolean;
}

export function findCodexTranscript(threadId: string, home: string | undefined): string | undefined {
  if (!home) return undefined;
  const dir = join(home, 'sessions');
  if (!existsSync(dir)) return undefined;
  const paths = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((file) =>
    file.endsWith(`-${threadId}.jsonl`),
  );
  if (paths.length > 1) throw new Error(`Codex thread ${threadId} 有多份原生记录，无法确定：${paths.join('、')}`);
  return paths[0] === undefined ? undefined : join(dir, paths[0]);
}

// A string, or since 0.163.0 (exec/wait) a list of input_text blocks. Anything else, including other block types, is unknown.
function toolOutputText(output: unknown): string | undefined {
  if (typeof output === 'string') return output;
  if (
    !Array.isArray(output) ||
    output.length === 0 ||
    !output.every((part) => part?.type === 'input_text' && typeof part.text === 'string')
  )
    return undefined;
  return output.map((part) => part.text).join('');
}

const USER_KINDS = ['user.text', 'user.image'];
const IMAGE_TAG = /^<image name=\[Image #\d+\] path="[^"\n]*">$/;
const isText = (part: any) => part?.type === 'input_text' && typeof part.text === 'string';

// The user's text: the text parts of the message. Each localImage sent with it follows as three parts, all
// the user's: the image tag with its path, the image and the closing tag; these are not text.
function userText(content: unknown, kinds: string[]): string {
  if (!Array.isArray(content) || content.length === 0) throw new Error('无法识别 Codex user.text 内容');
  if (!kinds.includes('user.image')) {
    if (!content.every(isText)) throw new Error('无法识别 Codex user.text 内容');
    return content.map((part) => part.text).join('');
  }
  if (content.length !== kinds.length) throw new Error('无法识别 Codex 用户输入里的图片');
  const texts: string[] = [];
  for (let i = 0; i < content.length; ) {
    if (kinds[i + 1] === 'user.image') {
      const [open, image, close] = content.slice(i, i + 3);
      const tagged =
        kinds[i] === 'user.text' &&
        kinds[i + 2] === 'user.text' &&
        isText(open) &&
        IMAGE_TAG.test(open.text) &&
        image?.type === 'input_image' &&
        isText(close) &&
        close.text === '</image>';
      if (!tagged) throw new Error('无法识别 Codex 用户输入里的图片');
      i += 3;
      continue;
    }
    if (kinds[i] !== 'user.text' || !isText(content[i])) throw new Error('无法识别 Codex 用户输入里的图片');
    texts.push(content[i].text);
    i += 1;
  }
  return texts.join('');
}

export function readCodexTranscript(path: string): CodexTranscript {
  const rows = readFileSync(path, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as Row);
  const texts: string[] = [];
  const answers: string[] = [];
  const results: ToolResult[] = [];
  for (const row of rows) {
    if (row.type !== 'response_item') continue;
    const p = row.payload;
    if (!p || typeof p.type !== 'string') throw new Error('无法识别 Codex response_item');
    if (p.type === 'message' && p.role === 'user') {
      const kinds: unknown = p.internal_chat_message_metadata_passthrough?.content_item_kinds;
      if (
        !Array.isArray(kinds) ||
        kinds.length === 0 ||
        kinds.some(
          (kind) => ![...USER_KINDS, 'environments.environment_context', 'agents_md.instructions'].includes(kind),
        )
      )
        throw new Error('无法识别 Codex 用户输入的 content_item_kinds');
      if (!kinds.some((kind) => USER_KINDS.includes(kind))) continue;
      if (kinds.some((kind) => !USER_KINDS.includes(kind))) throw new Error('无法拆分 Codex 用户输入与环境上下文');
      texts.push(userText(p.content, kinds));
    }
    if (p.type === 'message' && p.role === 'assistant' && Array.isArray(p.content))
      answers.push(
        p.content
          .filter((part) => typeof part.text === 'string')
          .map((part) => part.text)
          .join(''),
      );
    if (p.type === 'function_call_output') {
      const text = toolOutputText(p.output);
      if (typeof p.call_id !== 'string' || text === undefined) throw new Error('无法识别 Codex function_call_output');
      results.push({ toolUseId: p.call_id, text, isError: false });
    }
  }
  const context = rows.find((row) => row.type === 'turn_context')?.payload;
  const turnId = context?.turn_id;
  const start =
    typeof turnId === 'string'
      ? rows.find(
          (row) => row.type === 'event_msg' && row.payload?.type === 'task_started' && row.payload.turn_id === turnId,
        )?.payload
      : undefined;
  const mode = context?.collaboration_mode?.mode ?? start?.collaboration_mode_kind;
  return {
    threadId: rows.find((row) => row.type === 'session_meta')?.payload?.id,
    texts,
    answers,
    results,
    executionMode:
      context?.approval_policy === 'never' &&
      context?.sandbox_policy?.type === 'danger-full-access' &&
      mode === 'default',
  };
}
