import { expect, it } from '@vibench/test-kit';
import { issueAttentionSpans } from '../src/db/schema.ts';
import { recordActivity } from '../src/domain/issue-sessions/activities.ts';
import { openInterval } from '../src/domain/issue-sessions/attention-spans.ts';
import { listActivities } from '../src/domain/issue-views/activities.ts';
import { bench, holding, turnEnds } from './support/queue.ts';

it('清空会话留下两种编辑和评论，删掉结束、重新打开及其关注区间', async () => {
  const b = await bench();
  const issue = await holding(b);
  await turnEnds(b.dispatcher, issue.run.session.id);
  const at = b.server.clock.now().toISOString();
  const issueId = issue.id;
  recordActivity(b.db, { issueId, kind: 'edited', data: { changes: [{ field: 'title', before: 'a', after: 'b' }] } }, at, 'title');
  recordActivity(b.db, { issueId, kind: 'edited', data: { changes: [{ field: 'planMode', before: true, after: false }] } }, at, 'mode');
  recordActivity(b.db, { issueId, kind: 'comment', data: { author: { type: 'user' }, text: '保留' } }, at, 'note');
  recordActivity(b.db, { issueId, kind: 'accepted', data: {} }, at, 'done');
  recordActivity(b.db, { issueId, kind: 'reopened', data: {} }, at, 'again');
  openInterval(b.db, 'again', at);
  const result = await b.server.api.delete(`/api/issues/${issue.id}/sessions`);
  expect(result.status).toBe(200);
  const rows = listActivities(b.db, issueId);
  expect(rows.map((row) => row.kind)).toEqual(['created', 'edited', 'edited', 'comment']);
  expect(rows.slice(1).map((row) => row.id)).toEqual(['title', 'mode', 'note']);
  expect(b.db.select().from(issueAttentionSpans).all()).toEqual([]);
});
