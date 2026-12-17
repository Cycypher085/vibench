import { useEffect, useState } from 'react';
import { CoordinatorFrame } from './CoordinatorFrame.tsx';

/** How long the code may take before the stand-in says that it is loading. */
const QUIET_MS = 300;

/**
 * The stand-in of the Coordinator pages while their code is fetched: their own frame, empty,
 * with no TopBar. It is part of the main chunk, so it takes nothing of theirs, coordinator.css included.
 */
export function CoordinatorLoading() {
  return (
    <CoordinatorFrame>
      <Waiting />
    </CoordinatorFrame>
  );
}

function Waiting() {
  const [overdue, setOverdue] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setOverdue(true), QUIET_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <main data-slot="coordinator-loading" className="grid h-full place-items-center">
      <p role="status" className="text-sm text-muted-foreground">
        {overdue && <span className="animate-in fade-in duration-300">正在加载…</span>}
      </p>
    </main>
  );
}
