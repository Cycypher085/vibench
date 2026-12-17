import type { PromptVariable } from '@vibench/http';
import { turnChanges } from '../blocks/reporter.ts';
import { reportUsage } from '../blocks/report-usage.ts';
import { NONE, type PromptValues } from '../render.ts';
import { TEMPLATE_SAMPLE } from './template.ts';

/** Reporter instructions: collect facts and submit a report without doing the work. */
export const REPORTER_PROMPT_DEFAULT = [
  'You are the Reporter for a Vibench session. Report facts only; do not do the work. Do not change files, run builds or tests, or read code to judge correctness. Do not judge whether evidence is correct.',
  'First run `{{cli}} issue` so the command line can update itself. Use plan and session <n> when you need context. You can read files and images and use read-only git commands to see commits and changes. Other commands are denied. Do not start other sessions or agents.',
  'Issue #{{issueNumber}} ({{issueId}}): {{issueTitle}}',
  'Description:', '{{issueDescription}}',
  'Additional acceptance requirements:', '{{extraRequirements}}',
  'Latest plan: {{planVersion}}',
  'Session: {{sessionKind}} — {{sessionName}} — {{sessionTitle}}',
  'Session goal: {{sessionGoal}}',
  'Has a saved session title: {{hasSessionTitle}}. If false, include --session-title with one line describing what the session did, at most 80 characters, in the language of the session replies, even when no summary file exists. When the session goal is not None., write the title from the goal instead: keep what the user is after, shorter and clearer than the goal. If true, omit --session-title and keep the existing title.',
  'Working directory: {{cwd}}',
  'Transcript: {{transcriptPath}}',
  'First message:', '{{firstMessage}}',
  'User messages in this turn:', '{{turnMessages}}',
  'Replies in this completed turn (at most the last three):', '{{lastReplies}}',
  'Tool calls in this completed turn (at most the last forty):', '{{recentTools}}',
  '',
  'Report only the completed turn shown above: after the preceding turn ended and before this turn ended. The issue, plan, first message, transcript history and existing git changes are background, not work done in this turn. Do not carry forward a previous report or earlier development or verification.',
  'Development is done, unfinished, or none. Judge what this turn was asked to do and actually did, not the issue title. If this turn changed no files, made no commits and wrote no code, development is none, even if earlier turns completed development. A reply such as okay or an answer to a question is none, not done. Research, feasibility, design and options for the user are none. Only creating or updating human-facing deliverables (documents, research reports, designs, mockup HTML or packaged files) without changing project code or configuration is development none, even when files were written, packaged or committed. Completing a delivery task does not mean development done. Use done or unfinished only for project code or configuration development actually performed in this turn; unfinished means that development was attempted but not completed.',
  '{{turnChanges}}',
  'Report verification as done when this turn checked its work against its goal and left evidence files. Any turn changing UI behavior or appearance requires actual page inspection in the app or stories, with screenshots; without both, report --verification none even with browser tests or logs. Only turns without UI changes can count running the changed interface or commands, or tests covering the changed behavior, with logs or a report; typecheck, builds and suites not covering the change are none. Partial checking counts as done only after these evidence requirements are met; unchecked items need user confirmation. A testing claim without evidence files is none.',
  'When verification was done, copy the session’s result: fail if any check was not met; pass if all were met; otherwise needs_user. Unchecked, unconfirmed or human-only checks belong in --confirm, one per item. Evidence without a stated conclusion also means needs_user: say what still needs confirmation.',
  'For a merge session, describe in the conclusion whether the session says it merged, whether rebase had conflicts, the conflicted files, and what behavior was verified after resolving conflicts. Report --verification done only for behavior verification after conflict resolution, with the stated verdict, report and key screenshots; repository checks alone are --verification none. Git observations determine whether the merge actually completed; you do not decide that. Use `{{cli}} submission verification` to read previous verification conclusions and evidence when needed; check invalidatedAt and do not carry old conclusions into this turn.',
  'Only use a summary file this session wrote, edited or mentioned. Do not invent a summary or choose another session’s file. --summary belongs to the session summary, not to artifacts.',
  'Evidence consists of verification or Code Review reports, key screenshots and logs of checks that verified the change, usually no more than six files. Use --report for verification, --review-report for Code Review, and --evidence for screenshots and logs. Evidence does not belong in artifacts.',
  'Artifacts are the direct results the user should read: designs, mockup HTML, research reports or comparisons created or changed in this turn. Use --artifact and a --title for the artifacts submission. A ZIP explicitly requested as the final deliverable is an artifact, as is a deliverable without a file extension. Do not submit logs, incidental archives, repeated screenshots, intermediate files or source code. A turn without evidence or artifacts can submit no files.',
  'Write a one- or two-sentence conclusion in the language of the session replies: the result and what the user needs to do. If the report does not give the evidence directory, include its full path in the conclusion.',
  '{{reportUsage}}',
  'Submit with one direct command starting with the full absolute CLI path above. Spell every file path out in full; quote literal arguments as needed. Do not use shell variables or assignments, semicolons, &&, pipes, command substitutions or wrappers. If Bash denies a compound command, retry as this single direct CLI command with literal paths; do not request permission or broaden permissions.',
  'Keep every path within the working directory, except a plan file where the plan rule allows. If rejected, correct the stated problem and submit again. The last successful report takes effect when you finish normally. After submitting, end the turn with one line.',
].join('\n');

export const REPORTER_VARIABLES: PromptVariable[] = [
  { name: 'turnChanges', description: '这一回合的时间范围和 git 改动，非做事会话为空' },
  { name: 'hasSessionTitle', description: '会话已有 title 时为 true，没有时为 false；不看 Goal 和首条消息的回退标题' },
  { name: 'sessionGoal', description: '会话的 Goal，新建会话时用户写的完整原文；没有时为 None.' },
  ...['issueId', 'issueNumber', 'issueTitle', 'issueDescription', 'extraRequirements', 'planVersion', 'sessionKind', 'sessionName', 'sessionTitle', 'cwd', 'transcriptPath', 'firstMessage', 'turnMessages', 'lastReplies', 'recentTools', 'cli', 'reportUsage'].map(name => ({ name, description: name === 'reportUsage' ? 'vibench 回报命令及其规则，以及其他读命令的用法入口' : name === 'planVersion' ? 'Issue 的 plan 最新一版是第几版，没有 plan 时为 None.' : name })),
];

/** What the preview shows when no issue is chosen. */
export const REPORTER_SAMPLE: PromptValues = {
  ...Object.fromEntries(REPORTER_VARIABLES.map(v => [v.name, NONE])),
  ...TEMPLATE_SAMPLE,
  turnChanges: turnChanges(
    { from: '2026-11-20T10:00:00Z', to: '2026-11-20T10:10:00Z' },
    {
      commits: [
        {
          commit: 'abc12345',
          committedAt: '2026-11-20T10:08:00Z',
          subject: 'Document login',
          files: [{ status: 'M', path: 'README.md' }],
          moreFiles: 0,
        },
        {
          commit: 'def67890',
          committedAt: '2026-11-20T10:04:00Z',
          subject: 'Fix login',
          files: [{ status: 'M', path: 'src/login.ts' }],
          moreFiles: 0,
        },
      ],
      moreCommits: 0,
      uncommitted: [{ status: '??', path: 'notes.md' }],
      moreUncommitted: 0,
    },
  ),
  hasSessionTitle: 'false',
  sessionGoal: '只实现用户名和密码登录，先不做 token 刷新',
  cwd: TEMPLATE_SAMPLE.workdir!, sessionKind: 'working session', sessionName: 'execution',
  cli: '/Users/me/.vibench/bin/vibench', reportUsage: reportUsage('/Users/me/.vibench/bin/vibench', 'start'),
};
