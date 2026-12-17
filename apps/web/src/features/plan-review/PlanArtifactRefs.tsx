import { cn } from 'cn';
import { type ComponentProps, createContext, type KeyboardEvent, type ReactNode, useContext } from 'react';
import type { Components, ExtraProps } from 'react-markdown';
import { DEAD_LINK_ATTRIBUTE, DeadLink } from '@/components/DeadLink.tsx';
import { KindIcon } from '@/features/attachments/AttachmentStrip.tsx';
import { FileChip, PATH } from '@/features/files/FileChip.tsx';
import { opensInViewer } from '@/features/files/FileViewer.tsx';
import { ExternalLink } from '@/features/timeline/parts.tsx';
import type { FileRef, IssueItem } from '@/lib/api/types.ts';
import { fileKind } from '@/lib/files.ts';
import { isLocalHref } from '@/lib/links.ts';
import { ARTIFACT_MARK, type BoundVersion, boundNotice, NOT_AN_ARTIFACT_HINT } from '@/lib/plan-artifacts.ts';

// What a plan's links and inline code are drawn as on the review page
// (kb/plans/2026-11-14-plan-artifact-links/artifact-links.md). The rehype plugin
// (`rehypePlanArtifacts`) marked the ones that name an artifact of the issue; the components here
// only read the mark. They are defined once, here: react-markdown mounts the whole plan again when
// it is given another component, so what they need comes through a context.

/** An artifact as a version of the plan names it: the version it opens, as the file the viewer shows. */
export interface NamedArtifact {
  item: IssueItem;
  bound: BoundVersion;
  file: FileRef;
}

/** The artifacts the plan on the page can name, and the viewer that opens them. */
export interface PlanArtifacts {
  issueId: string;
  /** The artifact of an item id; undefined when the issue has none of that id (any more). */
  find: (itemId: string) => NamedArtifact | undefined;
  /** Opens the viewer at the version the plan means. */
  open: (itemId: string) => void;
}

export const PlanArtifactsContext = createContext<PlanArtifacts | undefined>(undefined);

const ARTIFACT_TAG_ATTRIBUTE = 'data-artifact-ref';

/**
 * What in the plan's text opens something of its own on a press (an artifact's tag, a link that
 * says why it does not open): the annotator does not open the annotation marked over it then.
 */
export const OPENS_ITSELF = `[${ARTIFACT_TAG_ATTRIBUTE}], [${DEAD_LINK_ATTRIBUTE}]`;

type Marked = ExtraProps & { [ARTIFACT_MARK]?: string };

/** The artifact a marked element names, while the issue has it. */
function useNamed(itemId: string | undefined): { held: PlanArtifacts; named: NamedArtifact } | undefined {
  const held = useContext(PlanArtifactsContext);
  const named = itemId === undefined ? undefined : held?.find(itemId);
  return held && named ? { held, named } : undefined;
}

/**
 * A link of the plan: an artifact's tag when it names one; words that say Vibench cannot open them
 * when it is any other path; a link in a new tab otherwise.
 */
function PlanLink({ node: _, [ARTIFACT_MARK]: itemId, ...props }: ComponentProps<'a'> & Marked) {
  const found = useNamed(itemId);
  if (found) return <ArtifactTag {...found}>{props.children}</ArtifactTag>;
  if (isLocalHref(props.href ?? '')) return <DeadLink hint={NOT_AN_ARTIFACT_HINT}>{props.children}</DeadLink>;
  return <ExternalLink {...props} />;
}

/** Inline code of the plan: an artifact's tag around it when it is the path of one. */
function PlanCode({ node: _, [ARTIFACT_MARK]: itemId, ...props }: ComponentProps<'code'> & Marked) {
  const found = useNamed(itemId);
  const code = <code {...props} />;
  return found ? <ArtifactTag {...found}>{code}</ArtifactTag> : code;
}

/** Given to `Markdown` for a plan under review. */
export const PLAN_COMPONENTS: Components = { a: PlanLink, code: PlanCode };

/**
 * A tag's shape on top of `PATH`'s: room at its start for the icon (the icon's width and the gap
 * `PATH` leaves after it), which `ICON` lays over that room instead of standing it in the line. An
 * icon standing in the line is left at the end of one line when the words go to the next: a line may
 * turn after it whatever follows, and WebKit (the iPhone) turns there inside `nowrap` and past a
 * word joiner made by CSS too. No line turns between a tag's padding and its first character.
 */
const TAG = cn(PATH, 'relative pl-4.5');

/**
 * The icon over the tag's room: one line of the tag's font, as high as the font itself, starting
 * where the tag's first line does, so the icon sits on the baseline where `PATH` set it in the line.
 * A button (`DownloadTile`) is a block of the page's lines, and the icon's line is as high as those.
 */
const ICON = 'absolute top-0 left-0 leading-[normal] [button>&]:leading-[inherit]';

/**
 * An artifact named in the plan: the words as they were written (`children`, never changed: the
 * annotation offsets count their text), the file's icon before them (`TAG`, `ICON`: it never
 * leaves their first character), underlined like a path in 待你处理. What the viewer shows opens
 * there, at the version the plan means; a small dot after the words says the artifact has a newer
 * one, the whole sentence on hover and in the viewer. The tag is
 * a span, not a button: its words stay text that can be selected from their middle (a long press on
 * a phone) to annotate them, and a press that ends a selection opens nothing. A PDF opens in a new
 * tab and anything else downloads, as `FileChip` does it.
 */
function ArtifactTag({ held, named, children }: { held: PlanArtifacts; named: NamedArtifact; children: ReactNode }) {
  const { item, bound, file } = named;
  const notice = boundNotice(bound);
  const marks = { [ARTIFACT_TAG_ATTRIBUTE]: item.id };
  const body = (
    <>
      <span className={ICON}>
        <KindIcon kind={fileKind(file.mime)} />
      </span>
      {children}
      {notice?.kind === 'newer' && (
        // The dot stays on the line of the last character: a word joiner made by CSS before it,
        // and no line turns inside the two. No text in the page: nothing for the annotation
        // offsets to count.
        <span className="whitespace-nowrap before:content-['\2060']">
          <span
            role="img"
            aria-label={notice.text}
            data-artifact-newer
            className="mr-0.5 ml-1 inline-block size-1.5 rounded-full bg-hand align-[0.3em]"
          />
        </span>
      )}
    </>
  );
  if (!opensInViewer(file))
    return (
      <span {...marks} title={notice?.text}>
        <FileChip issueId={held.issueId} file={file} onOpen={() => undefined} label={`查看 ${file.name}`} className={TAG}>
          {body}
        </FileChip>
      </span>
    );
  const keys = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    held.open(item.id);
  };
  return (
    <span
      {...marks}
      role="button"
      tabIndex={0}
      title={notice?.text}
      // A press that ends a selection is the user selecting the words, not opening the file.
      onClick={() => document.getSelection()?.isCollapsed !== false && held.open(item.id)}
      onKeyDown={keys}
      className={cn(TAG, 'mx-0.5 cursor-pointer rounded-xs')}
    >
      {body}
    </span>
  );
}
