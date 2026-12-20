import { isDeepStrictEqual } from 'node:util';
import { type Crm, type CrmError, ObjectType } from 'gimble';
import {
  type Connector,
  fail,
  type Failure,
  type JsonObject,
  type Outcome,
  type TenantSettings,
} from 'gimble/connector';
import { fixtureConnector, handlerOf, withProbe } from './fixture-connector.js';
import { fixtureNetwork, type Routes } from './fixture-network.js';
import type { CallFixture, VersionFixtures } from './fixtures.js';
import { openCrm } from './open-crm.js';
import { replayClock } from './replay-clock.js';
import { type Ended, runCall } from './run-call.js';

/** One fault a fixture check found. */
export interface FixtureFault {
  readonly check: 'read' | 'errors';
  readonly version: string;
  readonly objectType?: ObjectType;
  readonly message: string;
}

/** One version of a connector and its fixtures. */
export interface VersionRun {
  readonly connector: Connector;
  readonly options: JsonObject;
  readonly version: string;
  readonly fixtures: VersionFixtures;
}

interface Case {
  readonly objectType: ObjectType;
  readonly name: string;
  readonly fixture: CallFixture;
}

const callPath = (version: string, { objectType, name }: Case) => `${version}/${objectType}/${name}.json`;

/** The responses of every fixture file of the version except its call fixtures. */
function sharedRoutes({ version, fixtures }: VersionRun): Routes {
  const routes: Record<string, CallFixture['responses']> = {};
  if (fixtures.setup !== undefined) routes[`${version}/setup.json`] = fixtures.setup.responses;
  if (fixtures.settings !== undefined) routes[`${version}/settings.json`] = fixtures.settings.responses;
  for (const objectType of ObjectType.options) {
    const fields = fixtures.fields[objectType];
    if (fields !== undefined) routes[`${version}/fields/${objectType}.json`] = fields.responses;
  }
  return routes;
}

/** Every call fixture of the version, in the order of the objects and then of the case names. */
export function casesOf({ calls }: VersionFixtures): readonly Case[] {
  return ObjectType.options.flatMap((objectType) =>
    Object.entries(calls[objectType] ?? {}).map(([name, fixture]) => ({ objectType, name, fixture })),
  );
}

/** What one session on a fresh connection gave: the outcome, or the reason it gave none. */
type Session<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };

interface SessionInput<T> {
  readonly connector: Connector;
  /** The file that answers requests the connector did not mark. */
  readonly fallback: string;
  readonly responses?: CallFixture['responses'];
  readonly use: (crm: Crm) => Promise<T>;
}

/** Opens a connection the way an application does, uses it once, and closes it. */
async function session<T>(run: VersionRun, input: SessionInput<T>): Promise<Session<T>> {
  const { connector, fallback, responses, use } = input;
  const shared = sharedRoutes(run);
  const network = fixtureNetwork(responses === undefined ? shared : { ...shared, [fallback]: responses }, fallback);
  const { options, version, fixtures } = run;
  const marked = fixtureConnector(connector, version);
  const { setup } = fixtures;
  const clock = replayClock(network.busy);
  const opened = await openCrm({ connector: marked, options, version, setup, fetch: network.fetch, clock });
  const unanswered = () => {
    const files = network.missing();
    return files.length === 0 ? undefined : `No fixture answers the requests for ${files.join(', ')}.`;
  };
  if (!opened.ok) return { ok: false, message: unanswered() ?? opened.message };
  const value = await use(opened.crm);
  await opened.crm.close();
  const message = unanswered();
  return message === undefined ? { ok: true, value } : { ok: false, message };
}

const told = ({ code, message }: CrmError | Failed) => `${code} ("${message}")`;

/** What is wrong with how a call ended, against what its fixture expects. */
function wrongEnd({ fixture: { expect } }: Case, ended: Ended): string | undefined {
  if (typeof ended === 'string') return ended;
  if (expect.ok) return ended.ok ? undefined : `it should succeed and returned ${told(ended.error)}.`;
  if (ended.ok) return `it should return ${expect.code} and succeeded.`;
  const { code, retryable } = ended.error;
  if (code === expect.code && retryable === expect.retryable) return undefined;
  const wanted = `${expect.code} with retryable ${String(expect.retryable)}`;
  return `it should return ${wanted} and returned ${told(ended.error)} with retryable ${String(retryable)}.`;
}

/** Check 1 for a call fixture that expects success, check 2 for one that expects an error. */
async function callFaults(run: VersionRun, one: Case): Promise<readonly FixtureFault[]> {
  const { version, connector } = run;
  const { objectType, name, fixture } = one;
  const { operation, input, responses } = fixture;
  const call = { objectType, operation, ...(input && { input }) };
  const use = (crm: Crm) => runCall(crm, call);
  const ran = await session(run, { connector, fallback: callPath(version, one), responses, use });
  const problem = ran.ok ? wrongEnd(one, ran.value) : ran.message;
  if (problem === undefined) return [];
  const check = fixture.expect.ok ? 'read' : 'errors';
  return [{ check, version, objectType, message: `Version "${version}", ${objectType} case "${name}": ${problem}` }];
}

type Read<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: CrmError | Failed };
type Failed = Failure['error'];

/** What is wrong with a value read through a session, against the value its fixture expects. */
function wrongValue<T>(ran: Session<Read<T> | undefined>, expected: T): string | undefined {
  if (!ran.ok) return ran.message;
  if (ran.value === undefined) return 'the call did not reach its handler, so nothing read them.';
  if (!ran.value.ok) return `reading them returned ${told(ran.value.error)}.`;
  return isDeepStrictEqual(ran.value.value, expected) ? undefined : 'they differ from the fixture.';
}

/** Check 1 for a fields fixture: the Crm gives exactly the definitions of the fixture for its object. */
async function fieldsFaults(run: VersionRun, objectType: ObjectType): Promise<readonly FixtureFault[]> {
  const { version, connector, fixtures } = run;
  const expected = fixtures.fields[objectType];
  if (expected === undefined) return [];
  const fallback = `${version}/fields/${objectType}.json`;
  const ran = await session(run, { connector, fallback, use: (crm) => crm.fields.list(objectType) });
  const problem = wrongValue(ran, expected.definitions);
  if (problem === undefined) return [];
  return [{ check: 'read', version, objectType, message: `Version "${version}", ${fallback}: ${problem}` }];
}

/**
 * Check 1 for the settings fixture. Core reads the settings only when a handler asks for them, so the first call
 * fixture runs with its handler replaced by one that asks and then stops the call.
 */
async function settingsFaults(run: VersionRun): Promise<readonly FixtureFault[]> {
  const { version, connector, fixtures } = run;
  const [first] = casesOf(fixtures);
  if (fixtures.settings === undefined) return [];
  const file = `${version}/settings.json`;
  if (first === undefined) {
    return [{ check: 'read', version, message: `Version "${version}", ${file}: it needs a call fixture to run on.` }];
  }
  const { objectType, fixture } = first;
  let read: Outcome<TenantSettings> | undefined;
  const probe = withProbe(connector, { version, objectType, handler: handlerOf[fixture.operation] }, async (ctx) => {
    read = await ctx.fields.settings();
    return fail('internal', 'The testkit stopped this call after it read the settings.');
  });
  const call = { objectType, operation: fixture.operation, ...(fixture.input && { input: fixture.input }) };
  const ran = await session(run, { connector: probe, fallback: callPath(version, first), use: async (crm) => {
    await runCall(crm, call);
    return read;
  } });
  const problem = wrongValue(ran, fixtures.settings.settings);
  if (problem === undefined) return [];
  return [{ check: 'read', version, message: `Version "${version}", ${file}: ${problem}` }];
}

/** Checks 1 and 2 on every fixture of one version. */
export async function fixtureFaults(run: VersionRun): Promise<readonly FixtureFault[]> {
  const found = await Promise.all([
    ...casesOf(run.fixtures).map((one) => callFaults(run, one)),
    ...ObjectType.options.map((objectType) => fieldsFaults(run, objectType)),
    settingsFaults(run),
  ]);
  return found.flat();
}
