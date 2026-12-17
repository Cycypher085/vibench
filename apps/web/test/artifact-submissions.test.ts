import { describe, expect, it } from 'vitest';
import type {
  VerificationSubmission,
  ArtifactSubmission,
  FileRef,
  IssueActivity,
  IssueItem,
  ReviewSubmission,
  Submission,
} from '../src/lib/api/types.ts';
import {
  artifactSubmissions,
  artifactsSubmittedAny,
  batchRemoval,
  visibleSubmissions,
} from '../src/lib/artifact-submissions.ts';
import { at, planItem, planVersion } from './support/items.ts';

// The issue's 产物 block (artifact batches plan「产物区」): the batches of
// artifacts the issue's sessions submitted, newest first, picked out of all its submissions; how much
// of it the block shows.

const file = (name: string, version: number | null = 1): FileRef => ({
  id: `fil_${name}_${version ?? 0}`,
  name,
  mime: name.endsWith('.png') ? 'image/png' : 'text/markdown',
  size: 100,
  stored: true,
  deviceId: 'dsp_macmini',
  path: `/repo/tmp/${name}`,
  artifact: version === null ? null : { itemId: `ii_${name}`, version },
});

let numbers = 0;
const batch = (
  id: string,
  title: string,
  seconds: number,
  files: FileRef[],
  sessionId = 'ses_main',
): ArtifactSubmission => ({
  kind: 'artifacts',
  id,
  number: ++numbers,
  title,
  sessionId,
  submittedAt: at(seconds),
  files,
});

const verification = (number: number, sessionId: string, seconds: number): VerificationSubmission => ({
  kind: 'verification',
  id: `sub_a${number}`,
  number,
  sessionId,
  verdict: 'pass',
  conclusion: null,
  confirmItems: [],
  submittedAt: at(seconds),
  invalidatedAt: null,
  verificationPlan: null,
  report: file('verification-report.md', null),
  files: [file('login.png', null)],
});

const review = (number: number, sessionId: string, seconds: number): ReviewSubmission => ({
  kind: 'review',
  id: `sub_r${number}`,
  number,
  sessionId,
  submittedAt: at(seconds),
  report: file('review-report.md', null),
  conclusion: null,
  files: [file('review-tests.log', null)],
});

describe('产物区的批次', () => {
  it('只显示产物提交，验证和 Code Review 的证据留在记录中', () => {
    const all: Submission[] = [
      batch('sub_1', '调研报告', 10, [file('report.md')]),
      verification(1, 'ses_verification', 20),
      review(1, 'ses_review', 30),
    ];
    expect(artifactSubmissions(all).map(({ kind, title }) => [kind, title])).toEqual([['artifacts', '调研报告']]);
    expect(artifactSubmissions([verification(1, 'ses_verification', 20)])).toEqual([]);
    expect(artifactSubmissions(undefined)).toEqual([]);
  });

  it('同名文件交过两次：每一批是它自己交的那一版', () => {
    const picked = artifactSubmissions([
      batch('aup_1', '调研报告', 10, [file('notes.md', 1)]),
      batch('sub_2', '调研报告（修订）', 20, [file('notes.md', 2)]),
    ]);
    expect(picked.map((held) => [held.title, held.files[0]!.artifact])).toEqual([
      ['调研报告（修订）', { itemId: 'ii_notes.md', version: 2 }],
      ['调研报告', { itemId: 'ii_notes.md', version: 1 }],
    ]);
  });

  it('同一时刻交的几批，后交的在前', () => {
    const picked = artifactSubmissions([
      batch('sub_1', '第一批', 10, [file('a.md')]),
      batch('sub_2', '第二批', 10, [file('b.md')]),
    ]);
    expect(picked.map((held) => held.title)).toEqual(['第二批', '第一批']);
  });
});

describe('删一批之前：哪些产物会整个消失（kb/plans/2026-11-24-delete-plan-version-and-artifact-batch.md）', () => {
  /** The artifact `name` with versions of these numbers, as the issue's items hold it. */
  const artifact = (name: string, ...numbers: number[]): IssueItem =>
    planItem(
      numbers.map((n) => planVersion(n, { id: `iiv_${name}_${n}`, issueItemId: `ii_${name}` })),
      { id: `ii_${name}`, type: 'artifact', name },
    );
  const items = [artifact('a.html', 1, 3), artifact('b.md', 1), artifact('c.png', 2)];

  it('只有这一批交过版本的产物整个消失；还有别的版本的退回剩下的最新一版；按这批文件的顺序', () => {
    const second = batch('sub_2', '方案 B', 20, [file('c.png', 2), file('a.html', 3), file('b.md', 1)]);
    expect(batchRemoval(second, items)).toEqual({ gone: ['c.png', 'b.md'], kept: ['a.html'] });
  });

  it('全都还有别的版本：没有会消失的', () => {
    expect(batchRemoval(batch('sub_1', '方案 A', 10, [file('a.html', 1)]), items)).toEqual({
      gone: [],
      kept: ['a.html'],
    });
  });

  it('items 还没读到：不知道；列表里没有的产物和不是产物版本的文件不算', () => {
    const odd = batch('sub_3', '方案 C', 30, [file('d.txt', 1), file('e.log', null)]);
    expect(batchRemoval(odd, undefined)).toBeUndefined();
    expect(batchRemoval(odd, items)).toEqual({ gone: [], kept: [] });
  });
});

describe('产物区显示多少', () => {
  const many = (count: number, files: number) =>
    artifactSubmissions(
      Array.from({ length: count }, (_, index) =>
        batch(
          `sub_${index}`,
          `第 ${index + 1} 批`,
          index,
          Array.from({ length: files }, (_, n) => file(`f${index}-${n}.md`)),
        ),
      ),
    );

  it('最多显示最近 3 批，超过时给出一共几批', () => {
    const shown = visibleSubmissions(many(5, 1));
    expect(shown.groups.map((group) => group.submission.title)).toEqual(['第 5 批', '第 4 批', '第 3 批']);
    expect(shown.total).toBe(5);
    expect(shown.hidden).toBe(2);
    const few = visibleSubmissions(many(3, 1));
    expect(few.groups).toHaveLength(3);
    expect(few.hidden).toBe(0);
  });

  it('一批不超过 4 个文件全部显示；超过 4 个时显示前 3 个，再加还有几个', () => {
    const [four] = visibleSubmissions(many(1, 4)).groups;
    expect(four!.files).toHaveLength(4);
    expect(four!.more).toBe(0);
    const [five] = visibleSubmissions(many(1, 5)).groups;
    expect(five!.files.map((held) => held.name)).toEqual(['f0-0.md', 'f0-1.md', 'f0-2.md']);
    expect(five!.more).toBe(2);
    const [six] = visibleSubmissions(many(1, 6)).groups;
    expect(six!.files).toHaveLength(3);
    expect(six!.more).toBe(3);
  });

  it('上限可以另给', () => {
    const shown = visibleSubmissions(many(5, 6), { submissions: 1, files: 2 });
    expect(shown.groups).toHaveLength(1);
    expect(shown.groups[0]!.files).toHaveLength(1);
    expect(shown.groups[0]!.more).toBe(5);
    expect(shown.hidden).toBe(4);
  });
});

describe('什么时候去读产物提交', () => {
  it('动态里有交产物的记录才读', () => {
    const activity = (kind: string) => ({ kind }) as IssueActivity;
    expect(artifactsSubmittedAny([activity('agent_reply'), activity('artifacts_submitted')])).toBe(true);
    expect(artifactsSubmittedAny([activity('verification_submitted')])).toBe(false);
    expect(artifactsSubmittedAny(undefined)).toBe(false);
  });
});
