import { describe, expect, it } from '@vibench/test-kit';
import type { IssueFacts } from '../src/blocks/facts.ts';
import type { Requester } from '../src/blocks/requester.ts';
import { SUMMARY_NOT_FOUND, summaryNotFoundYet } from '../src/blocks/summary.ts';
import { VERIFICATION_PROMPT_DEFAULT } from '../src/defaults/verification.ts';
import { FINISH_REPORT } from '../src/blocks/execution.ts';
import { EXECUTE_PROMPT_DEFAULT } from '../src/defaults/execute.ts';
import { MERGE_PROMPT_DEFAULT } from '../src/defaults/merge.ts';
import { REBASE_PROMPT_DEFAULT } from '../src/defaults/rebase.ts';
import { REVIEW_PROMPT_DEFAULT } from '../src/defaults/review.ts';
import { composeLaunch } from '../src/index.ts';
import { NONE } from '../src/render.ts';

// The first message of the sessions that follow an issue's first one: executing a plan, merging, a
// Code Review and a verification. What a prompt says where a value is missing is the package's.

const ISSUE: IssueFacts = { id: 'iss_1', number: 7, title: '登录', description: '  描述\n', extraRequirements: null };
const REQUESTER: Requester = {
  name: 'execution', title: null, prompt: 'Implement the following plan:\n\n# Plan', transcriptPath: '/t/exec.jsonl', cwd: '/w',
  report: null, summaryPath: null, index: 3, cli: '/home/.vibench/bin/vibench',
};
const text = (input: Parameters<typeof composeLaunch>[0]['message']) => composeLaunch({ message: input }).text;

describe('执行 plan', () => {
  it('带记录路径时 plan 之后是指向规划会话记录的一句，没有时直接接结尾要交代的那一段；origin execute', () => {
    const launch = composeLaunch({ message: { kind: 'execute', issue: ISSUE, plan: '# Plan\n', transcriptPath: '/t/plan.jsonl' } });
    expect(launch).toMatchObject({ images: [], origin: 'execute', sessionNote: null, systemAppend: undefined });
    expect(launch.text).toMatch(/^Implement the following plan:\n\n# Plan\n\n\nIf you need .*read the full transcript at: \/t\/plan\.jsonl\n\nWhen you finish, /);
    expect(launch.text.endsWith(`\n\n${FINISH_REPORT}`)).toBe(true);
    expect(text({ kind: 'execute', issue: ISSUE, plan: '# Plan\n', transcriptPath: null })).toBe(`Implement the following plan:\n\n# Plan\n\n\n${FINISH_REPORT}`);
  });

  it('账号的执行提示词：Issue 的值和记录路径都能用', () => {
    const template = '{{issueId}} #{{issueNumber}} {{issueTitle}} [{{planTranscript}}] {{plan}}';
    expect(text({ kind: 'execute', issue: ISSUE, plan: 'P', transcriptPath: '/t', template })).toBe('iss_1 #7 登录 [/t] P');
    expect(text({ kind: 'execute', issue: ISSUE, plan: 'P', transcriptPath: null, template })).toBe('iss_1 #7 登录 [] P');
    expect(EXECUTE_PROMPT_DEFAULT).toContain('{{planTranscriptNote}}');
  });
});

describe('合并', () => {
  it('合并提示词，阶段是 merge；没有上一条会话的记录时是空的；origin merge', () => {
    const input = { kind: 'merge' as const, issue: ISSUE, worktree: { path: '/wt/7', branch: 'vibench/7', target: 'main' }, projectPath: '/p', previousTranscript: null };
    const launch = composeLaunch({ message: input });
    expect(launch.origin).toBe('merge');
    expect(launch.text).toContain('You are in the merge phase of Vibench issue iss_1: 登录');
    expect(launch.text).toContain('Transcript of the session before this one: \n');
    expect(launch.text.startsWith(MERGE_PROMPT_DEFAULT.split('{{')[0]!)).toBe(true);
    const template = '{{phase}} {{issueNumber}} {{issueDescription}}|{{extraRequirements}}|{{workdir}} {{branch}} {{target}} {{projectPath}} {{previousTranscript}}';
    expect(text({ ...input, previousTranscript: '/t/x', template })).toBe('merge 7   描述\n||/wt/7 vibench/7 main /p /t/x');
  });
});

describe('Rebase', () => {
  it('rebase 提示词，阶段是 rebase；变量与合并相同；origin rebase', () => {
    const input = { kind: 'rebase' as const, issue: ISSUE, worktree: { path: '/wt/7', branch: 'vibench/7', target: 'main' }, projectPath: '/p', previousTranscript: null };
    const launch = composeLaunch({ message: input });
    expect(launch.origin).toBe('rebase');
    expect(launch.text).toContain('You are in the rebase phase of Vibench issue iss_1: 登录');
    expect(launch.text).toContain('`git rebase main`');
    expect(launch.text).toContain('Transcript of the session before this one: \n');
    expect(launch.text.startsWith(REBASE_PROMPT_DEFAULT.split('{{')[0]!)).toBe(true);
    const template = '{{phase}} {{issueNumber}} {{issueDescription}}|{{extraRequirements}}|{{workdir}} {{branch}} {{target}} {{projectPath}} {{previousTranscript}}';
    expect(text({ ...input, previousTranscript: '/t/x', template })).toBe('rebase 7   描述\n||/wt/7 vibench/7 main /p /t/x');
  });
});

describe('Code Review 和验证', () => {
  const review = { kind: 'review' as const, issue: ISSUE, baseCommit: null, number: 2, requester: REQUESTER };
  const verification = { kind: 'verification' as const, issue: ISSUE, planVersion: null, number: 1, reviewReport: null, requester: REQUESTER };

  it('没有的值：额外要求、回报、plan 是 None.，base commit 和 Code Review 报告是空的', () => {
    const template = '{{extraRequirements}}|{{requesterReport}}|{{baseCommit}}|{{reviewNumber}}';
    expect(text({ ...review, template })).toBe(`${NONE}|${NONE}||2`);
    const accepted = '{{extraRequirements}}|{{requesterReport}}|{{planVersion}}|{{reviewReport}}|{{verificationNumber}}';
    expect(text({ ...verification, template: accepted })).toBe(`${NONE}|${NONE}|${NONE}||1`);
  });

  it('申请的会话：没有 title 时取第一条消息第一行；总结找到时是路径，没找到时说怎么读，命令行不能用时只说没找到', () => {
    const template = '{{requesterName}}|{{requesterTitle}}|{{requesterTranscript}}|{{workdir}}|{{requesterSummary}}';
    expect(text({ ...review, template })).toBe(`execution|Implement the following plan:|/t/exec.jsonl|/w|${summaryNotFoundYet(REQUESTER.cli!, 3)}`);
    expect(text({ ...review, requester: { ...REQUESTER, cli: null }, template })).toContain(`|${SUMMARY_NOT_FOUND}`);
    expect(text({ ...verification, requester: { ...REQUESTER, summaryPath: '/w/kb/s.md', report: '开发完成。' }, template: `${template}|{{requesterReport}}` }))
      .toBe('execution|Implement the following plan:|/t/exec.jsonl|/w|/w/kb/s.md|开发完成。');
  });

  it('没有会话的 Issue（提示词页的预览）：回报是 None.，申请会话的其余值是空的', () => {
    const template = '{{requesterReport}}|{{requesterName}}|{{requesterTitle}}|{{requesterTranscript}}|{{requesterSummary}}|{{workdir}}';
    expect(text({ ...review, requester: null, template })).toBe(`${NONE}|||||`);
    expect(text({ ...verification, requester: null, template })).toBe(`${NONE}|||||`);
  });

  it('默认提示词，origin 各是 review、verification', () => {
    expect(composeLaunch({ message: review })).toMatchObject({ origin: 'review' });
    expect(composeLaunch({ message: verification })).toMatchObject({ origin: 'verification' });
    expect(text(review)).toContain('This is Code Review session #2 of the issue. Work in `/w`.');
    expect(text({ ...verification, reviewReport: '# 报告' }).endsWith('Code Review report:\n# 报告')).toBe(true);
    expect(REVIEW_PROMPT_DEFAULT).toContain('{{requesterSummary}}');
    expect(VERIFICATION_PROMPT_DEFAULT).toContain('{{reviewReport}}');
  });
});

it('执行 plan的逐字快照', async () => {
  const message = composeLaunch({ message: { kind: 'execute', issue: ISSUE, plan: '# Plan\n', transcriptPath: '/t/plan.jsonl' } }).text;
  await expect(message).toMatchFileSnapshot('messages/execute.txt');
});
