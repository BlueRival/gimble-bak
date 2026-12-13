import type { AuthContext, ConnectorManifest } from '../contract/connector.js';
import type { Environment } from './environment.js';
import { createHttpClient } from './http.js';
import type { Origin } from './report.js';

/** What a connector may use to sign in, refresh or revoke: requests without the grant, to the hosts it declared. */
export function signInContext(
  env: Environment,
  origin: Origin,
  { allowedHosts }: ConnectorManifest,
  signal: AbortSignal = new AbortController().signal,
): AuthContext {
  const { clock, logger } = env;
  return { http: createHttpClient({ env, origin, allowedHosts, signal }), clock, logger, signal };
}
