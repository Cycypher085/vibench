import type { ComponentProps } from 'react';
import Markdown from '@/components/Markdown.tsx';

/**
 * The plan as the review page renders it: claude's markdown, set like claude's prose on the
 * register. Annotation offsets count in the text this renders, so a change here moves them; the
 * page finds moved annotations again by their quotes. `rehypePlugins` and `components` are
 * `Markdown`'s: the page names the issue's artifacts with them, without changing any text.
 */
export function PlanMarkdown({
  text,
  rehypePlugins,
  components,
}: Pick<ComponentProps<typeof Markdown>, 'text' | 'rehypePlugins' | 'components'>) {
  return (
    <div className="md plan-md">
      <Markdown text={text} rehypePlugins={rehypePlugins} components={components} />
    </div>
  );
}
