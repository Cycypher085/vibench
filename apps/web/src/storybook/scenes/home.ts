import type { Issue } from '@/lib/api/types.ts';
import type { World } from '../fake-server.ts';
import { ago, defaultCategories, issue, project, PROJECT_ID, session, worktree } from '../fixtures.ts';
import { agent, master, MASTER_ID, parts, quotaWindow, sub, SUB_ID } from './devices.ts';
import { workbenchOverview } from './workbench.ts';
import { withChanges } from '../issue-changes.ts';

// The home page and the project list (kb/plans/2026-10-27-nav-redesign/home-and-projects.md): the
// Workbench's issues in every state across three projects, and two devices, one online and close
// to a limit, one offline with its quota past the reset.

const DOCS_PROJECT_ID = 'prj_docs';

const MINUTE = 60;
const HOUR = 3600;
const later = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();

/** An issue that ended `secondsAgo`, done unless said otherwise. */
function endedIssue(
  id: string,
  projectId: string,
  title: string,
  secondsAgo: number,
  status: 'done' | 'cancelled' = 'done',
): Issue {
  const ended = session({
    id: `ses_${id.replace(/^iss_/, '')}`,
    issueId: id,
    status: 'ended',
    endReason: 'stopped',
    createdAt: ago(secondsAgo + HOUR),
    updatedAt: ago(secondsAgo),
    endedAt: ago(secondsAgo),
  });
  return issue({
    id,
    projectId,
    title,
    endedAt: ago(secondsAgo),
    createdAt: ago(secondsAgo + 2 * HOUR),
    updatedAt: ago(secondsAgo),
    run: {
      status,
      session: ended,
      sessions: [ended],
    },
    board: { categoryId: `cat_${projectId}_done` },
  });
}

/**
 * The verification session said it passed three minutes ago: the issue waits on the user to confirm.
 * `unmerged`: a worktree issue whose branch has three commits not merged, so that ending it asks.
 */
function verificationWaiting(unmerged = false): Issue {
  const execution = session({
    id: 'ses_accept_exec',
    issueId: 'iss_accept',
    status: 'ended',
    endReason: 'stopped',
    createdAt: ago(40 * MINUTE),
    updatedAt: ago(12 * MINUTE),
    endedAt: ago(12 * MINUTE),
  });
  const verification = session({
    id: 'ses_accept',
    issueId: 'iss_accept',
    name: 'verification',
    source: 'verification',
    createdAt: ago(10 * MINUTE),
    updatedAt: ago(3 * MINUTE),
  });
  return issue({
    id: 'iss_accept',
    projectId: PROJECT_ID,
    board: { categoryId: `cat_${PROJECT_ID}_in_review` },
    title: '订单导出 CSV',
    createdAt: ago(45 * MINUTE),
    updatedAt: ago(3 * MINUTE),
    run: {
      attention: { reason: 'verification_passed', since: ago(3 * MINUTE), note: null, reportId: null },
      session: verification,
      sessions: [execution, verification],
      ...(unmerged && {
        workspace: 'worktree' as const,
        worktree: worktree({
          branch: 'vibench/iss_accept',
          path: '/Users/me/.vibench/worktrees/shop-api/vibench-iss_accept',
        }),
      }),
    },
  });
}

/** The issue planned in a session two days ago before the one now at work, which became its main one. */
function plannedLongAgo(held: Issue): Issue {
  const planning = session({
    id: `${held.run.session!.id}_plan`,
    issueId: held.id,
    name: 'planning',
    planMode: true,
    status: 'ended',
    endReason: 'stopped',
    createdAt: ago(2 * 86_400),
    updatedAt: ago(2 * 86_400 - HOUR),
    endedAt: ago(2 * 86_400 - HOUR),
  });
  return withChanges(held, { createdAt: ago(2 * 86_400 + 5 * MINUTE), run: { sessions: [planning, held.run.session!] } });
}

/**
 * Three projects: shop-api and admin-web with the Workbench's issues (a plan waiting 40 minutes, a
 * question 25, a verification to confirm 3; one at work 50 minutes after a planning session two days
 * ago, one shelved on a question; two drafts), and
 * docs-site with only an issue done days ago. Two issues ended today, one of them cancelled. Two
 * devices: the Mac mini online, Claude's five hours close to the limit; the MacBook Pro offline since
 * five hours, its five hours past the reset and Codex without data.
 */
export function homeOverview(options: { unmerged?: boolean } = {}): World {
  const held = workbenchOverview();
  const docs = project({
    id: DOCS_PROJECT_ID,
    name: 'docs-site',
    path: '/Users/me/Code/docs-site',
    createdAt: ago(30 * 86_400),
  });
  const issues = held.issues
    // The end of a turn gives way to the verification to confirm: one row of each kind.
    .filter((item) => item.id !== 'iss_turn')
    .map((item) => (item.id === 'iss_done' ? withChanges(item, { endedAt: ago(15 * MINUTE) }) : item))
    // The one at work planned two days ago: its row tells how long the session at work has run.
    .map((item) => (item.id === 'iss_work' ? plannedLongAgo(item) : item))
    // An ended issue last changed when it ended (the Workbench's scene leaves the fixture's minute ago).
    .map((item) => (item.endedAt ? withChanges(item, { updatedAt: item.endedAt }) : item));
  issues.push(
    verificationWaiting(options.unmerged),
    endedIssue('iss_cancel_today', PROJECT_ID, '试一下 Deno', 5 * MINUTE, 'cancelled'),
    endedIssue('iss_docs', DOCS_PROJECT_ID, '更新部署文档', 3 * 86_400),
  );
  return {
    ...held,
    projects: [...held.projects, docs],
    categories: [...held.categories, ...defaultCategories(DOCS_PROJECT_ID)],
    issues,
    devices: [master(), sub({ online: false, lastConnectedAt: ago(30 * HOUR), lastDisconnectedAt: ago(5 * HOUR) })],
    deviceDetails: {
      [MASTER_ID]: parts({
        agents: [
          agent('claude', {
            account: { label: 'r***@example.com', plan: 'Claude Max' },
            quota: {
              offline: false,
              windows: [
                quotaWindow({ status: 'allowed_warning', usedPercent: 92, resetsAt: later(2 * HOUR) }),
                quotaWindow({ window: 'seven_day', usedPercent: 38, resetsAt: later(4 * 86_400) }),
              ],
            },
          }),
          agent('codex', {
            account: { label: 'r***@example.com', plan: 'prolite' },
            quota: {
              offline: false,
              windows: [quotaWindow({ window: 'codex:10080', usedPercent: 25, resetsAt: later(5 * 86_400) })],
            },
          }),
        ],
      }),
      [SUB_ID]: parts({
        agents: [
          agent('claude', {
            account: { label: 'w***@example.org', plan: 'Claude Pro' },
            quota: {
              offline: true,
              windows: [
                quotaWindow({ usedPercent: 8, resetsAt: ago(3 * HOUR), observedAt: ago(6 * HOUR), expired: true }),
                quotaWindow({
                  window: 'seven_day',
                  usedPercent: 1,
                  resetsAt: later(3 * 86_400),
                  observedAt: ago(6 * HOUR),
                }),
              ],
            },
          }),
          agent('codex', {
            account: { label: 'w***@example.org', plan: 'prolite' },
            quota: { offline: true, windows: [] },
          }),
        ],
      }),
    },
  };
}
