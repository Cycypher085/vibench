// What a server from before submissions (API 27, Vibench 0.11 and older) answers, and how it maps
// onto today's shapes. The command line is shared by dev and live and only ever upgrades, so it can be
// newer than the server it talks to. Only one step back: delete this with the record alias once no
// session from before submissions is running.
import type { AgentArtifact, AgentSubmission } from '@vibench/http';

/** GET /agent/v1/records/:kind?version=N answered `{ record: LegacyRecord | null }`. */
export type LegacyRecord = Omit<AgentSubmission, 'number' | 'submissions' | 'kind'> & {
  kind: 'acceptance' | 'review';
  round: number;
  batches: (Omit<AgentSubmission['submissions'][number], 'number'> & { round: number })[];
};

/** Where the old server keeps the same submission: `prefix` is /agent/v1 or /agent/v1/issues/N. */
export function legacyRecordPath(prefix: string, kind: string, number: number | null): string {
  return `${prefix}/records/${kind === 'verification' ? 'acceptance' : kind}` + (number === null ? '' : `?version=${number}`);
}

export function fromRecord(record: LegacyRecord | null): AgentSubmission | null {
  if (!record) return null;
  const { round, batches, ...rest } = record;
  return {
    ...rest,
    kind: rest.kind === 'acceptance' ? 'verification' : rest.kind,
    sessionSource: rest.sessionSource === 'acceptance' ? 'verification' : rest.sessionSource,
    number: round,
    submissions: batches.map(({ round: number, ...entry }) => ({ number, ...entry })),
    // The old server sends no verification plan; JSON readers get the key all the same.
    verificationPlan: null,
  };
}

type Version = AgentArtifact['versions'][number];

/** An old server calls a version's submissionTitle batchTitle. */
export function withSubmissionTitle(artifact: AgentArtifact | null): AgentArtifact | null {
  if (!artifact) return null;
  return {
    ...artifact,
    versions: artifact.versions.map((version: Version & { batchTitle?: string | null }) => {
      if (version.submissionTitle !== undefined || version.batchTitle === undefined) return version;
      const { batchTitle, ...rest } = version;
      return { ...rest, submissionTitle: batchTitle };
    }),
  };
}
