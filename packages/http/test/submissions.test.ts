import { describe, expectTypeOf, it } from '@vibench/test-kit';
import type {
  VerificationSubmission,
  VerificationVerdict,
  ActivityDataByKind,
  ActivityKind,
  AgentArtifact,
  AgentFile,
  AgentFileEntry,
  AgentReportManifest,
  AgentSubmission,
  ArtifactSubmission,
  FileRef,
  FileRole,
  FileState,
  IssueAttachment,
  Open,
  PushNoticeContent,
  ReviewSubmission,
  Session,
  Submission,
  SubmissionKind,
  SubmissionList,
} from '../src/index.ts';

// The contract of submissions (kb/plans/2026-11-10-submission-model/unified-submissions.md): verifications, Code
// Reviews and batches of artifacts are one type, told apart by kind; evidence and reports are files
// of a submission, not items. The server, the command line and the web build against it in parallel.

describe('submissions', () => {
  it('has three kinds, and files with a role in their submission', () => {
    expectTypeOf<SubmissionKind>().toEqualTypeOf<'verification' | 'review' | 'artifacts'>();
    expectTypeOf<FileRole>().toEqualTypeOf<'report' | 'evidence' | 'artifact' | 'verification_plan'>();
    expectTypeOf<Submission>().toEqualTypeOf<VerificationSubmission | ReviewSubmission | ArtifactSubmission>();
    expectTypeOf<Submission['kind']>().toEqualTypeOf<SubmissionKind>();
  });

  it('a file is addressed by its id, and says when it is also a version of an artifact', () => {
    expectTypeOf<FileRef>().toEqualTypeOf<{
      id: string;
      name: string;
      mime: string;
      size: number;
      stored: boolean;
      deviceId: string | null;
      path: string | null;
      artifact: { itemId: string; version: number } | null;
    }>();
    expectTypeOf<FileState>().toEqualTypeOf<{
      state: 'stored' | 'same' | 'changed' | 'gone' | 'offline' | 'unreadable';
      size: number | null;
      modifiedAt: string | null;
      message?: string;
    }>();
  });

  it('a verification has its number, verdict, report, evidence and whether it was voided', () => {
    expectTypeOf<VerificationSubmission>().toEqualTypeOf<{
      kind: 'verification';
      id: string;
      number: number;
      sessionId: string;
      submittedAt: string;
      files: FileRef[];
      verdict: Open<VerificationVerdict>;
      conclusion: string | null;
      confirmItems: string[];
      report: FileRef | null;
      verificationPlan: FileRef | null;
      invalidatedAt: string | null;
    }>();
  });

  it('a Code Review always has a report; a batch of artifacts has a title', () => {
    expectTypeOf<ReviewSubmission>().toEqualTypeOf<{
      kind: 'review';
      id: string;
      number: number;
      sessionId: string;
      submittedAt: string;
      files: FileRef[];
      conclusion: string | null;
      report: FileRef;
    }>();
    expectTypeOf<ArtifactSubmission>().toEqualTypeOf<{
      kind: 'artifacts';
      id: string;
      number: number;
      sessionId: string;
      submittedAt: string;
      files: FileRef[];
      title: string;
    }>();
  });

  it('one list holds every submission of the issue', () => {
    expectTypeOf<SubmissionList>().toEqualTypeOf<{ submissions: Submission[] }>();
  });

  it('an attachment points at its file', () => {
    expectTypeOf<IssueAttachment['fileId']>().toEqualTypeOf<string>();
  });
});

describe('numbers, not rounds', () => {
  it('a session says which verification and Code Review it submitted by number', () => {
    expectTypeOf<NonNullable<Session['verification']>['number']>().toEqualTypeOf<number>();
    expectTypeOf<Session['review']>().toEqualTypeOf<{ number: number; submittedAt: string } | null>();
  });

  it('the verification of an attention push carries its number', () => {
    type Attention = Extract<PushNoticeContent, { kind: 'attention' }>;
    type Verification = NonNullable<NonNullable<Attention['issue']['session']>['verification']>;
    expectTypeOf<Verification['number']>().toEqualTypeOf<number>();
    expectTypeOf<Verification['confirmCount']>().toEqualTypeOf<number>();
    expectTypeOf<Verification>().not.toHaveProperty('round');
  });
});

describe('activities', () => {
  it('names submissions by number, and a batch of artifacts by its submission', () => {
    expectTypeOf<ActivityDataByKind['verification_submitted']>().toEqualTypeOf<{ number: number; verdict: Open<VerificationVerdict> }>();
    expectTypeOf<ActivityDataByKind['review_submitted']>().toEqualTypeOf<{ number: number }>();
    expectTypeOf<ActivityDataByKind['artifacts_submitted']>().toEqualTypeOf<{ submissionId: string; title: string; count: number }>();
    expectTypeOf<Extract<ActivityKind, 'artifacts_uploaded'>>().toBeNever();
    expectTypeOf<ActivityDataByKind['agent_reply']>().toEqualTypeOf<{ excerpt: string; length: number }>();
  });
});

describe('agent command line', () => {
  it('vibench submission verification|review: one submission, every one of its kind by number', () => {
    expectTypeOf<AgentSubmission>().toEqualTypeOf<{
      kind: 'verification' | 'review';
      number: number;
      latest: boolean;
      verdict: Open<VerificationVerdict> | null;
      conclusion: string | null;
      confirmItems: string[];
      sessionIndex: number | null;
      sessionName: string | null;
      sessionSource: AgentSubmission['sessionSource'];
      submittedAt: string;
      invalidatedAt: string | null;
      report: (AgentFile & { content: string | null }) | null;
      verificationPlan?: AgentFile | null;
      files: AgentFile[];
      submissions: {
        number: number;
        verdict: Open<VerificationVerdict> | null;
        sessionIndex: number | null;
        submittedAt: string;
        invalidatedAt: string | null;
        conclusion: string | null;
      }[];
    }>();
  });

  it('an artifact names the submission that brought each version', () => {
    expectTypeOf<AgentArtifact['versions'][number]>().toEqualTypeOf<{
      version: number;
      submissionTitle: string | null;
      sessionIndex: number | null;
      createdAt: string;
    }>();
  });

  it('a report lists its files as entries', () => {
    expectTypeOf<AgentFileEntry>().toEqualTypeOf<{ path: string; name: string; size: number; sha256: string; modifiedAt: string | null }>();
    expectTypeOf<AgentReportManifest['evidence']>().toEqualTypeOf<AgentFileEntry[] | undefined>();
  });
});
