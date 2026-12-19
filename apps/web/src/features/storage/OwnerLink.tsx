import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { middleLink } from '@/features/coordinator/window.ts';
import { paths, v1 } from '@/app/paths.ts';
import type { StorageOwner } from '@/lib/api/types.ts';

/** To the Coordinator's work page, or the Issue's: it has no address of its own in the new interface yet. */
export function OwnerLink({
  owner,
  className,
  title,
  children,
}: {
  owner: StorageOwner;
  className?: string;
  title?: string;
  children: ReactNode;
}) {
  const to = owner.kind === 'issue' ? v1.issue(owner.id) : paths.coordinator(owner.id);
  return (
    <Link to={to} className={className} title={title} onAuxClick={owner.kind === 'issue' ? undefined : middleLink}>
      {children}
    </Link>
  );
}
