import { isDeepStrictEqual } from 'node:util';
import { type Capabilities, type Crm, type CrmError, ObjectType } from '../index.js';
import {
  type Connector,
  type ConnectorAuth,
  fail,
  type Failure,
  type JsonObject,
  type JsonValue,
  type Outcome,
  type TenantSettings,
} from '../connector.js';
import { fixtureConnector, handlerOf, type Probe, withProbe } from './fixture-connector.js';
import { type Answer, fixtureNetwork, type Routes, type Sending } from './fixture-network.js';
import {
  type CallRun,
  customFieldsProblem,
  leakProblem,
  rateProblem,
  refreshProblem,
  requestProblem,
  told,
} from './call-checks.js';
import type { CaseRecord } from './agreement.js';
import { coverageProblems, fieldGaps } from './field-coverage.js';
import { type ClientProblem, unlistedProblems, unusedOperations } from './generic-client.js';
import type { CallFixture, VersionFixtures } from './fixtures.js';
import { openCrm } from './open-crm.js';
import { repeatedPage } from './repeated-page.js';
import { replayClock } from './replay-clock.js';
import { type Ended, runAll, runCall } from './run-call.js';

/** The checks that run the fixtures, in the order of the report. */
export const fixtureChecks = [
  'read',
  'errors',
  'pages',
  'request',
  'refresh',
  'rate_limit',
  'custom_fields',
  'hosts',
  'client',
  'vendor_leak',
  'agreement',
] as const;
type FixtureCheck = (typeof fixtureChecks)[number];

/** One fault a fixture check found. */
export interface FixtureFault {
  readonly check: FixtureCheck;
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

/** The responses of every fixture file of the version except its call fixtures, and of its pipeline list. */
function sharedRoutes({ version, fixtures }: VersionRun): Routes {
  const routes: Record<string, CallFixture['responses']> = {};
  const pipelines = fixtures.calls.pipeline?.['list'];
  if (pipelines !== undefined) routes[`${version}/pipeline/list.json`] = pipelines.responses;
  if (fixtures.setup !== undefined) routes[`${version}/setup.json`] = fixtures.setup.responses;
  if (fixtures.settings !== undefined) routes[`${version}/settings.json`] = fixtures.settings.responses;
  if (fixtures.capabilities !== undefined) routes[`${version}/capabilities.json`] = fixtures.capabilities.responses;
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
  readonly responses?: CallFixture['responses'] | Answer;
  /** Uses the Crm. `sent` gives the requests sent so far. */
  readonly use: (crm: Crm, sent: () => readonly Sending[]) => Promise<T>;
}

/** Opens a connection the way an application does, uses it once, and closes it. */
export async function session<T>(run: VersionRun, input: SessionInput<T>): Promise<Session<T>> {
  const { connector, fallback, responses, use } = input;
  const shared = sharedRoutes(run);
  const routes = responses === undefined ? shared : { ...shared, [fallback]: responses };
  const clock = replayClock(() => network.busy());
  const network = fixtureNetwork(routes, fallback, clock.now);
  const { options, version, fixtures } = run;
  const marked = fixtureConnector(connector, version);
  const { setup } = fixtures;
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

/** Counts the refreshes of a connector. */
function refreshCounter(connector: Connector) {
  const state = { count: 0 };
  const count =
    (refresh: Refresh): Refresh =>
    async (ctx, credentials) => {
      state.count += 1;
      return refresh(ctx, credentials);
    };
  const configure = (options: JsonObject) => {
    const configured = connector.configure(options);
    const { auth } = configured;
    return auth.refresh === undefined ? configured : { ...configured, auth: { ...auth, refresh: count(auth.refresh) } };
  };
  return { connector: { ...connector, configure }, state };
}
type Refresh = NonNullable<ConnectorAuth['refresh']>;

/** Turns a problem of one case into a fault of a check. */
const faultOf =
  (run: VersionRun, one: Case) =>
  (check: FixtureCheck, problem: string): FixtureFault => ({
    check,
    version: run.version,
    objectType: one.objectType,
    message: `${where(run.version, one)}: ${problem}`,
  });

/** Checks 1 or 2, 4, 5, 6 and 10 on how a call fixture ran. */
function callProblems(run: VersionRun, one: Case, done: CallRun): readonly FixtureFault[] {
  const { fixture } = one;
  const oauth = run.fixtures.setup?.callbackParams !== undefined;
  const found = [
    [fixture.expect.ok ? 'read' : 'errors', wrongEnd(fixture.expect, done.ended)],
    ['request', requestProblem(fixture, done)],
    ['refresh', oauth ? refreshProblem(done) : undefined],
    ['rate_limit', rateProblem(fixture, done)],
    ['custom_fields', customFieldsProblem(fixture, done)],
    ['vendor_leak', leakProblem(fixture, done, run.connector.manifest.displayName)],
  ] as const;
  const fault = faultOf(run, one);
  return found.flatMap(([check, problem]) => (problem === undefined ? [] : [fault(check, problem)]));
}

/** What the fixtures of a version showed: the faults, and the records the call fixtures returned, for check 11. */
export interface VersionResult {
  readonly faults: readonly FixtureFault[];
  readonly records: readonly CaseRecord[];
}

/** What a call fixture returned, when it ended well, for the field coverage of check 9. */
interface ReturnedValue {
  readonly objectType: ObjectType;
  readonly value: JsonValue;
}

/** How one call fixture ran: its faults, its record for check 11, and what it returned. */
interface CallResult extends VersionResult {
  readonly returned: readonly ReturnedValue[];
}

/** Runs a call fixture the way an application would, and checks how it ran. */
async function callFaults(run: VersionRun, one: Case): Promise<CallResult> {
  const { fixture } = one;
  const counter = refreshCounter(run.connector);
  const fallback = callPath(run.version, one);
  const use = async (crm: Crm, sent: () => readonly Sending[]): Promise<CallRun> => {
    const before = counter.state.count;
    const ended = await runCall(crm, callOf(one));
    return { ended, sent: sent().filter(({ file }) => file === fallback), refreshes: counter.state.count - before };
  };
  const ran = await session(run, { connector: counter.connector, fallback, responses: fixture.responses, use });
  if (!ran.ok) {
    const fault = faultOf(run, one)(fixture.expect.ok ? 'read' : 'errors', ran.message);
    return { faults: [fault], records: [], returned: [] };
  }
  const { ended } = ran.value;
  const { objectType, name } = one;
  const done = typeof ended === 'string' || !ended.ok ? undefined : ended;
  const records = done?.record === undefined ? [] : [{ objectType, name, record: done.record }];
  const returned = done === undefined ? [] : [{ objectType, value: done.value }];
  return { faults: callProblems(run, one, ran.value), records, returned };
}

/** How walking every page ended, and the requests it sent for the case. */
interface Walk {
  readonly ended: Ended;
  readonly sent: readonly Sending[];
}

/** Runs a list call fixture with `go`, answered by `responses`: every page with `runAll`, the first with `runCall`. */
async function walk(
  run: VersionRun,
  one: Case,
  { responses, go }: { readonly responses: CallFixture['responses'] | Answer; readonly go: typeof runCall },
): Promise<Walk> {
  const fallback = callPath(run.version, one);
  const use = async (crm: Crm, sent: () => readonly Sending[]) => ({
    ended: await go(crm, callOf(one)),
    sent: sent().filter(({ file }) => file === fallback),
  });
  const ran = await session(run, { connector: run.connector, fallback, responses, use });
  return ran.ok ? ran.value : { ended: ran.message, sent: [] };
}

/** How a walk over pages whose cursor repeats must end. */
const stopped = { ok: false, code: 'internal', retryable: false } as const;

/**
 * Check 3 for a list call fixture with two responses or more: walking all pages sends one request per response and
 * succeeds, and, when there are two pages or more, walking pages that give the first page's cursor again ends with
 * `internal`. A connector may send more than one request for a page: the first page is answered by as many responses
 * as it takes requests.
 */
async function pagesFaults(run: VersionRun, one: Case): Promise<readonly FixtureFault[]> {
  const { operation, responses } = one.fixture;
  if (operation !== 'list' || responses.length < 2) return [];
  const fault = faultOf(run, one);
  const all = await walk(run, one, { responses, go: runAll });
  const failed = wrongEnd({ ok: true }, all.ended);
  if (failed !== undefined) return [fault('pages', `walking all pages: ${failed}`)];
  const pages = String(responses.length);
  if (all.sent.length !== responses.length) {
    return [fault('pages', `walking all pages should send ${pages} requests and sent ${String(all.sent.length)}.`)];
  }
  const { sent } = await walk(run, one, { responses, go: runCall });
  if (sent.length === responses.length) return [];
  const first = repeatedPage(sent, responses.slice(0, sent.length));
  const repeated = wrongEnd(stopped, (await walk(run, one, { responses: first, go: runAll })).ended);
  return repeated === undefined ? [] : [fault('pages', `walking pages whose cursor repeats: ${repeated}`)];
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

/** Check 7 for a fields fixture: the object's call fixtures read and write each of its custom field types. */
function coverageFaults({ version, fixtures }: VersionRun, objectType: ObjectType): readonly FixtureFault[] {
  const fields = fixtures.fields[objectType];
  if (fields === undefined) return [];
  const problems = coverageProblems(fields.definitions, Object.values(fixtures.calls[objectType] ?? {}));
  const message = (problem: string) => `Version "${version}", ${objectType}: ${problem}`;
  return problems.map((problem) => ({ check: 'custom_fields', version, objectType, message: message(problem) }));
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

/** Check 1 for the capabilities fixture: the Crm gives exactly the capabilities of the fixture. */
async function capabilitiesFaults(run: VersionRun): Promise<readonly FixtureFault[]> {
  const { version, connector, fixtures } = run;
  if (fixtures.capabilities === undefined) return [];
  const fallback = `${version}/capabilities.json`;
  const ran = await session(run, { connector, fallback, use: (crm) => crm.capabilities() });
  const problem = wrongValue(ran, fixtures.capabilities.capabilities);
  if (problem === undefined) return [];
  return [{ check: 'read', version, message: `Version "${version}", ${fallback}: ${problem}` }];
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
  after: (ended: Ended, sent: () => readonly Sending[]) => T,
): Promise<Probed<T> | undefined> {
  const { version, connector, fixtures } = run;
  const [one] = casesOf(fixtures);
  if (one === undefined) return undefined;
  const place = { version, objectType: one.objectType, handler: handlerOf[one.fixture.operation] };
  const use = async (crm: Crm, sent: () => readonly Sending[]) => after(await runCall(crm, callOf(one)), sent);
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
  const done = await probed(
    run,
    async (ctx) => {
      read = await ctx.fields.settings();
      return fail('internal', 'The testkit stopped this call after it read the settings.');
    },
    () => read,
  );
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
  const reached = (sent: () => readonly Sending[]) => sent().some(({ url }) => url.hostname === outsideHost);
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

/** Check 9: the fields `capabilities()` lists for each object that the call fixtures never read or write. */
function fieldProblems(
  { objects }: Capabilities,
  { calls }: VersionFixtures,
  returned: readonly ReturnedValue[],
): readonly ClientProblem[] {
  return ObjectType.options.flatMap((objectType) => {
    const object = objects[objectType];
    if (object === undefined) return [];
    const values = returned.filter((one) => one.objectType === objectType).map(({ value }) => value);
    const gaps = fieldGaps(object, Object.values(calls[objectType] ?? {}), values);
    return gaps.map((message) => ({ objectType, message }));
  });
}

/**
 * Check 9: the generic client on a fresh connection, opened through the setup loop, and what `capabilities()` lists
 * against `returned`, the values the call fixtures returned.
 */
async function clientFaults(run: VersionRun, returned: readonly ReturnedValue[]): Promise<readonly FixtureFault[]> {
  const { version } = run;
  const fallback = `${version}/client`;
  const use = async (crm: Crm, sent: () => readonly Sending[]): Promise<readonly ClientProblem[]> => {
    const listed = await crm.capabilities();
    if (!listed.ok) return [{ message: `capabilities() returned ${told(listed.error)}.` }];
    const unused = unusedOperations(listed.value, casesOf(run.fixtures).map(callOf)).map(
      ({ objectType, operations }) => ({
        objectType,
        message: `no call fixture uses ${operations.join(', ')}, which capabilities() lists.`,
      }),
    );
    const sentToCalls = () => sent().filter(({ file }) => file === fallback).length;
    const fields = fieldProblems(listed.value, run.fixtures, returned);
    return [...unused, ...fields, ...(await unlistedProblems(listed.value, (call) => runCall(crm, call), sentToCalls))];
  };
  const ran = await session(run, { connector: run.connector, fallback, responses: [{ status: 500, body: '' }], use });
  const problems = ran.ok ? ran.value : [{ message: ran.message }];
  return problems.map(({ objectType, message }) => ({
    check: 'client',
    version,
    ...(objectType && { objectType }),
    message: `Version "${version}"${objectType === undefined ? '' : `, ${objectType}`}: ${message}`,
  }));
}

/** The fixture checks on every fixture of one version. Check 9 waits for the call fixtures, whose values it reads. */
export async function fixtureFaults(run: VersionRun): Promise<VersionResult> {
  const ranCalls = Promise.all(casesOf(run.fixtures).map((one) => callFaults(run, one)));
  const [calls, client, found] = await Promise.all([
    ranCalls,
    ranCalls.then((ran) =>
      clientFaults(
        run,
        ran.flatMap(({ returned }) => returned),
      ),
    ),
    Promise.all([
      ...casesOf(run.fixtures).map((one) => pagesFaults(run, one)),
      ...ObjectType.options.map((objectType) => fieldsFaults(run, objectType)),
      settingsFaults(run),
      capabilitiesFaults(run),
      hostsFaults(run),
    ]),
  ]);
  const coverage = ObjectType.options.flatMap((objectType) => coverageFaults(run, objectType));
  const faults = [...calls.flatMap((call) => call.faults), ...found.flat(), ...client, ...coverage];
  return { faults, records: calls.flatMap(({ records }) => records) };
}
