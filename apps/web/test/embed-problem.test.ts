import { EMBED_LIMIT } from '@vibench/connection/artifact-page';
import { describe, expect, it } from 'vitest';
import { embedBlocked, embedProblemLine, previewProblem } from '../src/lib/embed-problem.ts';

// Why a plan's embedded preview shows a line instead of the file
// (kb/plans/2026-11-14-plan-artifact-links/inline-preview.md「加载」): decided before anything is
// read (the file's standing, its size, whether this page can run it), or said by what tried to show it.

const page = (size = 2048) => ({ mime: 'text/html', size });
const image = (size = 2048) => ({ mime: 'image/png', size });
const local = { hosted: false, sandbox: false };
const hosted = { hosted: true, sandbox: true };

describe('embedBlocked：还没读就知道显示不了', () => {
  it('文件在、大小在限内：不拦', () => {
    for (const standing of ['shown', 'changed', 'reading'] as const) {
      expect(embedBlocked(page(), standing, local)).toBeUndefined();
      expect(embedBlocked(image(), standing, hosted)).toBeUndefined();
    }
  });

  it('不在原处、设备离线、读不出：照文件的状态说', () => {
    for (const standing of ['gone', 'offline', 'unreadable'] as const) {
      expect(embedBlocked(page(), standing, local)).toBe(standing);
      expect(embedBlocked(image(), standing, hosted)).toBe(standing);
    }
  });

  it('本机：只有 HTML 有上限（?view=embed 读整个文件），图片没有', () => {
    expect(embedBlocked(page(EMBED_LIMIT), 'shown', local)).toBeUndefined();
    expect(embedBlocked(page(EMBED_LIMIT + 1), 'shown', local)).toBe('too_large');
    expect(embedBlocked(image(EMBED_LIMIT + 1), 'shown', local)).toBeUndefined();
  });

  it('托管：图片和 HTML 都只读到上限', () => {
    expect(embedBlocked(page(EMBED_LIMIT + 1), 'shown', hosted)).toBe('too_large');
    expect(embedBlocked(image(EMBED_LIMIT + 1), 'shown', hosted)).toBe('too_large');
    expect(embedBlocked(image(EMBED_LIMIT), 'shown', hosted)).toBeUndefined();
  });

  it('托管的构建没有沙箱站点：HTML 不在这里预览，图片照常', () => {
    const bare = { hosted: true, sandbox: false };
    expect(embedBlocked(page(), 'shown', bare)).toBe('no_sandbox');
    expect(embedBlocked(image(), 'shown', bare)).toBeUndefined();
    expect(embedBlocked({ mime: 'image/svg+xml', size: 300 }, 'shown', bare)).toBeUndefined();
  });

  it('文件的状态先说：离线的大文件说离线', () => {
    expect(embedBlocked(page(EMBED_LIMIT + 1), 'offline', hosted)).toBe('offline');
  });
});

describe('previewProblem：经隧道读不到时说什么', () => {
  it('太大、像素太多、看不出尺寸照原因说；其余都是读不到', () => {
    expect(previewProblem('too_large')).toBe('too_large');
    expect(previewProblem('too_many_pixels')).toBe('too_many_pixels');
    expect(previewProblem('unknown_size')).toBe('unknown_size');
    expect(previewProblem('failed')).toBe('failed');
    expect(previewProblem('cancelled')).toBe('failed');
  });
});

describe('embedProblemLine：框里那一行', () => {
  it('每种原因一句话', () => {
    expect(embedProblemLine('gone')).toBe('文件已经不在原来的位置');
    expect(embedProblemLine('offline')).toBe('设备离线，暂时读不到这个文件');
    expect(embedProblemLine('unreadable')).toBe('读不出这个文件');
    expect(embedProblemLine('too_large')).toBe('文件超过 10 MB，不在这里预览');
    expect(embedProblemLine('too_many_pixels')).toBe('图片超过 2000 万像素，不在这里预览');
    expect(embedProblemLine('unknown_size')).toBe('看不出这张图片有多大，不在这里预览');
    expect(embedProblemLine('no_sandbox')).toBe('这里没有页面沙箱，页面不在这里预览');
    expect(embedProblemLine('sandbox_failed')).toBe('页面沙箱打不开');
    expect(embedProblemLine('failed')).toBe('读不到这个文件');
  });
});
