import { expect, it } from '@vibench/test-kit';
import type { IssueEditChange } from '@vibench/http';
import { activityOwner, markActivityFailed, recordActivity } from '../src/domain/issue-sessions/activities.ts';
import { agentActivity, listActivities } from '../src/domain/issue-views/activities.ts';
import { clearAttention, raiseAttention } from '../src/domain/issue-sessions/attention.ts';
import { reportFixture, T } from './support/report-fixture.ts';
import { deckExample } from '../../../packages/http/test/fixtures/deck.ts';
import { clearLifecycleActivities } from '../src/domain/issues/activities.ts';

it('Coordinator 和外部改状态的动态只进 Issue，推送与读取相同，清执行历史后仍保留', () => {
  const { db } = reportFixture();
  const { changes } = deckExample('p', 'i');
  try {
    const events = [];
    for (const kind of ['coordinator_started', 'coordinator_ended', 'state_changed'] as const) {
      const data = changes[kind];
      expect(activityOwner(kind, data)).toBe('issue');
      const { webEvents } = recordActivity(db, { issueId: 'i', kind, data }, T);
      const pushed = webEvents.find(event => event.type === 'issue.activity.updated')!.activity;
      expect(pushed).toMatchObject({ kind, data, sessionId: null, sessionItemId: null, attention: null });
      events.push(pushed);
    }
    clearLifecycleActivities(db, 'i');
    expect(listActivities(db, 'i')).toEqual(events);
    expect(db.$client.prepare('SELECT count(*) AS n FROM issue_run_activities WHERE issueId = ?').get('i')).toEqual({ n: 0 });
  } finally {
    db.$client.close();
  }
});

it('一次编辑只记一条，含任一 Issue 字段就归 Issue，只有进 To Merge 的确认归执行', () => {
  const setting: IssueEditChange = { field: 'extraRequirements', before: null, after: 'verify' };
  const changes: IssueEditChange[] = [
    { field: 'title', before: 'a', after: 'b' },
    { field: 'description', before: 'a', after: 'b' },
    { field: 'dependsOn', before: [], after: [] },
    { field: 'attachments', before: [], after: ['a'] },
  ];
  expect(activityOwner('edited', { changes: [setting] })).toBe('run');
  for (const change of changes) {
    expect(activityOwner('edited', { changes: [setting, change] })).toBe('issue');
  }
  expect(activityOwner('accepted', {})).toBe('issue');
  expect(activityOwner('accepted', { stage: 'merged' })).toBe('issue');
  expect(activityOwner('accepted', { stage: 'to_merge' })).toBe('run');
});

it('同毫秒 Web 按写入顺序，Agent 按 id 取最近的动态', () => {
  const { db } = reportFixture();
  try {
    recordActivity(db, { issueId: 'i', kind: 'reopened', data: {} }, T, 'z');
    recordActivity(db, { issueId: 'i', kind: 'shelved', data: { reason: 'reopened' } }, T, 'a');
    expect(listActivities(db, 'i').map((row) => row.kind)).toEqual(['reopened', 'shelved']);
    expect(agentActivity(db, 'i').map((row) => row.kind)).toEqual(['shelved', 'reopened']);
    expect(agentActivity(db, 'i', 1).map((row) => row.kind)).toEqual(['reopened']);
  } finally {
    db.$client.close();
  }
});

it('同毫秒动态本身变更和关注交错时，两个写入方都从对外版本推进', () => {
  const { db } = reportFixture();
  try {
    const { id } = recordActivity(db, { issueId: 'i', kind: 'interrupt', data: {} }, T);
    raiseAttention(db, 'i', 'reopened', { activityId: id }, T);
    const opened = listActivities(db, 'i')[0]!;
    markActivityFailed(db, id, 'busy', T);
    const failed = listActivities(db, 'i')[0]!;
    clearAttention(db, 'i', { by: 'ended' }, T);
    const closed = listActivities(db, 'i')[0]!;
    expect(failed.updatedAt > opened.updatedAt).toBe(true);
    expect(closed.updatedAt > failed.updatedAt).toBe(true);
  } finally {
    db.$client.close();
  }
});

for (const kind of ['reopened', 'interrupt'] as const) {
  it(kind + ' 同毫秒开启和了结关注，推送版本严格递增并和列表一致', () => {
    const { db } = reportFixture();
    try {
      const { id } = recordActivity(db, { issueId: 'i', kind, data: {} }, T);
      const table = kind === 'interrupt' ? 'issue_run_activities' : 'issue_activities';
      const read = () => db.$client.prepare('SELECT * FROM ' + table + ' WHERE id = ?').get(id);
      const before = read();
      const opened = raiseAttention(db, 'i', 'reopened', { activityId: id }, T).find(
        (event) => event.type === 'issue.activity.updated',
      )!.activity;
      const closed = clearAttention(db, 'i', { by: 'ended' }, T).find(
        (event) => event.type === 'issue.activity.updated',
      )!.activity;
      expect(read()).toEqual(before);
      expect(opened.updatedAt > T).toBe(true);
      expect(closed.updatedAt > opened.updatedAt).toBe(true);
      expect(closed.attention).toEqual({ since: T, until: T, outcome: 'handled' });
      expect(listActivities(db, 'i')).toEqual([closed]);
    } finally {
      db.$client.close();
    }
  });
}
