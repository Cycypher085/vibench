import { NOT_ANNOTATABLE_CLASS, rangeToSelector, reviveTextSelector } from '@recogito/text-annotator';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { PlanMarkdown } from '../src/features/plan-review/PlanMarkdown.tsx';
import { annotatableText } from '../src/lib/annotation-text.ts';
import type { Annotation } from '../src/lib/api/types.ts';
import handwritten from '../src/storybook/data/plan-annotations.handwritten.json';
import real from '../src/storybook/data/exit-plan-mode.json';

// The text annotation offsets count in, on the real plan rendered the way the review page renders
// it, in Chromium. An annotation's quote is what the text holds between its offsets, and the
// annotation library turns those offsets back into a range over the same words.

let root: Root | undefined;

afterEach(() => {
  root?.unmount();
  root = undefined;
  document.body.replaceChildren();
});

/** The plan on the page, in a container like the one the annotations are made in. */
function renderPlan(extra?: (container: HTMLElement) => void): HTMLElement {
  const container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  flushSync(() => root!.render(<PlanMarkdown text={real.input.plan} />));
  extra?.(container);
  return container;
}

/** A range from the start of one text to the end of another, as the user drags across them. */
function rangeAcross(container: HTMLElement, from: string, to: string): Range {
  const nodes = textNodes(container);
  const first = nodes.find((node) => node.data.includes(from))!;
  const last = nodes.find((node) => node.data.includes(to))!;
  const range = document.createRange();
  range.setStart(first, first.data.indexOf(from));
  range.setEnd(last, last.data.indexOf(to) + to.length);
  return range;
}

function textNodes(container: HTMLElement): Text[] {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text);
  return nodes;
}

describe('可标注的文字', () => {
  it('手写的批注：偏移处就是引用的文字；找不到的那一条确实不在正文里', () => {
    const text = annotatableText(renderPlan());
    for (const annotation of handwritten.annotations as Annotation[]) {
      expect(text.slice(annotation.start, annotation.end)).toBe(annotation.quote);
    }
    expect(text).not.toContain(handwritten.unplaced.quote);
  });

  it('选中跨两个列表项的文字：引用带着两项之间的换行，与偏移处的文字相同，并且能还原成同一段', () => {
    const container = renderPlan();
    const range = rangeAcross(container, '用标准叫法', '看板只显示前 4 列');
    const selector = rangeToSelector(range, container);

    expect(selector.quote).toBe('用标准叫法 “In Review”，不用 “Reviewing”。\n看板只显示前 4 列');
    expect(annotatableText(container).slice(selector.start, selector.end)).toBe(selector.quote);
    const revived = reviveTextSelector({ quote: selector.quote, start: selector.start, end: selector.end }, container);
    expect(revived.range.toString()).toBe(selector.quote);
  });

  it('表格里、行内代码里的选区也一样', () => {
    const container = renderPlan();
    const text = annotatableText(container);
    for (const [from, to] of [
      ['新建时进第一个', 'backlog 状态'],
      ['pnpm add', '@dnd-kit/core'],
    ] as const) {
      const selector = rangeToSelector(rangeAcross(container, from, to), container);
      expect(text.slice(selector.start, selector.end)).toBe(selector.quote);
    }
  });

  it('叠在正文上的按钮和弹层不算：偏移不变', () => {
    const plain = annotatableText(renderPlan());
    root?.unmount();
    document.body.replaceChildren();

    const container = renderPlan((element) => {
      const popup = document.createElement('div');
      popup.className = NOT_ANNOTATABLE_CLASS;
      popup.textContent = '批注 保存 取消';
      element.prepend(popup);
    });
    expect(annotatableText(container)).toBe(plain);
    const selector = rangeToSelector(rangeAcross(container, '拖拽本身', '就是启动'), container);
    expect(selector).toMatchObject({ start: 170, end: 198, quote: '拖拽本身代表行为，拖进 In Progress 就是启动' });
  });
});
