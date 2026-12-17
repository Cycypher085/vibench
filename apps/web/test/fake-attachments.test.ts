import { describe, expect, it } from 'vitest';
import { FakeServer } from '../src/storybook/fake-server.ts';
import { world } from '../src/storybook/fixtures.ts';
import type { HeldUpload } from '../src/storybook/fake-server/attachments.ts';

// The pretend server's cap on uploads not saved on an issue yet, as the real server has it
// (kb/docs/server-api.md「附件」, apps/server/test/attachments.test.ts): 40 files or 320 MiB a caller,
// reaching the cap allowed, going past it 429 upload_limit. The pretend server has one caller.

const MiB = 1024 * 1024;

function setup(held: { size: number }[]) {
  const server = new FakeServer(world());
  server.world.uploads = Object.fromEntries(
    held.map((upload, index): [string, HeldUpload] => [
      `upl_held${index}`,
      {
        id: `upl_held${index}`,
        name: `held-${index}.txt`,
        mime: 'text/plain',
        size: upload.size,
        width: null,
        height: null,
        url: '',
      },
    ]),
  );
  const upload = (size: number) =>
    server.api.uploadAttachment(new Blob([new Uint8Array(size)]), { name: 'more.txt', width: null, height: null });
  return { upload };
}

describe('假 Server 的暂存额度', () => {
  it('已有 39 个还能再传一个，40 个时再传是 429 upload_limit', async () => {
    await expect(setup(Array.from({ length: 39 }, () => ({ size: 1 }))).upload(1)).resolves.toMatchObject({
      name: 'more.txt',
    });
    await expect(setup(Array.from({ length: 40 }, () => ({ size: 1 }))).upload(1)).rejects.toMatchObject({
      status: 429,
      code: 'upload_limit',
    });
  });

  it('总量正好 320 MiB 可以，多一个字节是 429 upload_limit', async () => {
    await expect(setup([{ size: 320 * MiB - 1 }]).upload(1)).resolves.toMatchObject({ size: 1 });
    await expect(setup([{ size: 320 * MiB }]).upload(1)).rejects.toMatchObject({ status: 429, code: 'upload_limit' });
  });
});
