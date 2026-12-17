import { expectTypeOf, it } from '@vibench/test-kit';
import type { Device, DeviceAgent, DeviceAgentQuota, DeviceDetail, PairingCode, PairingStatus } from '../src/index.ts';

it('lists devices with their agents and quota, the same as the detail has them', () => {
  expectTypeOf<Device['agents']>().toEqualTypeOf<DeviceAgent[]>();
  expectTypeOf<DeviceAgent['quota']>().toEqualTypeOf<DeviceAgentQuota>();
  expectTypeOf<DeviceDetail['agents']>().toEqualTypeOf<DeviceAgent[]>();
  expectTypeOf<DeviceDetail>().toExtend<Device>();
});

it('always sends the device hints and exposes pairing status without secrets', () => {
  expectTypeOf<Device['autoUpdate']>().toEqualTypeOf<boolean>();
  expectTypeOf<Device['sshTargetSuggestion']>().toEqualTypeOf<string | null>();
  expectTypeOf<Device['upgrade']>().toEqualTypeOf<{ state: 'upgrading' | 'incomplete'; from: string; since: string } | null>();
  expectTypeOf<PairingCode>().toEqualTypeOf<{ id: string; code: string; expiresAt: string; installCommand: string }>();
  expectTypeOf<PairingStatus>().toEqualTypeOf<{
    id: string;
    expiresAt: string;
    usedAt: string | null;
    deviceId: string | null;
  }>();
});
