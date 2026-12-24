import {
  type ComponentProps,
  createContext,
  type CSSProperties,
  type ReactNode,
  useContext,
  useMemo,
  useState,
} from 'react';
import type { ExtraProps, Options } from 'react-markdown';
import { api, artifacts } from '@/app/runtime.ts';
import { Prose } from '@/components/Prose.tsx';
import { FileChip } from '@/features/files/FileChip.tsx';
import { FileDialog, FileGrid, opensInViewer } from '@/features/files/FileViewer.tsx';
import { usePreview } from '@/features/files/hosted-files.tsx';
import { fileKind } from '@/lib/files.ts';
import type { FileRef, IssueAttachment } from '@/lib/api/types.ts';
import { markEmbeds, rehypeEmbeds } from '@/lib/attachment-embeds.ts';
import { attachmentRef, descriptionParts } from '@/lib/attachments.ts';
import { KindIcon } from './AttachmentStrip.tsx';

// An issue's attachments where it is read. In Signal Box (kb/plans/2026-11-04-issue-attachments.md
// 「Issue 页只读展示」): the description with each placeholder of an attachment as a chip that opens it, and
// the attachments as the artifact viewer's tiles, without × or 「＋」. In the Deck's drawer and the Issue
// dialog (DescriptionProse): the description as markdown, its images drawn where they are written. On the
// hosted page all of them read through the tunnel.

const CHIP =
  'mx-0.5 inline-flex max-w-full items-center gap-1 rounded-sm border border-input bg-card px-1 align-baseline font-mono text-xs leading-5 whitespace-nowrap transition-colors outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:text-muted-foreground';

/** The description as written, each `![[name]]` of an attachment a chip; the other `![[…]]` as they are. */
export function DescriptionText({
  issueId,
  text,
  attachments,
}: {
  issueId: string;
  text: string;
  attachments: IssueAttachment[];
}) {
  const [opened, setOpened] = useState<number>();
  const refs = attachments.map(attachmentRef);
  const viewable = refs.filter(opensInViewer);
  return (
    <>
      {descriptionParts(
        text,
        attachments.map((attachment) => attachment.name),
      ).map((part, index) =>
        part.kind === 'text' ? (
          part.text
        ) : (
          <Chip
            key={index}
            issueId={issueId}
            file={refs.find((ref) => ref.name === part.name)!}
            onOpen={(file) => setOpened(viewable.indexOf(file))}
          />
        ),
      )}
      {opened !== undefined && viewable[opened] && (
        <FileDialog
          issueId={issueId}
          files={viewable}
          index={opened}
          onIndex={setOpened}
          onClose={() => setOpened(undefined)}
        />
      )}
    </>
  );
}

/** A placeholder: the file's icon and name. It opens the file as its tile does. */
function Chip({ issueId, file, onOpen }: { issueId: string; file: FileRef; onOpen: (file: FileRef) => void }) {
  return (
    <FileChip issueId={issueId} file={file} onOpen={onOpen} label={`查看附件 ${file.name}`} className={CHIP}>
      <KindIcon kind={fileKind(file.mime)} />
      <span className="truncate">{file.name}</span>
    </FileChip>
  );
}

interface Embeds {
  issueId: string;
  attachments: IssueAttachment[];
  onOpen: (file: FileRef) => void;
}
const Embedded = createContext<Embeds | null>(null);

/**
 * The description as markdown, each `![[name]]` of an attachment that image, or a chip for any other file
 * (kb/plans/2026-12-22-issue-embed-attachments.md); the other `![[…]]`, and those in code, as they are.
 */
export function DescriptionProse({ text, ...embeds }: Embeds & { text: string }) {
  const names = embeds.attachments.map((attachment) => attachment.name);
  // The same list from one render to the next until a name changes, or the text is mounted again.
  const key = JSON.stringify(names);
  const plugins = useMemo<Options['rehypePlugins']>(() => [[rehypeEmbeds, JSON.parse(key)]], [key]);
  const marked = markEmbeds(text, names);
  if (marked === text) return <Prose text={text} />;
  return (
    <Embedded.Provider value={embeds}>
      <Prose text={marked} rehypePlugins={plugins} components={EMBEDS} />
    </Embedded.Provider>
  );
}

function Embed({ node: _, ...props }: ComponentProps<'span'> & ExtraProps & { 'data-attachment'?: string }) {
  const { issueId, attachments, onOpen } = useContext(Embedded)!;
  const attachment = attachments.find(({ name }) => name === props['data-attachment']);
  if (!attachment) return <span {...props} />;
  const file = attachmentRef(attachment);
  const chip = <Chip issueId={issueId} file={file} onOpen={onOpen} />;
  const Picture = artifacts.access.kind === 'tunnel' ? HostedPicture : LocalPicture;
  return (
    <span data-attachment={file.name}>
      {fileKind(file.mime) === 'image' && opensInViewer(file) ? (
        <Picture
          key={file.id}
          url={api.fileUrl(issueId, file.id)}
          attachment={attachment}
          fallback={chip}
          onOpen={() => onOpen(file)}
        />
      ) : (
        chip
      )}
    </span>
  );
}
const EMBEDS = { span: Embed };

interface PictureProps {
  url: string;
  attachment: IssueAttachment;
  /** In its place when it cannot be shown. */
  fallback: ReactNode;
  onOpen: () => void;
}

function LocalPicture({ fallback, ...picture }: PictureProps) {
  const [failed, setFailed] = useState(false);
  return failed ? fallback : <Picture {...picture} onError={() => setFailed(true)} />;
}

function HostedPicture({ url, fallback, ...picture }: PictureProps) {
  const preview = usePreview(url, 'image', picture.attachment.mime);
  if (preview.status === 'error') return fallback;
  return <Picture {...picture} url={preview.status === 'ready' ? preview.value : undefined} />;
}

/**
 * The image, which opens large. The room it takes is there before it is read, `url` undefined while the
 * tunnel does (issue-drawer.css `.dk-issue-picture`); one never measured takes its own once it is.
 */
function Picture({
  url,
  attachment: { name, width, height },
  onOpen,
  onError,
}: Omit<PictureProps, 'url' | 'fallback'> & { url: string | undefined; onError?: () => void }) {
  const sized = !!width && !!height;
  return (
    <button
      type="button"
      className="dk-issue-picture"
      aria-label={`放大查看 ${name}`}
      data-sized={sized || undefined}
      style={sized ? ({ '--w': width, '--h': height } as CSSProperties) : undefined}
      onClick={(event) => {
        // Written in a link, it is still the image that opens.
        event.preventDefault();
        onOpen();
      }}
    >
      {url && <img src={url} alt={name} loading="lazy" onError={onError} />}
    </button>
  );
}

/** The attachments as tiles, oldest first; nothing without any. */
export function AttachmentTiles({ issueId, attachments }: { issueId: string; attachments: IssueAttachment[] }) {
  if (attachments.length === 0) return null;
  return <FileGrid issueId={issueId} files={attachments.map(attachmentRef)} label="附件" />;
}
