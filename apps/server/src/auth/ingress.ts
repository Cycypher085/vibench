import type { Config } from '../config.ts';

/** The WebAuthn RP of the hosted Web, from trusted configuration only; never from a request. */
export function rpOf(config: Config): { rpId: string; origin: string } | undefined {
  if (!config.webOrigin) return undefined;
  return { rpId: new URL(config.webOrigin).hostname, origin: config.webOrigin };
}
