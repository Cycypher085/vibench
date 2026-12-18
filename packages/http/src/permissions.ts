// macOS system permissions reported by a device and requested from the web
// (kb/plans/2026-12-17-onboarding/permissions.md). kb/docs/glossary.md lists the values.

export type DevicePermissionId =
  | 'full_disk_access'
  | 'accessibility'
  | 'screen_recording'
  | 'automation_system_events'
  | 'automation_finder'
  | 'local_network'
  | 'developer_tools';

/** What POST /api/devices/:id/permissions/:permission/request accepts: one protocol id, or both automations. */
export type DevicePermissionRequestId = DevicePermissionId | 'automation';

export type DevicePermissionStatus = 'granted' | 'denied' | 'not_determined' | 'unknown';

export type DevicePermissionRequestMode = 'ask' | 'settings';

export type DevicePermissionOutcome =
  | 'already_granted'
  | 'prompted'
  | 'settings_opened'
  | 'screen_locked'
  | 'unavailable';

/** Whose name macOS keeps the permissions under: Vibench, or the terminal it was started from. */
export interface DevicePermissionHolder {
  name: string;
  path: string;
  bundleId: string | null;
}

export interface DevicePermissionItem {
  id: DevicePermissionId;
  status: DevicePermissionStatus;
}

/** The device's latest permission report, as DeviceDetail.permissions exposes it (null when never checked). */
export interface DevicePermissionReport {
  holder: DevicePermissionHolder;
  screenLocked: boolean;
  items: DevicePermissionItem[];
  checkedAt: string;
  stale: boolean;
}

export interface RequestDevicePermissionInput {
  mode?: DevicePermissionRequestMode;
}

export interface RequestDevicePermissionResponse {
  outcome: DevicePermissionOutcome;
}
