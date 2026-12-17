import { expectTypeOf, it } from '@vibench/test-kit';
import type {
  ActivityDataByKind,
  ActivityKind,
  AgentComment,
  AgentCommentInput,
  AgentIssue,
  CancelIssueInput,
  CommentAuthor,
  EndIssueInput,
  ShelveIssueInput,
} from '../src/index.ts';

// Issue 评论（Issue #33）: a comment activity written with a cancel or a shelve, or by a session
// with the command line; the agent's reads and its write.

it('records a comment as written, who wrote it as a snapshot, and the operation it came with', () => {
  expectTypeOf<'comment'>().toExtend<ActivityKind>();
  expectTypeOf<ActivityDataByKind['comment']>().toEqualTypeOf<{
    text: string;
    author: CommentAuthor;
    action?: { activityId: string; kind: 'cancelled' | 'shelved' };
  }>();
  expectTypeOf<CommentAuthor>().toEqualTypeOf<
    { type: 'user' } | { type: 'client'; clientId: string; name: string }
    | { type: 'coordinator'; coordinatorId: string; title: string | null; worker: string | null; sessionId: string }
    | { type: 'agent'; issueId: string; issueNumber: number; sessionId: string; sessionName: string }
  >();
});

it('captures the creator and the linked issue on its originating timeline', () => {
  expectTypeOf<ActivityDataByKind['created']['by']>().toEqualTypeOf<Exclude<CommentAuthor, { type: 'user' }> | undefined>();
  expectTypeOf<ActivityDataByKind['issue_created']>().toEqualTypeOf<{
    issueId: string; issueNumber: number; title: string; sessionId: string; sessionName: string;
  }>();
});

it('records the command-line client that requested an immediate start or a place in the queue', () => {
  type Initiator = Extract<CommentAuthor, { type: 'client' }> | undefined;
  expectTypeOf<ActivityDataByKind['session_started']['by']>().toEqualTypeOf<Initiator>();
  expectTypeOf<ActivityDataByKind['queued']['by']>().toEqualTypeOf<Initiator>();
});

it('takes a comment with a cancel and a shelve, but not with an accept', () => {
  expectTypeOf<CancelIssueInput>().toEqualTypeOf<{
    interrupt?: boolean;
    acknowledgeUnmerged?: boolean;
    comment?: string;
  }>();
  expectTypeOf<ShelveIssueInput>().toEqualTypeOf<{ comment?: string }>();
  expectTypeOf<EndIssueInput>().toEqualTypeOf<{ interrupt?: boolean; acknowledgeUnmerged?: boolean }>();
});

it('lets the agent read comments with the session to look up, write one, and count them on the issue', () => {
  expectTypeOf<AgentComment>().toEqualTypeOf<{
    at: string;
    text: string;
    author: { type: 'user' } | { type: 'client'; name: string }
      | { type: 'coordinator'; title: string | null; worker: string | null }
      | { type: 'agent'; issueNumber: number; sessionName: string; sessionIndex: number | null };
    action?: 'cancelled' | 'shelved';
  }>();
  expectTypeOf<AgentCommentInput>().toEqualTypeOf<{ text: string }>();
  expectTypeOf<AgentIssue['comments']>().toEqualTypeOf<number | undefined>();
});
