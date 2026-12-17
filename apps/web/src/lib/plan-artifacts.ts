import type { Element, ElementContent, Root } from 'hast';
import type { FileRef, IssueItem, IssueItemVersion } from './api/types.ts';
import { namesPath } from './attention-report.ts';
import { fileKind } from './files.ts';
import { isLocalHref } from './links.ts';

// The artifacts a plan names (kb/plans/2026-11-14-plan-artifact-links/): a plan the Reporter handed
// in often points at the design pages of the same report, by a link relative to the plan's own file
// or by a path in inline code. The review page finds those of the issue's artifacts (and only those:
// no attachment, no other file, no other issue's) and opens them where they are named, at the version
// the plan meant: the one that was the artifact's latest when this version of the plan came, which
// the server recorded on it (`IssueItemVersion.artifactVersions`).
//
// Naming is decided once, on the syntax tree (`rehypePlanArtifacts`): the components that draw a
// link or inline code only read the mark it left. The embedded previews (inline-preview.md) are put
// in by the same plugin, after the block a mark is in.

/** What a reference is matched against: where the plan's file is, and the issue's artifacts. */
export interface ArtifactScope {
  /** The plan's file, absolute; relative paths are tried from its directory first. */
  planFilePath: string | undefined;
  artifacts: IssueItem[];
}

/** The issue's artifacts out of its items: the plan and the attachments are never named. */
export function artifactsOf(items: IssueItem[] | undefined): IssueItem[] {
  return (items ?? []).filter((item) => item.type === 'artifact');
}

const UTF8 = new TextDecoder();

/** %XX sequences as the bytes they stand for; whatever is not one stays as written. Never throws. */
function decodePercent(text: string): string {
  return text.replace(/(?:%[0-9a-f]{2})+/gi, (run) =>
    UTF8.decode(Uint8Array.from(run.slice(1).split('%'), (hex) => Number.parseInt(hex, 16))),
  );
}

/** A path without `.`, `..` and doubled slashes; a relative one keeps the `..` that lead out of it. */
function normalized(path: string): string {
  const absolute = path.startsWith('/');
  const parts: string[] = [];
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue;
    if (part !== '..') parts.push(part);
    else if (parts.length > 0 && parts.at(-1) !== '..') parts.pop();
    else if (!absolute) parts.push('..');
  }
  return `${absolute ? '/' : ''}${parts.join('/')}`;
}

/** The artifacts with a version whose file was at a path `text` names (`namesPath`). */
function named(text: string, artifacts: IssueItem[]): IssueItem[] {
  return artifacts.filter((item) =>
    item.versions.some((version) => version.file?.path != null && namesPath(text, version.file.path)),
  );
}

/**
 * The artifact a link's address (`link`) or the text of inline code (`code`) names. A link with a
 * scheme, `//host` or `#anchor` is not looked at (undefined). A link's path is taken without its
 * `?…` and `#…` and URI-decoded; inline code is a path as it stands. An absolute path is compared as
 * it is. A relative one is tried from the plan's directory first, then as the end of an artifact's
 * path (after a `/`: inline code is often written from the repository's root), unless it leads out
 * of where it starts (`../`). An artifact is named when any of its versions was at that path, and
 * only when it is the one artifact named. Not named: a link is `elsewhere` (a path Vibench cannot
 * open), inline code is not looked at.
 */
export function artifactTarget(
  text: string,
  kind: 'link' | 'code',
  { planFilePath, artifacts }: ArtifactScope,
): IssueItem | 'elsewhere' | undefined {
  if (kind === 'link' && !isLocalHref(text)) return undefined;
  const miss = kind === 'link' ? 'elsewhere' : undefined;
  const written = kind === 'link' ? decodePercent(text.replace(/[?#].*$/s, '')) : text;
  if (written === '' || written.endsWith('/')) return miss;
  const path = normalized(written);
  const tries = path.startsWith('/')
    ? [path]
    : [
        ...(planFilePath?.startsWith('/') ? [normalized(`${planFilePath}/../${path}`)] : []),
        ...(path === '' || path.startsWith('..') ? [] : [path]),
      ];
  for (const tried of tries) {
    const found = named(tried, artifacts);
    if (found.length > 0) return found.length === 1 ? found[0] : miss;
  }
  return miss;
}

/** The version of an artifact a plan's version opens, and how it stands to the artifact's latest. */
export interface BoundVersion {
  version: IssueItemVersion;
  /** The version the plan recorded is gone (its session was deleted): `version` is the latest instead. */
  deleted: boolean;
  /** The number of the artifact's latest version. */
  latest: number;
}

/**
 * The version of `item` a plan's version means, by what it recorded (`artifactVersions`): the
 * recorded one while it is there; the latest, marked `deleted`, when it is gone; the latest when
 * nothing is recorded for the artifact (it came after the plan) or at all (a plan from before the
 * record was kept). undefined for an artifact without a version.
 */
export function boundVersion(item: IssueItem, recorded: Record<string, string> | undefined): BoundVersion | undefined {
  const latest = item.versions.reduce<IssueItemVersion | undefined>(
    (newest, version) => (newest && newest.version > version.version ? newest : version),
    undefined,
  );
  if (!latest) return undefined;
  const id = recorded?.[item.id];
  const held = id === undefined ? latest : item.versions.find((version) => version.id === id);
  return { version: held ?? latest, deleted: held === undefined, latest: latest.version };
}

/** What the page says when the version opened is not simply the artifact's latest one, if anything. */
export function boundNotice(bound: BoundVersion): { kind: 'newer' | 'deleted'; text: string } | undefined {
  if (bound.deleted) return { kind: 'deleted', text: 'plan 引用的版本已删除，打开的是最新版' };
  if (bound.version.version === bound.latest) return undefined;
  return { kind: 'newer', text: `plan 引用的是第 ${bound.version.version} 版，已有第 ${bound.latest} 版` };
}

/**
 * What an embedded preview says after the artifact's name: the version it shows, and when that is not
 * simply the latest, why (the same two cases as `boundNotice`, in fewer words).
 */
export function embedVersionLine(bound: BoundVersion): string {
  const shown = `第 ${bound.version.version} 版`;
  if (bound.deleted) return `${shown} · 原版本已删除，显示最新版`;
  return bound.version.version === bound.latest ? shown : `${shown} · 已有第 ${bound.latest} 版`;
}

/** An artifact's versions as the files the viewer steps through, oldest first, each saying which version it is. */
export function artifactFiles(item: IssueItem): FileRef[] {
  return [...item.versions]
    .sort((a, b) => a.version - b.version)
    .flatMap(({ file, version }) =>
      file
        ? [
            {
              id: file.id,
              name: item.name ?? '',
              mime: file.mime,
              size: file.size,
              stored: file.stored,
              deviceId: file.deviceId,
              path: file.path,
              artifact: { itemId: item.id, version },
            },
          ]
        : [],
    );
}

/**
 * What of the artifacts decides how the plan is drawn: which there are, where their versions were,
 * and what kind of file the latest is (a tag for the viewer and one that downloads are different
 * elements). A new version at the same path does not change it. The page marks the plan again and
 * makes a new annotation library when it does change: the text nodes the marks sat on are replaced.
 */
export function artifactsKey(artifacts: IssueItem[]): string {
  const parts = artifacts.map((item) => {
    const paths = new Set(item.versions.flatMap((version) => (version.file?.path == null ? [] : [version.file.path])));
    const latest = boundVersion(item, undefined)?.version.file?.mime ?? '';
    return JSON.stringify([item.id, [...paths].sort(), latest]);
  });
  return parts.sort().join('\n');
}

/** What a link of the plan that is a path, but of no artifact of the issue, says on hover or a press. */
export const NOT_AN_ARTIFACT_HINT = '不是这个 Issue 现有的产物，Vibench 打不开';

/** The attribute a named link or inline code carries: the artifact's item id. */
export const ARTIFACT_MARK = 'data-artifact';

/** The element an embedded preview is put in the tree as: `<artifact-embed data-artifact="<item id>">`, no children. */
export const ARTIFACT_EMBED = 'artifact-embed';

/** What the plugin is given: the scope, and whether it also puts in the previews. */
export interface PlanArtifactOptions extends ArtifactScope {
  /** Also put an ARTIFACT_EMBED element after the block that first names each artifact that can be embedded. */
  embeds?: boolean;
}

/** A marked element, the artifact it names and the elements it is in, outermost first. */
interface Reference {
  item: IssueItem;
  within: Element[];
}

/**
 * The rehype plugin that marks what names an artifact: a link by its address, and inline code by its
 * text when it is neither in a code block nor in a link (a link whose words are inline code is one
 * reference, the link's). The mark is `data-artifact="<item id>"`.
 *
 * With `embeds`, it also puts an ARTIFACT_EMBED element, carrying the same mark, after the block
 * each artifact is first named in; several named in one block follow it in their order. Only for an
 * artifact whose latest version is an image (an SVG too) or an HTML page (`embeddable`). The block
 * and the place:
 * - a paragraph or a heading (in a loose list's item and in a quote too): after it;
 * - a table: after the whole table;
 * - an item of a tight list (its words are the item's own children): inside the item, before the
 *   first list nested in it, at the item's end without one;
 * - anything else: after the outermost element it is in.
 * No text is added or moved: what the annotations count stays as it was.
 */
export function rehypePlanArtifacts(options: PlanArtifactOptions): (tree: Root) => void {
  const references: Reference[] = [];
  const mark = (element: Element, text: string, kind: 'link' | 'code', within: Element[]) => {
    const target = artifactTarget(text, kind, options);
    if (!target || target === 'elsewhere') return;
    element.properties.dataArtifact = target.id;
    references.push({ item: target, within: [...within] });
  };
  const walk = (nodes: ElementContent[] | Root['children'], inLink: boolean, within: Element[]) => {
    for (const node of nodes) {
      if (node.type !== 'element' || node.tagName === 'pre') continue;
      if (node.tagName === 'a' && typeof node.properties.href === 'string') mark(node, node.properties.href, 'link', within);
      else if (node.tagName === 'code' && !inLink) mark(node, textOf(node), 'code', within);
      within.push(node);
      walk(node.children, inLink || node.tagName === 'a', within);
      within.pop();
    }
  };
  return (tree) => {
    if (options.artifacts.length === 0) return;
    references.length = 0;
    walk(tree.children, false, []);
    if (options.embeds) embed(tree, references);
  };
}

/** Whether an artifact gets a preview in the plan: its latest version is an image or an HTML page. */
function embeddable(item: IssueItem): boolean {
  const kind = fileKind(boundVersion(item, undefined)?.version.file?.mime ?? '');
  return kind === 'image' || kind === 'page';
}

const BLOCKS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'li']);

/** Puts each embeddable artifact's preview after the block of its first reference (in the tree's order). */
function embed(tree: Root, references: Reference[]): void {
  const done = new Set<string>();
  /** The last thing put after a block: the next one of the same block goes after it. */
  const last = new Map<Element, Element>();
  for (const { item, within } of references) {
    if (done.has(item.id) || !embeddable(item) || within.length === 0) continue;
    done.add(item.id);
    const preview: Element = { type: 'element', tagName: ARTIFACT_EMBED, properties: { dataArtifact: item.id }, children: [] };
    const at = within.findLastIndex((element) => BLOCKS.has(element.tagName));
    const block = within[Math.max(at, 0)]!;
    if (at >= 0 && block.tagName === 'li') {
      const nested = block.children.findIndex((child) => child.type === 'element' && (child.tagName === 'ul' || child.tagName === 'ol'));
      block.children.splice(nested < 0 ? block.children.length : nested, 0, preview);
      continue;
    }
    const siblings: Array<ElementContent | Root['children'][number]> = at > 0 ? within[at - 1]!.children : tree.children;
    siblings.splice(siblings.indexOf(last.get(block) ?? block) + 1, 0, preview);
    last.set(block, preview);
  }
}

/** The text an element holds. */
function textOf(element: Element): string {
  return element.children
    .map((child) => (child.type === 'text' ? child.value : child.type === 'element' ? textOf(child) : ''))
    .join('');
}
