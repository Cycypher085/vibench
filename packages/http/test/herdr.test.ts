import { expectTypeOf, it } from '@vibench/test-kit';
import type {
  Device,
  HerdrAgentView,
  HerdrDeviceView,
  HerdrStatusValue,
  PushEvent,
  PushNoticeContent,
} from '../src/index.ts';

it('always reports nullable herdr connectivity on Device, with stale-server advice computed by Server', () => {
  expectTypeOf<Device['herdr']>().toEqualTypeOf<{
    state: 'connected' | 'unavailable';
    reason: string | null;
    serverVersion: string | null;
    serverStale: boolean;
  } | null>();
});

it('exposes normalized Agent status and Server timestamps, without assuming a known Agent kind', () => {
  expectTypeOf<HerdrStatusValue>().toEqualTypeOf<'blocked' | 'done' | 'working' | 'idle' | 'unknown'>();
  expectTypeOf<HerdrAgentView>().toEqualTypeOf<{
    paneId: string;
    workspaceId: string;
    tabId: string;
    kind: string;
    name: string | null;
    title: string | null;
    cwd: string | null;
    status: HerdrStatusValue;
    statusSince: string;
    blockedSince: string | null;
  }>();
});

it('publishes one complete device directory with its revision for cache ordering', () => {
  expectTypeOf<HerdrDeviceView>().toEqualTypeOf<{
    deviceId: string;
    deviceName: string;
    online: boolean;
    status: Device['herdr'];
    revision: number;
    workspaces: { id: string; number: number; label: string }[];
    tabs: { id: string; workspaceId: string; label: string }[];
    agents: HerdrAgentView[];
  }>();
  expectTypeOf<Extract<PushEvent, { type: 'herdr.updated' }>>().toEqualTypeOf<{
    type: 'herdr.updated';
    device: HerdrDeviceView;
  }>();
});

it('notifies a pane within a device, independently of an Issue', () => {
  expectTypeOf<Extract<PushNoticeContent, { kind: 'herdr' }>>().toEqualTypeOf<{
    kind: 'herdr';
    device: { id: string; name: string };
    showDevice: boolean;
    agent: { paneId: string; kind: string; name: string | null; workspace: string; tab: string };
  }>();
});
