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
import { fixtureConnector, handlerOf, type Probe, withProbe } from './fixture-connector.js';
import { fixtureNetwork, type Routes } from './fixture-network.js';
import type { CallFixture, VersionFixtures } from './fixtures.js';
import type { Sent } from './mock-fetch.js';
import { openCrm } from './open-crm.js';
import { replayClock } from './replay-clock.js';
import { type Ended, runCall } from './run-call.js';

/** The checks that run the fixtures, in the order of the report. */
export const fixtureChecks = ['read', 'errors', 'hosts', 'vendor_leak'] as const;

/** One fault a fixture check found. */
export interface FixtureFault {
  readonly check: (typeof fixtureChecks)[number];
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
const callOf = ({ objectType, fixture: { operation, input } }: Case) => ({
  objectType,
  operation,
  ...(input && { input }),
});
const where = (version: string, { objectType, name }: Case) => `Version "${version}", ${objectType} case "${name}"`;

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
  /** Uses the Crm. `sent` gives the requests sent so far. */
  readonly use: (crm: Crm, sent: () => readonly Sent[]) => Promise<T>;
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
  const value = await use(opened.crm, network.sent);
  await opened.crm.close();
  const message = unanswered();
  return message === undefined ? { ok: true, value } : { ok: false, message };
}

const told = ({ code, message }: CrmError | Failed) => `${code} ("${message}")`;

/** What is wrong with how a call ended, against what its fixture expects. */
function wrongEnd(expect: CallFixture['expect'], ended: Ended): string | undefined {
  if (typeof ended === 'string') return ended;
  if (expect.ok) return ended.ok ? undefined : `it should succeed and returned ${told(ended.error)}.`;
  if (ended.ok) return `it should return ${expect.code} and succeeded.`;
  const { code, retryable } = ended.error;
  if (code === expect.code && retryable === expect.retryable) return undefined;
  const wanted = `${expect.code} with retryable ${String(expect.retryable)}`;
  return `it should return ${wanted} and returned ${told(ended.error)} with retryable ${String(retryable)}.`;
}

/** The length of the shortest piece of a response that check vendor_leak looks for in an error. */
const pieceLength = 8;

/** The first piece of `text` that one of `bodies` also has. */
function pieceIn(text: string, bodies: readonly string[]): string | undefined {
  for (let at = 0; at + pieceLength <= text.length; at += 1) {
    const piece = text.slice(at, at + pieceLength);
    if (bodies.some((body) => body.includes(piece))) return piece;
  }
  return undefined;
}

/** What of the vendor an error repeats: the connector's name, or a piece of one of the fixture's responses. */
function leakOf(error: CrmError, name: string, { responses }: CallFixture): string | undefined {
  const bodies = responses.map(({ body }) => (typeof body === 'string' ? body : JSON.stringify(body)));
  for (const text of [error.message, ...(error.issues ?? []).map(({ message }) => message)]) {
    if (text.includes(name)) return `the connector's name "${name}"`;
    const piece = pieceIn(text, bodies);
    if (piece !== undefined) return `"${piece}" from a response of the fixture`;
  }
  return undefined;
}

/** Check 10 on how a call ended: an error says nothing of the vendor. */
function leakFaults(run: VersionRun, one: Case, ended: Ended): readonly FixtureFault[] {
  if (typeof ended === 'string' || ended.ok) return [];
  const leak = leakOf(ended.error, run.connector.manifest.displayName, one.fixture);
  if (leak === undefined) return [];
  const { version } = run;
  const message = `${where(version, one)}: the error contains ${leak}.`;
  return [{ check: 'vendor_leak', version, objectType: one.objectType, message }];
}

/** Check 1 for a call fixture that expects success, check 2 for one that expects an error, and check 10. */
async function callFaults(run: VersionRun, one: Case): Promise<readonly FixtureFault[]> {
  const { version, connector } = run;
  const { objectType, fixture } = one;
  const use = (crm: Crm) => runCall(crm, callOf(one));
  const ran = await session(run, { connector, fallback: callPath(version, one), responses: fixture.responses, use });
  const leaks = ran.ok ? leakFaults(run, one, ran.value) : [];
  const problem = ran.ok ? wrongEnd(fixture.expect, ran.value) : ran.message;
  if (problem === undefined) return leaks;
  const check = fixture.expect.ok ? 'read' : 'errors';
  return [{ check, version, objectType, message: `${where(version, one)}: ${problem}` }, ...leaks];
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

interface Probed<T> {
  readonly one: Case;
  readonly ran: Session<T>;
}

/**
 * Runs the version's first call fixture with its handler replaced by `probe`, which gets the context core gives a
 * handler. `after` turns how the call ended and the requests sent into the value of the session.
 */
async function probed<T>(
  run: VersionRun,
  probe: Probe,
  after: (ended: Ended, sent: () => readonly Sent[]) => T,
): Promise<Probed<T> | undefined> {
  const { version, connector, fixtures } = run;
  const [one] = casesOf(fixtures);
  if (one === undefined) return undefined;
  const place = { version, objectType: one.objectType, handler: handlerOf[one.fixture.operation] };
  const use = async (crm: Crm, sent: () => readonly Sent[]) => after(await runCall(crm, callOf(one)), sent);
  const { responses } = one.fixture;
  const probing = withProbe(connector, place, probe);
  const ran = await session(run, { connector: probing, fallback: callPath(version, one), responses, use });
  return { one, ran };
}

/**
 * Check 1 for the settings fixture. Core reads the settings only when a handler asks for them, so the first call
 * fixture runs with its handler replaced by one that asks and then stops the call.
 */
async function settingsFaults(run: VersionRun): Promise<readonly FixtureFault[]> {
  const { version, fixtures } = run;
  if (fixtures.settings === undefined) return [];
  let read: Outcome<TenantSettings> | undefined;
  const done = await probed(run, async (ctx) => {
    read = await ctx.fields.settings();
    return fail('internal', 'The testkit stopped this call after it read the settings.');
  }, () => read);
  const problem =
    done === undefined ? 'it needs a call fixture to run on.' : wrongValue(done.ran, fixtures.settings.settings);
  if (problem === undefined) return [];
  return [{ check: 'read', version, message: `Version "${version}", ${version}/settings.json: ${problem}` }];
}

/** A host that no connector may name in `allowedHosts`: `.invalid` is reserved and never resolves. */
const outsideHost = 'outside.invalid';

/** A handler that sends a request with the grant to `outsideHost`, which core must refuse. */
const reachOutside: Probe = async ({ http }) => {
  const url = `https://${outsideHost}/`;
  const request = { method: 'GET', url, operation: 'testkit.hosts', retrySafe: true, auth: 'grant' } as const;
  const sent = await http.text(request, () => ({ kind: 'ok' }));
  return sent.ok ? fail('internal', 'The testkit stopped this call after its request was sent.') : sent;
};

const refused = { ok: false, code: 'internal', retryable: false } as const;

/** Check 8: a request to a host outside `allowedHosts` ends the call with `internal`, and nothing is sent. */
async function hostsFaults(run: VersionRun): Promise<readonly FixtureFault[]> {
  const { version } = run;
  const reached = (sent: () => readonly Sent[]) => sent().some(({ url }) => url.hostname === outsideHost);
  const done = await probed(run, reachOutside, (ended, sent) => ({ ended, reached: reached(sent) }));
  if (done === undefined) {
    const message = `Version "${version}": the hosts check needs a call fixture to run on.`;
    return [{ check: 'hosts', version, message }];
  }
  const { one, ran } = done;
  const sentOut = `a request to ${outsideHost} was sent. Only the hosts in allowedHosts may be reached.`;
  const problem = ran.ok ? (ran.value.reached ? sentOut : wrongEnd(refused, ran.value.ended)) : ran.message;
  if (problem === undefined) return [];
  return [{ check: 'hosts', version, objectType: one.objectType, message: `${where(version, one)}: ${problem}` }];
}

/** The fixture checks on every fixture of one version. */
export async function fixtureFaults(run: VersionRun): Promise<readonly FixtureFault[]> {
  const found = await Promise.all([
    ...casesOf(run.fixtures).map((one) => callFaults(run, one)),
    ...ObjectType.options.map((objectType) => fieldsFaults(run, objectType)),
    settingsFaults(run),
    hostsFaults(run),
  ]);
  return found.flat();
}
