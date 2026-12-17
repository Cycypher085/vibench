import { API_VERSION, API_VERSION_HEADER, TUNNEL_VERSION, TUNNEL_VERSION_HEADER } from '@vibench/connection/version';

/** The same client versions as Web; raw requests testing missing versions omit these explicitly. */
export const VERSION_HEADERS = {
  [API_VERSION_HEADER]: String(API_VERSION),
  [TUNNEL_VERSION_HEADER]: String(TUNNEL_VERSION),
};
