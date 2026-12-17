import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Annotation } from '@vibench/http';
import { describe, expect, it } from '@vibench/test-kit';
import { composeRevision } from '../src/blocks/plan-review.ts';

// 用户审阅 plan 之后发送批注：驳回 ExitPlanMode 的理由。整体意见原文，然后每条批注是引用块（被批注的
// 文字）加下一行评论。批注的规则（checkReview）在 Server 的 plan-review.ts。

interface AnnotationsFixture {
  source: { note: string };
  annotations: Annotation[];
  unplaced: Annotation;
  comment: string;
}

/** Written by hand from the plan review page; the server's plan tests use it too. */
const handwritten = () =>
  JSON.parse(
    readFileSync(join(import.meta.dirname, '../../../apps/server/test/fixtures/plan-annotations.handwritten.json'), 'utf8'),
  ) as AnnotationsFixture;

function annotation(fields: Partial<Annotation> & Pick<Annotation, 'quote' | 'comment'>): Annotation {
  return {
    id: `ann_${fields.start ?? 0}`,
    start: 0,
    end: fields.quote.length,
    createdAt: '2026-09-30T10:00:00.000Z',
    updatedAt: '2026-09-30T10:00:00.000Z',
    ...fields,
  };
}

describe('发送批注：驳回理由', () => {
  it('整体意见在最前面，空一行，然后每条批注是引用块加下一行评论，条与条之间空一行；用户写的一个字都不改', () => {
    const { annotations, comment } = handwritten();

    expect(composeRevision({ annotations, comment })).toBe(
      [
        '\n整体方向可以。先把 Server 的部分做完、测过，再开始 Web。\n  ',
        '',
        '> 拖拽本身代表行为，拖进 In Progress 就是启动',
        '拖进 In Progress 就启动，手机上会不会太容易误触？手指一滑就花额度了。',
        '',
        '> 用标准叫法 “In Review”，不用 “Reviewing”。',
        '> 看板只显示前 4 列',
        'Done 不上看板可以，',
        '但要有个地方能看到最近完成的 Issue，',
        '不然完成了就找不到了。',
        '',
        '> 第一个 completed 状态（cancelled 暂时也归到 completed',
        '  cancelled 单独一列吧，和完成的混在一起不好找。 \n',
        '',
        '> pnpm add @dnd-kit/core',
        '先确认 dnd-kit 在 iOS Safari 上长按拖动能用。',
      ].join('\n'),
    );
  });

  it('没写整体意见时从第一条批注开始', () => {
    const [first] = handwritten().annotations;
    expect(composeRevision({ annotations: [first as Annotation] })).toBe(
      '> 拖拽本身代表行为，拖进 In Progress 就是启动\n拖进 In Progress 就启动，手机上会不会太容易误触？手指一滑就花额度了。',
    );
  });

  it('只写了整体意见时就是整体意见原文', () => {
    expect(composeRevision({ annotations: [], comment: '  整个重写，\n先别动 Web。\n' })).toBe(
      '  整个重写，\n先别动 Web。\n',
    );
  });

  it('批注按在 plan 里的位置排，不按添加的顺序；起点相同的按终点', () => {
    const later = annotation({ id: 'b', quote: '后面', start: 40, end: 42, comment: '二' });
    const earlier = annotation({ id: 'a', quote: '前面', start: 3, end: 5, comment: '一' });
    const longer = annotation({ id: 'c', quote: '前面的', start: 3, end: 6, comment: '三' });
    expect(composeRevision({ annotations: [later, longer, earlier] })).toBe('> 前面\n一\n\n> 前面的\n三\n\n> 后面\n二');
  });

  it('引用去掉开头和结尾的空行、每行末尾的空白；中间的空行写成 >', () => {
    const quote = '\n\n  第一段的最后一句。  \n\n第二段 \t\n\n';
    expect(composeRevision({ annotations: [annotation({ quote, comment: '跨了两段' })] })).toBe(
      '>   第一段的最后一句。\n>\n> 第二段\n跨了两段',
    );
  });

  it('评论里的换行和首尾空白原样保留', () => {
    const comment = '\n  第一行\n\n第三行\t \n';
    expect(composeRevision({ annotations: [annotation({ quote: 'plan 的一句', comment })] })).toBe(
      `> plan 的一句\n${comment}`,
    );
  });

  it('找不到位置的批注照常发送：不检查偏移和 plan 的对应', () => {
    const { unplaced } = handwritten();
    expect(composeRevision({ annotations: [unplaced] })).toBe('> 看板要支持按项目分泳道\n泳道先不做。');
  });
});
