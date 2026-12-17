// Runs one of the dispatcher's git commands in a process of its own, for git-env.test.ts: the
// variables the test gives it are then in its environment from the start, as the dispatcher's are.
// (Bun.spawn without env passes the environment the process started with, not later changes to
// process.env, so setting them inside the test process proves nothing.)
//
//   bun test/support/git-command.ts <worktreeCreate|worktreeStatus> '<JSON array of arguments>'
import { worktreeCreate, worktreeStatus } from '../../src/commands/worktree.ts';

const commands: Record<string, (...args: any[]) => Promise<unknown>> = {
  worktreeCreate,
  worktreeStatus,
};
const [name, args] = process.argv.slice(2);
console.log(JSON.stringify(await commands[name!]!(...JSON.parse(args!))));
