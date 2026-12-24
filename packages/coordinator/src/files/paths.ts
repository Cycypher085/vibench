// POSIX paths of a device, without node:path (the package's boundary): a path as a Worker wrote it,
// made absolute against its directory or the device's home, with `.`, `..` and repeated slashes folded.

export interface PathBase {
  /** The directory a relative path is against: absolute. */
  cwd: string;
  /** The device's $HOME, for `~/`; none: such a path is not resolved. */
  home?: string;
}

/** The absolute, normalized path; null for nothing, the root alone, or `~/` without a home. */
export function resolvePath(path: string, base: PathBase): string | null {
  if (!path) return null;
  let absolute: string;
  if (path === '~' || path.startsWith('~/')) {
    if (base.home === undefined) return null;
    absolute = base.home + '/' + path.slice(1);
  } else absolute = path.startsWith('/') ? path : base.cwd + '/' + path;
  const parts: string[] = [];
  for (const segment of absolute.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') parts.pop();
    else parts.push(segment);
  }
  return parts.length ? '/' + parts.join('/') : null;
}

/** The last segment of a path. */
export function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** Lexical check only. The main file path has already been resolved on the device's path base. */
export function insideFileDirectory(main: string, reference: string): boolean {
  return artifactRelativePath(main, main, reference) !== null;
}

/** Resolve a link against the document containing it, scoped to the main document's directory. */
export function artifactRelativePath(main: string, source: string, reference: string): string | null {
  const root = main.slice(0, main.lastIndexOf('/') + 1);
  const resolved = resolvePath(reference, { cwd: source.slice(0, source.lastIndexOf('/') + 1) });
  return resolved?.startsWith(root) ? resolved.slice(root.length) : null;
}
