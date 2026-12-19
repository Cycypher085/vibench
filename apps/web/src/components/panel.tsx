import { cn } from 'cn';
import { type ReactNode, useLayoutEffect, useRef } from 'react';
import { matchPath, useLocation, useNavigate, type NavigateOptions } from 'react-router';
import { useConnectionLevel } from '@/app/connection-signal-context.ts';
import { useInterfacePaths } from '@/app/interface.ts';
import { CoordinatorMenu } from '@/features/deck/DeckHeader.tsx';
import { v1 } from '@/app/paths.ts';
import { ApiError } from '@/lib/api/client.ts';
import { privacyFault, providerErrorWords, startFault } from '@/lib/device-error.ts';
import { TOP_BAR } from '@/lib/feature-flags.ts';
import { WIDE_PAGE } from '@/lib/page-width.ts';
import { topBarFrame } from '@/lib/top-bar.ts';
import {
  AccountMenu,
  Breadcrumbs,
  type Crumb,
  HeaderSeam,
  HomeButton,
  PageNav,
  PhoneTitle,
  trailProject,
} from './app-header.tsx';
import { NewIssueButton } from '@/features/issue-form/NewIssueButton.tsx';
import { FaultBox } from './signals.tsx';

// The vocabulary of the signal panel, shared by every page. The lamps, plates and boxes are in
// signals.tsx, which the hosted shell uses without the app's runtime.

export {
  CautionBox,
  FaultBox,
  Lamp,
  type LampTone,
  Plate,
  type PlateTone,
  SignalMark,
} from './signals.tsx';

/** A latching push button for a yes/no setting: it stays pressed in while on. */
export function LatchButton({
  id,
  on,
  onChange,
  disabled,
}: {
  id?: string;
  on: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={cn(
        'inline-flex h-11 min-w-16 shrink-0 items-center justify-center rounded-md border px-3 text-sm font-bold tracking-[0.08em] transition-[box-shadow,background-color,color] duration-150 ease-out outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
        on
          ? 'border-foreground bg-pressed text-foreground shadow-[inset_0_3px_0_oklch(0_0_0/0.14)]'
          : 'border-input bg-secondary text-secondary-foreground shadow-[inset_0_-2px_0_color-mix(in_oklch,var(--input)_70%,transparent)]',
      )}
    >
      {on ? '开' : '关'}
    </button>
  );
}

/**
 * The number of a version (V2) on a small black plate, the way the question card numbers its
 * questions: it leads the title of whatever it numbers.
 */
export function VersionMark({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        'inline-grid h-5 min-w-5 shrink-0 place-items-center rounded-sm bg-plate px-1 align-[0.0625rem] text-xs leading-none font-bold text-plate-ink tabular',
        className,
      )}
    >
      {children}
    </span>
  );
}

/** What an entry that took the place of the app's first entry carries: there is no trail behind it either. */
const NO_TRAIL = { noTrail: true };

/** Whether an entry of the app lies behind this one. Not behind the first one, nor behind one that replaced it. */
function hasTrail(location: { key: string; state: unknown }): boolean {
  if (location.key === 'default') return false;
  return (location.state as { noTrail?: unknown } | null)?.noTrail !== true;
}

/** Back retraces the trail; fallback options apply only when there is no trail. */
export function useBack(fallback: string, fallbackOptions?: NavigateOptions): () => void {
  const navigate = useNavigate();
  const location = useLocation();
  return () => {
    if (hasTrail(location)) navigate(-1);
    else navigate(fallback, fallbackOptions);
  };
}

/**
 * What a link needs to take this entry's place instead of adding one after it (another version of
 * the plan on the review page): back then leaves the page the way it would have from here.
 */
export function useInPlace(): { replace: true; state: typeof NO_TRAIL | undefined } {
  const location = useLocation();
  return { replace: true, state: hasTrail(location) ? undefined : NO_TRAIL };
}

/**
 * The strip at the top of every page but the login page and the Workbench: on the left the trail of
 * where the page is (`crumbs`, see app-header.tsx); on the right the ＋ of a new issue (but on the new
 * issue page itself), then the way home, the Workbench and the projects, and the menu, the ＋ and the
 * house within a phone's thumb reach. No back button, no status plate: the page shows its own.
 * `below` hangs a second strip under it that stays with it (the plan review's actions); `wide` lets
 * it span a page wider than the column. `phoneTitle`: the page has no header of its own, so on a
 * phone its title is a line at its top.
 */
export function TopBar({
  crumbs,
  below,
  wide = false,
  full = false,
  phoneTitle = false,
  phoneTrail = false,
}: {
  crumbs: Crumb[];
  below?: ReactNode;
  wide?: boolean;
  /** The page fills the window (the issue page, its session page): the bar runs from edge to edge with it. */
  full?: boolean;
  phoneTitle?: boolean;
  /** On a phone the trail is written out on one line (`Breadcrumbs`' `phoneTrail`): the issue page. */
  phoneTrail?: boolean;
}) {
  const { pathname } = useLocation();
  const level = useConnectionLevel();
  const header = useTopBarHeight();
  const frame = topBarFrame({ mode: TOP_BAR, full, wide, depth: crumbs.length });
  const project = trailProject(crumbs);
  // Matched on the address, so that the stand-in bar while the page loads has it right too.
  const signalBox = useInterfacePaths() === v1;
  const newIssuePage = matchPath(NEW_ISSUE_ROUTE, pathname) !== null;
  return (
    <>
      {/* A full page's own container already sits below the banners: the bar is at its top. */}
      <header
        ref={header}
        data-top-bar
        className={cn(
          'sticky z-30 border-b bg-background pt-[env(safe-area-inset-top)]',
          // The connection in trouble colours the edge and changes nothing's size.
          level === 'danger' ? 'border-danger' : level === 'caution' ? 'border-hand' : 'border-panel-edge',
          full ? 'top-0' : 'top-[var(--top-banners-height,0px)]',
        )}
      >
        <div className={cn('mx-auto flex h-13 w-full items-center gap-1.5', frame.padding, frame.width)}>
          <Breadcrumbs crumbs={crumbs} phoneTitle={phoneTitle} phoneTrail={phoneTrail} />
          {signalBox && !newIssuePage && (
            <>
              <NewIssueButton projectId={project} variant="icon" className="sm:hidden" />
              <NewIssueButton projectId={project} variant="bar" compact={frame.compact} className="max-sm:hidden" />
              <HeaderSeam className="max-sm:hidden" />
            </>
          )}
          {/* A trail of three levels and more does not fit beside the buttons' names in a narrow bar. */}
          <HomeButton labelled compact={frame.compact} />
          {signalBox ? (
            <>
              <PageNav compact={frame.compact} />
              <AccountMenu variant="page" />
            </>
          ) : <CoordinatorMenu />}
        </div>
        {below}
      </header>
      <PhoneTitle crumbs={crumbs} phoneTitle={phoneTitle} />
    </>
  );
}

/** The bar's height as it is (`--top-bar-height`): the connection's notices float under it. */
function useTopBarHeight() {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const bar = ref.current;
    if (!bar) return;
    const update = () => document.documentElement.style.setProperty('--top-bar-height', `${bar.offsetHeight}px`);
    const observer = new ResizeObserver(update);
    observer.observe(bar);
    update();
    return () => {
      observer.disconnect();
      document.documentElement.style.removeProperty('--top-bar-height');
    };
  }, []);
  return ref;
}

/** The new issue page's route, which has no ＋ of its own in the top bar. */
const NEW_ISSUE_ROUTE = v1.newIssue(':projectId');

export { WIDE_PAGE };

/** The page's column; `wide`: as wide as the home page, for a page of lists (the TopBar's `wide` goes with it). */
export function Page({
  children,
  className,
  wide = false,
}: {
  children: ReactNode;
  className?: string;
  wide?: boolean;
}) {
  return (
    <main className={cn('mx-auto w-full px-4 pt-4 pb-16', wide ? WIDE_PAGE : 'max-w-2xl', className)}>{children}</main>
  );
}

/**
 * A failed request as a fault box: the server's message, its code, and the raw detail. A command
 * macOS privacy held on the device (409 privacy_*) says it as the editing page does instead: which
 * device (`device`, its name; 设备 when not known), waiting or refused, what to do (`retry`: how to
 * try again there, said after 再), and the locations it is held at, in Chinese.
 */
export function ApiFault({
  error,
  title,
  device,
  retry = '试一次',
  children,
}: {
  error: unknown;
  title?: string;
  device?: string;
  retry?: string;
  children?: ReactNode;
}) {
  const known = error instanceof ApiError ? error : undefined;
  if (known?.code === 'project_not_git')
    return <FaultBox title={title ?? '不能单独开会话'} code={known.code} detail={known.message}>{children}</FaultBox>;
  if (known && providerErrorWords(known.code)) {
    const fault = startFault(known, device, retry);
    return (
      <FaultBox title={title ? `${title}：${fault.reason}` : fault.reason} code={known.code}>
        <p className="w-full text-sm leading-relaxed">{fault.note}</p>
        {children}
      </FaultBox>
    );
  }
  const privacy = known && privacyFault(known, device, retry);
  if (privacy)
    return (
      <FaultBox title={title ? `${title}：${privacy.title}` : privacy.title} code={known.code} detail={privacy.detail}>
        <p className="w-full text-sm leading-relaxed">{privacy.hint}</p>
        {children}
      </FaultBox>
    );
  return (
    <FaultBox
      title={title ?? known?.message ?? '出错了'}
      code={known?.code}
      detail={title ? (known?.detail ?? known?.message) : (known?.detail ?? (known ? undefined : String(error)))}
    >
      {children}
    </FaultBox>
  );
}

/** A loading placeholder shaped like the rows it stands for. */
export function RowsSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-2" aria-label="读取中">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="h-16 animate-pulse rounded-lg bg-muted" />
      ))}
    </div>
  );
}
