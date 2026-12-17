import { findPlaceholders } from '@vibench/connection/attachments';
import { attachmentPathParts, type FileRef } from './attachment-paths.ts';

import { foldHead, foldText, needsFold } from '@vibench/prompts';

const limits = { maxBytes: 2048, maxLines: 40, headBytes: 240, tailBytes: 900, tailLines: 15 };

// The Thread knows uploaded files by name. The Worker has only the paths in the input itself.
type Attachments = readonly string[] | 'worker';

function references(text: string, attachments: Attachments) {
  if (attachments !== 'worker') return { ranges: findPlaceholders(text, attachments), files: [], text };
  const { parts, listed } = attachmentPathParts(text);
  const ranges = [];
  const files = new Map<string, FileRef>();
  let end = 0;
  for (const part of parts) {
    if (part.kind === 'text') end += part.text.length;
    else {
      files.set(part.path, part);
      ranges.push({ start: end, end: end + part.ref.length });
      end += part.ref.length;
    }
  }
  for (const file of listed) files.set(file.path, file);
  return { ranges, files: [...files.values()], text: text.slice(0, end) };
}

export function messageHead(text: string, attachments: Attachments) {
  return foldHead(text, limits.headBytes, (lines) => references(lines, attachments).ranges);
}

/** Only the bubble is shortened. The dialog and clipboard use the original input verbatim. */
export function foldMessage(raw: string, attachments: Attachments = []) {
  if (!needsFold(raw, limits)) return null;
  const { ranges, files, text } = references(raw, attachments);
  const folded = foldText(
    text,
    limits,
    (part) => (part === text ? ranges : references(part, attachments).ranges),
    raw,
  )!;
  return {
    head: folded.head + (folded.clipped ? '…' : ''),
    tail: folded.tail,
    midLine: folded.midLine,
    files,
    chars: Array.from(raw).length,
  };
}
