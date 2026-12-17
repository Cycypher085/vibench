import { fileKind } from './files.ts';
import { hostedPlan } from './tunnel/preview.ts';

/**
 * What the viewer's body draws for a file. On this host's own page: the `image`, the `page` in its
 * frame, the `text`; a PDF or anything else is `unshown` (a download). On the hosted page: `hosted`
 * for what is read through the tunnel as an image or a page, `text` read as text, `too_large` for an
 * image or a page over the preview limit, `unshown` for a PDF and anything else. Only a text is ever
 * read as text: bytes of another type would be printed as they are.
 */
export type ViewBody = 'image' | 'page' | 'text' | 'hosted' | 'too_large' | 'unshown';

export function bodyOf(file: { mime: string; size: number }, hosted: boolean): ViewBody {
  const kind = fileKind(file.mime);
  if (kind === 'pdf' || kind === 'other') return 'unshown';
  if (!hosted) return kind;
  const plan = hostedPlan(file);
  if (plan === 'text') return 'text';
  return plan === 'download' ? 'too_large' : 'hosted';
}
