import { expect, it } from 'vitest';
import { type KeyLike, onApple, shortcutName, shortcutOf, stepOf } from '../src/lib/shortcuts.ts';

const press = (key: string, parts: Partial<KeyLike> = {}): KeyLike => ({
  key,
  code: /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : '',
  keyCode: 0,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  isComposing: false,
  ...parts,
});
const cmd = { metaKey: true };
const ctrl = { ctrlKey: true };

it('Mac 上认 ⌘，别处认 Ctrl，都不认对方的', () => {
  for (const key of ['l', 'k', 'p', 'o', 'f', 'g']) {
    expect(shortcutOf(press(key, cmd), true)).toBe(key);
    expect(shortcutOf(press(key, ctrl), true)).toBeNull();
    expect(shortcutOf(press(key, ctrl), false)).toBe(key);
    expect(shortcutOf(press(key, cmd), false)).toBeNull();
    expect(shortcutOf(press(key), true)).toBeNull();
  }
  expect(shortcutOf(press('k', { ...cmd, ...ctrl }), true)).toBeNull();
  expect(shortcutOf(press('k', { ...cmd, ...ctrl }), false)).toBeNull();
});

it('大写锁定开着也认；带 Shift 或 Alt、拼字中、别的键都不是', () => {
  expect(shortcutOf(press('L', cmd), true)).toBe('l');
  for (const extra of [{ shiftKey: true }, { altKey: true }, { isComposing: true }, { keyCode: 229 }])
    expect(shortcutOf(press('l', { ...cmd, ...extra }), true)).toBeNull();
  for (const key of ['a', 'n', 'Enter', 'Tab', 'Meta']) expect(shortcutOf(press(key, cmd), true)).toBeNull();
});

it('句号认键的位置，中文标点下打出「。」的也是它', () => {
  for (const key of ['.', '。']) expect(shortcutOf(press(key, { ...cmd, code: 'Period' }), true)).toBe('.');
});

it('↑↓ 在两边都走一行，Ctrl+N、Ctrl+P 只在 Mac 上', () => {
  for (const mac of [true, false]) {
    expect(stepOf(press('ArrowDown'), mac)).toBe(1);
    expect(stepOf(press('ArrowUp'), mac)).toBe(-1);
    expect(stepOf(press('n'), mac)).toBe(0);
    expect(stepOf(press('p', cmd), mac)).toBe(0);
  }
  expect(stepOf(press('n', ctrl), true)).toBe(1);
  expect(stepOf(press('P', ctrl), true)).toBe(-1);
  expect(stepOf(press('n', ctrl), false)).toBe(0);
  expect(stepOf(press('p', ctrl), false)).toBe(0);
});

it('拼字中不走，Ctrl 再带别的修饰键也不走', () => {
  for (const extra of [{ isComposing: true }, { keyCode: 229 }]) {
    expect(stepOf(press('ArrowDown', extra), true)).toBe(0);
    expect(stepOf(press('n', { ...ctrl, ...extra }), true)).toBe(0);
  }
  for (const extra of [cmd, { altKey: true }, { shiftKey: true }])
    expect(stepOf(press('n', { ...ctrl, ...extra }), true)).toBe(0);
});

it('Mac 上 Ctrl+P 只是上移，不是 Project 列表', () => {
  expect(shortcutOf(press('p', ctrl), true)).toBeNull();
  expect(stepOf(press('p', ctrl), true)).toBe(-1);
  // Elsewhere it is the list, and moves nothing.
  expect(shortcutOf(press('p', ctrl), false)).toBe('p');
});

it('写给人看的名字，和认出是不是 Mac', () => {
  expect(shortcutName('k', true)).toBe('⌘K');
  expect(shortcutName('.', true)).toBe('⌘.');
  expect(shortcutName('k', false)).toBe('Ctrl+K');
  for (const platform of ['MacIntel', 'iPad', 'iPhone']) expect(onApple(platform)).toBe(true);
  for (const platform of ['Win32', 'Linux x86_64', '']) expect(onApple(platform)).toBe(false);
});
