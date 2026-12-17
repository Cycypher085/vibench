import { useEffect, useRef, useState } from 'react';
import { api, drafts, sync } from '@/app/runtime.ts';
import { useHandedOverDraft } from '@/app/use-reload-draft.ts';
import { isNotPending, keptReview, type Review, reviewInput } from '@/lib/plan-review.ts';

/** Whether the draft on the server is what the page shows. */
export type SaveState =
  | { kind: 'unchanged' }
  | { kind: 'saving' }
  | { kind: 'saved' }
  | { kind: 'failed'; error: unknown };

/** How long after a change the draft is saved; changes in between are saved together. */
const SAVE_AFTER_MS = 300;

/** The version of an issue's plan a review is written on, as the write calls name it. */
export interface ReviewedVersion {
  issueId: string;
  itemId: string;
  version: number;
}

export interface ReviewDraft {
  review: Review;
  save: SaveState;
  /** A change the user made: saved shortly after. */
  change: (next: Review) => void;
  /** A correction that is not the user's (the annotations found again in the text): not saved on its own. */
  correct: (next: Review) => void;
  /** Saves again after a failure. */
  retry: () => void;
  /** No more saving: the review is on its way to claude. */
  stop: () => void;
  /** Saving again after sending failed. */
  resume: () => void;
}

/**
 * The review the user is writing on a version, starting from what the server holds and saved to
 * it as a whole after every change (PUT …/review). One save at a time, so the server keeps the
 * last: a change made while one is on its way is saved when it is back. A change still waiting
 * when the page goes away (to another version, or back to the issue) is saved right then, and
 * until that save is back the review is held for a page that opens the version again: it starts
 * from what was written, not from what the server held before. Pushes do not change what is
 * written here; on two devices, the one that saves last wins. What the server does not have yet is
 * written down should the page reload for a version change, and saved once the page is back.
 */
export function useReviewDraft({ issueId, itemId, version }: ReviewedVersion, initial: Review): ReviewDraft {
  const draftKey = `review:${issueId}:${itemId}:${version}`;
  const restored = useHandedOverDraft(draftKey, keptReview);
  const [review, setReview] = useState(() => restored ?? sync.heldReview(issueId, itemId, version) ?? initial);
  const [save, setSave] = useState<SaveState>({ kind: 'unchanged' });
  const latest = useRef(review);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const inFlight = useRef(false);
  /** A change waits to be saved. */
  const dirty = useRef(false);
  const stopped = useRef(false);
  /** The last save failed: the next one waits for a change or a retry. */
  const failed = useRef(false);
  /** The page went away while saving: what the review it left is held under. */
  const held = useRef<number>(undefined);

  const flush = () => {
    if (stopped.current || inFlight.current || !dirty.current) return;
    dirty.current = false;
    inFlight.current = true;
    api
      .saveReview(issueId, itemId, version, reviewInput(latest.current))
      .then((saved) => {
        sync.storeVersion(issueId, saved);
        if (!stopped.current && !dirty.current) setSave({ kind: 'saved' });
      })
      .catch((error: unknown) => {
        dirty.current = true;
        failed.current = true;
        if (!stopped.current) setSave({ kind: 'failed', error });
        // The version no longer waits, and the page did not know: it reads how the version stands now.
        if (isNotPending(error)) sync.refreshIssueItems(issueId);
      })
      .finally(() => {
        inFlight.current = false;
        if (dirty.current && !failed.current) schedule();
        // Nothing more is saved for the page that went away: the cache has the version as the server does.
        else if (held.current !== undefined) sync.releaseReview(issueId, itemId, version, held.current);
      });
  };

  const schedule = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, SAVE_AFTER_MS);
  };

  // Written down before a reload while the server does not have it (not once it is on its way to claude).
  useEffect(
    () =>
      drafts.keep(draftKey, () =>
        !stopped.current && (dirty.current || inFlight.current || failed.current) ? latest.current : undefined,
      ),
    [draftKey],
  );

  // Handed over by a reload: saved as a change of the user's.
  const scheduleNow = useRef(schedule);
  scheduleNow.current = schedule;
  useEffect(() => {
    if (restored === undefined) return;
    dirty.current = true;
    setSave({ kind: 'saving' });
    scheduleNow.current();
  }, [restored]);

  // The page goes away: what still waits for its save is saved now, not dropped with the timer,
  // and held until the server has it.
  const flushNow = useRef(flush);
  flushNow.current = flush;
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      if (failed.current || stopped.current) return;
      if (!dirty.current && !inFlight.current) return;
      held.current = sync.holdReview(issueId, itemId, version, latest.current);
      flushNow.current();
    },
    [issueId, itemId, version],
  );

  return {
    review,
    save,
    change: (next) => {
      latest.current = next;
      setReview(next);
      if (stopped.current) return;
      dirty.current = true;
      failed.current = false;
      setSave({ kind: 'saving' });
      schedule();
    },
    correct: (next) => {
      latest.current = next;
      setReview(next);
    },
    retry: () => {
      if (stopped.current) return;
      dirty.current = true;
      failed.current = false;
      setSave({ kind: 'saving' });
      schedule();
    },
    stop: () => {
      stopped.current = true;
      clearTimeout(timer.current);
    },
    resume: () => {
      stopped.current = false;
      failed.current = false;
      if (dirty.current) {
        setSave({ kind: 'saving' });
        schedule();
      }
    },
  };
}
