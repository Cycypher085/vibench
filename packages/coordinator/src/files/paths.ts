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
