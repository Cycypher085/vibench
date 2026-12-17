import type { PageSize } from '@vibench/connection/artifact-page';
import { cn } from 'cn';
import {
  type CSSProperties,
  type ReactNode,
  type Ref,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { ExtraProps } from 'react-markdown';
import { api, artifacts } from '@/app/runtime.ts';
import { useMediaQuery } from '@/components/use-media-query.ts';
import { KindIcon } from '@/features/attachments/AttachmentStrip.tsx';
import { opensInViewer, useStanding } from '@/features/files/FileViewer.tsx';
import { DownloadButton, SandboxedEmbed, usePreview } from '@/features/files/hosted-files.tsx';
import { NOT_ANNOTATABLE_CLASS } from '@/features/plan-review/annotation-library.ts';
import { type NamedArtifact, PlanArtifactsContext } from '@/features/plan-review/PlanArtifactRefs.tsx';
import type { FileRef } from '@/lib/api/types.ts';
import {
  EMBED_FIRST_SCREEN_LINE,
  embedBlocked,
  type EmbedProblem,
  embedProblemLine,
  previewProblem,
} from '@/lib/embed-problem.ts';
import {
  converge,
  EMBED_START,
  type EmbedSize,
  framedPageSize,
  rememberedFirstScreen,
  rememberedSize,
  rememberSize,
  startSizing,
} from '@/lib/embed-size.ts';
import { boxHeight, cutOff, embedCap, type EmbedGeometry, fit } from '@/lib/embed-viewport.ts';
import { fileKind } from '@/lib/files.ts';
import { ARTIFACT_MARK, embedVersionLine } from '@/lib/plan-artifacts.ts';
import { EmbedViewport } from './EmbedViewport.tsx';
import { EmbedBox, EmbedFrame, EmbedStage, OpenTool } from './frame.tsx';

// An artifact shown where a plan first names it (kb/plans/2026-11-14-plan-artifact-links/
// inline-preview.md; kb/docs/web/workbench.md「审阅页」): an image, an SVG or an HTML page, at the
// version the plan means, in a card as wide as the plan's text. The rehype plugin
// (`rehypePlanArtifacts`, `embeds`) decided where; this draws it.
//
// - The card's head says the artifact's name and which version this is (`embedVersionLine`); its
//   buttons are at the right corner. Under it the box: as high as the content at fit-width, half a
//   screen at most (`boxHeight`); while nothing is measured, that most, so the box only ever gets
//   lower once. A size measured is remembered by the file's id (lib/embed-size.ts): scrolled away
//   and back, or the plan opened again, the box is at once as high as it was.
// - An HTML page is a frame laid out 1280 wide that takes no pointer and never scrolls; it grows to
//   the size the page reports (`converge`). On the Mac's own page the frame points at `?view=embed`
//   and the report is the frame's own message; on the hosted page the text is read through the
//   tunnel and run on the sandbox site, whose shell passes the report on (SandboxedEmbed). The
//   page's scripts run; nothing in it can be pressed. A page whose size follows its viewport (a
//   first screen of `100vh`) has no frame that holds all of it: it stays in the 1280 × 800 it began
//   in, and a line under the box says that this is its first screen only. An image is an <img> at
//   its natural size (on the hosted page read through the tunnel, an SVG drawn into a PNG).
// - Two shapes. A pointer that is a mouse: EmbedViewport, where the reader zooms and pans. A touch
//   screen (`(pointer: coarse)`): a thumbnail at fit-width that only opens the viewer; a finger
//   across it scrolls the plan, and a page longer than the box fades out at its bottom.
// - The content is mounted only within a screen of what is seen and taken out two screens away
//   (the hosted page's read is let go with it): a plan naming many pages does not run them all.
// - What cannot be shown (the file gone, its device offline, too big, the sandbox not opening) is one
//   line saying why, and 放大查看 stays: trying again and downloading are the viewer's.
// - The whole card is `not-annotatable`: selecting the plan's text skips it, and the text the
//   annotation offsets count is the same with and without it.

/** What marks a preview's card, with the artifact's item id: the annotator takes a press in one for a press outside the plan's text (`notText`). */
export const ARTIFACT_EMBED_ATTRIBUTE = 'data-artifact-embed';

/** Which shape a preview takes: the phone's thumbnail when the main pointer is a finger. */
const TOUCH_FIRST = '(pointer: coarse)';

type Marked = ExtraProps & { [ARTIFACT_MARK]?: string };

/**
 * The element the plugin put in (`<artifact-embed data-artifact="…">`), drawn. Nothing when the
 * issue no longer has the artifact, or when the version the plan means is neither an image nor a
 * page: the plugin goes by the artifact's latest version, which may be of another kind.
 */
export function ArtifactEmbed({ [ARTIFACT_MARK]: itemId }: Marked) {
  const held = useContext(PlanArtifactsContext);
  const named = itemId === undefined ? undefined : held?.find(itemId);
  if (!held || !named) return null;
  const kind = fileKind(named.file.mime);
  if (kind !== 'image' && kind !== 'page') return null;
  // Another version is another file: everything about the last one goes.
  return (
    <EmbedCard
      key={named.file.id}
      issueId={held.issueId}
      named={named}
      kind={kind}
      onOpen={() => held.open(named.item.id)}
    />
  );
}

function EmbedCard({
  issueId,
  named,
  kind,
  onOpen,
}: {
  issueId: string;
  named: NamedArtifact;
  kind: 'image' | 'page';
  onOpen: () => void;
}) {
  const { item, bound, file } = named;
  const access = artifacts.access;
  const hosted = access.kind === 'tunnel';
  const thumbnail = useMediaQuery(TOUCH_FIRST);
  const { standing } = useStanding(issueId, file);
  /** What the content said it could not do, once it was mounted. */
  const [failed, setFailed] = useState<EmbedProblem>();
  const [content, setContent] = useState(() => rememberedSize(file.id));
  /** What is shown is only the first screen of a page that follows its viewport. */
  const [firstScreen, setFirstScreen] = useState(() => rememberedFirstScreen(file.id));
  /** The content has something to show: until then a placeholder lies over it. */
  const [ready, setReady] = useState(false);
  // Once: on an iPhone the window's height changes as Safari's bars fold away, and every box would follow it mid-scroll.
  const [cap] = useState(() => embedCap(window.innerHeight));
  const [card, setCard] = useState<HTMLDivElement | null>(null);
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const width = useWidth(box);
  const near = useNear(card);

  const measured = useCallback(
    (size: EmbedSize, first = false) => {
      rememberSize(file.id, size, first);
      setContent((held) => (held && held.w === size.w && held.h === size.h ? held : size));
      setFirstScreen(first);
    },
    [file.id],
  );
  const shown = useCallback(() => setReady(true), []);
  // Taken out, the content has to load again before there is anything to see; what failed is tried again then.
  useEffect(() => {
    if (near) return;
    setReady(false);
    setFailed(undefined);
  }, [near]);

  const problem =
    embedBlocked(file, standing, { hosted, sandbox: access.kind === 'tunnel' && access.sandbox !== undefined }) ?? failed;
  const marks = { [ARTIFACT_EMBED_ATTRIBUTE]: item.id, 'data-embed-shape': thumbnail ? 'thumbnail' : 'viewport' };
  const head = (
    <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-xs leading-5">
      <span className="flex min-w-0 max-w-full items-baseline font-mono font-bold [&_svg]:mr-1 [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:self-center [&_svg]:text-muted-foreground">
        <KindIcon kind={kind} />
        <span className="truncate" title={file.name}>
          {file.name}
        </span>
      </span>
      <span data-embed-version className="text-muted-foreground tabular">
        {embedVersionLine(bound)}
        {standing === 'changed' && ' · 交上之后改过'}
      </span>
    </p>
  );
  const open = opensInViewer(file);
  const wrap = cn(NOT_ANNOTATABLE_CLASS, 'my-[0.7em] block');

  if (problem)
    return (
      <div className={wrap}>
        <EmbedFrame
          {...marks}
          ref={setCard}
          role="group"
          aria-label={`${file.name} 的预览`}
          head={head}
          tools={
            open ? (
              <OpenTool name={file.name} onOpen={onOpen} />
            ) : (
              hosted && <DownloadButton file={file} url={api.fileUrl(issueId, file.id)} />
            )
          }
        >
          <p data-embed-problem={problem} className="px-2.5 py-2 text-[0.8125rem] text-muted-foreground">
            {embedProblemLine(problem)}
          </p>
        </EmbedFrame>
      </div>
    );

  const height = boxHeight(content, width, cap);
  const geometry: EmbedGeometry = { box: { w: width, h: height }, content: content ?? EMBED_START };
  const canvas =
    near && standing !== 'reading' ? (
      kind === 'page' ? (
        <PageCanvas issueId={issueId} file={file} onContent={measured} onShown={shown} onFailed={setFailed} />
      ) : (
        <ImageCanvas issueId={issueId} file={file} onContent={measured} onShown={shown} onFailed={setFailed} />
      )
    ) : null;
  const cover = !ready && <div aria-label="读取中" data-embed-loading className="absolute inset-0 animate-pulse bg-muted" />;
  const note = firstScreen && (
    <p data-embed-first-screen className="border-t border-input px-2.5 py-1.5 text-[0.8125rem] text-muted-foreground">
      {EMBED_FIRST_SCREEN_LINE}
    </p>
  );
  return (
    <div className={wrap}>
      {thumbnail ? (
        <EmbedFrame
          {...marks}
          ref={setCard}
          role="group"
          aria-label={`${file.name} 的预览`}
          head={head}
          tools={<OpenTool name={file.name} onOpen={onOpen} />}
        >
          <Thumbnail
            boxRef={setBox}
            geometry={geometry}
            cut={firstScreen || cutOff(content, width, cap)}
            cover={cover}
            onOpen={onOpen}
          >
            {canvas}
          </Thumbnail>
          {note}
        </EmbedFrame>
      ) : (
        <EmbedViewport
          {...marks}
          ref={setCard}
          boxRef={setBox}
          geometry={geometry}
          name={file.name}
          head={head}
          cover={cover}
          note={note}
          onOpen={onOpen}
        >
          {canvas}
        </EmbedViewport>
      )}
    </div>
  );
}

/**
 * The phone's shape: the content at fit-width, from its top, and nothing else. The whole box opens
 * the viewer, as 放大查看 at the card's corner does (which is the one a keyboard and a screen reader
 * reach). A finger across it scrolls the plan: nothing here takes the touch. Content higher than the
 * box, and a page of which only the first screen is here, fades out at the bottom (`cut`), so it
 * reads as going on.
 */
function Thumbnail({
  boxRef,
  geometry,
  cut,
  cover,
  onOpen,
  children,
}: {
  boxRef: Ref<HTMLDivElement>;
  geometry: EmbedGeometry;
  cut: boolean;
  cover: ReactNode;
  onOpen: () => void;
  children: ReactNode;
}) {
  return (
    <EmbedBox ref={boxRef} height={geometry.box.h} onClick={onOpen} className="cursor-pointer touch-pan-y">
      <EmbedStage view={fit(geometry)}>{children}</EmbedStage>
      {cover}
      {cut && (
        <div
          aria-hidden
          data-embed-fade
          className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-linear-to-b from-transparent to-card"
        />
      )}
    </EmbedBox>
  );
}

interface CanvasProps {
  issueId: string;
  file: FileRef;
  /** The content's size, each time it is known anew; `firstScreen`: of a page, only its first screen (`EmbedSizing.firstScreen`). */
  onContent: (size: EmbedSize, firstScreen?: boolean) => void;
  /** There is something to see. */
  onShown: () => void;
  onFailed: (problem: EmbedProblem) => void;
}

/** What every frame of a page is: no pointer, no focus, no rim, white under a page that sets no ground. */
const FRAME = 'pointer-events-none block max-w-none border-0 bg-white';

/**
 * An HTML page at its own size: a frame as large as `converge` makes it from what the page reports
 * (never smaller again), inside a box that cuts it to the page's content, which may be lower than
 * the frame (a page shorter than 800). Mounted again, the frame is measured anew from 1280 × 800
 * while the content keeps the size remembered, so for a moment the frame may be the lower of the two.
 * A page found to follow its viewport stays at 1280 × 800, and is not measured again when mounted again.
 */
function PageCanvas({ issueId, file, onContent, onShown, onFailed }: CanvasProps) {
  const [sizing, setSizing] = useState(() => startSizing(rememberedSize(file.id), rememberedFirstScreen(file.id)));
  const report = useCallback((size: PageSize) => {
    const now = performance.now();
    setSizing((held) => converge(held, size, now));
  }, []);
  const { frame, content, firstScreen } = sizing;
  useEffect(() => {
    if (content) onContent(content, firstScreen);
  }, [content, firstScreen, onContent]);
  const access = artifacts.access;
  const seen = content ?? frame;
  const style: CSSProperties = { width: frame.w, height: frame.h };
  return (
    <div data-embed-canvas="page" className="overflow-hidden bg-white" style={{ width: seen.w, height: seen.h }}>
      {access.kind !== 'tunnel' ? (
        <FramedPage src={api.embedUrl(issueId, file.id)} name={file.name} style={style} onSize={report} onShown={onShown} />
      ) : (
        access.sandbox && (
          <SandboxedEmbed
            file={file}
            url={api.fileUrl(issueId, file.id)}
            sandbox={access.sandbox}
            style={style}
            onSize={report}
            onShown={onShown}
            onFailed={(reason) => onFailed(reason === 'sandbox' ? 'sandbox_failed' : previewProblem(reason))}
          />
        )
      )}
    </div>
  );
}

/**
 * The Mac's own page: the frame points at the server's `?view=embed` (the page with the measuring
 * script at its end), at an opaque origin: its scripts run, and reach neither this page nor the
 * API. Only the sizes its own window reports are read (`framedPageSize`). It never scrolls: a page
 * the frame stopped following is cut at the frame's edge.
 */
function FramedPage({
  src,
  name,
  style,
  onSize,
  onShown,
}: {
  src: string;
  name: string;
  style: CSSProperties;
  onSize: (size: PageSize) => void;
  onShown: () => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  // From before the frame can load: the page reports once per size, the first time as it loads.
  useLayoutEffect(() => {
    const listen = (event: MessageEvent) => {
      const size = framedPageSize(event, frame.current?.contentWindow);
      if (size) onSize(size);
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, [onSize]);
  return (
    <iframe
      ref={frame}
      title={`${name} 的预览`}
      src={src}
      sandbox="allow-scripts"
      scrolling="no"
      tabIndex={-1}
      onLoad={onShown}
      style={style}
      className={FRAME}
    />
  );
}

/** An image at its natural size; on the hosted page read through the tunnel first (an SVG comes as a PNG drawn from it). */
function ImageCanvas({ issueId, file, onContent, onShown, onFailed }: CanvasProps) {
  const url = api.fileUrl(issueId, file.id);
  const picture = (src: string) => (
    <Picture src={src} file={file} onContent={onContent} onShown={onShown} onFailed={() => onFailed('failed')} />
  );
  if (artifacts.access.kind !== 'tunnel') return picture(url);
  return <TunnelPicture url={url} mime={file.mime} onFailed={onFailed} picture={picture} />;
}

function TunnelPicture({
  url,
  mime,
  onFailed,
  picture,
}: {
  url: string;
  mime: string;
  onFailed: (problem: EmbedProblem) => void;
  picture: (src: string) => ReactNode;
}) {
  const preview = usePreview(url, 'image', mime);
  const reason = preview.status === 'error' ? preview.reason : undefined;
  useEffect(() => {
    if (reason) onFailed(previewProblem(reason));
  }, [reason, onFailed]);
  return preview.status === 'ready' ? picture(preview.value) : null;
}

/**
 * The image itself, laid out at its natural size once that is known (remembered, or as it loads);
 * an SVG that names no size of its own is given the frame a page starts in.
 */
function Picture({
  src,
  file,
  onContent,
  onShown,
  onFailed,
}: {
  src: string;
  file: FileRef;
  onContent: (size: EmbedSize) => void;
  onShown: () => void;
  onFailed: () => void;
}) {
  const [size, setSize] = useState(() => rememberedSize(file.id));
  return (
    <img
      src={src}
      alt={file.name}
      draggable={false}
      data-embed-canvas="image"
      onLoad={(event) => {
        const { naturalWidth: w, naturalHeight: h } = event.currentTarget;
        const natural = w > 0 && h > 0 ? { w, h } : EMBED_START;
        setSize(natural);
        onContent(natural);
        onShown();
      }}
      onError={onFailed}
      style={size ? { width: size.w, height: size.h } : { visibility: 'hidden' }}
      className="block max-w-none"
    />
  );
}

/** An element's inner width, followed as it changes; 0 until it is there and laid out. */
function useWidth(element: HTMLElement | null): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!element) return;
    setWidth(element.clientWidth);
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return width;
}

/**
 * Whether an element is near what is seen: from when it comes within one screen of it, until it is
 * more than two screens away. "Seen" is what scrolls it: the pane it is in (the Workbench, the
 * issue page) or the window.
 */
function useNear(element: HTMLElement | null): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!element) return;
    const root = scroller(element);
    const within = new IntersectionObserver((entries) => entries.at(-1)!.isIntersecting && setNear(true), {
      root,
      rootMargin: '100% 0px',
    });
    const beyond = new IntersectionObserver((entries) => !entries.at(-1)!.isIntersecting && setNear(false), {
      root,
      rootMargin: '200% 0px',
    });
    within.observe(element);
    beyond.observe(element);
    return () => {
      within.disconnect();
      beyond.disconnect();
    };
  }, [element]);
  return near;
}

/** The element that scrolls `element`; null when the window does. A margin around what is seen only counts on this one. */
function scroller(element: HTMLElement): HTMLElement | null {
  for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    const { overflowY } = getComputedStyle(parent);
    if (overflowY === 'auto' || overflowY === 'scroll') return parent;
  }
  return null;
}
