import { useMemo, useState, useSyncExternalStore } from 'react';
import { useSentAnnotations } from '@/app/coordinator-queries.ts';
import { annotationDrafts } from '@/app/runtime.ts';
import {
  type AnnotationDraft,
  keepPanelOpen,
  type Placed,
  readPanelOpen,
  type SentGroup,
  sentGroups,
} from '@/lib/coordinator-annotations.ts';
import type { PageItem } from '@/lib/acceptance-page.ts';
import { errorWords } from '@/lib/coordinator-error.ts';
import { localId } from '@/lib/local-id.ts';

/** What the viewer was opened for: the comments on a version; with `entry`, those a message sent. */
export interface AnnotationFocus {
  entry?: number;
}

/** The text of the file shown, once it is drawn: its passages can be gone to. */
export interface AnnotatedPassages {
  /** Which file of the version, as `Annotating.file`. */
  file: string | undefined;
  /** Those the text does not say. */
  unplaced: ReadonlySet<string>;
  jump: (id: string) => void;
}

/** The comments on the version shown in the viewer, and what can be written. Sending them: use-reviewing.ts. */
export interface Annotating {
  /** `A3-2`. */
  artifact: string;
  /** The file shown of those that came along with it, by its path there; undefined: the main one. */
  file: string | undefined;
  /** Passages of the file shown can be annotated: it is Markdown. Any other takes words on the whole version. */
  passages: boolean;
  /** Those of an acceptance page, each of which takes comments; null: another file. */
  items: readonly PageItem[] | null;
  draft: AnnotationDraft;
  /** False when the browser refused to keep the drafts: they are gone with the page. */
  kept: boolean;
  sent: readonly SentGroup[];
  /** Why what was sent could not be read. */
  sentError: string | null;
  onReadSent: () => void;
  /** Nothing can be written or sent once the Coordinator ended. */
  ended: boolean;
  /** Whether the list stands beside the text (the desktop). */
  panel: boolean;
  /** The user's own choice, held for the next file too. */
  setPanel: (open: boolean) => void;
  /** Opened for now: to write in it, or for what is in it. */
  showPanel: () => void;
  focus: AnnotationFocus | undefined;
  add: (passage: Placed, text: string) => void;
  addItem: (item: string, text: string) => void;
  /** Of a passage's or an item's. */
  edit: (id: string, text: string) => void;
  remove: (id: string) => void;
  write: (words: string) => void;
  /** Closes the viewer and goes to a message of the Thread; absent where no Thread is behind it. */
  onThread?: (entry: number) => void;
}

/** `artifact`: the version shown, undefined when nothing can be said of it (a user's file, content cleared). */
export function useAnnotating({
  id,
  artifact,
  file,
  passages,
  items,
  ended,
  focus,
  onThread,
}: {
  id: string;
  artifact: string | undefined;
  file: string | undefined;
  passages: boolean;
  items: readonly PageItem[] | null;
  ended: boolean;
  focus: AnnotationFocus | undefined;
  onThread?: (entry: number) => void;
}): Annotating | undefined {
  const drafts = annotationDrafts;
  const draft = useSyncExternalStore(drafts.subscribe, () => drafts.get(id, artifact ?? ''));
  const kept = useSyncExternalStore(drafts.subscribe, drafts.kept);
  const read = useSentAnnotations(id, artifact);
  const sent = useMemo(() => sentGroups(read.data?.annotations ?? []), [read.data]);
  const [panel, setOpen] = useState(() => focus !== undefined || readPanelOpen(window));
  const setPanel = (open: boolean) => {
    setOpen(open);
    keepPanelOpen(window, open);
  };
  if (artifact === undefined) return undefined;
  return {
    artifact,
    file,
    passages,
    items,
    draft,
    kept,
    sent,
    sentError: read.error && !read.data ? errorWords(read.error) : null,
    onReadSent: () => void read.refetch(),
    ended,
    panel,
    setPanel,
    showPanel: () => setOpen(true),
    focus,
    add: ({ quote, start, end }, text) => {
      drafts.add(id, artifact, { id: localId(), quote, start, end, text, ...(file && { file }) });
      setPanel(true);
    },
    addItem: (item, text) => {
      drafts.addItem(id, artifact, { id: localId(), item, text });
      setPanel(true);
    },
    edit: (annotation, text) => drafts.edit(id, artifact, annotation, text),
    remove: (annotation) => drafts.remove(id, artifact, annotation),
    write: (words) => drafts.write(id, artifact, words),
    onThread,
  };
}
