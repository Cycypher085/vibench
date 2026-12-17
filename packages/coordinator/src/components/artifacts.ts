import { and, desc, eq } from 'drizzle-orm';
import { refuse } from '../refusal.ts';
import type { Tx } from '../host.ts';
import { type ArtifactRow, crdArtifacts } from '../schema.ts';

// Artifacts (kb/plans/coordinator/artifacts.md): what Workers submitted, never changed. Written by
// submit_artifact (src/tools/artifact-tool.ts) through src/store.ts.

export const artifactId = (n: number, version: number | null) => 'A' + n + '-' + (version ?? 1);

const artifactPattern = /A([1-9]\d*)(?:-([1-9]\d*))?/;
const artifactKey = new RegExp('^' + artifactPattern.source + '$');
const boundary = String.raw`[\p{L}\p{N}_-]`;
const inText = new RegExp(`(?<!${boundary})${artifactPattern.source}(?!${boundary})`, 'gu');

/** Keep the accepted syntax visible in the MCP input schema as well as checking numeric bounds. */
export function withArtifactIds(other: RegExp) {
  return new RegExp('^(?:' + other.source + '|' + artifactPattern.source + ')$');
}

export function parseArtifactId(id: string) {
  const match = artifactKey.exec(id);
  if (!match) return undefined;
  const n = Number(match[1]);
  const version = match[2] ? Number(match[2]) : undefined;
  if (Number.isSafeInteger(n) && (version === undefined || Number.isSafeInteger(version))) return { n, version };
}

function artifactVersions(tx: Tx, id: string, n: number) {
  return tx
    .select()
    .from(crdArtifacts)
    .where(and(eq(crdArtifacts.coordinatorId, id), eq(crdArtifacts.n, n)))
    .orderBy(crdArtifacts.entry)
    .all();
}

export function artifactByFile(tx: Tx, id: string, fileId: string) {
  return tx
    .select()
    .from(crdArtifacts)
    .where(and(eq(crdArtifacts.coordinatorId, id), eq(crdArtifacts.fileId, fileId)))
    .get();
}

export function latestAtPath(tx: Tx, id: string, path: string) {
  return tx
    .select()
    .from(crdArtifacts)
    .where(and(eq(crdArtifacts.coordinatorId, id), eq(crdArtifacts.path, path)))
    .orderBy(desc(crdArtifacts.n), desc(crdArtifacts.version))
    .limit(1)
    .get();
}

/** Resolve tool input once. Stored IDs without a suffix always mean version one. */
export function resolveArtifact(tx: Tx, id: string, key: string) {
  const ref = parseArtifactId(key);
  if (!ref) return undefined;
  const rows = artifactVersions(tx, id, ref.n);
  const row = rows.find((a) => (a.version ?? 1) === ref.version);
  if (!row) refuse({ kind: 'missing_artifact', ref: key, versions: rows.map((a) => artifactId(a.n, a.version)) });
  return { row, versions: rows };
}

/** Render stored references unambiguously for an Agent, without rewriting any user text. */
export function displayArtifact(key: string) {
  const ref = parseArtifactId(key);
  return ref ? artifactId(ref.n, ref.version ?? 1) : key;
}

export function allArtifacts(tx: Tx, id: string): ArtifactRow[] {
  return tx.select().from(crdArtifacts).where(eq(crdArtifacts.coordinatorId, id)).orderBy(crdArtifacts.entry).all();
}

/** One row per path, ordered by its last submission, including legacy paths with multiple numbers. */
export function latestByPath<T extends { path: string }>(rows: T[]): T[] {
  const paths = new Map<string, T>();
  for (const row of rows) {
    paths.delete(row.path);
    paths.set(row.path, row);
  }
  return [...paths.values()];
}

export function recentArtifacts(tx: Tx, id: string, limit: number) {
  const latest = latestByPath(allArtifacts(tx, id));
  return { rows: latest.slice(-limit).reverse(), total: latest.length };
}

/** Build the indexes once for all questions in the overview. Entry order also breaks timestamp ties. */
export function questionMaterials(rows: ArtifactRow[]) {
  const key = (a: ArtifactRow) => artifactId(a.n, a.version);
  const byId = new Map(rows.map((a) => [key(a), a]));
  const byPath = Map.groupBy(rows, (a) => a.path);
  const byNumber = Map.groupBy(rows, (a) => a.n);

  return (sources: Set<string>, text: string, askedEntry: number) => {
    const before = (a: ArtifactRow) => a.entry < askedEntry;
    const paths = new Map<string, Set<string>>();
    for (const source of sources) {
      const row = byId.get(source);
      // A legacy turn may retain only its ID. Preserve that link even without the snapshot metadata.
      if (!row) paths.set(source, new Set([source]));
      else paths.set(row.path, new Set());
    }
    for (const match of text.matchAll(inText)) {
      const ref = parseArtifactId(match[0]);
      if (!ref) continue;
      const versions = byNumber.get(ref.n);
      const a =
        ref.version === undefined
          ? (versions?.findLast(before) ?? versions?.[0])
          : byId.get(artifactId(ref.n, ref.version));
      if (!a) continue;
      if (!paths.has(a.path)) paths.set(a.path, new Set());
      paths.get(a.path)!.add(key(a));
    }
    // A named version takes precedence over the source's implicit latest version.
    return [...paths].flatMap(([path, named]) => {
      const row = byPath.get(path)?.findLast(before);
      return named.size ? [...named] : row ? [key(row)] : [];
    });
  };
}
