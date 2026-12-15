import { z } from 'zod';
import { fail, type Outcome } from '../contract/outcome.js';
import { type ConnectionData, type ConnectionSummary, LimitRule } from '../model/connection.js';
import type { SavedConnection } from '../model/primitives.js';
import type { Result } from '../model/result.js';
import { invalid } from './checks.js';
import { missingVersion, type Target } from './connect.js';
import { createEnvironment, type Runtime } from './environment.js';
import { parseInput } from './parse.js';
import { finish } from './report.js';
import { openConnection, saveConnection } from './saved.js';
import { versionOf } from './session.js';
import { signInContext } from './sign-in-context.js';

export interface InspectInput extends Target {
  /** The saved connection. */
  readonly connection: string;
}

export interface ChangeInput extends InspectInput {
  /** The connector version to use from now on. Absent keeps the one it has. */
  readonly version?: string;
  /** The limits to keep to in place of those of the connector. Absent keeps the ones it has. */
  readonly limits?: readonly LimitRule[];
}

export interface RevokeInput extends InspectInput, Runtime {}

const noRevoke = fail('unsupported', 'A sign-in to this CRM cannot be ended from here. The user ends it in the CRM.');

/** The result of a function that has nowhere to report to, because it takes no logger and no hooks. */
function unreported<T>(operation: string, outcome: Outcome<T>): Result<T> {
  if (outcome.ok) return outcome;
  const { random } = createEnvironment({});
  return { ok: false, error: { ...outcome.error, reference: random.id(), operation } };
}

/** Tells the operator what is in a saved connection. It never gives credentials, and it sends nothing. */
export function inspect({ connector: { manifest }, connection }: InspectInput): Result<ConnectionSummary> {
  const opened = openConnection(connection, manifest.id);
  if (!opened.ok) return unreported('inspect', opened);
  const { connectorId, connectorVersion, tenant, limitsOverride } = opened.value;
  const summary: ConnectionSummary = {
    connectorId,
    connectorVersion,
    tenantId: tenant.tenantId,
    ...(tenant.name === undefined ? {} : { tenantName: tenant.name }),
    limits: limitsOverride ?? manifest.limits,
  };
  return { ok: true, value: summary };
}

function changed({ connector, options, connection, version, limits }: ChangeInput): Outcome<ConnectionData> {
  const opened = openConnection(connection, connector.manifest.id);
  if (!opened.ok) return opened;
  if (version !== undefined && versionOf(connector.configure(options), version) === undefined) return missingVersion;
  const checked = parseInput(limits ?? [], z.array(LimitRule));
  if (!checked.ok) return invalid(checked.issues.map(({ path, message }) => ({ path: `limits.${path}`, message })));
  const value: ConnectionData = {
    ...opened.value,
    ...(version === undefined ? {} : { connectorVersion: version }),
    ...(limits === undefined ? {} : { limitsOverride: checked.value }),
  };
  return { ok: true, value };
}

/**
 * Gives a new saved connection with another version or other limits, and sends nothing. Save it inside the `update`
 * function of the connection, so that it cannot overwrite a token refresh. Handles that are open keep what they have.
 */
export function change(input: ChangeInput): Result<SavedConnection> {
  const outcome = changed(input);
  return outcome.ok ? { ok: true, value: saveConnection(outcome.value) } : unreported('change', outcome);
}

/** Ends the sign-in at the CRM. Deleting the saved connection is up to the application. */
export async function revoke(input: RevokeInput): Promise<Result<void>> {
  const { connector, options, connection } = input;
  const { manifest } = connector;
  const { auth } = connector.configure(options);
  const env = createEnvironment(input);
  const opened = openConnection(connection, manifest.id);
  const version = opened.ok ? opened.value.connectorVersion : 'unknown';
  const origin = { connectorId: manifest.id, version };
  if (!opened.ok) return finish({ env, origin, operation: 'revoke' }, opened);
  const ended = (await auth.revoke?.(signInContext(env, origin, manifest), opened.value.credentials)) ?? noRevoke;
  return finish({ env, origin, operation: 'revoke' }, ended.ok ? { ok: true, value: undefined } : ended);
}
