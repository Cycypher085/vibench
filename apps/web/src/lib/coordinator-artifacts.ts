import type { CoordinatorArtifact, CoordinatorQuestion } from './api/types.ts';
import { fileKind } from './files.ts';
import { dayLabel } from './format.ts';

// The Artifacts of a Coordinator as the page lists them
// (kb/plans/2026-12-16-artifact-versions-and-storage/artifact-versions.md). Every submission is a
// snapshot of its own, a version: A5-1, then A5-2 when the same path is submitted again, whichever
// Worker does. A file is one path: before versions each submission took a new number, and those are one
// file too. Order goes by `entry`, when each was submitted, never by number.

export type ArtifactKind = 'page' | 'doc' | 'image' | 'diff' | 'text' | 'other';

/** The headings of the groups by type, in the order they are listed. */
export const KIND_WORDS: Record<ArtifactKind, string> = {
  page: '页面',
  doc: '文档',
  image: '图片',
  diff: 'diff',
  text: '文本',
  other: '其他',
};

const KINDS = Object.keys(KIND_WORDS) as ArtifactKind[];

/** What an Artifact is, by its type: a page, a document (Markdown), an image, a diff, a text, or anything else. */
export function artifactKind(mime: string): ArtifactKind {
  const type = mime.split(';')[0]!.trim();
  if (type === 'text/markdown') return 'doc';
  if (type === 'text/x-diff') return 'diff';
  const kind = fileKind(mime);
  return kind === 'pdf' ? 'other' : kind;
}

type ArtifactKey = Pick<CoordinatorArtifact, 'n' | 'version'>;

/** The ID of one version, `A5-2`: how it is written everywhere but the left column, where `A5` is the file. */
export const artifactId = ({ n, version }: ArtifactKey) => `A${n}-${version}`;

/** An Artifact's ID as written; `version` null when it names none. Null for anything else. */
export function parseArtifactId(id: string): { n: number; version: number | null } | null {
  const match = /^A([1-9]\d*)(?:-([1-9]\d*))?$/.exec(id);
  return match && { n: Number(match[1]), version: match[2] ? Number(match[2]) : null };
}

/** Every Artifact ID in a text, at the boundaries packages/coordinator/src/components/artifacts.ts reads them by. */
export function artifactIdsIn(text: string): string[] {
  return text.match(/(?<![\p{L}\p{N}_-])A[1-9]\d*(?:-[1-9]\d*)?(?![\p{L}\p{N}_-])/gu) ?? [];
}

/** What an ID in someone's words names: `A5` is the latest A5, in an old message too. */
export function namedArtifact(id: string, list: readonly CoordinatorArtifact[]): CoordinatorArtifact | undefined {
  const key = parseArtifactId(id);
  if (!key) return undefined;
  const same = list.filter(({ n }) => n === key.n);
  if (key.version !== null) return same.find(({ version }) => version === key.version);
  return same.reduce<CoordinatorArtifact | undefined>((a, b) => (a && a.version > b.version ? a : b), undefined);
}

/** An ID a record holds, written in full: a bare one is from before versions, when each had only its first. */
export function storedId(id: string): string {
  const key = parseArtifactId(id);
  return key ? artifactId({ n: key.n, version: key.version ?? 1 }) : id;
}

/** The Artifact a record holds the ID of. */
export function storedArtifact(id: string, list: readonly CoordinatorArtifact[]): CoordinatorArtifact | undefined {
  return namedArtifact(storedId(id), list);
}

const newestFirst = (a: CoordinatorArtifact, b: CoordinatorArtifact) => b.entry - a.entry;

/** Every version of this file, the latest first. */
export function versionsOf({ path }: CoordinatorArtifact, list: readonly CoordinatorArtifact[]): CoordinatorArtifact[] {
  return list.filter((each) => each.path === path).sort(newestFirst);
}

/** The latest version of this file, when it is another one; null when this is. */
export function newerThan(artifact: CoordinatorArtifact, list: readonly CoordinatorArtifact[]) {
  const [latest] = versionsOf(artifact, list);
  return latest && latest.entry > artifact.entry ? latest : null;
}

/** One row of the left column: a file, its versions with the latest first. */
export interface ArtifactFile {
  versions: CoordinatorArtifact[];
}

/** The files, the last submitted first. */
export function artifactFiles(list: readonly CoordinatorArtifact[]): ArtifactFile[] {
  const files = new Map<string, ArtifactFile>();
  for (const artifact of [...list].sort(newestFirst)) {
    const file = files.get(artifact.path);
    if (file) file.versions.push(artifact);
    else files.set(artifact.path, { versions: [artifact] });
  }
  return [...files.values()];
}

/** A Coordinator's contents are cleared together: until a new one is submitted, nothing of any file is left. */
export function allCleared(list: readonly CoordinatorArtifact[]): boolean {
  return list.length > 0 && list.every(({ clearedAt }) => clearedAt !== null);
}

export interface ArtifactGroup {
  /** The day, type or latest submitting Worker; null when there is one group by time, which needs no heading. */
  label: string | null;
  rows: ArtifactFile[];
}

/**
 * What the left column draws. By time: the first `limit` rows (null for all), under their days when
 * they span more than one. By type: every row, under its type; a limit would hide whole types.
 * `rest`: how many files are not shown.
 */
export function artifactGroups(
  rows: readonly ArtifactFile[],
  { by, now, limit }: { by: 'time' | 'type' | 'worker'; now: Date; limit: number | null },
): { groups: ArtifactGroup[]; rest: number } {
  if (by === 'worker') {
    const grouped = Map.groupBy(rows, (row) => row.versions[0]!.worker);
    return { groups: Array.from(grouped, ([label, rows]) => ({ label, rows })), rest: 0 };
  }
  if (by === 'type') {
    const groups = KINDS.map((kind) => ({
      label: KIND_WORDS[kind],
      rows: rows.filter((row) => artifactKind(row.versions[0]!.mime) === kind),
    }));
    return { groups: groups.filter((group) => group.rows.length > 0), rest: 0 };
  }
  const shown = limit === null ? rows : rows.slice(0, limit);
  const groups: ArtifactGroup[] = [];
  for (const row of shown) {
    const label = dayLabel(new Date(row.versions[0]!.createdAt), now);
    const last = groups.at(-1);
    if (last?.label === label) last.rows.push(row);
    else groups.push({ label, rows: [row] });
  }
  if (groups.length === 1) groups[0]!.label = null;
  return { groups, rest: rows.length - shown.length };
}

/**
 * What the viewer steps through: each file of `among` (every file, without) once, as its latest version there,
 * and in the place of the file opened the version that was.
 */
export function viewGroup(
  list: readonly CoordinatorArtifact[],
  opened: CoordinatorArtifact,
  among: readonly CoordinatorArtifact[] = [...list].sort(newestFirst),
): CoordinatorArtifact[] {
  const group = new Map<string, CoordinatorArtifact>();
  for (const each of among) {
    const held = group.get(each.path);
    if (!held || each.entry > held.entry) group.set(each.path, each);
  }
  return [...group.set(opened.path, opened).values()];
}

/**
 * The files a group of Questions is asked with. One version of each, the latest, but for what the Questions
 * write out: those versions, all of them. Only names in the Questions themselves promote an image.
 */
export function questionFiles(questions: readonly CoordinatorQuestion[], list: readonly CoordinatorArtifact[]) {
  const words = questions.flatMap((q) => [q.question, q.impact, ...q.options.flatMap((o) => [o.name, o.description])]);
  const written = new Set(artifactIdsIn(words.join('\n')));
  // The Server already pinned a bare `A5` to the version it was asked with.
  const named = (a: CoordinatorArtifact) => written.has(artifactId(a)) || written.has(`A${a.n}`);
  const given = new Set(questions.flatMap((q) => q.materials).map((id) => storedArtifact(id, list)));
  const materials = [...given].filter((a) => a !== undefined);
  const files = materials.filter((a) => {
    const same = materials.filter(({ path }) => path === a.path);
    return same.some(named) ? named(a) : !newerThan(a, same);
  });
  const main = files.filter((a) => named(a) || ['page', 'doc'].includes(artifactKind(a.mime)));
  if (!main.length && files[0]) main.push(files[0]);
  const rest = files.filter((a) => !main.includes(a));
  const unit = rest.every((a) => artifactKind(a.mime) === 'image') ? '张图' : '个文件';
  return { main: main.map(artifactId), rest: rest.map(artifactId), label: '另有 ' + rest.length + ' ' + unit };
}
