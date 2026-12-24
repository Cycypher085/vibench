import type { artifactSubmitted } from '@vibench/prompts';
import type { Ctx } from '../context.ts';
import type { AcceptancePage } from '../types.ts';
import { PLAN_DIRECTORY } from './acceptance-page.ts';
import { artifactRelativePath, baseName } from './paths.ts';
import { localReferences } from './references.ts';

interface FileSnapshot {
  path: string;
  name: string;
  bytes: Uint8Array;
  size: number;
  sha256: string;
  /** When it last changed on the device. */
  modifiedAt: string;
}

type Skipped = NonNullable<Parameters<typeof artifactSubmitted>[3]>;
/** Why one file could not be taken. */
type Reason = Exclude<Skipped[number]['reason'], 'outside' | 'too_many'>;
export interface Snapshot extends FileSnapshot {
  /** What it says when it is an acceptance page or a plan page. */
  page?: AcceptancePage;
  /** Of a plan page: how many files its plan references are among `files`, and which are not. */
  plan?: { included: number; skipped: Skipped };
  files: FileSnapshot[];
  skipped: Skipped;
  bundleSize: number;
  bundleSha256: string | null;
}

function references(file: FileSnapshot) {
  if (!/\.(html?|md|markdown|css)$/i.test(file.name) || file.bytes.includes(0)) return [];
  return localReferences(file.name, new TextDecoder().decode(file.bytes));
}

/** Another file of a version, read within what the limits leave; or why it was not. */
async function readMember(
  ctx: Ctx,
  deviceId: string,
  deadline: number,
  path: string,
  maxBytes: number,
): Promise<Omit<FileSnapshot, 'path' | 'name'> | Reason> {
  const deadlineMs = deadline - Date.parse(ctx.now());
  if (deadlineMs <= 0) return 'timeout';
  const result = await ctx.files
    .readFile(deviceId, path, { maxBytes, deadlineMs })
    .catch(() => ({ ok: false, error: { code: 'unreadable' } }) as const);
  if (result.ok) return result.value;
  const { code } = result.error;
  return code === 'path_not_found' ||
    code === 'not_a_file' ||
    code === 'changed' ||
    code === 'timeout' ||
    code === 'too_large'
    ? code
    : 'unreadable';
}

async function digest(main: FileSnapshot, files: FileSnapshot[]) {
  const members = files.map(({ path, sha256 }) => [path, sha256]);
  const data = JSON.stringify([main.sha256, members]);
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Read direct links first, then links from those documents. All paths are relative to the main file.
 * named: the files next to it to take along, by their literal names, instead of what it links to. beside: what the
 * version has already, which counts towards the limits.
 */
export async function readBundle(
  ctx: Ctx,
  deviceId: string,
  deadline: number,
  main: FileSnapshot,
  { named, beside }: { named?: readonly string[]; beside?: Snapshot } = {},
): Promise<Snapshot> {
  const files: FileSnapshot[] = [];
  const skipped: Skipped = [];
  const taken = beside ? beside.files.length + 1 : 0;
  let size = main.size + (beside?.bundleSize ?? 0);
  const root = main.path.slice(0, main.path.lastIndexOf('/') + 1);
  const seen = new Set([main.name]);
  const queue = named || /\.(html?|md|markdown)$/i.test(main.name) ? [main] : [];
  let limit: 'too_large' | 'too_many' | undefined;
  for (const source of queue) {
    for (const ref of source === main && named ? named : references(source)) {
      const path = named ? ref : artifactRelativePath(main.path, source.path, ref);
      if (path === null) {
        const dir = source.path.slice(root.length, source.path.lastIndexOf('/') + 1);
        skipped.push({ path: dir + ref, reason: 'outside' });
        continue;
      }
      if (seen.has(path)) continue;
      seen.add(path);
      const maxBytes = ctx.limits.artifactBundleMaxBytes - size;
      if (taken + files.length + 1 >= ctx.limits.artifactBundleMaxFiles) limit = 'too_many';
      if (maxBytes <= 0) limit = 'too_large';
      if (limit) {
        skipped.push({ path, reason: limit });
        continue;
      }
      const read = await readMember(ctx, deviceId, deadline, root + path, maxBytes);
      if (typeof read === 'string') {
        if (read === 'too_large') limit = read;
        skipped.push({ path: source === main ? ref : path, reason: read });
        continue;
      }
      const file = { ...read, name: baseName(path), path };
      files.push(file);
      size += file.size;
      if (source === main) queue.push({ ...file, path: root + path });
    }
  }
  return { ...main, files, skipped, bundleSize: size, bundleSha256: files.length ? await digest(main, files) : null };
}

/**
 * The plan of a plan page: read from its own place on the device, with the files it references, into the version of
 * the page. Without the plan itself there is no version; a file it references that cannot be taken is told, as with
 * any document.
 */
export async function readPlan(
  ctx: Ctx,
  deviceId: string,
  deadline: number,
  page: Snapshot,
  path: string,
): Promise<Snapshot | Reason> {
  const { artifactMaxBytes, artifactBundleMaxBytes, artifactBundleMaxFiles } = ctx.limits;
  const left = Math.min(artifactMaxBytes, artifactBundleMaxBytes - page.bundleSize);
  if (left <= 0 || page.files.length + 1 >= artifactBundleMaxFiles) return 'too_large';
  const read = await readMember(ctx, deviceId, deadline, path, left);
  if (typeof read === 'string') return read;
  const plan = { ...read, path, name: baseName(path) };
  const bundle = await readBundle(ctx, deviceId, deadline, plan, { beside: page });
  const files = [
    ...page.files,
    ...[{ ...plan, path: plan.name }, ...bundle.files].map((file) => ({ ...file, path: PLAN_DIRECTORY + file.path })),
  ];
  return {
    ...page,
    files,
    plan: { included: bundle.files.length, skipped: bundle.skipped },
    bundleSize: bundle.bundleSize,
    bundleSha256: await digest(page, files),
  };
}
