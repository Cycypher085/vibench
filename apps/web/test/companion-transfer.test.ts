import { createHash } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { readAsset, isOrbitPoster } from '../src/features/companion/Art.tsx';

vi.mock('@/app/runtime.ts', () => ({ api: { companion: {} } }));

const sum = createHash('sha256').update('abcd').digest('hex');
const tick = async () => {};
const connected = () => true;

it('resumes from the interrupted byte after foreground and reconnect', async () => {
  const calls: number[] = [];
  let ready = false;
  const wait = async () => {
    ready = true;
  };
  const result = await readAsset(
    'film',
    4,
    sum,
    new AbortController().signal,
    () => ready,
    async (_, offset) => {
      expect(ready).toBe(true);
      calls.push(offset);
      if (calls.length === 2) {
        ready = false;
        throw Error('connection lost');
      }
      return { offset, data: btoa(offset === 0 ? 'ab' : 'cd') };
    },
    wait,
  );
  expect(calls).toEqual([0, 2, 2]);
  expect(result.type).toBe('video/mp4');
  expect(await result.text()).toBe('abcd');
});

it('rejects wrong ranges and corrupted or overlong chunks before building URLs', async () => {
  for (const [offset, value, reason] of [
    [1, 'abcd', 'offset'],
    [0, 'bad!', 'incomplete'],
    [0, 'abcde', 'length'],
  ] as const) {
    await expect(
      readAsset(
        'film',
        4,
        sum,
        new AbortController().signal,
        connected,
        async () => ({ offset, data: btoa(value) }),
        tick,
      ),
    ).rejects.toThrow(reason);
  }
});

it('does not retry an access denial or continue after leaving the view', async () => {
  const ctrl = new AbortController();
  const read = vi.fn(async () => {
    throw Object.assign(Error('forbidden'), { status: 403 });
  });
  await expect(readAsset('poster', 4, sum, ctrl.signal, connected, read, tick)).rejects.toThrow('forbidden');
  await expect(
    readAsset(
      'poster',
      4,
      sum,
      ctrl.signal,
      () => false,
      read,
      async () => ctrl.abort(),
    ),
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(read).toHaveBeenCalledTimes(1);
});
it('yields between chunks until the foreground receipt, never fetching a second copy',async()=>{
  let busy=false;
  const order:string[]=[];
  await readAsset('film',4,sum,new AbortController().signal,()=>!busy,async(_,offset)=>{
    order.push('read '+offset);
    busy=offset===0;
    return {offset,data:btoa(offset?'cd':'ab')};
  },async()=>{order.push('receipt');busy=false});
  expect(order).toEqual(['read 0','receipt','read 2']);
});

it('requires both a verified PNG and the expected canvas for the orbit hotspot', async () => {
  const data = Buffer.from('89504e470d0a1a0a0000000d494844520000057a000004620806', 'hex');
  const poster = await readAsset('poster', data.length, createHash('sha256').update(data).digest('hex'),
    new AbortController().signal, connected, async (_, offset) => ({ offset, data: data.toString('base64') }), tick);
  expect(await isOrbitPoster(poster)).toBe(true);
  expect(await isOrbitPoster(new Blob([data], { type: 'image/webp' }))).toBe(false);
  data.writeUInt32BE(1024, 16);
  expect(await isOrbitPoster(new Blob([data], { type: 'image/png' }))).toBe(false);
});
