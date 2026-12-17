import {
  Bot,
  ChevronRight,
  ClipboardCheck,
  FileSearch,
  GitCompareArrows,
  GitMerge,
  ListChecks,
  type LucideIcon,
  Palette,
  Play,
  RotateCcw,
  ScrollText,
  Search,
  StickyNote,
} from 'lucide-react';
import { type ReactNode, useId } from 'react';
import { Link } from 'react-router';
import { Plate } from '@/components/panel.tsx';

/** Each prompt's mark in the list, as the mockup draws them; a prompt the list does not know gets the prompts' own. */
const PROMPT_ICONS: Record<string, LucideIcon> = {
  planning: ListChecks,
  design: Palette,
  execute: Play,
  review: FileSearch,
  verification: ClipboardCheck,
  rework: RotateCcw,
  merge: GitMerge,
  rebase: GitCompareArrows,
  session_note: StickyNote,
  reporter: Search,
};

export function promptIcon(key: string): LucideIcon {
  return PROMPT_ICONS[key] ?? ScrollText;
}

/** The small plate beside a row's title: 已修改 ink, 默认 and 内置 faint. */
export function RowPlate({ children, tone }: { children: ReactNode; tone: 'ink' | 'faint' }) {
  return (
    <Plate tone={tone} className="h-5 px-1.5 text-[0.6875rem]">
      {children}
    </Plate>
  );
}

/**
 * One row of the prompts list, a prompt or a session template, the whole row a link to its page: the
 * mark at the left, the title with its plate (`plate`) and, at the right, when it was changed
 * (`when`); under them what it is for, cut to a line, and the setting the prompt brings (`setting`);
 * a chevron at the right.
 */
export function ListRow({
  to,
  icon: Icon,
  title,
  plate,
  when,
  line,
  setting,
}: {
  to: string;
  icon: LucideIcon;
  title: string;
  plate?: ReactNode;
  when?: string;
  line: ReactNode;
  setting?: ReactNode;
}) {
  const id = useId();
  // Named by its title; the plate, the time, what it is for and the setting describe it.
  const described = [plate && 'plate', when && 'when', 'line', setting && 'setting']
    .filter(Boolean)
    .map((part) => `${id}-${part}`)
    .join(' ');
  return (
    <li className="border-b border-rule last:border-b-0">
      <Link
        to={to}
        aria-labelledby={`${id}-title`}
        aria-describedby={described}
        className="grid grid-cols-[1.25rem_minmax(0,1fr)_1rem] items-start gap-x-3 gap-y-1 px-3.5 py-3 transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset active:bg-accent"
      >
        <Icon className="mt-1 size-4 text-muted-foreground" aria-hidden />
        <div className="min-w-0 space-y-1">
          <div className="flex min-w-0 items-center gap-2">
            <span id={`${id}-title`} className="min-w-0 truncate font-bold">
              {title}
            </span>
            {plate && (
              <span id={`${id}-plate`} className="flex shrink-0 items-center gap-2">
                {plate}
              </span>
            )}
            {when && (
              <span id={`${id}-when`} className="ml-auto shrink-0 pl-1 text-xs text-muted-foreground">
                {when}
              </span>
            )}
          </div>
          <p id={`${id}-line`} className="truncate text-[0.8125rem] text-muted-foreground">
            {line}
          </p>
          {setting && (
            <p id={`${id}-setting`} className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
              <Bot className="size-3 shrink-0" aria-hidden />
              <span className="min-w-0 truncate">{setting}</span>
            </p>
          )}
        </div>
        <ChevronRight className="mt-1 size-4 text-muted-foreground" aria-hidden />
      </Link>
    </li>
  );
}
