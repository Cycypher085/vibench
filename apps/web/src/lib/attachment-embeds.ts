import { attachmentPlaceholder, findPlaceholders } from '@vibench/connection/attachments';
import type { Element, ElementContent, Properties, Root } from 'hast';

// The attachments a description refers to, drawn where they are written
// (kb/plans/2026-12-22-issue-embed-attachments.md). Markdown reads a name's own characters as its
// formatting (`__init__.py`, `www.example.com.png`), and the placeholder would be in pieces by the time there
// is a tree. So the names give way to marks before it is parsed: characters nobody writes, around a number.

const OPEN = '\uE000';
const CLOSE = '\uE001';
const TAKEN = /[\uE000\uE001]|%EE%80%8[01]/i;
const MARK = /\uE000(\d+)\uE001/g;
const MARKED_PLACEHOLDER = /!\[\[\uE000(\d+)\uE001\]\]/g;
/** A mark in the address of a link, which Markdown has percent-encoded. */
const ENCODED_MARK = /%EE%80%80(\d+)%EE%80%81/gi;

/**
 * The text with a mark for the name in each placeholder of one of `names`, for `rehypeEmbeds` with the same
 * names. The same text when there is none, and when it has the marks' characters itself.
 */
export function markEmbeds(text: string, names: readonly string[]): string {
  if (TAKEN.test(text)) return text;
  let marked = '';
  let from = 0;
  for (const { name, start, end } of findPlaceholders(text, names)) {
    marked += text.slice(from, start) + attachmentPlaceholder(OPEN + names.indexOf(name) + CLOSE);
    from = end;
  }
  return marked + text.slice(from);
}

/**
 * Makes each marked placeholder a `span[data-attachment]` of the name, and every other mark the name again:
 * one in code, which is read as it is written, or in what Markdown took for an image or a link's address.
 */
export function rehypeEmbeds(names: readonly string[]): (tree: Root) => void {
  return (tree) => draw(tree, names, false);
}

function draw(parent: Root | Element, names: readonly string[], inCode: boolean): void {
  parent.children = (parent.children as ElementContent[]).flatMap((child): ElementContent[] => {
    if (child.type === 'element') {
      child.properties = named(child.properties, names);
      draw(child, names, inCode || child.tagName === 'code' || child.tagName === 'pre');
      return [child];
    }
    if (inCode) return [{ ...child, value: unmarked(child.value, names) }];
    // HTML in the text (`raw`) is shown as its source, words like any others.
    return pieces(child.value, names);
  });
}

function pieces(value: string, names: readonly string[]): ElementContent[] {
  const out: ElementContent[] = [];
  const words = (text: string) => {
    if (text) out.push({ type: 'text', value: unmarked(text, names) });
  };
  let from = 0;
  for (const match of value.matchAll(MARKED_PLACEHOLDER)) {
    words(value.slice(from, match.index));
    const name = names[Number(match[1])]!;
    out.push({
      type: 'element',
      tagName: 'span',
      properties: { dataAttachment: name },
      children: [{ type: 'text', value: attachmentPlaceholder(name) }],
    });
    from = match.index + match[0].length;
  }
  words(value.slice(from));
  return out;
}

function unmarked(value: string, names: readonly string[]): string {
  return value
    .replace(MARK, (_, index) => names[index]!)
    .replace(ENCODED_MARK, (_, index) => encoded(names[index]!));
}

function named(properties: Properties, names: readonly string[]): Properties {
  return Object.fromEntries(
    Object.entries(properties).map(([key, value]) => {
      if (typeof value === 'string') return [key, unmarked(value, names)];
      if (!Array.isArray(value)) return [key, value];
      return [key, value.map((each) => (typeof each === 'string' ? unmarked(each, names) : each))];
    }),
  );
}

/** As Markdown encodes an address: what is encoded already stays, half a character is U+FFFD. */
function encoded(name: string): string {
  return encodeURI(name.replace(/\p{Surrogate}/gu, '\uFFFD')).replace(/%25([0-9a-f]{2})/gi, '%$1');
}
