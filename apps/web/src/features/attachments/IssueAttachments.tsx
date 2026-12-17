import { useState } from 'react';
import { FileChip } from '@/features/files/FileChip.tsx';
import { FileDialog, FileGrid, opensInViewer } from '@/features/files/FileViewer.tsx';
import { fileKind } from '@/lib/files.ts';
import type { FileRef, IssueAttachment } from '@/lib/api/types.ts';
import { attachmentRef, descriptionParts } from '@/lib/attachments.ts';
import { KindIcon } from './AttachmentStrip.tsx';

// An issue's attachments where it is read (kb/plans/2026-11-04-issue-attachments.md「Issue 页只读展示」):
// the description with each placeholder of an attachment as a chip that opens it, and the attachments
// as the artifact viewer's tiles, without × or 「＋」. On the hosted page both read through the tunnel.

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

/** The attachments as tiles, oldest first; nothing without any. */
export function AttachmentTiles({ issueId, attachments }: { issueId: string; attachments: IssueAttachment[] }) {
  if (attachments.length === 0) return null;
  return <FileGrid issueId={issueId} files={attachments.map(attachmentRef)} label="附件" />;
}
