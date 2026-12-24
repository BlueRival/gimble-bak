import { isDeepStrictEqual } from 'node:util';
import { type Crm, ObjectType } from '../index.js';
import type { ChangesHandler, IncomingRequest, Outcome, VendorChange } from '../connector.js';
import { told } from './call-checks.js';
import { session, type VersionRun } from './fixture-checks.js';
import type { Sending } from './fixture-network.js';
import type { ChangesFixture } from './fixtures.js';

/** One fault that the `changes` check found. */
export interface ChangesFault {
  readonly check: 'changes';
  readonly version: string;
  readonly message: string;
}

type Received = ChangesFixture['received'][number];
type Read = Outcome<readonly VendorChange[]> | 'threw';

function requestOf({ request }: Received): IncomingRequest {
  const { body } = request;
  return { ...request, body: typeof body === 'string' ? body : JSON.stringify(body) };
}

/** Reads a request with the secret of the fixture, or with another one. */
function reading(handler: ChangesHandler, { at }: Received, secret: string) {
  const now = Date.parse(at);
  return (request: IncomingRequest): Read => {
    try {
      return handler.proof === 'app' ? handler.read(request, { now }) : handler.read(request, { now, secret });
    } catch {
      return 'threw';
    }
  };
}

function toldRead(read: Read): string {
  if (read === 'threw') return 'threw';
  return read.ok ? `gave ${JSON.stringify(read.value)}` : `returned ${told(read.error)}`;
}

/** What is wrong with a request that must be refused with `code`. */
function refusalProblem(what: string, code: 'permission_denied' | 'response_invalid', read: Read): readonly string[] {
  if (read !== 'threw' && !read.ok && read.error.code === code) return [];
  return [`a request ${what} should return ${code} and ${toldRead(read)}.`];
}

/** A request the CRM sent is read as the fixture says, and one that somebody else made up is refused. */
function receivedProblems(handler: ChangesHandler, received: Received, secret: string): readonly string[] {
  const request = requestOf(received);
  const read = reading(handler, received, secret);
  const got = read(request);
  const isRight = got !== 'threw' && got.ok && isDeepStrictEqual(got.value, received.changes);
  const wrong = isRight ? [] : [`it should give ${JSON.stringify(received.changes)} and ${toldRead(got)}.`];
  if (handler.proof === 'app') {
    const bare = refusalProblem('without its headers', 'permission_denied', read({ ...request, headers: {} }));
    const changed = read({ ...request, body: `${request.body} ` });
    return [...wrong, ...bare, ...refusalProblem('with a changed body', 'permission_denied', changed)];
  }
  const forged = reading(handler, received, `${secret}-other`)(request);
  const garbled = read({ ...request, body: '{"' });
  return [
    ...wrong,
    ...refusalProblem('for a watch with another secret', 'permission_denied', forged),
    ...refusalProblem('whose body cannot be read', 'response_invalid', garbled),
  ];
}

/** The changes the connector declares and those of the fixture are the same objects, and no other kinds. */
function declaredProblems({ supports }: ChangesHandler, { received }: ChangesFixture): readonly string[] {
  const shown = received.flatMap(({ changes }) => changes);
  const undeclared = shown
    .filter(({ objectType, change }) => supports[objectType]?.includes(change) !== true)
    .map(({ objectType, change }) => `the change "${change}" of ${objectType} is not one the connector declares.`);
  const missing = ObjectType.options
    .filter((one) => supports[one] !== undefined && !shown.some(({ objectType }) => objectType === one))
    .map((one) => `no received request changes a ${one}, which the connector declares.`);
  return [...new Set(undeclared), ...missing];
}

/** Starts and stops a watch as an application does, and compares the requests with those of the fixture. */
async function watchProblems(run: VersionRun, { watch }: ChangesFixture): Promise<readonly string[]> {
  if (watch === undefined) return ['the connector starts watches, and changes.json has no "watch".'];
  const { objectTypes, responses, requests: expected } = watch;
  const fallback = `${run.version}/changes.json`;
  const use = async (crm: Crm, sent: () => readonly Sending[]): Promise<readonly string[]> => {
    const started = await crm.changes.watch({ address: 'https://app.example.com/changes', objectTypes });
    if (!started.ok) return [`starting the watch returned ${told(started.error)}.`];
    const isSilent = sent().every(({ file }) => file !== fallback);
    if (isSilent && !started.value.steps?.length) return ['starting the watch sent nothing and gave no steps.'];
    const stopped = await crm.changes.stop({ watch: started.value.watch });
    if (!stopped.ok) return [`stopping the watch returned ${told(stopped.error)}.`];
    const own = sent().filter(({ file }) => file === fallback);
    const requests = own.map(({ method, url }) => `${method} ${url.origin}${url.pathname}`);
    if (isDeepStrictEqual(requests, expected)) return [];
    return [`starting and stopping the watch sent ${JSON.stringify(requests)}, not the requests of the fixture.`];
  };
  const ran = await session(run, { connector: run.connector, fallback, responses, use });
  return ran.ok ? ran.value : [ran.message];
}

async function problemsOf(run: VersionRun): Promise<readonly string[]> {
  const { connector, options, fixtures } = run;
  const { changes: handler } = connector.configure(options);
  const { changes: given } = fixtures;
  if (handler === undefined) return given === undefined ? [] : ['the connector reports no changes.'];
  if (given === undefined) return ['the connector reports changes, and there is no changes.json.'];
  const { received, watch } = given;
  return [
    ...declaredProblems(handler, given),
    ...received.flatMap((one, index) =>
      receivedProblems(handler, one, watch?.secret ?? '').map(
        (problem) => `received request ${String(index)}: ${problem}`,
      ),
    ),
    ...(handler.proof === 'watch' ? await watchProblems(run, given) : []),
  ];
}

/** Check 12: the connector starts and stops a watch, reads what the CRM sends, and refuses what it did not send. */
export async function changesFaults(run: VersionRun): Promise<readonly ChangesFault[]> {
  const { version } = run;
  const problems = await problemsOf(run);
  return problems.map((problem) => ({
    check: 'changes',
    version,
    message: `Version "${version}", changes: ${problem}`,
  }));
}
