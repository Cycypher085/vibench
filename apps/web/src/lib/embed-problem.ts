import { EMBED_LIMIT } from '@vibench/connection/artifact-page';
import { fileKind, type fileStanding, formatSize } from './files.ts';
import { hostedPlan, PIXEL_LIMIT, type PreviewError } from './tunnel/preview.ts';

// Why a plan's embedded preview shows one line instead of the file
// (kb/plans/2026-11-14-plan-artifact-links/inline-preview.md「加载」). Some reasons are known before
// anything is read (`embedBlocked`): how the file stands on its device, its size, whether this page
// can run an HTML page at all. The others come from whatever tried to show it: the tunnel's read
// (`previewProblem`), the page sandbox, an image that did not load. The preview says the reason and
// keeps 放大查看; trying again and downloading are the viewer's.

export type EmbedProblem =
  | 'gone'
  | 'offline'
  | 'unreadable'
  | 'too_large'
  | 'too_many_pixels'
  | 'unknown_size'
  | 'no_sandbox'
  | 'sandbox_failed'
  | 'failed';

/** How the page reaches files: through the tunnel (the hosted page) or by address, and whether it has a sandbox site. */
export interface EmbedAccess {
  hosted: boolean;
  sandbox: boolean;
}

/**
 * What keeps a file (an image or an HTML page) from being embedded before any of it is read; the
 * file's own standing first. The Mac's own page reads an HTML page whole through `?view=embed`, up
 * to EMBED_LIMIT, and an image by its address, whatever its size; the hosted page reads both through
 * the tunnel up to the same limit (`hostedPlan`), and runs a page only on its sandbox site.
 */
export function embedBlocked(
  file: { mime: string; size: number },
  standing: ReturnType<typeof fileStanding>,
  access: EmbedAccess,
): EmbedProblem | undefined {
  if (standing === 'gone' || standing === 'offline' || standing === 'unreadable') return standing;
  const page = fileKind(file.mime) === 'page';
  if (access.hosted ? hostedPlan(file) === 'download' : page && file.size > EMBED_LIMIT) return 'too_large';
  if (access.hosted && page && !access.sandbox) return 'no_sandbox';
  return undefined;
}

/** Why the tunnel did not give a preview, as the embedded preview says it. */
export function previewProblem(reason: PreviewError['reason']): EmbedProblem {
  return reason === 'too_large' || reason === 'too_many_pixels' || reason === 'unknown_size' ? reason : 'failed';
}

/**
 * The line under a preview that shows only a page's first screen: the page's size follows its
 * viewport, so no frame holds all of it (lib/embed-size.ts, `EmbedSizing.firstScreen`). The viewer
 * scrolls it like a browser's window.
 */
export const EMBED_FIRST_SCREEN_LINE = '页面大小随窗口变化，只显示首屏，完整内容放大查看';

/** The line in the preview's place. */
export function embedProblemLine(problem: EmbedProblem): string {
  switch (problem) {
    case 'gone':
      return '文件已经不在原来的位置';
    case 'offline':
      return '设备离线，暂时读不到这个文件';
    case 'unreadable':
      return '读不出这个文件';
    case 'too_large':
      return `文件超过 ${formatSize(EMBED_LIMIT)}，不在这里预览`;
    case 'too_many_pixels':
      return `图片超过 ${PIXEL_LIMIT / 10_000} 万像素，不在这里预览`;
    case 'unknown_size':
      return '看不出这张图片有多大，不在这里预览';
    case 'no_sandbox':
      return '这里没有页面沙箱，页面不在这里预览';
    case 'sandbox_failed':
      return '页面沙箱打不开';
    case 'failed':
      return '读不到这个文件';
  }
}
