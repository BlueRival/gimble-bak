import type {
  CallContext,
  ConfiguredConnector,
  ConnectorManifest,
  ConnectorVersion,
  FieldsContext,
} from '../contract/connector.js';
import type { Outcome } from '../contract/outcome.js';
import type { Limiter } from '../contract/services.js';
import type { ConnectionData, QuotaReading } from '../model/connection.js';
import type { Environment } from './environment.js';
import { createFacts, type Facts } from './facts.js';
import { createGrant, type UpdateConnection } from './grant.js';
import { aborted, type Access, createHttpClient } from './http.js';
import { limitsFor } from './limits.js';
import type { Origin } from './report.js';

export interface SessionSettings {
  readonly env: Environment;
  readonly manifest: ConnectorManifest;
  readonly configured: ConfiguredConnector;
  readonly data: ConnectionData;
  readonly update: UpdateConnection;
  readonly limiter: Limiter;
  /** How long definitions, features and pipelines are kept. */
  readonly ttlMs: number;
  /** The id the application gave the connection. */
  readonly connectionId?: string;
}

/** What one open handle holds in memory. */
export interface Session {
  readonly env: Environment;
  readonly connectorId: string;
  readonly versionName: string;
  /** The version that the connection uses. */
  readonly current: ConnectorVersion;
  readonly facts: Facts;
  readonly signal: AbortSignal;
  origin(versionName: string): Origin;
  version(versionName: string): ConnectorVersion | undefined;
  /** What a handler of this version may use, with credentials that are valid now. */
  context(versionName: string): Promise<Outcome<CallContext>>;
  /** The last quota of each kind that the CRM told. */
  quotas(): readonly QuotaReading[];
  /** Ends every call. Resolves once a refresh that was already sent is saved. */
  close(): Promise<void>;
}

/** The adapter with this name, when the connector has it. */
export function versionOf({ versions }: ConfiguredConnector, name: string): ConnectorVersion | undefined {
  return Object.hasOwn(versions, name) ? versions[name] : undefined;
}

/** Puts together what a connection needs. It sends nothing. The version of `data` must be one the connector has. */
export function openSession(settings: SessionSettings, version: ConnectorVersion): Session {
  const { env, manifest, configured, data, limiter } = settings;
  const { auth } = configured;
  const { clock, logger } = env;
  const { allowedHosts, id: connectorId } = manifest;
  const { tenant } = data;
  const closing = new AbortController();
  const quotas = new Map<QuotaReading['rule'], QuotaReading>();
  const rules = data.limitsOverride ?? manifest.limits;

  const origin = (versionName: string): Origin => ({
    connectorId,
    version: versionName,
    ...(settings.connectionId === undefined ? {} : { connectionId: settings.connectionId }),
  });
  const ownOrigin = origin(data.connectorVersion);

  const refresh = auth.refresh?.bind(auth);
  const grant = createGrant({
    clock,
    connection: data,
    update: settings.update,
    // It has a signal of its own, because closing the handle must not stop a refresh.
    refresh:
      refresh &&
      ((credentials, signal) => {
        const http = createHttpClient({ env, origin: ownOrigin, allowedHosts, signal });
        return refresh({ http, clock, logger, signal }, credentials);
      }),
  });

  const access: Access = {
    current: () => grant.current(),
    renew: (refused) => grant.renew(refused),
    apply: (credentials) => auth.apply(credentials),
    limiter,
    limits: (operation) => limitsFor(rules, data, operation),
    onQuota: (quota) => {
      quotas.set(quota.rule, quota);
    },
  };

  const open = async (versionName: string): Promise<Outcome<FieldsContext>> => {
    const { signal } = closing;
    if (signal.aborted) return aborted;
    const credentials = await grant.current();
    if (signal.aborted) return aborted;
    if (!credentials.ok) return credentials;
    const http = createHttpClient({ env, origin: origin(versionName), allowedHosts, signal, access });
    return { ok: true, value: { tenant, credentials: credentials.value, http, clock, logger, signal } };
  };

  const facts = createFacts({
    env,
    origin: ownOrigin,
    ttlMs: settings.ttlMs,
    version,
    open: () => open(data.connectorVersion),
  });

  return {
    env,
    connectorId,
    versionName: data.connectorVersion,
    current: version,
    facts,
    signal: closing.signal,
    origin,
    version: (versionName) => versionOf(configured, versionName),
    context: async (versionName) => {
      const opened = await open(versionName);
      return opened.ok ? { ok: true, value: { ...opened.value, fields: facts.fields } } : opened;
    },
    quotas: () => [...quotas.values()],
    close: () => {
      closing.abort();
      return grant.settled();
    },
  };
}
