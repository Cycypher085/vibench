import { ChevronRight, Flag } from 'lucide-react';
import type { ReactNode } from 'react';
import './lists.css';

export function Fold({ open, toggle, children }: { open: boolean; toggle: () => void; children: ReactNode }) {
  return (
    <button className="dk-list-fold" type="button" aria-expanded={open} onClick={toggle}>
      {children}
      <ChevronRight aria-hidden size={12} />
    </button>
  );
}

export function RowContent({
  icon,
  title,
  detail,
  time,
  project,
}: {
  icon: string;
  title: ReactNode;
  detail: ReactNode;
  time: string;
  project: string | null;
}) {
  return (
    <>
      <span className="ico" aria-hidden>
        {icon === 'flag' ? (
          <Flag className="amber" size={16} fill="currentColor" />
        ) : (
          <span className={'si si-' + icon} />
        )}
      </span>
      <span className="main">
        <span className="t1">{title}</span>
        <span className="t2">{detail}</span>
      </span>
      {(time || project) && (
        <span className="tm">
          {time}
          {project && <span title={project}>{project}</span>}
        </span>
      )}
    </>
  );
}
