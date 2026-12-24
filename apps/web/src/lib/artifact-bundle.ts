// The files an Artifact brought along (kb/plans/2026-12-21-worker-questions-and-artifact-loop/artifact-bundles.md):
// the server stored them with paths relative to the main file's directory. The viewer finds what a
// page or a Markdown file points at among them, and makes an HTML page whole for its frame.
//
// A page runs in a sandboxed frame at an opaque origin: what it asks for itself goes without the login
// cookie (SameSite=Lax) and without the versions the address of the main file carries, on the Mac's
// own page and on the sandbox site alike. So the page is sent with its images, fonts and media as
// data: URLs and its stylesheets and scripts written in; a blob: URL made by the app does not load in
// such a frame either (the trial in the plan's「风险与待定」3). A link to another document stays as
// written: Markdown opens one in the viewer, a page cannot.

import type { CoordinatorArtifact } from './api/types.ts';

export type BundleFile = CoordinatorArtifact['files'][number];

/** The main file (its path is its name) and the files it brought. */
export interface Bundle {
  main: BundleFile;
  files: readonly BundleFile[];
}

const SCHEME_OR_ROOT = /^(?:[a-z][\w+.-]*:|[\\/])/i;

/**
 * Where `ref`, written in the file at `from` (a path within the group), points within the group:
 * its query and fragment dropped, percent-decoded as the server reads it, resolved against `from`'s
 * directory. Undefined for an address with a scheme, an absolute one, or one outside the group.
 */
export function bundlePath(from: string, ref: string): string | undefined {
  const raw = ref.trim().split(/[?#]/, 1)[0]!;
  if (!raw || SCHEME_OR_ROOT.test(raw)) return undefined;
  // Forgiving, as the server's: a literal plus sign or ampersand stays.
  const path = raw.includes('%')
    ? new URLSearchParams(`p=${raw.replaceAll('+', '%2B').replaceAll('&', '%26')}`).get('p')!
    : raw;
  if (SCHEME_OR_ROOT.test(path) || path.includes('\0') || path.includes('\\')) return undefined;
  const parts: string[] = [];
  for (const part of [...from.split('/').slice(0, -1), ...path.split('/')]) {
    if (part === '' || part === '.') continue;
    if (part !== '..') parts.push(part);
    else if (parts.pop() === undefined) return undefined;
  }
  return parts.length ? parts.join('/') : undefined;
}

/** The file of the group `ref` in the file at `from` points at, the main file included. */
export function bundleFile(bundle: Bundle, from: string, ref: string): BundleFile | undefined {
  const path = bundlePath(from, ref);
  if (path === undefined) return undefined;
  return path === bundle.main.path ? bundle.main : bundle.files.find((each) => each.path === path);
}

export type LoadFile = (file: BundleFile) => Promise<Uint8Array>;

/**
 * The page `html` (the file at `from`) with what it uses from the group written into it: images,
 * fonts and media as data: URLs (`src`, `srcset`, `poster`, a link's `href`, `url()` in styles), its
 * stylesheets and scripts inline. An address not in the group, a link to another document, a
 * script's own text and a comment stay as written. Each file is read once, by `load`.
 */
export async function inlinePage(html: string, from: string, bundle: Bundle, load: LoadFile): Promise<string> {
  const loads = new Map<string, Promise<Uint8Array>>();
  const read = (file: BundleFile) => {
    let held = loads.get(file.path);
    if (!held) loads.set(file.path, (held = load(file)));
    return held;
  };
  const ctx: Ctx = { bundle, read };
  const tokens = /<!--[\s\S]*?-->|<([a-z][\w:-]*)\b(?:[^<>"']|"[^"]*"|'[^']*')*>/gi;
  let out = '';
  let start = 0;
  for (let match; (match = tokens.exec(html)); ) {
    out += html.slice(start, match.index);
    start = tokens.lastIndex;
    const name = match[1]?.toLowerCase();
    if (!name) {
      out += match[0];
      continue;
    }
    const raw = name === 'script' || name === 'style' ? closing(html, name, start) : undefined;
    if (raw) start = tokens.lastIndex = raw.after;
    out += await element(
      ctx,
      from,
      name,
      match[0],
      raw && html.slice(raw.body, raw.end),
      raw && html.slice(raw.end, raw.after),
    );
  }
  return out + html.slice(start);
}

interface Ctx {
  bundle: Bundle;
  read: (file: BundleFile) => Promise<Uint8Array>;
}

/** Where the raw text of a <script> or <style> opened before `from` ends, and its closing tag. */
function closing(html: string, name: string, from: number) {
  const close = new RegExp(`</${name}\\s*>`, 'ig');
  close.lastIndex = from;
  const end = close.exec(html);
  return end
    ? { body: from, end: end.index, after: close.lastIndex }
    : { body: from, end: html.length, after: html.length };
}

async function element(
  ctx: Ctx,
  from: string,
  name: string,
  tag: string,
  body: string | undefined,
  close: string | undefined,
): Promise<string> {
  const attrs = attributes(tag);
  if (name === 'script') {
    const src = attrs.find((attr) => attr.name === 'src');
    const file = src && scriptFile(ctx.bundle, from, src.value);
    if (!file) return tag + (body ?? '') + (close ?? '');
    const text = decode(await ctx.read(file)).replace(/<(\/script|!--)/gi, '<\\$1');
    return `${without(tag, src)}${text}</script>`;
  }
  if (name === 'style')
    return (await rewriteTag(ctx, from, name, tag)) + (await css(ctx, from, body ?? '', true)) + (close ?? '');
  if (name === 'link') {
    const href = attrs.find((attr) => attr.name === 'href');
    const rel =
      attrs
        .find((attr) => attr.name === 'rel')
        ?.value.toLowerCase()
        .split(/\s+/) ?? [];
    const file = href && rel.includes('stylesheet') && bundleFile(ctx.bundle, from, href.value);
    if (file)
      return `<style>${(await css(ctx, file.path, decode(await ctx.read(file)), true)).replace(/<\/style/gi, '<\\/style')}</style>`;
  }
  return rewriteTag(ctx, from, name, tag);
}

function scriptFile(bundle: Bundle, from: string, src: string) {
  const file = bundleFile(bundle, from, src);
  return file && /javascript|ecmascript/.test(file.mime) ? file : undefined;
}

interface Attr {
  name: string;
  value: string;
  /** Where it is in the tag, `start` at the space before its name. */
  start: number;
  end: number;
}

const ATTRS = /(\s)([^\s=/>"']+)(\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s>"'=<`]+))/g;

function attributes(tag: string): Attr[] {
  return [...tag.matchAll(ATTRS)].map((match) => ({
    name: match[2]!.toLowerCase(),
    value: entities(match[4] ?? match[5] ?? match[6] ?? ''),
    start: match.index,
    end: match.index + match[0].length,
  }));
}

function without(tag: string, attr: Attr): string {
  return tag.slice(0, attr.start) + tag.slice(attr.end);
}

/** The attributes of a tag that point at a file: rewritten when it is in the group, quoted as they were. */
async function rewriteTag(ctx: Ctx, from: string, name: string, tag: string): Promise<string> {
  let out = '';
  let start = 0;
  for (const match of tag.matchAll(ATTRS)) {
    const attr = match[2]!.toLowerCase();
    const quote = match[4] !== undefined ? '"' : match[5] !== undefined ? "'" : '';
    const value = entities(match[4] ?? match[5] ?? match[6] ?? '');
    const next = await attribute(ctx, from, name, attr, value);
    if (next === undefined || next === value) continue;
    const q = quote || '"';
    out +=
      tag.slice(start, match.index) +
      `${match[1]}${match[2]}${match[3]}${q}${next.replaceAll(q, q === '"' ? '&quot;' : '&#39;')}${q}`;
    start = match.index + match[0].length;
  }
  return out + tag.slice(start);
}

async function attribute(
  ctx: Ctx,
  from: string,
  tag: string,
  name: string,
  value: string,
): Promise<string | undefined> {
  switch (name) {
    case 'src':
    case 'poster':
      return dataUrl(ctx, from, value);
    case 'href':
    case 'xlink:href':
      // A link to another document stays: the frame cannot open it in the viewer.
      return tag === 'link' || tag === 'image' || tag === 'use' ? dataUrl(ctx, from, value) : undefined;
    case 'srcset':
      return srcset(ctx, from, value);
    case 'style':
      return css(ctx, from, value, false);
  }
  return undefined;
}

async function dataUrl(ctx: Ctx, from: string, ref: string): Promise<string | undefined> {
  const file = bundleFile(ctx.bundle, from, ref);
  if (!file) return undefined;
  return `data:${file.mime || 'application/octet-stream'};base64,${base64(await ctx.read(file))}`;
}

/** Each candidate's address, found as the server's scan finds it (a comma inside a data: URL is not a separator). */
async function srcset(ctx: Ctx, from: string, value: string): Promise<string> {
  let out = '';
  let start = 0;
  for (const match of value.matchAll(/[^\s,]\S*,(?=\s|$)|[^\s,]\S*(?:\s+[^,]*)?/g)) {
    const url = match[0].split(/\s/, 1)[0]!.replace(/,+$/, '');
    const next = await dataUrl(ctx, from, url);
    if (next === undefined) continue;
    out += value.slice(start, match.index) + next;
    start = match.index + url.length;
  }
  return out + value.slice(start);
}

const CSS =
  /\/\*[\s\S]*?\*\/|@import\s+(?:url\(\s*)?(?:"([^"]*)"|'([^']*)'|([^\s)'";]+))\s*\)?([^;]*);|url\(\s*(?:"([^"]*)"|'([^']*)'|([^\s)'"]+))\s*\)/gi;

/**
 * Styles of the file at `from` with url() of the group's files as data: URLs; `imports`: an @import of
 * a stylesheet of the group is its text in place (one level), else it stays.
 */
async function css(ctx: Ctx, from: string, text: string, imports: boolean): Promise<string> {
  let out = '';
  let start = 0;
  for (const match of text.matchAll(CSS)) {
    const [whole, d1, s1, b1, media, d2, s2, b2] = match;
    let next: string | undefined;
    if (whole.startsWith('@')) {
      const file = imports ? bundleFile(ctx.bundle, from, (d1 ?? s1 ?? b1)!) : undefined;
      if (file && /css/.test(file.mime)) {
        const inner = await css(ctx, file.path, decode(await ctx.read(file)), false);
        next = media?.trim() ? `@media ${media.trim()}{${inner}}` : inner;
      }
    } else if (!whole.startsWith('/*')) {
      const url = await dataUrl(ctx, from, (d2 ?? s2 ?? b2)!);
      if (url) next = `url("${url}")`;
    }
    if (next === undefined) continue;
    out += text.slice(start, match.index) + next;
    start = match.index + whole.length;
  }
  return out + text.slice(start);
}

/** The few entities an address in an attribute is written with. */
function entities(value: string): string {
  return value.replace(/&(amp|quot|#39|apos|lt|gt);/g, (_, name: string) =>
    name === 'amp' ? '&' : name === 'quot' ? '"' : name === 'lt' ? '<' : name === 'gt' ? '>' : "'",
  );
}

function decode(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

function base64(bytes: Uint8Array): string {
  let binary = '';
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
}
