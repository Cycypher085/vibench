import { describe, expectTypeOf, it } from '@vibench/test-kit';
import type {
  AgentFile,
  AgentIssueTree,
  AgentSubmission,
  AgentTreeArtifactFile,
  AgentTreeCheck,
  AgentTreeFiles,
  AgentTreeType,
  Open,
  VerificationVerdict,
  VersionState,
} from '../src/index.ts';

// The issue's materials as `vibench tree` reads them and the session note lists them
// (kb/plans/2026-11-21-session-goals-and-issue-materials.md「材料目录的取数与拼装」), and the verification
// plan that `vibench submission verification` gives with an old verification.

describe('Issue 材料树的 HTTP 契约', () => {
  it('五种材料，按树里的顺序；过滤只取一种，没问到的那几种是 null', () => {
    expectTypeOf<AgentTreeType>().toEqualTypeOf<'attachment' | 'plan' | 'artifact' | 'verification' | 'review'>();
    expectTypeOf<AgentIssueTree['type']>().toEqualTypeOf<AgentTreeType | null>();
    expectTypeOf<AgentIssueTree['attachments']>().toEqualTypeOf<string[] | null>();
    expectTypeOf<AgentIssueTree['verifications']>().toEqualTypeOf<AgentTreeCheck[] | null>();
    expectTypeOf<AgentIssueTree['reviews']>().toEqualTypeOf<AgentTreeCheck[] | null>();
  });

  it('plan 的每一版只有版本号和状态：没有正文，没有文件路径', () => {
    expectTypeOf<NonNullable<AgentIssueTree['plan']>[number]>().toEqualTypeOf<{ version: number; state: Open<VersionState> }>();
  });

  it('产物按提交逐批列出：每个文件是提交时的文件名，再加它是哪个产物的第几版（迁移改过产物名时两者不同）；没有提交带来的版本单列', () => {
    type Artifacts = NonNullable<AgentIssueTree['artifacts']>;
    expectTypeOf<Artifacts['submissions'][number]>().toEqualTypeOf<{ number: number; title: string; files: AgentTreeFiles<AgentTreeArtifactFile> }>();
    expectTypeOf<Artifacts['unsubmitted']>().toEqualTypeOf<AgentTreeFiles<AgentTreeArtifactFile>>();
    expectTypeOf<AgentTreeArtifactFile>().toEqualTypeOf<{ name: string; artifact: { name: string; version: number } | null }>();
  });

  it('不展开时每组只给数量，展开时按提交内的位置列出', () => {
    expectTypeOf<AgentTreeFiles>().toEqualTypeOf<{ count: number; listed: string[] | null }>();
    expectTypeOf<AgentIssueTree['full']>().toEqualTypeOf<boolean>();
  });

  it('验证和 Code Review：结论、是否已失效，报告、验证方案和证据各有几份', () => {
    expectTypeOf<AgentTreeCheck>().toEqualTypeOf<{
      number: number;
      verdict: Open<VerificationVerdict> | null;
      invalidated: boolean;
      report: AgentTreeFiles;
      verificationPlan: AgentTreeFiles;
      evidence: AgentTreeFiles;
    }>();
  });

  it('submission verification 给出验证方案文件；旧 Server 不带这个字段', () => {
    expectTypeOf<AgentSubmission['verificationPlan']>().toEqualTypeOf<AgentFile | null | undefined>();
  });
});
