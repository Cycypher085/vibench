import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPlan } from '@vibench/sessions/claude';
import { describe, expect, it } from '@vibench/test-kit';
import { AppError } from '../src/errors.ts';
import {
  type Annotation,
  MAX_MESSAGE_BYTES,
  MAX_PLAN_COMMENT_CHARS,
  checkReview,
} from '../src/domain/issue-sessions/plan-review.ts';
import { exitPlanMode } from './support/plans.ts';

// 用户审阅 plan 时 Server 的检查，和从请求里读出 plan。审阅之后发给 claude 的两种文字（驳回理由、执行 plan
// 的第一条消息）在 packages/prompts 里拼，也在那里测（test/plan-review.test.ts、test/execution.test.ts）。

interface AnnotationsFixture {
  source: { note: string };
  annotations: Annotation[];
  unplaced: Annotation;
  comment: string;
}

const handwritten = () =>
  JSON.parse(
    readFileSync(join(import.meta.dirname, 'fixtures', 'plan-annotations.handwritten.json'), 'utf8'),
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

/** The message of checkReview's error, or undefined when it passes. */
function problem(review: Parameters<typeof checkReview>[0], purpose: Parameters<typeof checkReview>[1] = 'send') {
  try {
    checkReview(review, purpose);
    return undefined;
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    expect(error.status).toBe(400);
    expect(error.code).toBe('invalid_request');
    return error.message;
  }
}

describe('plan 的内容', () => {
  it('来自请求的 input.plan，路径只用来显示', () => {
    const { input } = exitPlanMode();
    expect(readPlan(input)).toEqual({ plan: input.plan, planFilePath: input.planFilePath });
  });

  it('input 里没有 plan 时读不出来', () => {
    expect(readPlan({ planFilePath: '/Users/me/.claude/plans/x.md' })).toBeUndefined();
    expect(readPlan({ plan: 42 })).toBeUndefined();
  });

  it('没有路径也可以', () => {
    expect(readPlan({ plan: '# Plan\n' })).toEqual({ plan: '# Plan\n' });
  });
});

describe('批注和整体意见的规则', () => {
  const ok = annotation({ id: 'ok', quote: '一句话', comment: '改一下' });

  it('手写的批注都能通过', () => {
    const { annotations, comment } = handwritten();
    expect(problem({ annotations, comment })).toBeUndefined();
  });

  it('id 不能重复', () => {
    expect(problem({ annotations: [ok, { ...ok, start: 9, end: 12 }] })).toBe(
      '✖ 批注的 id 重复了\n  → at annotations[1].id',
    );
  });

  it('引用不能为空或只有空白', () => {
    expect(problem({ annotations: [{ ...ok, quote: '' }] })).toBe(
      '✖ 引用不能为空或只有空白\n  → at annotations[0].quote',
    );
    expect(problem({ annotations: [{ ...ok, quote: ' \n\t' }] })).toContain('annotations[0].quote');
  });

  it('end 要大于 start', () => {
    expect(problem({ annotations: [{ ...ok, start: 5, end: 5 }] })).toBe(
      '✖ end 要大于 start\n  → at annotations[0].end',
    );
  });

  it('评论不能为空或只有空白，判断的规则与其他字段相同', () => {
    expect(problem({ annotations: [{ ...ok, comment: '　\n ' }] })).toBe(
      '✖ 评论不能为空或只有空白\n  → at annotations[0].comment',
    );
    // A zero width space is not whitespace.
    expect(problem({ annotations: [{ ...ok, comment: '​' }] })).toBeUndefined();
  });

  it('整体意见不写就不要带；带了就不能只有空白', () => {
    expect(problem({ annotations: [ok], comment: '  ' })).toBe(
      '✖ 整体意见不能为空或只有空白，不写就不要带上\n  → at comment',
    );
  });

  it(`每条评论、整体意见各不超过 ${MAX_PLAN_COMMENT_CHARS} 个字符`, () => {
    const long = 'a'.repeat(MAX_PLAN_COMMENT_CHARS + 1);
    expect(problem({ annotations: [{ ...ok, comment: long }] })).toContain('annotations[0].comment');
    expect(problem({ annotations: [ok], comment: long })).toContain('→ at comment');
    expect(problem({ annotations: [{ ...ok, comment: 'a'.repeat(MAX_PLAN_COMMENT_CHARS) }] })).toBeUndefined();
  });

  it(`拼出来的驳回理由不超过 ${MAX_MESSAGE_BYTES / 1024} KiB（UTF-8）`, () => {
    // 9 comments of 3000 CJK characters, 9 KB each in UTF-8: about 81 KB in all.
    const annotations = Array.from({ length: 9 }, (_, index) =>
      annotation({
        id: `a${index}`,
        quote: '一句',
        start: index * 10,
        end: index * 10 + 2,
        comment: '长'.repeat(3000),
      }),
    );
    expect(problem({ annotations })).toBe(
      `✖ 批注和整体意见拼起来不能超过 ${MAX_MESSAGE_BYTES / 1024} KiB\n  → at annotations`,
    );
    expect(problem({ annotations: annotations.slice(0, 7) })).toBeUndefined();
  });

  it('几处不对时一起列出', () => {
    const message = problem({ annotations: [{ ...ok, quote: '', comment: '' }] });
    expect(message).toContain('annotations[0].quote');
    expect(message).toContain('annotations[0].comment');
  });

  it('发送时至少要有一条批注或者整体意见；保存草稿时可以什么都没有', () => {
    expect(problem({ annotations: [] }, 'send')).toBe('✖ 至少写一条批注，或者写下整体意见\n  → at annotations');
    expect(problem({ annotations: [] }, 'draft')).toBeUndefined();
    expect(problem({ annotations: [], comment: '重写' }, 'send')).toBeUndefined();
  });

  it('找不到位置的批注也照常保存和发送：Server 不检查偏移和 plan 的对应', () => {
    const { unplaced } = handwritten();
    expect(problem({ annotations: [unplaced] })).toBeUndefined();
  });
});
