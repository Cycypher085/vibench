import { updateAttention, runOf } from './runs.ts';
import { issueChanged } from '../issues/changes.ts';
import type { ItemRemoval } from '@vibench/http';
import { and, eq, inArray } from 'drizzle-orm';
import type { WebEvent } from '../../bus.ts';
import type { Tx } from '../../db/client.ts';
import {
  type SubmissionRow,
  issueItems,
  issueItemVersions,
  submissionFiles,
  submissions,
} from '../../db/schema.ts';
import { AppError, notFound } from '../../errors.ts';
import { artifactActivities, deleteRunActivities, recordActivity } from './activities.ts';
import { deleteUnreferencedFiles } from '../files.ts';
import { itemLostVersions, itemsLeftEmpty } from './issue-items.ts';
import { sessionUpdated, updateSession } from './writes.ts';

// Deleting a batch of artifacts the agent submitted (kb/plans/2026-11-24-delete-plan-version-and-artifact-batch.md):
// one artifacts submission with the artifact versions it brought (a file is in one submission only, so its
// versions are those whose file is one of its files). An artifact without another version goes as a whole;
// the others fall back to their latest remaining version, and their numbers are not used again
// (issue_items.lastVersion). Verifications and Code Reviews are not deleted here: they decide verdicts and
// attention (a verification is removed with `remove-verification`). Only Vibench's data: the files on the
// device, the code and the sessions stay.

/** The submission to delete: one of the issue's artifacts submissions. */
function plannedArtifactsRemoval(tx: Tx, issueId: string, submissionId: string): SubmissionRow {
  runOf(tx, issueId);
  const submission = tx.select().from(submissions).where(eq(submissions.id, submissionId)).get();
  if (!submission || submission.issueId !== issueId) throw notFound('提交');
  if (submission.kind !== 'artifacts') throw new AppError(422, 'invalid_request', '只能删除产物批次');
  return submission;
}

/**
 * Deletes the batch, its files' links, the artifact versions it brought and the artifacts left without
 * a version, its artifacts_submitted (and the issue's pointer at it), then the files nobody points at;
 * artifacts_deleted records it. Returns what to push and what is gone: deleted.versionIds are the
 * versions of artifacts that stay.
 */
export function removeArtifactsSubmission(
  tx: Tx,
  issueId: string,
  submissionId: string,
  timestamp: string,
): { events: WebEvent[]; deleted: ItemRemoval } {
  const submission = plannedArtifactsRemoval(tx, issueId, submissionId);
  const fileIds = tx
    .select({ fileId: submissionFiles.fileId })
    .from(submissionFiles)
    .where(eq(submissionFiles.submissionId, submission.id))
    .all()
    .map((f) => f.fileId);
  const versions = tx
    .select({ id: issueItemVersions.id, issueItemId: issueItemVersions.issueItemId })
    .from(issueItemVersions)
    .innerJoin(issueItems, eq(issueItems.id, issueItemVersions.issueItemId))
    .where(
      and(eq(issueItems.issueId, issueId), eq(issueItems.type, 'artifact'), inArray(issueItemVersions.fileId, fileIds)),
    )
    .all();
  const emptied = itemsLeftEmpty(tx, versions);
  const kept = [...new Set(versions.map((v) => v.issueItemId))].filter((id) => !emptied.includes(id));
  const keptVersions = versions.filter((v) => kept.includes(v.issueItemId)).map((v) => v.id);
  const activities = artifactActivities(tx, issueId, submission.id);
  const issue = runOf(tx, issueId);
  if (issue.attentionActivityId !== null && activities.includes(issue.attentionActivityId))
    updateAttention(tx, issueId, { attentionActivityId: null });
  deleteRunActivities(tx, activities);
  tx.delete(submissionFiles).where(eq(submissionFiles.submissionId, submission.id)).run();
  tx.delete(submissions).where(eq(submissions.id, submission.id)).run();
  tx.delete(issueItemVersions)
    .where(
      inArray(
        issueItemVersions.id,
        versions.map((v) => v.id),
      ),
    )
    .run();
  tx.delete(issueItems).where(inArray(issueItems.id, emptied)).run();
  deleteUnreferencedFiles(tx, issueId);
  const events: WebEvent[] = [
    ...(keptVersions.length
      ? [{ type: 'issue.item.versions.deleted' as const, issueId, versionIds: keptVersions }]
      : []),
    ...emptied.map((itemId) => ({ type: 'issue.item.deleted' as const, issueId, itemId })),
    ...itemLostVersions(tx, kept, timestamp),
    // Its report's submissions changed.
    sessionUpdated(updateSession(tx, submission.sessionId, {}, timestamp)),
    ...recordActivity(
      tx,
      {
        issueId,
        kind: 'artifacts_deleted',
        data: { submissionId: submission.id, title: submission.title ?? '', count: fileIds.length },
      },
      timestamp,
    ).webEvents,
  ];
  events.push(...issueChanged(tx, issueId, timestamp, 'touched'));
  return { events, deleted: { itemIds: emptied, versionIds: keptVersions } };
}
