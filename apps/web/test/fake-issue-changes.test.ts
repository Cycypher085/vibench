import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Issue, IssueInput, PushEvent } from '../src/lib/api/types.ts';
import { FakeServer } from '../src/storybook/fake-server.ts';
import { issue, world } from '../src/storybook/fixtures.ts';
import * as scenes from '../src/storybook/scenes.ts';
import * as queueScenes from '../src/storybook/scenes/queue.ts';
import * as reportScenes from '../src/storybook/scenes/reports.ts';
import type { World } from '../src/storybook/fake-server.ts';
import { issue as testIssue } from './support/items.ts';

// API 108 sends an issue's own fields at the top, its execution only in `run` and its column only in
// `board` (kb/plans/2026-12-09-deck/issue-decoupling.md「A4」). The factories and the pretend server
// hold issues the same way; on their diagonal the issue's state and end go with its execution
// (src/storybook/issue-changes.ts). Attachments are no items, only `issue.attachments`.

const DRAFT: IssueInput = {
  title: 't',
  description: 'd',
  agent: 'claude',
  model: 'claude-opus-5-5',
  workspace: 'main',
  planMode: false,
  extraRequirements: null,
  dependsOn: [],
};

function sentByServer(): Issue {
  const fixtures = join(import.meta.dirname, '../../server/test/fixtures/decoupling');
  const wire = JSON.parse(readFileSync(join(fixtures, 'wire.json'), 'utf8')) as { issues: { issue: Issue }[] };
  return wire.issues[0]!.issue;
}

function shape(held: Issue) {
  return { issue: Object.keys(held).sort(), run: Object.keys(held.run).sort(), board: Object.keys(held.board).sort() };
}

describe('造出的 Issue 和 Server 发的同样分层', () => {
  it('两份工厂、假 Server 读到的和新建的 Issue，字段与 Server 导出的 Issue 一模一样', async () => {
    const expected = shape(sentByServer());
    expect(shape(issue())).toEqual(expected);
    expect(shape(testIssue())).toEqual(expected);
    const server = new FakeServer(world({ issues: [issue({ id: 'iss_1' })] }));
    expect(shape(await server.api.getIssue('iss_1'))).toEqual(expected);
    const project = (await server.api.listProjects())[0]!;
    const { issue: made } = await server.api.createIssue(project.id, DRAFT, { start: false });
    expect(shape(made)).toEqual(expected);
  });

  it('故事用的每个场景里，每个 Issue 的字段也和 Server 导出的一模一样', () => {
    const expected = shape(sentByServer());
    const built = Object.entries({ ...scenes, ...queueScenes, ...reportScenes })
      .filter(([, make]) => typeof make === 'function' && make.length === 0)
      .map(([name, make]) => [name, (make as () => unknown)()] as const)
      .filter((entry): entry is readonly [string, World] => Array.isArray((entry[1] as World | undefined)?.issues));
    expect(built.length).toBeGreaterThan(20);
    for (const [name, held] of built)
      for (const each of held.issues) expect({ scene: name, ...shape(each) }).toEqual({ scene: name, ...expected });
  });

  it('工厂按层合并给的值：run 只改给的字段，执行结束时 Issue 跟着关，版本跟着 updatedAt', () => {
    const made = issue({
      updatedAt: '2026-12-13T03:00:00.000Z',
      endedAt: '2026-12-13T02:00:00.000Z',
      run: { status: 'done', taskBranch: 'b' },
      board: { categoryId: 'cat_x' },
    });
    expect(made).toMatchObject({
      state: 'done',
      endedAt: '2026-12-13T02:00:00.000Z',
      board: { categoryId: 'cat_x' },
      revision: '2026-12-13T03:00:00.000Z',
      run: { status: 'done', taskBranch: 'b', endedAt: '2026-12-13T02:00:00.000Z', model: 'claude-opus-5-5' },
    });
    expect(made.run.sessions).toEqual([made.run.session]);
    expect(testIssue({ run: { status: 'cancelled' } }).state).toBe('dropped');
    expect(issue({ state: 'done', run: { status: 'draft' } }).state).toBe('done');
  });
});

describe('假 Server 按 run 存 Issue', () => {
  it('场景造好后又直接改了 run：读到的就是改过的值', async () => {
    const held = issue({ id: 'iss_1', run: { status: 'running' } });
    held.run.errorText = '停了';
    const server = new FakeServer(world({ issues: [held] }));
    const read = await server.api.getIssue('iss_1');
    expect(read.run).toMatchObject({ status: 'running', errorText: '停了' });
  });

  it('改执行状态时 Issue 跟着关，推送的和之后读到的一样，版本号变大', async () => {
    const server = new FakeServer(world({ issues: [issue({ id: 'iss_1', run: { status: 'running' } })] }));
    const before = (await server.api.getIssue('iss_1')).revision;
    const pushed: PushEvent[] = [];
    vi.spyOn(server, 'push').mockImplementation((event) => void pushed.push(event));
    server.setIssue(server.issue('iss_1'), { run: { status: 'done', endedAt: '2026-12-13T03:00:00.000Z' } });
    const event = pushed.find((each) => each.type === 'issue.updated');
    expect(event?.type === 'issue.updated' && event.issue).toMatchObject({
      state: 'done',
      endedAt: '2026-12-13T03:00:00.000Z',
      run: { status: 'done', endedAt: '2026-12-13T03:00:00.000Z' },
    });
    const read = await server.api.getIssue('iss_1');
    expect(read.run.status).toBe('done');
    expect(read.revision > before).toBe(true);
    expect(event?.type === 'issue.updated' && event.issue.revision).toBe(read.revision);
  });

  it('新建的 Issue 是草稿，在 Backlog 列', async () => {
    const server = new FakeServer(world());
    const project = (await server.api.listProjects())[0]!;
    const { issue: made } = await server.api.createIssue(project.id, DRAFT, { start: false });
    expect(made).toMatchObject({ state: 'open', planned: false, run: { status: 'draft' } });
    expect(made.board.categoryId).toBe(`cat_${project.id}_backlog`);
  });
});

describe('假 Server 的附件不是 item', () => {
  it('保存时绑上的附件在 issue.attachments 里，文件读得到，item 列表里没有', async () => {
    const server = new FakeServer(world());
    const project = (await server.api.listProjects())[0]!;
    const upload = await server.api.uploadAttachment(new Blob(['hi'], { type: 'text/plain' }), {
      name: 'a.txt',
      width: null,
      height: null,
    });
    const { issue: made } = await server.api.createIssue(
      project.id,
      { ...DRAFT, attachments: [upload.id] },
      { start: false },
    );
    expect(made.attachments).toMatchObject([{ name: 'a.txt', mime: 'text/plain' }]);
    expect(await server.api.listIssueItems(made.id)).toEqual([]);
    expect(server.api.fileUrl(made.id, made.attachments[0]!.fileId)).toBeTruthy();

    const kept = await server.api.updateIssue(made.id, { expectedRevision: made.revision, attachments: [] });
    expect(kept.attachments).toEqual([]);
    expect(await server.api.listIssueItems(made.id)).toEqual([]);
  });
});
