import { describe, expect, it, vi } from 'vitest';
import { shellNotice, ShellUpdates } from '../src/lib/shell-update.ts';
import { fakeWorker } from './support/shell-worker.ts';

// The hosted page and its offline shell's new versions (kb/plans/2026-11-05-hosted-offline-shell.md PRD
// 功能 2): a worker that serves another build than this page's, every file of it kept, is 新版本已就绪;
// 刷新 hands the drafts over first; the notice can be closed for this page; and, for the version gate,
// the page can ask the static site whether there is a newer web and hear how its download ends.

const PAGE = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const NEWER = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

function updates(worker = fakeWorker(), flushed = true) {
  const reloader = { flushDrafts: vi.fn(() => flushed), reload: vi.fn() };
  const shell = new ShellUpdates(worker, PAGE);
  shell.useReloader(reloader);
  shell.listen();
  return { shell, worker, reloader };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('新版本已就绪', () => {
  it('开页时问一次控制页面的 worker；它服务的就是这个构建：不提示', () => {
    const { shell, worker } = updates();

    expect(worker.asked).toBe(1);
    worker.says(PAGE);

    expect(shell.view.ready).toBeUndefined();
    expect(shellNotice(shell.view)).toBeUndefined();
  });

  it('没有 worker 控制这个页面（第一次打开，从网上来的）：不问', () => {
    const worker = fakeWorker({ controlled: false });
    updates(worker);

    expect(worker.asked).toBe(0);
  });

  it('接管的 worker 服务另一个构建：新版本已就绪，带刷新，可以关掉', () => {
    const { shell, worker } = updates();
    const changed = vi.fn();
    shell.watch(changed);

    worker.says(NEWER);

    expect(shell.view.ready).toBe(NEWER);
    expect(changed).toHaveBeenCalled();
    expect(shellNotice(shell.view)).toMatchObject({
      title: '新版本已就绪',
      action: { kind: 'refresh', label: '刷新' },
    });
  });

  it('worker 又回到这个页面的构建（发布回滚）：不再提示', () => {
    const { shell, worker } = updates();
    worker.says(NEWER);

    worker.says(PAGE);

    expect(shell.view.ready).toBeUndefined();
  });

  it('关掉之后这个页面不再提示，又来了更新的构建也不提示', () => {
    const { shell, worker } = updates();
    worker.says(NEWER);

    shell.dismiss();
    worker.says('cccccccccccccccccccccccccccccccccccccccc');

    expect(shellNotice(shell.view)).toBeUndefined();
    expect(shell.view.ready).toBe('cccccccccccccccccccccccccccccccccccccccc');
  });

  it('刷新：先交接草稿，再刷新', () => {
    const { shell, worker, reloader } = updates();
    worker.says(NEWER);
    const order: string[] = [];
    reloader.flushDrafts.mockImplementation(() => {
      order.push('drafts');
      return true;
    });
    reloader.reload.mockImplementation(() => order.push('reload'));

    shell.refresh();

    expect(order).toEqual(['drafts', 'reload']);
    expect(shellNotice(shell.view)).toMatchObject({ title: '正在刷新到新版本' });
    expect(shellNotice(shell.view)?.action).toBeUndefined();
  });

  it('草稿写不下：不刷新，说明会丢，给仍然刷新', () => {
    const { shell, worker, reloader } = updates(fakeWorker(), false);
    worker.says(NEWER);

    shell.refresh();

    expect(reloader.reload).not.toHaveBeenCalled();
    const notice = shellNotice(shell.view);
    expect(notice?.body).toContain('没能保存');
    expect(notice?.action).toEqual({ kind: 'force_refresh', label: '仍然刷新' });

    shell.forceRefresh();
    expect(reloader.reload).toHaveBeenCalledOnce();
  });

  it('注册 worker；回到前台时检查静态站有没有新版本，失败不提示', async () => {
    const { shell, worker } = updates();
    await shell.register();
    expect(worker.registered).toBe(1);

    worker.finds = 'unreachable';
    shell.check();
    await settle();

    expect(worker.updates).toBe(1);
    expect(shell.view.search).toBe('idle');
    expect(shellNotice(shell.view)).toBeUndefined();
  });
});

describe('找新版本（给版本闸门）', () => {
  it('静态站上没有更新的 sw.js：none', async () => {
    const { shell, worker } = updates();

    await shell.search();

    expect(worker.updates).toBe(1);
    expect(shell.view.search).toBe('none');
  });

  it('有：先是 downloading；装好后 worker 说出新构建：就绪', async () => {
    const { shell, worker } = updates();
    worker.finds = 'newer';

    const searching = shell.search();
    await settle();
    expect(shell.view.search).toBe('downloading');

    worker.says(NEWER);
    worker.installEnds(true);
    await searching;

    expect(shell.view.ready).toBe(NEWER);
    expect(shell.view.search).toBe('idle');
  });

  it('装好的消息还没到：问一次接管的 worker；它说的仍是这个构建：none', async () => {
    const { shell, worker } = updates();
    worker.finds = 'newer';
    const searching = shell.search();
    await settle();
    const before = worker.asked;

    worker.installEnds(true);
    await searching;
    expect(worker.asked).toBe(before + 1);
    worker.says(PAGE);

    expect(shell.view.search).toBe('none');
    expect(shell.view.ready).toBeUndefined();
  });

  it('下载没完成（断网、空间不够，worker 被丢弃）：failed', async () => {
    const { shell, worker } = updates();
    worker.finds = 'newer';
    const searching = shell.search();
    await settle();

    worker.installEnds(false);
    await searching;

    expect(shell.view.search).toBe('failed');
  });

  it('检查本身失败（连不上静态站）：failed', async () => {
    const { shell, worker } = updates();
    worker.finds = 'unreachable';

    await shell.search();

    expect(shell.view.search).toBe('failed');
  });

  it('已经就绪：不再检查；正在找：不重复检查', async () => {
    const { shell, worker } = updates();
    worker.finds = 'newer';
    void shell.search();
    void shell.search();
    await settle();
    expect(worker.updates).toBe(1);

    worker.says(NEWER);
    await shell.search();
    expect(worker.updates).toBe(1);
  });

  it('浏览器没有 service worker：不受控制，找不到', async () => {
    const shell = new ShellUpdates(undefined, PAGE);
    shell.listen();

    expect(shell.controlled()).toBe(false);
    await shell.search();
    expect(shell.view.search).toBe('failed');
  });
});
