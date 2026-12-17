import type { Element, ElementContent, Root } from 'hast';
import { inlineTokens } from './coordinator-thread.ts';

// A reply is markdown; the Worker names and short IDs written in its words are references.

/** Their words are read as they are written, or already lead somewhere. A code that is a Worker's name alone is one. */
const AS_WRITTEN = new Set(['a', 'button', 'code', 'pre']);

/** Wraps each Worker name in a `span[data-worker]` and each short ID in a `span[data-ref]`. */
export function rehypeRefs(workerNames: readonly string[]): (tree: Root) => void {
  return (tree) => mark(tree, workerNames);
}

function mark(parent: Root | Element, names: readonly string[]): void {
  parent.children = (parent.children as ElementContent[]).flatMap((child) => {
    if (child.type === 'text') return pieces(child.value, names);
    const name = codedName(child, names);
    if (name) return [workerSpan(name)];
    if (child.type === 'element' && !AS_WRITTEN.has(child.tagName)) mark(child, names);
    return [child];
  });
}

/** The Worker an inline `code` names, its words being that name and no more. A block's is in a `pre`, not walked. */
function codedName(child: ElementContent, names: readonly string[]): string | null {
  if (child.type !== 'element' || child.tagName !== 'code' || child.children.length !== 1) return null;
  const only = child.children[0]!;
  return only.type === 'text' && names.includes(only.value) ? only.value : null;
}

function workerSpan(name: string): Element {
  return {
    type: 'element',
    tagName: 'span',
    properties: { dataWorker: name },
    children: [{ type: 'text', value: name }],
  };
}

function pieces(value: string, names: readonly string[]): ElementContent[] {
  const out: ElementContent[] = [];
  let plain = '';
  const flush = () => {
    if (plain) out.push({ type: 'text', value: plain });
    plain = '';
  };
  for (const token of inlineTokens(value, names)) {
    if (token.kind !== 'worker' && token.kind !== 'ref') {
      plain += token.raw;
      continue;
    }
    flush();
    out.push({
      type: 'element',
      tagName: 'span',
      properties: token.kind === 'worker' ? { dataWorker: token.text } : { dataRef: token.text },
      children: [{ type: 'text', value: token.text }],
    });
  }
  flush();
  return out;
}
