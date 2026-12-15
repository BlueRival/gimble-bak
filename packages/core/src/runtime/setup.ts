import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { ConfiguredConnector, ConnectorManifest } from '../contract/connector.js';
import { fail, type Outcome } from '../contract/outcome.js';
import { type ConnectionData, SignedIn, type TenantSummary } from '../model/connection.js';
import { AuthorizationId, Instant, SetupId } from '../model/primitives.js';
import type { Result } from '../model/result.js';
import type { InputField, SetupData, SetupStep } from '../model/setup.js';
import { type Answers, checkAnswers } from './answers.js';
import { invalid } from './checks.js';
import type { Target } from './connect.js';
import { createEnvironment, type Runtime } from './environment.js';
import { received } from './output.js';
import type { Site } from './report.js';
import { parseInput } from './parse.js';
import { finish } from './report.js';
import { openConnection, openSetup, saveConnection, saveSetup } from './saved.js';
import { versionOf } from './session.js';
import { signInContext } from './sign-in-context.js';

export interface StartSetupInput extends Target, Runtime {
  /** Where the CRM sends the browser of the user after sign-in. */
  readonly returnUrl: string;
  /** The saved connection to sign in again for. It keeps its version and limits. */
  readonly connection?: string;
}

export interface ContinueSetupInput extends Target, Runtime {
  /** The `setup` of the step before this one. */
  readonly setup: string;
  /** The answers to a form, or the query parameters that the browser came back with. */
  readonly input: Answers;
}

/** What the steps of one setup share. */
interface Loop {
  readonly site: Site;
  readonly manifest: ConnectorManifest;
  readonly configured: ConfiguredConnector;
}

/** The sign-in, and the one account of it that was picked. */
type Signed = Pick<ConnectionData, 'credentials' | 'tenant'>;
type Step = Outcome<SetupStep>;
type Restarts = NonNullable<SetupData['restarts']>;

const lifetimeMs = 30 * 60_000;

const expired = fail('not_found', 'This setup has expired. Start a new one.');
const foreignState = fail('validation_failed', 'The browser came back from another setup. Nothing was signed in.');
const signInRefused = fail('permission_denied', 'The sign-in was cancelled or refused in the CRM.');
const noAccount = fail('permission_denied', 'This sign-in does not reach any account of the CRM.');
const otherAccount = fail(
  'validation_failed',
  'The user signed in to another account than the one of this connection. The connection was not changed.',
);
const unfinished = fail('internal', 'The connector has no way to do the sign-in it asked for.');

function loopOf({ connector, options, ...runtime }: Target & Runtime, operation: string): Loop {
  const { manifest } = connector;
  const configured = connector.configure(options);
  const origin = { connectorId: manifest.id, version: configured.defaultVersion };
  return { site: { env: createEnvironment(runtime), origin, operation }, manifest, configured };
}

function finishStep({ site: { env, origin, operation } }: Loop, step: Step): Promise<Result<SetupStep>> {
  return finish({ env, origin, operation }, step);
}

function form(data: SetupData, fields: readonly InputField[]): Step {
  return { ok: true, value: { kind: 'form', setupId: data.setupId, setup: saveSetup(data), fields } };
}

function accountField(tenants: readonly TenantSummary[]): InputField {
  const options = tenants.map(({ tenantId, name }) => ({ value: tenantId, label: name ?? tenantId }));
  return { key: 'account', label: 'Account', type: 'choice', required: true, options };
}

/** The connection this setup was for, with what it keeps from the one it signs in again for. */
function ready({ configured, site: { env } }: Loop, data: SetupData, signed: Signed): Step {
  const { connectorVersion, limitsOverride }: Partial<Restarts> = data.restarts ?? {};
  const isThere = connectorVersion !== undefined && versionOf(configured, connectorVersion) !== undefined;
  const connection = saveConnection({
    format: 1,
    connectorId: data.connectorId,
    connectorVersion: isThere ? connectorVersion : configured.defaultVersion,
    ...(limitsOverride === undefined ? {} : { limitsOverride }),
    authorizationId: AuthorizationId.parse(env.random.id()),
    revision: 0,
    ...signed,
  });
  return { ok: true, value: { kind: 'ready', connection } };
}

/** Goes on after a sign-in: picks the account, or asks for it when there are several. */
async function signedIn(loop: Loop, data: SetupData, answered: Outcome<SignedIn>): Promise<Step> {
  const signed = await received(loop.site, SignedIn, answered);
  if (!signed.ok) return signed;
  const { credentials, tenants } = signed.value;
  const { restarts } = data;
  const reached = restarts ? tenants.filter(({ tenantId }) => tenantId === restarts.tenantId) : tenants;
  const [tenant, another] = reached;
  if (tenant === undefined) return tenants.length === 0 ? noAccount : otherAccount;
  if (another === undefined) return ready(loop, data, { credentials, tenant });
  return form({ ...data, waitingFor: 'account', signedIn: signed.value }, [accountField(tenants)]);
}

function redirect({ configured: { auth }, manifest, site: { env } }: Loop, data: SetupData): Step {
  if (auth.authorizationUrl === undefined) return unfinished;
  const { setupId, returnUrl: redirectUri, attributes } = data;
  const pkceVerifier = manifest.pkce ? env.random.id() : undefined;
  const challenge = pkceVerifier && createHash('sha256').update(pkceVerifier).digest('base64url');
  const url = auth.authorizationUrl({
    redirectUri,
    state: setupId,
    ...(challenge === undefined ? {} : { pkceChallenge: challenge }),
    attributes,
  });
  const setup = saveSetup({ ...data, waitingFor: 'return', ...(pkceVerifier === undefined ? {} : { pkceVerifier }) });
  return { ok: true, value: { kind: 'redirect', setupId, setup, url } };
}

/** What an auth function of the connector may use. */
function contextOf({ site: { env, origin }, manifest }: Loop) {
  return signInContext(env, origin, manifest);
}

/** Signs in the way the connector says, now that the answers to its form are known. */
async function signIn(loop: Loop, data: SetupData, answers: Answers): Promise<Step> {
  const { setup, auth } = loop.configured;
  const planned = setup.plan(answers);
  if (!planned.ok) return planned;
  const { value: plan } = planned;
  const { attributes } = plan;
  if (plan.kind === 'authorization_code') return redirect(loop, { ...data, attributes });
  if (auth.verifyApiKey === undefined) return unfinished;
  const verified = await auth.verifyApiKey(contextOf(loop), { apiKey: plan.apiKey, attributes });
  return signedIn(loop, data, verified);
}

/** Takes the browser back from the sign-in page. */
async function comeBack(loop: Loop, data: SetupData, callbackParams: Answers): Promise<Step> {
  if (callbackParams['state'] !== data.setupId) return foreignState;
  const { error: code, error_description: message } = callbackParams;
  if (code !== undefined) {
    return { ...signInRefused, diagnostic: { code, ...(message === undefined ? {} : { message }) } };
  }
  const { auth } = loop.configured;
  if (auth.exchange === undefined) return unfinished;
  const { returnUrl: redirectUri, attributes, pkceVerifier } = data;
  const verifier = pkceVerifier === undefined ? {} : { pkceVerifier };
  const exchanged = await auth.exchange(contextOf(loop), { redirectUri, callbackParams, attributes, ...verifier });
  return signedIn(loop, data, exchanged);
}

function chooseAccount(loop: Loop, data: SetupData, input: Answers): Step {
  const { credentials, tenants } = data.signedIn ?? { tenants: [] };
  const answers = checkAnswers([accountField(tenants)], input);
  if (!answers.ok) return answers;
  const tenant = tenants.find(({ tenantId }) => tenantId === answers.value['account']);
  return credentials && tenant ? ready(loop, data, { credentials, tenant }) : unfinished;
}

async function proceed(loop: Loop, { setup, input }: ContinueSetupInput): Promise<Step> {
  const opened = openSetup(setup, loop.manifest.id);
  if (!opened.ok) return opened;
  const data = opened.value;
  if (Date.parse(data.expiresAt) <= loop.site.env.clock.now()) return expired;
  const given = parseInput(input, z.record(z.string(), z.string()));
  if (!given.ok) return invalid(given.issues);
  if (data.waitingFor === 'return') return comeBack(loop, data, given.value);
  if (data.waitingFor === 'account') return chooseAccount(loop, data, given.value);
  const answers = checkAnswers(loop.configured.setup.inputs(), given.value);
  return answers.ok ? signIn(loop, data, answers.value) : answers;
}

/** What the new sign-in keeps of the connection it is for. */
function restartsOf({ connection, connector }: StartSetupInput): Outcome<Restarts | undefined> {
  if (connection === undefined) return { ok: true, value: undefined };
  const opened = openConnection(connection, connector.manifest.id);
  if (!opened.ok) return opened;
  const { tenant, connectorVersion, limitsOverride } = opened.value;
  const limits = limitsOverride === undefined ? {} : { limitsOverride };
  return { ok: true, value: { tenantId: tenant.tenantId, connectorVersion, ...limits } };
}

async function begin(loop: Loop, input: StartSetupInput): Promise<Step> {
  const { returnUrl } = input;
  if (!URL.canParse(returnUrl)) return invalid([{ path: 'returnUrl', message: 'This is not a complete URL.' }]);
  const restarts = restartsOf(input);
  if (!restarts.ok) return restarts;
  const { clock, random } = loop.site.env;
  const data: SetupData = {
    format: 1,
    connectorId: loop.manifest.id,
    setupId: SetupId.parse(random.id()),
    returnUrl,
    ...(restarts.value === undefined ? {} : { restarts: restarts.value }),
    waitingFor: 'inputs',
    attributes: {},
    expiresAt: Instant.parse(new Date(clock.now() + lifetimeMs).toISOString()),
  };
  const fields = loop.configured.setup.inputs();
  return fields.length === 0 ? signIn(loop, data, {}) : form(data, fields);
}

/**
 * Starts to connect an account of a CRM, and gives the first step. Keep `setup` on your server, tied to the user who is
 * signed in to your application, and pass it to `continueSetup`.
 */
export async function startSetup(input: StartSetupInput): Promise<Result<SetupStep>> {
  const loop = loopOf(input, 'startSetup');
  return finishStep(loop, await begin(loop, input));
}

/** Takes the answers to the last step and gives the next one, until a step is `ready` with the saved connection. */
export async function continueSetup(input: ContinueSetupInput): Promise<Result<SetupStep>> {
  const loop = loopOf(input, 'continueSetup');
  return finishStep(loop, await proceed(loop, input));
}
