import { describe, expect, it } from '@vibench/test-kit';
import { startTestServer } from './support/harness.ts';

// 外观设置 (kb/plans/2026-11-10-theme-settings/appearance-settings.md): the account's colour differences and
// reason moves. The server stores them and checks every name; presets and default colours are the web's.

const PATH = '/api/appearance';
const DEFAULT = { settings: { preset: 'signal', colors: {}, reasons: {} }, customized: false, updatedAt: null };
const CHANGED = {
  preset: 'colorblind',
  colors: { work: 'teal', 'verdict-fail': 'purple' },
  reasons: { verification_missing: 'fault' },
};

describe('GET / PUT /api/appearance', () => {
  it('没有保存过：信号楼、没有改动、customized 为 false', async () => {
    const server = await startTestServer();
    const response = await server.api.get(PATH);
    expect(response.status).toBe(200);
    expect(response.body).toEqual(DEFAULT);
    expect((await server.anonymous().get(PATH)).status).toBe(401);
  });

  it('PUT 之后 GET 读到同样的内容，updatedAt 是当时的 now()', async () => {
    const server = await startTestServer();
    server.clock.freeze();
    const put = await server.api.put(PATH, { settings: CHANGED });
    expect(put.status).toBe(200);
    expect(put.body).toEqual({ settings: CHANGED, customized: true, updatedAt: server.clock.now().toISOString() });
    expect((await server.api.get(PATH)).body).toEqual(put.body);
    expect((await server.anonymous().put(PATH, { settings: CHANGED })).status).toBe(401);
  });

  it('再 PUT 是整体替换，不是合并', async () => {
    const server = await startTestServer();
    await server.api.put(PATH, { settings: CHANGED });
    const next = { preset: 'contrast', colors: {}, reasons: {} };
    expect((await server.api.put(PATH, { settings: next })).body.settings).toEqual(next);
    expect((await server.api.get(PATH)).body.settings).toEqual(next);
  });

  it('PUT null 回到默认', async () => {
    const server = await startTestServer();
    await server.api.put(PATH, { settings: CHANGED });
    const response = await server.api.put(PATH, { settings: null });
    expect(response.status).toBe(200);
    expect(response.body).toEqual(DEFAULT);
    expect((await server.api.get(PATH)).body).toEqual(DEFAULT);
  });

  it.each([
    ['不认识的方案', { preset: 'neon', colors: {}, reasons: {} }],
    ['不认识的项', { preset: 'signal', colors: { sparkle: 'teal' }, reasons: {} }],
    ['不认识的颜色', { preset: 'signal', colors: { work: 'chartreuse' }, reasons: {} }],
    ['不认识的原因', { preset: 'signal', colors: {}, reasons: { coffee_break: 'fault' } }],
    ['不认识的分类', { preset: 'signal', colors: {}, reasons: { question: 'chaos' } }],
    ['settings 里多余的字段', { preset: 'signal', colors: {}, reasons: {}, extra: 1 }],
    ['缺少 reasons', { preset: 'signal', colors: {} }],
  ])('%s：回 400，不保存', async (_name, settings) => {
    const server = await startTestServer();
    expect((await server.api.put(PATH, { settings })).status).toBe(400);
    expect((await server.api.get(PATH)).body).toEqual(DEFAULT);
  });

  it('请求体多余的字段、缺 settings 都回 400', async () => {
    const server = await startTestServer();
    expect((await server.api.put(PATH, { settings: null, extra: 1 })).status).toBe(400);
    expect((await server.api.put(PATH, {})).status).toBe(400);
  });

  it('PUT 之后 bus 收到 appearance.updated，内容和响应一样；PUT null 也推', async () => {
    const server = await startTestServer();
    const events: unknown[] = [];
    server.runtime.bus.subscribe((event) => events.push(event));
    const put = await server.api.put(PATH, { settings: CHANGED });
    expect(events).toEqual([{ type: 'appearance.updated', appearance: put.body }]);
    await server.api.put(PATH, { settings: null });
    expect(events.at(-1)).toEqual({ type: 'appearance.updated', appearance: DEFAULT });
    expect(events).toHaveLength(2);
  });
});
