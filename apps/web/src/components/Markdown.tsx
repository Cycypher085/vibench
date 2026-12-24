import { type ComponentProps, createContext, memo, type ReactNode, useContext, useMemo } from 'react';
import ReactMarkdown, { type Components, type ExtraProps, type Options } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ExternalLink } from '@/features/timeline/parts.tsx';

/** What inline code becomes instead of itself; null keeps it as it is. */
export type RenderInlineCode = (text: string) => ReactNode | null;

const InlineCode = createContext<RenderInlineCode | undefined>(undefined);
const InBlock = createContext(false);

/** A code block: the code in it is not inline. */
function Pre({ node: _, ...props }: ComponentProps<'pre'> & ExtraProps) {
  return (
    <InBlock.Provider value>
      <pre {...props} />
    </InBlock.Provider>
  );
}

function Code({ node: _, children, ...props }: ComponentProps<'code'> & ExtraProps) {
  const render = useContext(InlineCode);
  const block = useContext(InBlock);
  const shown = render && !block && typeof children === 'string' ? render(children) : null;
  return shown ?? <code {...props}>{children}</code>;
}

const PLAIN = { a: ExternalLink };
const CODE = { a: ExternalLink, pre: Pre, code: Code };

/** Only `~~words~~` are struck out: single tildes are in paths (`com~apple~CloudDocs`, `~/a … ~/b`). */
const REMARK: Options['remarkPlugins'] = [[remarkGfm, { singleTilde: false }]];

/**
 * `renderInlineCode`: what inline code (not a code block's) becomes, when it is not null.
 * `rehypePlugins` work on the tree before it is drawn; `components` draw its elements in place of
 * the ones here (`a`, `pre`, `code`). Give components defined at a module's top level, their data
 * through a context, and a plugin list that is the same from one render to the next: a component
 * made while rendering is another component every time, and the whole text is mounted again. Skipped while
 * its props are the same: react-markdown parses the whole text again each time it is drawn.
 */
export default memo(function Markdown({
  text,
  renderInlineCode,
  rehypePlugins,
  components,
}: {
  text: string;
  renderInlineCode?: RenderInlineCode;
  rehypePlugins?: Options['rehypePlugins'];
  components?: Components;
}) {
  const base = renderInlineCode ? CODE : PLAIN;
  const drawn = useMemo(() => (components ? { ...base, ...components } : base), [base, components]);
  const markdown = (
    <ReactMarkdown remarkPlugins={REMARK} rehypePlugins={rehypePlugins} components={drawn}>
      {text}
    </ReactMarkdown>
  );
  if (!renderInlineCode) return markdown;
  return <InlineCode.Provider value={renderInlineCode}>{markdown}</InlineCode.Provider>;
});
