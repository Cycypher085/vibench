import { useSessionClaudeBlocked } from '@/app/claude-guard.ts';
import { useMutation } from '@tanstack/react-query';
import { mutationKeys } from '@/lib/mutation-keys.ts';
import { cn } from 'cn';
import { ChevronLeft } from 'lucide-react';
import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { useIssueItems } from '@/app/queries.ts';
import { api, sync } from '@/app/runtime.ts';
import { useIssueCrumbs } from '@/components/app-header.tsx';
import { Plate, type PlateTone, TopBar, VersionMark, WIDE_PAGE } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { useMediaQuery } from '@/components/use-media-query.ts';
import { ARTIFACT_EMBED_ATTRIBUTE } from '@/features/artifact-embed/ArtifactEmbed.tsx';
import type { IssueItem, IssueItemVersion } from '@/lib/api/types.ts';
import { artifactsKey, artifactsOf } from '@/lib/plan-artifacts.ts';
import {
  EMPTY_REVIEW,
  isNotPending,
  type Plan,
  planPlate,
  type Review,
  reviewInput,
  type ShownView,
  versionLabel,
} from '@/lib/plan-review.ts';
import { AnnotationPanel, OverallComment } from './AnnotationList.tsx';
import { AnnotationPopup } from './AnnotationPopup.tsx';
import { PhoneSheet, type SheetState } from './PhoneSheet.tsx';
import { OPENS_ITSELF } from './PlanArtifactRefs.tsx';
import { PlanDocument, type PlanRefs } from './PlanDocument.tsx';
import { reviewActions } from './review-actions.ts';
import { ReviewNotices } from './ReviewNotices.tsx';
import { ReviewToolbar } from './ReviewToolbar.tsx';
import { usePlanAnnotator } from './use-plan-annotator.ts';
import { usePlanRemoval } from './use-plan-removal.tsx';
import { useReviewDraft } from './use-review-draft.ts';

/** From this width the annotations stand beside the plan; below it they open in a sheet from the bottom. */
const REVIEW_WIDE = '(min-width: 960px)';

/** The same, inside the Workbench: the pane's own width decides. */
const PANE_WIDE_PX = 800;

export type ReviewFrame = 'page' | 'pane';

export interface ReviewLinks {
  /** Where back goes, and where the review was opened from. */
  back: string;
  /** The address of another version of the same plan. */
  version: (number: number) => string;
}

/**
 * One version of a plan, to read and annotate: the plan rendered from its markdown, the user's
 * annotations marked on it and listed (beside it on a wide screen, in a sheet on a phone), and the
 * comment on it as a whole. While claude waits the review is saved as it is written and can be
 * sent to claude; afterwards the page is a record of what was sent.
 */
export function PlanReview({
  issueId,
  item,
  version,
  plan,
  view,
  frame = 'page',
  links,
  onExecute,
  onSent,
}: {
  issueId: string;
  /** The issue's plan: its other versions are one press away. */
  item: IssueItem;
  version: IssueItemVersion;
  /** The version's text, read on its own. */
  plan: Plan;
  view: ShownView;
  /**
   * page: the review page, under the top bar, scrolling the window. pane: inside the Workbench's
   * detail area, with its own header, scrolling its own containers.
   */
  frame?: ReviewFrame;
  /** Where back and the other versions go; the review page's own addresses when not given. */
  links?: ReviewLinks;
  /** Offers 执行 Plan while the version waits. */
  onExecute?: () => void;
  /** The review was sent to claude. */
  onSent?: () => void;
}) {
  const blocked = useSessionClaudeBlocked(version.sessionId);
  const pane = frame === 'pane';
  const paneRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLElement>(null);
  const paneWidth = useElementWidth(paneRef);
  const screenWide = useMediaQuery(REVIEW_WIDE);
  // In a pane it is the pane that has to be wide enough for the annotations beside the plan.
  const wide = pane ? paneWidth >= PANE_WIDE_PX : screenWide;
  const reviewed = { issueId, itemId: item.id, version: version.version };
  // A page opened while the plan waits keeps what was written on it, whatever happens to the plan.
  const [openedPending] = useState(view.kind === 'pending');
  const draft = useReviewDraft(reviewed, view.kind === 'pending' ? view.review : EMPTY_REVIEW);
  const pending = view.kind === 'pending';
  const [unplaced, setUnplaced] = useState<ReadonlySet<string>>(new Set());
  const [sheet, setSheet] = useState<SheetState | null>(null);

  // Another version is read from its top, wherever this one was left.
  useLayoutEffect(() => {
    if (pane) scrollRef.current?.scrollTo(0, 0);
    else window.scrollTo(0, 0);
  }, [pane]);

  const send = useMutation({
    mutationKey: mutationKeys.sessionAnswer(version.sessionId),
    mutationFn: () => api.revisePlan(issueId, item.id, version.version, reviewInput(draft.review)),
    onMutate: () => draft.stop(),
    onSuccess: (sent) => {
      sync.storeVersion(issueId, sent);
      onSent?.();
    },
    onError: (error) => {
      draft.resume();
      // The version no longer waits, and the page did not know: it reads how the version stands now.
      if (isNotPending(error)) sync.refreshIssueItems(issueId);
    },
  });
  const editable = pending && !send.isPending;
  // What was written here and did not get to the server stays on the page, though the version was sent back elsewhere.
  const unsent = send.isError || draft.save.kind === 'failed';
  const review = shownReview(view, openedPending ? draft.review : undefined, unsent);

  // The issue's artifacts the plan may name: from the items the page already holds, kept up by their pushes.
  const items = useIssueItems(issueId).data;
  const refs = useMemo<PlanRefs>(() => {
    const artifacts = artifactsOf(items);
    return { artifacts, recorded: version.artifactVersions, key: artifactsKey(artifacts) };
  }, [items, version.artifactVersions]);

  const annotator = usePlanAnnotator({
    // The marks are drawn again when what is shown changes from the draft to the record.
    text: `${view.kind === 'pending' || view.kind === 'revised' ? 'review' : view.kind}\n${plan.text}`,
    refsKey: refs.key,
    opensItself: OPENS_ITSELF,
    notText: `[${ARTIFACT_EMBED_ATTRIBUTE}]`,
    annotations: review.annotations,
    editable,
    onAnchored: (anchoring) => {
      setUnplaced(new Set(anchoring.unplaced));
      if (anchoring.changed && pending) draft.correct({ ...draft.review, annotations: anchoring.annotations });
    },
    onOpen: wide ? undefined : (id) => setSheet({ kind: 'view', id }),
  });

  // The phone's sheet is not there on a wide screen.
  useEffect(() => {
    if (wide) setSheet(null);
  }, [wide]);

  const actions = reviewActions(draft, annotator);
  const removal = usePlanRemoval(issueId, item, version, wide);
  const back = links?.back ?? v1.issue(issueId);
  const versionLink = links?.version ?? ((number: number) => v1.planReview(issueId, item.id, number));

  const document = (
    <PlanDocument issueId={issueId} plan={plan} refs={refs} containerRef={annotator.containerRef}>
      {annotator.popup && (
        <AnnotationPopup
          popup={annotator.popup}
          annotator={annotator}
          review={review}
          wide={wide}
          editable={editable}
          actions={actions}
          onCompose={(made) => setSheet({ kind: 'compose', draft: made })}
        />
      )}
    </PlanDocument>
  );
  const notices = (
    <ReviewNotices
      issueId={issueId}
      item={item}
      version={version}
      pending={pending}
      draft={draft}
      sendError={send.error}
      versionLink={versionLink}
      executeHere={onExecute !== undefined}
      removal={removal.feedback}
    />
  );
  const title = (
    <>
      <VersionMark className="mr-2">{versionLabel(version.version)}</VersionMark>
      {plan.title ?? 'Plan 审阅'}
    </>
  );
  const plate = <Plate tone={PLATE_TONE[view.kind] ?? 'unknown'}>{planPlate(view)}</Plate>;
  // On the review page the top bar's trail ends at the issue: the plan's own title leads the strip under it.
  const heading = (
    <>
      <h1 className="min-w-0 flex-1 truncate pb-0.5 text-[1.0625rem] font-bold tracking-[0.01em]">{title}</h1>
      <div className="shrink-0 pb-1">{plate}</div>
    </>
  );
  const toolbar = (
    <ReviewToolbar
      issueId={issueId}
      item={item}
      version={version}
      view={view}
      wide={wide}
      draft={draft}
      review={review}
      sending={send.isPending}
      blocked={blocked}
      onSend={() => { if (!blocked) send.mutate(); }}
      onList={() => setSheet({ kind: 'list' })}
      back={back}
      versionLink={versionLink}
      onExecute={onExecute}
      onDelete={removal.trigger}
      pane={pane}
      heading={pane ? undefined : heading}
    />
  );
  const aside = (
    <>
      <OverallComment value={review.comment} editable={editable} onChange={actions.comment} />
      <AnnotationPanel
        review={review}
        unplaced={unplaced}
        editable={editable}
        onJump={annotator.jumpTo}
        actions={actions}
      />
    </>
  );
  const phoneSheet = !wide && (
    <PhoneSheet
      sheet={sheet}
      review={review}
      unplaced={unplaced}
      editable={editable}
      actions={actions}
      onClose={(jumpTo) => {
        if (sheet?.kind === 'compose') annotator.drop(sheet.draft);
        setSheet(null);
        if (jumpTo) setTimeout(() => annotator.jumpTo(jumpTo), 200);
      }}
      onSaved={() => setSheet(null)}
    />
  );

  if (pane) {
    return (
      <div ref={paneRef} className="flex h-full min-h-0 flex-col bg-background" data-review-frame="pane">
        <header className="shrink-0 border-b border-panel-edge">
          <div className="flex h-13 items-center gap-1 px-2">
            <Button asChild variant="ghost" size="icon" aria-label="返回">
              <Link to={back}>
                <ChevronLeft className="size-5" />
              </Link>
            </Button>
            <h2 className="min-w-0 flex-1 truncate text-[1.0625rem] font-bold tracking-[0.01em]">{title}</h2>
            <div className="shrink-0 pr-2">{plate}</div>
          </div>
          {toolbar}
        </header>
        {/* One shape at every width: the plan's container must not be replaced, the annotator is bound to it. */}
        <div className={cn('grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)]', wide ? 'grid-cols-[minmax(0,1fr)_22rem]' : 'grid-cols-1')}>
          <main ref={scrollRef} className={cn('min-w-0 space-y-3 overflow-y-auto pb-16', wide ? 'px-6 pt-5' : 'px-4 pt-4')}>
            {notices}
            {document}
          </main>
          {wide && (
            <aside aria-label="批注和整体意见" className="min-h-0 space-y-4 overflow-y-auto border-l border-panel-edge px-4 pt-5 pb-8">
              {aside}
            </aside>
          )}
        </div>
        {phoneSheet}
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <ReviewTopBar issueId={issueId} wide={wide} below={toolbar} />
      {/* One shape at every width, as in the pane: the plan's container must not be replaced, the annotator
          is bound to it (KI-89). Narrow, the column of a page (`Page`); wide, the annotations beside it. */}
      <div
        className={cn(
          'mx-auto grid w-full pb-16',
          wide ? cn('grid-cols-[minmax(0,1fr)_22rem] gap-6 px-6 pt-5', WIDE_PAGE) : 'max-w-2xl grid-cols-1 px-4 pt-4',
        )}
      >
        <main className="min-w-0 space-y-3">
          {notices}
          {document}
        </main>
        {wide && (
          <aside
            aria-label="批注和整体意见"
            className="sticky top-[calc(10.25rem+env(safe-area-inset-top))] max-h-[calc(100dvh-11.5rem-env(safe-area-inset-top))] space-y-4 self-start overflow-y-auto pr-1 pb-4"
          >
            {aside}
          </aside>
        )}
      </div>
      {phoneSheet}
    </div>
  );
}

/** The review page's top bar: the trail ends at the issue the plan is reviewed under, and links back to it. */
function ReviewTopBar({ issueId, wide, below }: { issueId: string; wide: boolean; below: ReactNode }) {
  return <TopBar wide={wide} crumbs={useIssueCrumbs(issueId)} below={below} />;
}

const PLATE_TONE: Partial<Record<ShownView['kind'], PlateTone>> = {
  pending: 'ink',
  revised: 'ink',
  executed: 'ink',
  cancelled: 'faint',
};

/**
 * What is shown: the draft while it is written, then what was sent; a void plan keeps what was
 * written. `unsent`: what was written here did not get to the server (a save or the sending was
 * turned down), so a version sent back from elsewhere keeps showing it rather than what was sent.
 */
function shownReview(view: ShownView, written: Review | undefined, unsent: boolean): Review {
  switch (view.kind) {
    case 'pending':
      return written ?? view.review;
    case 'revised':
      return unsent && written ? written : view.review;
    case 'cancelled':
      return written ?? view.review;
    default:
      return EMPTY_REVIEW;
  }
}

/** The width of an element, followed as it changes; 0 until it is laid out. */
function useElementWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    setWidth(element.getBoundingClientRect().width);
    const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}
