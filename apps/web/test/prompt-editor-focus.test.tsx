import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it } from 'vitest';
import { SessionPromptEditor } from '../src/features/prompt-text/SessionPromptEditor.tsx';
import { EMPTY_DRAFT } from '../src/lib/prompt-draft.ts';

// The session prompt editor loads after its dialog shows (React.lazy): its autoFocus comes late. It
// takes the focus from the dialog, never from a field the user went to meanwhile (the new-session
// dialog's name, typed into while the editor loaded, lost its letters to it).

let root: Root | undefined;

afterEach(() => {
  root?.unmount();
  root = undefined;
  document.body.replaceChildren();
});

/** A dialog with a name field, the editor mounting into it with autoFocus. */
function mountEditor(dialog: HTMLElement) {
  const container = document.createElement('div');
  dialog.append(container);
  root = createRoot(container);
  flushSync(() =>
    root!.render(
      <SessionPromptEditor value={EMPTY_DRAFT} onChange={() => {}} variables={[]} label="第一条消息" autoFocus />,
    ),
  );
}

function dialogWithName(): { dialog: HTMLElement; name: HTMLInputElement } {
  const dialog = document.createElement('div');
  dialog.setAttribute('role', 'dialog');
  dialog.tabIndex = -1;
  const name = document.createElement('input');
  name.setAttribute('aria-label', 'name');
  dialog.append(name);
  document.body.append(dialog);
  return { dialog, name };
}

it('焦点还在弹层本身：编辑器加载完拿走焦点', () => {
  const { dialog } = dialogWithName();
  dialog.focus();
  mountEditor(dialog);
  expect(document.activeElement).toHaveAttribute('aria-label', '第一条消息');
});

it('焦点还在打开弹层的按钮上（弹层自己的聚焦在编辑器之后）：编辑器拿走焦点', () => {
  const { dialog } = dialogWithName();
  const opener = document.createElement('button');
  document.body.append(opener);
  opener.focus();
  mountEditor(dialog);
  expect(document.activeElement).toHaveAttribute('aria-label', '第一条消息');
});

it('加载时用户已经在 name 里打字：焦点留在 name', () => {
  const { dialog, name } = dialogWithName();
  name.focus();
  mountEditor(dialog);
  expect(document.activeElement).toBe(name);
});
