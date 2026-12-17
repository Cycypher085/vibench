import { describe, expect, it } from 'vitest';
import { fc } from '../../../packages/connection/test/support/property.ts';
import { bodyOf } from '../src/lib/file-view.ts';
import { fileKind } from '../src/lib/files.ts';

// What the viewer's body draws for a file (features/files/FileViewer.tsx), on this host's own page
// and on the hosted page, which reads through the tunnel within its limits.

const MB = 1024 * 1024;

describe('查看器的正文画什么', () => {
  it('本机页面：图片、页面、文本各是自己，PDF 和别的二进制显示不了', () => {
    expect(bodyOf({ mime: 'image/png', size: 12 * MB }, false)).toBe('image');
    expect(bodyOf({ mime: 'text/html', size: 12 * MB }, false)).toBe('page');
    expect(bodyOf({ mime: 'text/markdown', size: 100 }, false)).toBe('text');
    expect(bodyOf({ mime: 'text/x-diff', size: 100 }, false)).toBe('text');
    expect(bodyOf({ mime: 'application/pdf', size: 100 }, false)).toBe('unshown');
    expect(bodyOf({ mime: 'application/zip', size: 100 }, false)).toBe('unshown');
  });

  it('托管页面：预览上限以内的图片和页面经隧道读，文本照文本读', () => {
    expect(bodyOf({ mime: 'image/png', size: 2 * MB }, true)).toBe('hosted');
    expect(bodyOf({ mime: 'image/svg+xml', size: 2 * MB }, true)).toBe('hosted');
    expect(bodyOf({ mime: 'text/html', size: 2 * MB }, true)).toBe('hosted');
    expect(bodyOf({ mime: 'text/plain', size: 12 * MB }, true)).toBe('text');
  });

  it('托管页面：超过 10 MB 的图片和页面只能下载，PDF 和 zip 显示不了，都不按文本读', () => {
    expect(bodyOf({ mime: 'image/png', size: 12 * MB }, true)).toBe('too_large');
    expect(bodyOf({ mime: 'text/html', size: 12 * MB }, true)).toBe('too_large');
    expect(bodyOf({ mime: 'application/pdf', size: 100 }, true)).toBe('unshown');
    expect(bodyOf({ mime: 'application/zip', size: 12 * MB }, true)).toBe('unshown');
  });

  it('任何类型和大小：只有文本类才按文本读', () => {
    const mime = fc.constantFrom(
      'image/png',
      'image/svg+xml',
      'text/html',
      'text/plain',
      'text/markdown',
      'text/x-diff',
      'application/json',
      'application/pdf',
      'application/zip',
      'application/octet-stream',
    );
    fc.assert(
      fc.property(mime, fc.integer({ min: 0, max: 16 * MB }), fc.boolean(), (type, size, hosted) => {
        expect(bodyOf({ mime: type, size }, hosted) === 'text').toBe(fileKind(type) === 'text');
      }),
    );
  });
});
