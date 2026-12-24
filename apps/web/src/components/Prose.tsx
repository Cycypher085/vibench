import { type ComponentProps, useMemo } from 'react';
import type { Components, ExtraProps, Options } from 'react-markdown';
import Markdown from './Markdown.tsx';

/** What was written does not make the page fetch: an image is read as its description. */
export function Image({ alt }: ComponentProps<'img'> & ExtraProps) {
  return <>{alt}</>;
}

const DRAWN = { img: Image };

/**
 * Markdown in a detail (a record, an Issue), in the type of what is around it. A line break in a
 * paragraph stays one, as in the Thread's replies. Numbers and Worker names in it are words, not links.
 * `rehypePlugins` and `components` as Markdown takes them, the same from one render to the next.
 */
export function Prose({
  text,
  rehypePlugins,
  components,
}: {
  text: string;
  rehypePlugins?: Options['rehypePlugins'];
  components?: Components;
}) {
  const drawn = useMemo(() => (components ? { ...DRAWN, ...components } : DRAWN), [components]);
  return (
    <div className="md [font-size:inherit] [line-height:inherit] whitespace-normal [&_:is(h1,h2,h3,h4)]:text-[1em] [&_p]:whitespace-pre-wrap [&_ul]:list-disc">
      <Markdown text={text} rehypePlugins={rehypePlugins} components={drawn} />
    </div>
  );
}
