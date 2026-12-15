import type { Connector } from '../contract/connector.js';
import type { JsonObject } from '../contract/json.js';
import { fail, type Failure } from '../contract/outcome.js';
import type { Limiter } from '../contract/services.js';
import type { Result } from '../model/result.js';
import type { Crm } from './api.js';
import { createCrm } from './crm.js';
import { createEnvironment, type Runtime } from './environment.js';
import type { UpdateConnection } from './grant.js';
import { createLimiter } from './limiter.js';
import { finish } from './report.js';
import { openConnection } from './saved.js';
import { openSession, versionOf } from './session.js';

/** A connector with its options. Only the configuration of the application names one. */
export interface Target {
  readonly connector: Connector;
  /** The app credentials and settings the connector needs. Options that are not valid throw `UsageError`. */
  readonly options: JsonObject;
}

export interface ConnectInput extends Target, Runtime {
  /** The saved connection that setup gave. */
  readonly connection: string;
  /** Runs a piece of work on the newest saved connection and saves what it returns, one at a time per connection. */
  readonly update: UpdateConnection;
  /** The application's own id for this connection. It is only repeated in errors and logs. */
  readonly connectionId?: string;
  /** Pass the same one to every handle that must share the limits of the CRM. Defaults to a new one. */
  readonly limiter?: Limiter;
  /** How long field definitions are kept. Defaults to 10 minutes. */
  readonly fieldCacheTtlMs?: number;
}

const defaultTtlMs = 600_000;

export const missingVersion = fail(
  'validation_failed',
  'The connector does not have this version. Choose one it has with change().',
);

/** Opens a saved connection. It sends nothing. */
export async function connect(input: ConnectInput): Promise<Result<Crm>> {
  const { connector, options, connection, update, connectionId, fieldCacheTtlMs: ttlMs = defaultTtlMs } = input;
  const { manifest } = connector;
  const configured = connector.configure(options);
  const env = createEnvironment(input);
  const own = connectionId === undefined ? {} : { connectionId };
  const refuse = (version: string, failure: Failure) =>
    finish<Crm>({ env, origin: { connectorId: manifest.id, version, ...own }, operation: 'connect' }, failure);

  const opened = openConnection(connection, manifest.id);
  if (!opened.ok) return refuse('unknown', opened);
  const data = opened.value;
  const version = versionOf(configured, data.connectorVersion);
  if (version === undefined) return refuse(data.connectorVersion, missingVersion);
  const limiter = input.limiter ?? createLimiter(env);
  const session = openSession({ env, manifest, configured, data, update, limiter, ttlMs, ...own }, version);
  return { ok: true, value: createCrm(session) };
}
