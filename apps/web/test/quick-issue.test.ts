import { describe, expect, it } from 'vitest';
import { forProject, isRewritten, seedDraft, type DockEntry } from '../src/lib/form-dock.ts';
import {
  opensInPlace,
  projectOrder,
  quickEntry,
  quickHint,
  quickProject,
  quickSummary,
  unsavedProjects,
  withFreshChoices,
} from '../src/lib/quick-issue.ts';
import { checkIssue } from '../src/lib/forms.ts';
import type { IssueChoices } from '../src/lib/api/types.ts';

const click = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };

const design: IssueChoices = {
  initialKind: 'design',
  planMode: false,
  designSkills: true,
  agent: 'claude',
  provider: 'subscription',
  model: 'claude-opus-5-5',
  effort: 'xhigh',
  executeAgent: null,
  executeProvider: null,
  executeModel: null,
  executeEffort: null,
  autoReview: true,
  reviewAgent: null,
  reviewProvider: null,
  reviewModel: null,
  reviewEffort: null,
  verificationMode: 'off',
  verificationAgent: null,
  verificationProvider: null,
  verificationModel: null,
  verificationEffort: null,
  mergeAgent: null,
  mergeProvider: null,
  mergeModel: null,
  mergeEffort: null,
};

function entry(id: string, patch: Partial<DockEntry> = {}, title = ''): DockEntry {
  const form = seedDraft();
  return {
    id,
    projectId: 'p',
    view: 'form',
    form: { ...form, input: { ...form.input, title } },
    updatedAt: 1,
    ...patch,
  };
}

describe('顶栏的 ＋：普通点击原地打开，其余照链接', () => {
  it('左键直接点才原地打开；⌘、Ctrl、Shift、Alt 和中键交给浏览器，在新标签页或新窗口打开新建页', () => {
    expect(opensInPlace(click)).toBe(true);
    expect(opensInPlace({ ...click, metaKey: true })).toBe(false);
    expect(opensInPlace({ ...click, ctrlKey: true })).toBe(false);
    expect(opensInPlace({ ...click, shiftKey: true })).toBe(false);
    expect(opensInPlace({ ...click, altKey: true })).toBe(false);
    expect(opensInPlace({ ...click, button: 1 })).toBe(false);
  });
});

describe('＋ 接着哪一份没存的新 Issue', () => {
  const entries = [
    entry('older', { updatedAt: 1 }, '上次写了一半'),
    entry('latest', { updatedAt: 5 }, '最近写的'),
    entry('other-project', { projectId: 'q', updatedAt: 9 }),
    entry('draft', { issueId: 'iss_1', updatedAt: 9 }),
    { id: 'detail', projectId: 'p', issueId: 'iss_2', view: 'detail', updatedAt: 9 } satisfies DockEntry,
  ];

  it('速记面板：同一个项目里还没创建的那份，写没写都接着，取最近改的', () => {
    expect(quickEntry(entries, 'p', 'sheet')?.id).toBe('latest');
  });

  it('不接别的项目的、已经是草稿的、详情状态的条目', () => {
    expect(quickEntry(entries, 'q', 'sheet')?.id).toBe('other-project');
    expect(quickEntry(entries.slice(2), 'p', 'sheet')).toBeUndefined();
  });

  it('钉住窗口：只接一份什么都没写的；写过的留在窄条上，再点 ＋ 开一份新的', () => {
    expect(quickEntry(entries, 'p', 'window')).toBeUndefined();
    const untouched = [...entries, entry('empty', { updatedAt: 2 })];
    expect(quickEntry(untouched, 'p', 'window')?.id).toBe('empty');
  });
});

describe('速记面板里那一行「其余沿用上次」', () => {
  it('写出初始会话和工作区', () => {
    expect(
      quickSummary({
        setting: { initialKind: 'planning', agent: 'claude', planMode: true, designSkills: true },
        workspace: 'main',
        fromLast: true,
      }),
    ).toEqual({ lead: '其余沿用上次', parts: ['规划 · plan mode', '主工作区'] });
  });

  it('还没有上次的选择时说按默认；worktree 写独立工作区', () => {
    expect(
      quickSummary({
        setting: { initialKind: 'design', agent: 'claude', planMode: false, designSkills: true },
        workspace: 'worktree',
        fromLast: false,
      }),
    ).toEqual({ lead: '其余按默认', parts: ['设计 · 设计 skill', '独立工作区'] });
  });
});

describe('打开时先用读到过的选择，最新的选择读到后换上', () => {
  it('没动过的设置换成最新的选择，已经写的标题、描述和附件留着', () => {
    const opened = seedDraft();
    const written = {
      ...opened,
      input: { ...opened.input, title: '首页卡片显示排队位置', description: '写出排在第几' },
    };
    const fresh = withFreshChoices(written, design);
    expect(fresh.input).toMatchObject({
      title: '首页卡片显示排队位置',
      description: '写出排在第几',
      initialKind: 'design',
      planMode: false,
    });
    expect(fresh.followUps.review.on).toBe(true);
    expect(fresh.followUps.verification.on).toBe(false);
    expect(fresh.attachments).toBe(written.attachments);
    expect(isRewritten(fresh)).toBe(true);
  });

  it('什么都没写时换上之后仍算没改过', () => {
    expect(isRewritten(withFreshChoices(seedDraft(), design))).toBe(false);
  });

  it('设置已经改过（在钉住窗口里），就不再换', () => {
    const opened = seedDraft();
    const changed = { ...opened, input: { ...opened.input, planMode: false } };
    expect(withFreshChoices(changed, design)).toBe(changed);
  });
});

describe('速记面板底部的提示', () => {
  const input = seedDraft().input;
  it('没写标题时说填了标题就能存；只写了空白时照表单的说法；能存时不说启动的事', () => {
    expect(quickHint(checkIssue(input))).toBe('填了标题就能存为草稿。');
    expect(quickHint(checkIssue({ ...input, title: '  ' }))).toBe('标题不能只有空白。');
    expect(quickHint(checkIssue({ ...input, title: '速记' }))).toBeUndefined();
  });
});

const listed = (id: string, lastIssueCreatedAt: string | null, createdAt = '2026-11-01T00:00:00.000Z') => ({
  id,
  name: id,
  createdAt,
  lastIssueCreatedAt,
});

describe('项目下拉框按最近新建 Issue 排序', () => {
  it('最近新建过 Issue 的在前，越近越靠前；时间相同按名字', () => {
    const projects = [
      listed('docs', '2026-11-19T08:00:00.000Z'),
      listed('shop-api', '2026-11-19T10:00:00.000Z'),
      listed('blog', '2026-11-19T08:00:00.000Z'),
    ];
    expect(projectOrder(projects).map((p) => p.id)).toEqual(['shop-api', 'blog', 'docs']);
  });

  it('还没建过 Issue 的排在最后，新添加的在前；不改传进来的数组', () => {
    const projects = [
      listed('old-empty', null, '2026-10-01T00:00:00.000Z'),
      listed('docs', '2026-11-12T08:00:00.000Z'),
      listed('new-empty', null, '2026-11-18T00:00:00.000Z'),
    ];
    const before = projects.map((p) => p.id);
    expect(projectOrder(projects).map((p) => p.id)).toEqual(['docs', 'new-empty', 'old-empty']);
    expect(projects.map((p) => p.id)).toEqual(before);
  });
});

describe('哪些项目里有一份写了没存的新建项', () => {
  const entries = [
    entry('written', { projectId: 'p' }, '写了一半'),
    entry('blank', { projectId: 'q' }),
    entry('draft', { projectId: 'r', issueId: 'iss_1' }, '草稿'),
    entry('detail-view', { projectId: 's', view: 'detail' }, '收成详情'),
    entry('mine', { projectId: 't' }, '正在写的'),
  ];

  it('只算还没创建、在表单里、写过的条目，不算正在写的这一份', () => {
    expect([...unsavedProjects(entries, 'mine')]).toEqual(['p']);
    expect([...unsavedProjects(entries)].sort()).toEqual(['p', 't']);
  });
});

describe('＋ 默认建在哪个项目', () => {
  const projects = [listed('shop-api', '2026-11-19T10:00:00.000Z'), listed('docs', '2026-11-19T12:00:00.000Z')];
  const notes = [entry('docs-note', { projectId: 'shop-api', updatedAt: 3 }, '写了没存'), entry('blank', { projectId: 'docs', updatedAt: 9 })];

  it('页面上有项目就建在它', () => {
    expect(quickProject({ trail: 'shop-api', projects, entries: notes, place: 'sheet' })).toBe('shop-api');
    expect(quickProject({ trail: 'gone', projects: [], entries: [], place: 'window' })).toBe('gone');
  });

  it('手机上没有页面项目：有写了没存的速记就接着最近改过的那一份的项目', () => {
    const later = entry('later', { projectId: 'docs', updatedAt: 5 }, '更晚写的');
    expect(quickProject({ projects, entries: notes, place: 'sheet' })).toBe('shop-api');
    expect(quickProject({ projects, entries: [...notes, later], place: 'sheet' })).toBe('docs');
  });

  it('那一份的项目已经不在列表里，或者没有写过的：选列表第一个，也就是最近新建过 Issue 的', () => {
    const orphan = [entry('orphan', { projectId: 'removed', updatedAt: 9 }, '项目删了')];
    expect(quickProject({ projects, entries: orphan, place: 'sheet' })).toBe('docs');
    expect(quickProject({ projects, entries: [notes[1]!], place: 'sheet' })).toBe('docs');
  });

  it('桌面窗口不去接没存的那份，直接选列表第一个', () => {
    expect(quickProject({ projects, entries: notes, place: 'window' })).toBe('docs');
  });

  it('一个项目都没有时没有默认', () => {
    expect(quickProject({ projects: [], entries: notes, place: 'sheet' })).toBeUndefined();
  });
});

describe('换项目时清掉只对原项目有意义的设置', () => {
  it('设备回到新项目的主设备，不依赖别的 Issue；标题、描述、附件和其余设置不变', () => {
    const opened = seedDraft(undefined, design);
    const written = {
      ...opened,
      input: { ...opened.input, title: '登录页', description: '加上通行密钥', deviceId: 'dsp_atlas', dependsOn: ['iss_1'], workspace: 'worktree' as const },
      attachments: [{ key: 'a', name: 'shot.png', mime: 'image/png', size: 3, status: 'done' as const }],
    };
    const moved = forProject(written);
    expect(moved.input.deviceId).toBeUndefined();
    expect(moved.input.dependsOn).toEqual([]);
    expect(moved.input).toMatchObject({ title: '登录页', description: '加上通行密钥', workspace: 'worktree', initialKind: 'design' });
    expect(moved.attachments).toBe(written.attachments);
    expect(moved.followUps).toBe(written.followUps);
    expect(moved.opening).toBe(written.opening);
  });

  it('什么都没写的一份换了项目仍算没改过', () => {
    expect(isRewritten(forProject(seedDraft(undefined, design)))).toBe(false);
  });
});
