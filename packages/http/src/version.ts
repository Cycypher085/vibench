/** Permanent discovery envelope; parse before decoding any business response. */
export interface VersionInfo {
  apiVersion: number;
  tunnelVersion: number;
  dispatcherProtocolVersion: number;
  build: string;
}

export interface UpdateStatus {
  current: string | null;
  latest: { version: string; notes: string; affectsPhone: boolean } | null;
  /** Last successful check, Unix milliseconds. */
  checkedAt: number | null;
  error: string | null;
}
