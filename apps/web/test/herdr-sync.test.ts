import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { ServerSync } from '../src/lib/sync.ts';
import { queryKeys } from '../src/lib/query-keys.ts';
import { herdrDevice } from './support/herdr.ts';
import { device } from './support/items.ts';
describe('herdr 同步', () => {
  function setup() { const cache = new QueryClient(); const sync = new ServerSync(cache, { listItems: async () => ({ items: [], hasMore: false, turnsBefore: 0 }) }); return { cache, sync }; }
  it('整份替换一台设备，revision 大者胜出，不影响别的设备', () => {
    const { cache, sync } = setup();
    sync.storeHerdr([herdrDevice(), herdrDevice({ deviceId: 'other' })]);
    sync.applyPush({ type: 'herdr.updated', device: herdrDevice({ revision: 3, online: false }) });
    sync.storeHerdr([herdrDevice({ revision: 2 })]);
    expect(cache.getQueryData(queryKeys.herdr)).toEqual([herdrDevice({ revision: 3, online: false }), herdrDevice({ deviceId: 'other' })]);
  });
  it('读取进行中先到的推送不被旧响应覆盖，等 revision 保留现有快照', () => {
    const { sync } = setup();
    sync.applyPush({ type: 'herdr.updated', device: herdrDevice({ revision: 3, online: false }) });
    expect(sync.storeHerdr([herdrDevice({ revision: 1 })])[0]!.online).toBe(false);
    expect(sync.storeHerdr([herdrDevice({ revision: 3 })])[0]!.online).toBe(false);
  });
  it('移除或关闭接 herdr 后删除快照，晚到读取和推送不复活', () => {
    const { cache, sync } = setup();
    sync.storeHerdr([herdrDevice()]);
    sync.applyPush({ type: 'device.updated', device: device({ id: 'dsp_1', removed: true }) });
    sync.storeHerdr([herdrDevice({ revision: 99 })]);
    sync.applyPush({ type: 'herdr.updated', device: herdrDevice({ revision: 100 }) });
    expect(cache.getQueryData(queryKeys.herdr)).toEqual([]);
  });
});
