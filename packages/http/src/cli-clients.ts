/** The host's command-line clients, approved in the Web account page. */
export type CliPermission = 'read' | 'write' | 'start';

export interface CliClient {
  id: string;
  name: string;
  permission: CliPermission;
  approvedAt: string;
  lastUsedAt: string | null;
}

export interface CliAuthorization {
  name: string;
  userCode: string;
  requestedAt: string;
  status: 'pending' | 'approved' | 'denied';
}

export interface CliAuthorizationRequest { name: string }
export interface CliAuthorizationResponse {
  deviceCode: string;
  userCode: string;
  hostedUrl: string | null;
  localUrl: string | null;
  expiresAt: string;
  intervalSeconds: number;
}

export interface CliPollRequest { deviceCode: string }
export type CliPollResponse =
  | { status: 'pending' | 'denied' | 'expired' }
  | { status: 'approved'; token: string; client: CliClient };

export interface CliApproveRequest { permission: CliPermission }
export interface CliClientUpdate { name?: string; permission?: CliPermission }
export interface CliClientsResponse { clients: CliClient[] }
