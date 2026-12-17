import { ExternalLink } from 'lucide-react';
import type { ReactNode } from 'react';
import { api, artifacts } from '@/app/runtime.ts';
import { KindIcon } from '@/features/attachments/AttachmentStrip.tsx';
import { fileKind } from '@/lib/files.ts';
import type { FileRef } from '@/lib/api/types.ts';
import { opensInViewer } from './FileViewer.tsx';
import { DownloadTile } from './hosted-files.tsx';

/**
 * A file named in running text (an attachment's placeholder in a description, a path in claude's
 * words), opening it as its tile does: what the viewer shows opens there (`onOpen`, `label` read
 * out); a PDF opens in a new tab on the Mac's own page; anything else downloads, through the service
 * worker on the hosted page. `children`: what it shows.
 */
export function FileChip({
  issueId,
  file,
  onOpen,
  label,
  className,
  children,
}: {
  issueId: string;
  file: FileRef;
  onOpen: (file: FileRef) => void;
  label: string;
  className: string;
  children: ReactNode;
}) {
  if (opensInViewer(file))
    return (
      <button type="button" onClick={() => onOpen(file)} aria-label={label} className={className}>
        {children}
      </button>
    );
  const url = api.fileUrl(issueId, file.id);
  if (artifacts.access.kind === 'tunnel')
    return (
      <DownloadTile file={file} url={url} className={className}>
        {() => children}
      </DownloadTile>
    );
  return fileKind(file.mime) === 'pdf' ? (
    <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`在新标签页打开 ${file.name}`} className={className}>
      {children}
      <ExternalLink aria-hidden />
    </a>
  ) : (
    <a href={url} download={file.name} aria-label={`下载 ${file.name}`} className={className}>
      {children}
    </a>
  );
}

/** How a file named in running text is set: inline, underlined, its icon before the words. */
export const PATH =
  'inline text-left align-baseline underline decoration-input underline-offset-4 transition-colors outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:mr-1 [&_svg]:inline [&_svg]:size-3.5 [&_svg]:align-[-0.125em] [&_svg]:text-muted-foreground';

/**
 * A path in claude's words that names a file of the report (`pathTarget`): the path as claude wrote
 * it, in code type, with the file's icon, underlined; it opens the file as its tile does.
 */
export function PathChip({
  issueId,
  file,
  text,
  onOpen,
}: {
  issueId: string;
  file: FileRef;
  text: string;
  onOpen: (file: FileRef) => void;
}) {
  return (
    <FileChip issueId={issueId} file={file} onOpen={onOpen} label={`查看 ${file.name}`} className={PATH}>
      <KindIcon kind={fileKind(file.mime)} />
      <code>{text}</code>
    </FileChip>
  );
}
