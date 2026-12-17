import { NOT_ANNOTATABLE_CLASS } from '@recogito/text-annotator';

// The text annotation offsets count in (kb/notes/2026-09-30-annotation-library-research.md, 2):
// every text node of the annotated container in document order, leaving out whatever is inside a
// `not-annotatable` element (the popup, the buttons laid over the plan). It is the same walk the
// annotation library does when it turns `{start, end}` back into a range, so `text.slice(start,
// end)` here is exactly what the library marks. The library places a mark by its offsets alone,
// never by its quote: this is what src/lib/annotation-anchoring.ts (`reanchor`) checks the offsets against.

/** The container's text as annotation offsets count it. */
export function annotatableText(container: Element): string {
  return annotatableTextNodes(container)
    .map((node) => node.data)
    .join('');
}

/** The text nodes behind `annotatableText`, in document order. */
function annotatableTextNodes(container: Element): Text[] {
  const walker = container.ownerDocument.createTreeWalker(container, NodeFilter.SHOW_TEXT, (node) =>
    node.parentElement?.closest(`.${NOT_ANNOTATABLE_CLASS}`) ? NodeFilter.FILTER_SKIP : NodeFilter.FILTER_ACCEPT,
  );
  const nodes: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text);
  return nodes;
}
