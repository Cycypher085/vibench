import type { ApiClient } from '@/lib/api/client.ts';
import { apiError, notFound, type Stage } from './stage.ts';

// GET /api/storage and POST /api/storage/:deviceId/measure, as kb/docs/server-api.md describes them:
// measuring answers at once, the page reads the result later, and a failure keeps the result before it.

const MEASURE_MS = 300;

export function storageCalls(stage: Stage): Pick<ApiClient, 'getStorage' | 'measureStorage'> {
  const held = () => stage.world.storage ?? { today: stage.now().slice(0, 10), devices: [] };
  return {
    getStorage: () => stage.answer('getStorage', () => structuredClone(held())),
    measureStorage: (deviceId) =>
      stage.answer('measureStorage', () => {
        const device = held().devices.find((each) => each.deviceId === deviceId);
        if (!device) throw notFound();
        if (!device.online)
          throw apiError({ status: 503, code: 'dispatcher_offline', message: '设备离线，连上后才能重新计算' });
        if (!device.measuring) {
          Object.assign(device, { measuring: true, error: null });
          stage.later(MEASURE_MS, () => {
            const result = device.result && { ...device.result, at: stage.now() };
            Object.assign(device, { measuring: false, result }, stage.world.storageNext?.[deviceId]);
          });
        }
        return { measuring: true as const };
      }),
  };
}
