// The situations the pages are opened in, as the pretend server holds them: what the core pages'
// stories show (kb/docs/storybook.md), and data some logic tests borrow. The session scenes have one
// issue (ISSUE_ID) with one session (SESSION_ID). One file a feature, the builders they share in
// scenes/timeline.ts:
//
//   scenes/turns.ts      a draft, claude at work
//   scenes/process.ts    the session ended
//   scenes/questions.ts  claude's question
//   scenes/plans.ts      a plan to review, with the hand-written annotations
//   scenes/projects.ts   a project's issues, for the issue list and the board
//   scenes/devices.ts    the builders of devices: a master and a sub-device, checks, quota
//   scenes/workbench.ts  the Workbench: issues in every tab of its sidebar, a question or a plan waiting on the user
//   scenes/home.ts       the home page: issues in every state across three projects, two devices and their quota

export * from './scenes/devices.ts';
export * from './scenes/home.ts';
export * from './scenes/plans.ts';
export * from './scenes/process.ts';
export * from './scenes/projects.ts';
export * from './scenes/questions.ts';
export * from './scenes/turns.ts';
export * from './scenes/workbench.ts';
