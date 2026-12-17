import type { Query } from '@tanstack/react-query';
import { VersionMismatchError } from '../api/client.ts';

/**
 * The query cache's onError: a read that failed on the versions writes nothing (api-version spec
 * 「失败不写缓存」). What the query held stays, as it was, marked to be read again once the versions
 * are equal; the page and the drafts on it stay as they are under the notice. A first read has
 * nothing to keep and shows its failure.
 */
export function keepDataOnVersionError(error: unknown, query: Query<unknown, unknown, unknown, readonly unknown[]>): void {
  if (!(error instanceof VersionMismatchError) || query.state.data === undefined) return;
  query.setState({ status: 'success', error: null, fetchFailureCount: 0, fetchFailureReason: null, isInvalidated: true });
}
