/**
 * {{pageFormat}} of the design prompt: how the session writes its pages, filled in by the server for
 * each design session, not changed on the prompts page (kb/docs/agent-messages.md). With Claude's
 * design skills, a sentence naming artifact-design, whose text has the page format; the session
 * publishes nothing, the Artifact tool being off, or there but not to be used.
 */
export const DESIGN_PAGE_FORMAT_SKILL =
  'Write each alternative as a page with the artifact-design skill. Do not publish the pages: Vibench shows the saved files to the user the way a published page is shown.';
/**
 * Without them (Codex, or Claude with them off), the page format itself: a page fragment, loading
 * only from the hosts the viewer lets a page load from (@vibench/connection/artifact-page; the test
 * checks each is here), at phone width, in light and dark.
 */
export const DESIGN_PAGE_FORMAT_SPEC = [
  'Write each alternative as one self-contained .html file; an image is also fine. Vibench shows each page in a sandboxed viewer, so:',
  '- Write the page content only, starting with <title> and <style>. No <!doctype>, <html>, <head> or <body>: the viewer adds them, with a charset, a viewport and a small reset.',
  '- External scripts load only from cdnjs.cloudflare.com, cdn.jsdelivr.net/npm, unpkg.com, cdn.tailwindcss.com and code.jquery.com; external stylesheets only from fonts.googleapis.com. Inline everything else, images as data: URIs. The page cannot make network requests or load files next to it.',
  '- The page works at phone width (about 400px) and reads well in both light and dark (prefers-color-scheme).',
].join('\n');
/** The design prompt's {{pageFormat}} for a session with the design skills or without. */
export function designPageFormat(skills: boolean): string {
  return skills ? DESIGN_PAGE_FORMAT_SKILL : DESIGN_PAGE_FORMAT_SPEC;
}
