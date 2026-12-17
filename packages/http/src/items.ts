// The items of an issue: what an issue has, as opposed to what happened in its sessions, in versions.
// Its plan: every ExitPlanMode request whose plan can be read is a version. Its artifacts: the files
// of the artifacts submissions its sessions made (submissions.ts), one item per name, a version each
// time one brought a changed file of that name. Description files are listed in Issue.attachments.
// Evidence and reports are files of a submission.
// kb/docs/glossary.md lists the values of the types here: a change goes there in the same commit.

import type { Open } from './common.ts';
import type { Issue } from './issues.ts';

/**
 * plan: the issue's one plan. artifact: a file sessions submitted under one name, a version each
 * time an artifacts submission brought a changed one (before Reporter, verification sessions submitted
 * their files as artifacts too).
 */
export type IssueItemType = 'plan' | 'artifact';

export interface IssueItem {
  /** ii_… */
  id: string;
  issueId: string;
  type: Open<IssueItemType>;
  /**
   * An artifact's name: the name its file was submitted under, unique among the issue's artifacts.
   * A later file under the same name is its next version. null for the plan.
   */
  name: string | null;
  createdAt: string;
  /** Later with every change of the item or of any of its versions. A copy with an earlier one is older than the one held. */
  updatedAt: string;
  /** Oldest first, without their content. */
  versions: IssueItemVersion[];
}

/**
 * Where a version stands. A plan's is the issue's, kept on the version whatever becomes of the
 * session that submitted it. pending: it can be annotated, sent back (while that session is there)
 * and executed. revised: the annotations went to the agent. executed: it was carried out. cancelled:
 * a newer version came before the user did anything (older data: its request was withdrawn). closed:
 * answered while the server was restarting, and what the answer was is not kept; and every version
 * of an artifact or an attachment, which waits for nothing.
 */
export type VersionState = 'pending' | 'revised' | 'executed' | 'cancelled' | 'closed';

/** What the user did with a version: sent it back with annotations, or had it carried out. */
export type PlanDecision = 'revise' | 'execute';

/**
 * One version of an item. Of a plan: what the agent asked to leave plan mode with once (its request
 * on the timeline points here with `issueItemVersionId`), the user's review of it, and what the
 * user did with it; its text is read on its own (`IssueItemVersionWithContent`). Of an artifact or
 * an attachment: its file (`file`), whose bytes are GET /api/issues/:issueId/files/:fileId; the
 * plan's review fields stay empty (state closed, no annotations, no decision).
 */
export interface IssueItemVersion {
  /** Present when Reporter submitted the plan; absent for Agent-originated plans. */
  via?: 'reporter';
  /** iiv_… */
  id: string;
  issueItemId: string;
  /**
   * From 1, only ever up: a deleted version's number is not used again, so there can be gaps
   * (versions 1 and 3). A plan's is counted over the issue: every request is a version, the void
   * ones too. An artifact's is counted over its item. An item deleted as a whole starts again from 1.
   * Addresses use it. Never changes.
   */
  version: number;
  /** Where the agent keeps the plan; only shown. null for every other item: where a file was is `file.path`. */
  filePath: string | null;
  /**
   * The session and the request that brought it: for an artifact, the session that submitted it,
   * without a request. A plan's version outlives its session: both are null once it was deleted, and
   * the version can no longer be sent back.
   */
  sessionId: string | null;
  requestId: string | null;
  /** The session that brought it can only be read: it cannot be sent back, but can be executed. */
  sessionReadOnly: boolean;
  /** The artifact's or the attachment's file as it was stored; null for a plan. */
  file: IssueItemFile | null;
  state: Open<VersionState>;
  /** While pending, the draft; once sent, what was sent. */
  annotations: Annotation[];
  /** The comment on the plan as a whole, by the same rule; left out when there is none. */
  comment?: string;
  decision: Open<PlanDecision> | null;
  decidedAt: string | null;
  /** The session that carries the plan out, once executed. Set a step after the decision. */
  executionSessionId: string | null;
  /**
   * A plan's version: which version of each of the issue's artifacts was the latest when it came,
   * the artifacts of the report that brought it included (kb/plans/2026-11-14-plan-artifact-links/).
   * Key: the artifact's item id (ii_…); value: the id of that version (iiv_…). A version it names
   * may have been deleted since, with the session that submitted it, and an artifact it names may be
   * gone altogether: the ids stay as they were. `{}` when the issue had no artifacts. Only on a plan's
   * version that has the record: absent on those that came before it was kept, and on every version
   * of an artifact or an attachment.
   */
  artifactVersions?: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}

/**
 * The file of an artifact's or an attachment's version. mime: what the server took the file for, by
 * its extension (an attachment's image by its first bytes), and what downloading it answers with.
 * size: in bytes. sha256: of the bytes, hex.
 */
export interface IssueItemFile {
  /** fil_…: GET /api/issues/:issueId/files/:id. */
  id: string;
  /** Where a submitted file was on its device, absolute; null for an attachment. Only shown. */
  path: string | null;
  mime: string;
  size: number;
  sha256: string;
  stored: boolean;
  deviceId: string | null;
  modifiedAt: string | null;
  /** An attachment's image size in pixels as the uploading browser measured it; null otherwise. */
  width: number | null;
  height: number | null;
}

/**
 * A version read on its own: a plan's with its text, exactly as the agent wrote it. Empty for a
 * version with a file: its text is the file's (GET /api/issues/:issueId/files/:fileId).
 */
export interface IssueItemVersionWithContent extends IssueItemVersion {
  content: string;
}

/**
 * A comment on a stretch of a plan's text: what the user selected, where, and what they wrote.
 * The offsets count characters of the text the review page renders; the server does not look into
 * them.
 */
export interface Annotation {
  /** Made by the web, unique within the version. */
  id: string;
  /** The selected text as the page shows it. */
  quote: string;
  start: number;
  end: number;
  /** Exactly as typed. */
  comment: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * What a deletion took away: whole items (the plan, an artifact without a version left) and single
 * versions of items that stay. The ids of a deleted item's versions are not in versionIds.
 */
export interface ItemRemoval {
  itemIds: string[];
  versionIds: string[];
}

/**
 * DELETE /api/issues/:issueId/items/:itemId/versions/:version: one version of the plan, or the whole
 * plan when it was the last one (its item is then in deleted.itemIds).
 */
export interface DeletePlanVersionResponse {
  issue: Issue;
  deleted: ItemRemoval;
}

/** DELETE /api/issues/:issueId/submissions/:submissionId: a batch of artifacts the agent submitted. */
export interface DeleteArtifactsResponse {
  issue: Issue;
  deleted: ItemRemoval;
}

/** The annotations on one version of a plan and the comment on it as a whole, as the web sends them. */
export interface PlanReview {
  annotations: Annotation[];
  /** Exactly as typed; left out when there is none. */
  comment?: string;
}
