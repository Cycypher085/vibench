/** What to say when `copyText` rejects and the text is on the page. */
export const COPY_FAILED = '复制不了，请手动选中';

/**
 * Puts `text` on the clipboard; called within the user's press. Rejects when the browser does not
 * copy. A page that is not a secure context (http:// on a LAN address) has no navigator.clipboard:
 * the old copy command does it there.
 */
export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard) return navigator.clipboard.writeText(text);
  if (!copyBySelection(text)) throw new Error('The browser did not copy');
}

/**
 * The copy command takes what is selected, so the text is selected for a moment in an element nobody
 * sees. Not a text field: focusing one would take the focus off the button, which closes its tip.
 */
function copyBySelection(text: string): boolean {
  const selection = window.getSelection();
  if (!selection) return false;
  const picked = Array.from({ length: selection.rangeCount }, (_, index) => selection.getRangeAt(index));
  const held = document.createElement('span');
  held.textContent = text;
  held.ariaHidden = 'true';
  held.style.cssText = 'position:fixed;top:0;opacity:0;white-space:pre;user-select:text;-webkit-user-select:text';
  // In the open dialog, if there is one: what is outside a modal one is inert.
  (document.activeElement?.closest('dialog, [role="dialog"]') ?? document.body).append(held);
  selection.selectAllChildren(held);
  // Exactly the text, without the element's styles.
  const exactly = (event: ClipboardEvent) => {
    event.clipboardData?.setData('text/plain', text);
    event.preventDefault();
    event.stopPropagation();
  };
  document.addEventListener('copy', exactly, { capture: true });
  const copied = document.execCommand('copy');
  document.removeEventListener('copy', exactly, { capture: true });
  held.remove();
  selection.removeAllRanges();
  for (const range of picked) selection.addRange(range);
  return copied;
}
