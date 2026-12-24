import type {
  CallContext,
  ConfiguredConnector,
  ConnectorManifest,
  ConnectorVersion,
  FieldsContext,
} from '../contract/connector.js';
import type { ChangesHandler } from '../contract/changes.js';
import type { Outcome } from '../contract/outcome.js';
import type { Limiter } from '../contract/services.js';
import type { ConnectionData, QuotaReading } from '../model/connection.js';
import type { TenantId } from '../model/primitives.js';
import type { Environment } from './environment.js';
import { createFacts, type Facts } from './facts.js';
import { createGrant, type Grant, type UpdateConnection } from './grant.js';
import { aborted, type Access, createHttpClient } from './http.js';
import { limitsFor } from './limits.js';
import type { Origin } from './report.js';
import { signInContext } from './sign-in-context.js';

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
  readonly tenantId: TenantId;
  /** Absent when the connector cannot report changes. */
  readonly changes: ChangesHandler | undefined;
  readonly versionName: string;
  /** The version that the connection uses. */
  readonly current: ConnectorVersion;
  readonly facts: Facts;
  readonly signal: AbortSignal;
  origin: (versionName: string) => Origin;
  version: (versionName: string) => ConnectorVersion | undefined;
  /** What a handler of this version may use, with credentials that are valid now. */
  context: (versionName: string) => Promise<Outcome<CallContext>>;
  /** The last quota of each kind that the CRM told. */
  quotas: () => readonly QuotaReading[];
  /** Ends every call. Resolves once a refresh that was already sent is saved. */
  close: () => Promise<void>;
}

/** The adapter with this name, when the connector has it. */
export function versionOf({ versions }: ConfiguredConnector, name: string): ConnectorVersion | undefined {
  return Object.hasOwn(versions, name) ? versions[name] : undefined;
}

function originsOf(connectorId: string, connectionId: string | undefined): (versionName: string) => Origin {
  return (versionName) => ({
    connectorId,
    version: versionName,
    ...(connectionId === undefined ? {} : { connectionId }),
  });
}

function grantFor(settings: SessionSettings, ownOrigin: Origin): Grant {
  const {
    env,
    manifest: { allowedHosts },
    configured: { auth },
    data,
    update,
  } = settings;
  const refresh = auth.refresh?.bind(auth);
  return createGrant({
    clock: env.clock,
    connection: data,
    update,
    // It has a signal of its own, because closing the handle must not stop a refresh.
    refresh:
      refresh &&
      ((credentials, signal) => refresh(signInContext(env, ownOrigin, { allowedHosts, signal }), credentials)),
  });
}

type Quotas = Map<QuotaReading['rule'], QuotaReading>;

function accessFor(settings: SessionSettings, grant: Grant, quotas: Quotas): Access {
  const {
    configured: { auth },
    data,
    limiter,
    manifest,
  } = settings;
  const rules = data.limitsOverride ?? manifest.limits;
  return {
    current: () => grant.current(),
    renew: (refused) => grant.renew(refused),
    apply: (credentials) => auth.apply(credentials),
    limiter,
    limits: (operation) => limitsFor(rules, data, operation),
    onQuota: (quota) => {
      quotas.set(quota.rule, quota);
    },
  };
}

type Open = (versionName: string) => Promise<Outcome<FieldsContext>>;

interface OpenerParts {
  readonly settings: SessionSettings;
  readonly grant: Grant;
  readonly access: Access;
  readonly origin: (versionName: string) => Origin;
  readonly signal: AbortSignal;
}

/** Gives the context of one call, with credentials that are valid now, until the handle is closed. */
function openerOf({ settings, grant, access, origin, signal }: OpenerParts): Open {
  const { env, manifest, data } = settings;
  const { allowedHosts } = manifest;
  const { clock, logger } = env;
  // A call, so the check after an await reads the signal again.
  const isClosed = () => signal.aborted;
  return async (versionName) => {
    if (isClosed()) return aborted;
    const credentials = await grant.current();
    if (isClosed()) return aborted;
    if (!credentials.ok) return credentials;
    const http = createHttpClient({ env, origin: origin(versionName), allowedHosts, signal, access });
    return { ok: true, value: { tenant: data.tenant, credentials: credentials.value, http, clock, logger, signal } };
  };
}

function contextOf(open: Open, facts: Facts): Session['context'] {
  return async (versionName) => {
    const opened = await open(versionName);
    return opened.ok ? { ok: true, value: { ...opened.value, fields: facts.fields } } : opened;
  };
}

/** Puts together what a connection needs. It sends nothing. The version of `data` must be one the connector has. */
export function openSession(settings: SessionSettings, version: ConnectorVersion): Session {
  const { env, manifest, configured, data } = settings;
  const closing = new AbortController();
  const quotas: Quotas = new Map();
  const origin = originsOf(manifest.id, settings.connectionId);
  const ownOrigin = origin(data.connectorVersion);
  const grant = grantFor(settings, ownOrigin);
  const access = accessFor(settings, grant, quotas);
  const open = openerOf({ settings, grant, access, origin, signal: closing.signal });
  const openOwn = () => open(data.connectorVersion);
  const facts = createFacts({ env, origin: ownOrigin, ttlMs: settings.ttlMs, version, open: openOwn });

  return {
    env,
    connectorId: manifest.id,
    tenantId: data.tenant.tenantId,
    changes: configured.changes,
    versionName: data.connectorVersion,
    current: version,
    facts,
    signal: closing.signal,
    origin,
    version: (versionName) => versionOf(configured, versionName),
    context: contextOf(open, facts),
    quotas: () => [...quotas.values()],
    close: () => {
      closing.abort();
      return grant.settled();
    },
  };
}
