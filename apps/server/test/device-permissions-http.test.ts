import type { DeviceDetail, RequestDevicePermissionResponse, SetupGuide } from '@vibench/http';
import { type Hello, permissionId, type PermissionCheck, type PermissionId, type PermissionRequest } from '@vibench/protocol';
import { describe, expect, it, vi } from '@vibench/test-kit';
import { deviceId } from './support/coordinator.ts';
import { loadFixture } from './support/fixtures.ts';
import { startTestServer } from './support/harness.ts';

const DEVICE_ID = deviceId;
const VIBENCH = { name: 'Vibench', path: '/Applications/Vibench.app', bundleId: 'dev.vibench.host' };

function report(
  overrides: Partial<Record<PermissionId, 'granted' | 'denied' | 'not_determined' | 'unknown'>> = {},
  screenLocked = false,
): PermissionCheck {
  return {
    holder: VIBENCH,
    screenLocked,
    items: permissionId.options.map((id) => ({ id, status: overrides[id] ?? 'not_determined' })),
  };
}

describe('device permissions HTTP & setup-guide', () => {
  it('a device that is not a Mac is never sent permission.*: not on connecting, not when asked to', async () => {
    const server = await startTestServer();
    const { dispatcher: hello } = loadFixture<Hello>('hello');
    const dispatcher = await server.connectDispatcher({ hello: { dispatcher: { ...hello, os: 'linux', arch: 'x64' } } });
    // The device check goes out after the permission check would have.
    await vi.waitFor(() => expect(dispatcher.commandsNamed('device.check')).toHaveLength(1));
    for (const path of ['permissions/check', 'permissions/accessibility/request']) {
      const refused = await server.api.post<{ error: { code: string } }>(`/api/devices/${hello.id}/${path}`, {});
      expect(refused.status).toBe(422);
      expect(refused.body.error.code).toBe('capability_unavailable');
    }
    expect(dispatcher.commandsNamed('permission.check')).toEqual([]);
    expect(dispatcher.commandsNamed('permission.request')).toEqual([]);
    const detail = await server.api.get<{ device: DeviceDetail }>(`/api/devices/${hello.id}`);
    expect(detail.body.device.permissions).toBeNull();
  });

  it('DeviceDetail exposes permissions (null before check, fresh after check, stale offline)', async () => {
    const server = await startTestServer();
    let release: ReturnType<Awaited<ReturnType<typeof server.connectDispatcher>>['hold']> | undefined;
    const dispatcher = await server.connectDispatcher({
      prepare: (connected) => {
        // Hold the automatic check on connect so we observe null first.
        release = connected.hold('permission.check');
      },
    });
    const before = await server.api.get<{ device: DeviceDetail }>(`/api/devices/${DEVICE_ID}`);
    expect(before.status).toBe(200);
    expect(before.body.device.permissions).toBeNull();

    // POST may join the automatic check or start another one after it finishes.
    const checkedPromise = server.api.post<{ device: DeviceDetail }>(`/api/devices/${DEVICE_ID}/permissions/check`, {});
    dispatcher.on('permission.check', () => ({
      kind: 'result',
      name: 'permission.check',
      ok: true,
      payload: report({ full_disk_access: 'granted', accessibility: 'granted' }),
    }));
    release!();
    const checked = await checkedPromise;
    expect(checked.status).toBe(200);
    expect(checked.body.device.permissions).toMatchObject({
      holder: VIBENCH,
      screenLocked: false,
      stale: false,
    });
    expect(checked.body.device.permissions?.items.find((i) => i.id === 'accessibility')?.status).toBe('granted');
    expect(typeof checked.body.device.permissions?.checkedAt).toBe('string');

    await dispatcher.close();
    const offlineDetail = await server.api.get<{ device: DeviceDetail }>(`/api/devices/${DEVICE_ID}`);
    expect(offlineDetail.body.device.permissions?.stale).toBe(true);

    const offlineCheck = await server.api.post<{ error: { code: string } }>(
      `/api/devices/${DEVICE_ID}/permissions/check`,
      {},
    );
    expect(offlineCheck.status).toBe(503);
    expect(offlineCheck.body.error.code).toBe('dispatcher_offline');
  });

  it('POST /api/devices/:id/permissions/:permission/request forwards id/mode, validates inputs, preserves timeout/offline codes', async () => {
    const server = await startTestServer();
    const sent: PermissionRequest[] = [];
    const dispatcher = await server.connectDispatcher({
      prepare: (connected) => {
        connected.on('permission.request', ({ payload }) => {
          sent.push(payload);
          if (payload.id === 'local_network' && payload.mode !== 'settings') {
            return { kind: 'result', name: 'permission.request', ok: true, payload: { outcome: 'unavailable' } };
          }
          return {
            kind: 'result',
            name: 'permission.request',
            ok: true,
            payload: { outcome: payload.mode === 'settings' ? 'settings_opened' : 'prompted' },
          };
        });
      },
    });

    const ask = await server.api.post<RequestDevicePermissionResponse>(
      `/api/devices/${DEVICE_ID}/permissions/accessibility/request`,
    );
    expect(ask.status).toBe(200);
    expect(ask.body).toEqual({ outcome: 'prompted' });

    const settings = await server.api.post<RequestDevicePermissionResponse>(
      `/api/devices/${DEVICE_ID}/permissions/accessibility/request`,
      { mode: 'settings' },
    );
    expect(settings.status).toBe(200);
    expect(settings.body).toEqual({ outcome: 'settings_opened' });

    const unavail = await server.api.post<RequestDevicePermissionResponse>(
      `/api/devices/${DEVICE_ID}/permissions/local_network/request`,
    );
    expect(unavail.status).toBe(200);
    expect(unavail.body).toEqual({ outcome: 'unavailable' });

    expect(sent).toEqual([
      { id: 'accessibility' },
      { id: 'accessibility', mode: 'settings' },
      { id: 'local_network' },
    ]);

    expect((await server.api.post(`/api/devices/${DEVICE_ID}/permissions/microphone/request`, {})).status).toBe(400);
    expect(
      (await server.api.post(`/api/devices/${DEVICE_ID}/permissions/accessibility/request`, { mode: 'bogus' })).status,
    ).toBe(400);
    expect(
      (await server.api.post(`/api/devices/${DEVICE_ID}/permissions/accessibility/request`, { extra: 1 })).status,
    ).toBe(400);

    dispatcher.timeOut('permission.request');
    const timed = await server.api.post<{ error: { code: string } }>(
      `/api/devices/${DEVICE_ID}/permissions/accessibility/request`,
    );
    expect(timed.status).toBe(504);
    expect(timed.body.error.code).toBe('command_timeout');

    await dispatcher.close();
    const offline = await server.api.post<{ error: { code: string } }>(
      `/api/devices/${DEVICE_ID}/permissions/accessibility/request`,
    );
    expect(offline.status).toBe(503);
    expect(offline.body.error.code).toBe('dispatcher_offline');
  });

  it('automation requests only the targets not yet granted, short-circuits on screen_locked, and opens settings once', async () => {
    const server = await startTestServer();
    const sent: PermissionRequest[] = [];
    let nextReport = report({ automation_finder: 'not_determined', automation_system_events: 'not_determined' });
    let outcomes: Record<string, 'already_granted' | 'prompted' | 'settings_opened' | 'screen_locked' | 'unavailable'> =
      {
        automation_finder: 'prompted',
        automation_system_events: 'prompted',
      };
    await server.connectDispatcher({
      prepare: (connected) => {
        connected.on('permission.check', () => ({ kind: 'result', name: 'permission.check', ok: true, payload: nextReport }));
        connected.on('permission.request', ({ payload }) => {
          sent.push(payload);
          return {
            kind: 'result',
            name: 'permission.request',
            ok: true,
            payload: { outcome: payload.mode === 'settings' ? 'settings_opened' : (outcomes[payload.id] ?? 'prompted') },
          };
        });
      },
    });
    await server.api.post(`/api/devices/${DEVICE_ID}/permissions/check`, {});

    // Neither granted -> both requested in order: finder, then system_events.
    const both = await server.api.post<RequestDevicePermissionResponse>(
      `/api/devices/${DEVICE_ID}/permissions/automation/request`,
    );
    expect(both.status).toBe(200);
    expect(both.body).toEqual({ outcome: 'prompted' });
    expect(sent.map((c) => c.id)).toEqual(['automation_finder', 'automation_system_events']);

    // One granted -> only the missing one is requested.
    sent.length = 0;
    nextReport = report({ automation_finder: 'granted', automation_system_events: 'not_determined' });
    await server.api.post(`/api/devices/${DEVICE_ID}/permissions/check`, {});
    const one = await server.api.post<RequestDevicePermissionResponse>(
      `/api/devices/${DEVICE_ID}/permissions/automation/request`,
    );
    expect(one.body).toEqual({ outcome: 'prompted' });
    expect(sent.map((c) => c.id)).toEqual(['automation_system_events']);

    // Settings mode -> opens Automation pane once.
    sent.length = 0;
    nextReport = report({ automation_finder: 'denied', automation_system_events: 'denied' });
    await server.api.post(`/api/devices/${DEVICE_ID}/permissions/check`, {});
    const settings = await server.api.post<RequestDevicePermissionResponse>(
      `/api/devices/${DEVICE_ID}/permissions/automation/request`,
      { mode: 'settings' },
    );
    expect(settings.body).toEqual({ outcome: 'settings_opened' });
    expect(sent).toEqual([{ id: 'automation_finder', mode: 'settings' }]);

    // Screen locked -> stops after the first target.
    sent.length = 0;
    outcomes = { automation_finder: 'screen_locked', automation_system_events: 'prompted' };
    const locked = await server.api.post<RequestDevicePermissionResponse>(
      `/api/devices/${DEVICE_ID}/permissions/automation/request`,
    );
    expect(locked.body).toEqual({ outcome: 'screen_locked' });
    expect(sent.map((c) => c.id)).toEqual(['automation_finder']);
  });

  it('setup-guide marks permissions done only when all three suggested permissions are granted', async () => {
    const server = await startTestServer();
    let current = report({ full_disk_access: 'granted', accessibility: 'granted', screen_recording: 'not_determined' });
    const dispatcher = await server.connectDispatcher({
      prepare: (connected) => {
        connected.on('permission.check', () => ({ kind: 'result', name: 'permission.check', ok: true, payload: current }));
      },
    });
    await server.api.post(`/api/devices/${DEVICE_ID}/permissions/check`, {});
    const partial = (await server.api.get<SetupGuide>('/api/setup-guide')).body;
    expect(partial.steps.find((s) => s.id === 'permissions')?.status).toBe('todo');

    current = report({
      full_disk_access: 'granted',
      accessibility: 'granted',
      screen_recording: 'granted',
      automation_finder: 'denied',
      local_network: 'unknown',
    });
    await server.api.post(`/api/devices/${DEVICE_ID}/permissions/check`, {});
    const allSuggested = (await server.api.get<SetupGuide>('/api/setup-guide')).body;
    expect(allSuggested.steps.find((s) => s.id === 'permissions')?.status).toBe('done');

    // Remains done when offline (from stored report).
    await dispatcher.close();
    const offline = (await server.api.get<SetupGuide>('/api/setup-guide')).body;
    expect(offline.steps.find((s) => s.id === 'permissions')?.status).toBe('done');
  });
});
