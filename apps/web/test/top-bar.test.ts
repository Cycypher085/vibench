import { describe, expect, it } from 'vitest';
import { topBarFrame } from '../src/lib/top-bar.ts';

// The strip at the top of a page: in 'full' mode it spans the window, so that the way home sits at
// the same place on every page; in 'column' mode it follows the page's width as it used to.

describe('topBarFrame', () => {
  it('full：不论页面多宽都不限宽，内边距 px-2，面包屑旁的入口不缩', () => {
    for (const full of [false, true]) {
      for (const wide of [false, true]) {
        const frame = topBarFrame({ mode: 'full', full, wide, depth: 3 });
        expect(frame.width).toBeUndefined();
        expect(frame.padding).toBe('px-2');
        expect(frame.compact).toBe(false);
      }
    }
  });

  it('column：窄页面 max-w-2xl，宽页面 74rem，整页不限宽', () => {
    expect(topBarFrame({ mode: 'column', full: false, wide: false, depth: 3 }).width).toBe('max-w-2xl');
    expect(topBarFrame({ mode: 'column', full: false, wide: true, depth: 3 }).width).toBe('max-w-[74rem]');
    expect(topBarFrame({ mode: 'column', full: true, wide: false, depth: 3 }).width).toBeUndefined();
    expect(topBarFrame({ mode: 'column', full: true, wide: true, depth: 3 }).width).toBeUndefined();
  });

  it('column：内边距 px-2 sm:px-3', () => {
    expect(topBarFrame({ mode: 'column', full: false, wide: false, depth: 3 }).padding).toBe('px-2 sm:px-3');
  });

  it('column：窄页面三层以上的面包屑缩成图标，两层不缩，宽页面和整页不缩', () => {
    expect(topBarFrame({ mode: 'column', full: false, wide: false, depth: 2 }).compact).toBe(false);
    expect(topBarFrame({ mode: 'column', full: false, wide: false, depth: 3 }).compact).toBe(true);
    expect(topBarFrame({ mode: 'column', full: false, wide: true, depth: 3 }).compact).toBe(false);
    expect(topBarFrame({ mode: 'column', full: true, wide: false, depth: 3 }).compact).toBe(false);
  });
});
