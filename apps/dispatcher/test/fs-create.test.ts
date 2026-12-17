import { afterAll, describe, expect, it } from 'bun:test';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fsCreate } from '../src/commands/fs.ts';

const root = mkdtempSync(join(tmpdir(), 'vibench-fs-create-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
let scenes = 0;
function scene() {
  const dir = join(root, String(++scenes));
  mkdirSync(dir);
  return dir;
}
const content = '# 说明\r\nroles: {}\n';

describe('fs.create', () => {
  it('writes the text as it is and makes the directories above it', () => {
    const path = join(scene(), 'a', 'b', 'settings.yaml');
    expect(fsCreate({ path, content })).toEqual({});
    expect(readFileSync(path, 'utf8')).toBe(content);
  });

  it('follows a symbolic link to the directory', () => {
    const dir = scene();
    mkdirSync(join(dir, 'real'));
    symlinkSync(join(dir, 'real'), join(dir, 'link'));
    fsCreate({ path: join(dir, 'link', 'settings.yaml'), content });
    expect(readFileSync(join(dir, 'real', 'settings.yaml'), 'utf8')).toBe(content);
  });

  it('leaves a file that is there as it was', () => {
    const path = join(scene(), 'settings.yaml');
    writeFileSync(path, 'mine');
    const before = statSync(path).mtimeMs;
    expect(() => fsCreate({ path, content })).toThrow(expect.objectContaining({ code: 'file_exists' }));
    expect(readFileSync(path, 'utf8')).toBe('mine');
    expect(statSync(path).mtimeMs).toBe(before);
  });

  it('does not write through a symbolic link that leads nowhere', () => {
    const dir = scene();
    const path = join(dir, 'settings.yaml');
    symlinkSync(join(dir, 'gone.yaml'), path);
    expect(() => fsCreate({ path, content })).toThrow(expect.objectContaining({ code: 'file_exists' }));
    expect(lstatSync(path).isSymbolicLink()).toBe(true);
    expect(existsSync(join(dir, 'gone.yaml'))).toBe(false);
  });

  it('says what the system said when the directory cannot be written or is a file', () => {
    const closed = scene();
    chmodSync(closed, 0o500);
    expect(() => fsCreate({ path: join(closed, 'settings.yaml'), content })).toThrow(/EACCES/);
    chmodSync(closed, 0o700);
    const file = join(scene(), 'file');
    writeFileSync(file, '');
    // EEXIST is the directory's here, not the file's: it must not read as file_exists, which counts as done.
    expect(() => fsCreate({ path: join(file, 'settings.yaml'), content })).toThrow(
      expect.not.objectContaining({ code: 'file_exists' }),
    );
  });
});
