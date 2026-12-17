import { lazy, Suspense } from 'react';
import type { RenderInlineCode } from './Markdown.tsx';

const Markdown = lazy(() => import('./Markdown.tsx'));

function MarkdownLoading() {
  return <p role="status" className="text-sm text-muted-foreground">正在加载正文…</p>;
}

export function LazyMarkdown({ text, renderInlineCode }: { text: string; renderInlineCode?: RenderInlineCode }) {
  return <Suspense fallback={<MarkdownLoading />}><Markdown text={text} renderInlineCode={renderInlineCode} /></Suspense>;
}
