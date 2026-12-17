import { describe, expect, it } from 'vitest';
import { pickStoryFiles } from './story-filter.ts';

// Which story files test/stories.test.tsx loads, from STORIES (kb/docs/storybook.md「跑」).
// Only the picked files are imported, so a run for a few stories doesn't build every page.

const FILES = [
  '../src/pages/HomePage.stories.tsx',
  '../src/pages/IssueFormPage.stories.tsx',
  '../src/pages/IssuePage.stories.tsx',
  '../src/pages/PlanReviewPage.stories.tsx',
  '../src/pages/ProjectPage.stories.tsx',
  '../src/pages/WorkbenchPage.stories.tsx',
];

describe('STORIES 选出要加载的故事文件', () => {
  it.each([undefined, '', '  ', ' , '])('没有写（%j）：每个故事文件都加载', (filter) => {
    expect(pickStoryFiles(FILES, filter)).toEqual(FILES);
  });

  it('写文件名的一部分：路径里含有它的文件', () => {
    expect(pickStoryFiles(FILES, 'IssuePage')).toEqual(['../src/pages/IssuePage.stories.tsx']);
  });

  it('前缀相同的文件一起选上', () => {
    expect(pickStoryFiles(FILES, 'Issue')).toEqual([
      '../src/pages/IssueFormPage.stories.tsx',
      '../src/pages/IssuePage.stories.tsx',
    ]);
  });

  it('逗号分隔几项，两边的空白不算；结果按原来的顺序，不重复', () => {
    expect(pickStoryFiles(FILES, ' Workbench , IssuePage,Home,pages/HomePage')).toEqual([
      '../src/pages/HomePage.stories.tsx',
      '../src/pages/IssuePage.stories.tsx',
      '../src/pages/WorkbenchPage.stories.tsx',
    ]);
  });

  it('区分大小写', () => {
    expect(() => pickStoryFiles(FILES, 'issuepage')).toThrow('issuepage');
  });

  it('有一项对不上任何文件（写错了）：报错并指出是哪一项，不悄悄少跑', () => {
    expect(() => pickStoryFiles(FILES, 'IssuePage,Workbnch')).toThrow(/Workbnch/);
  });
});
