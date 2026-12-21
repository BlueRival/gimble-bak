import type { CallContext, ConnectorVersion, ObjectFeatures } from '../contract/connector.js';
import { fail, type Failure, type Outcome } from '../contract/outcome.js';
import type { Pipeline } from '../model/deals.js';
import type { FieldDefinition } from '../model/fields.js';
import type { ObjectCapabilities, ObjectType, Operation } from '../model/operations.js';
import type { Result } from '../model/result.js';
import { checkOperation } from './checks.js';
import type { Environment } from './environment.js';
import { recheck } from './facts.js';
import { aborted } from './http.js';
import type { Site } from './report.js';
import { finish, type Origin } from './report.js';
import type { Session } from './session.js';
import { capabilitiesOf, type Definitions, type Methods } from './support.js';

/** One open handle. Its session is gone once it is closed. */
export interface Handle {
  readonly env: Environment;
  readonly origin: Origin;
  session: () => Session | undefined;
}

/** One operation of one object type. */
export interface Method {
  readonly objectType: ObjectType;
  readonly operation: Operation;
  handler: (version: ConnectorVersion) => Methods | undefined;
}

type Refused = Failure | undefined;

/** A call whose input is valid. */
export interface Plan<T> {
  /** The version that carries it out: the one of the connection, or the one that made the cursor. */
  readonly versionName: string;
  /** Compares the parts of the call with what the object supports. */
  check: (capabilities: ObjectCapabilities) => Refused;
  /** Present when the call depends on the fields of the tenant. */
  readonly checkFields?: ((definitions: readonly FieldDefinition[]) => Refused) | undefined;
  /** Present when the call names a pipeline or a stage. */
  readonly checkPipelines?: ((pipelines: readonly Pipeline[]) => Refused) | undefined;
  /** Returns undefined when this version cannot do it. */
  send: (version: ConnectorVersion, ctx: CallContext, site: Site) => Promise<Outcome<T>> | undefined;
}

const outdatedCursor = fail('validation_failed', 'This cursor can no longer be used. Start again without a cursor.', {
  issues: [{ path: 'cursor', message: 'What made this cursor is no longer there.' }],
});

const refusalIn = (checked: Outcome<Refused>): Refused => (checked.ok ? checked.value : checked);

type Support = (features: ObjectFeatures, definitions: Definitions) => ObjectCapabilities | undefined;

function supportOf({ objectType, handler }: Method, version: ConnectorVersion): Support {
  return (features, definitions) => {
    const own = features[objectType];
    return own && capabilitiesOf(handler(version), own, definitions);
  };
}

type Check = (features: ObjectFeatures, definitions: Definitions) => Refused;

/** A plan, and the check of its operation and parts against what the object supports. */
interface Checked<T> {
  readonly plan: Plan<T>;
  readonly check: Check;
}

/** Checks a plan against what is known about the tenant. */
async function checkWithFacts<T>(
  { facts }: Session,
  { objectType }: Method,
  { plan, check }: Checked<T>,
): Promise<Refused> {
  const refused = refusalIn(await recheck(facts.features, 'all', (features) => check(features, undefined)));
  if (refused !== undefined) return refused;
  const features = await facts.features.get('all');
  if (!features.ok) return features;
  const { checkFields, checkPipelines } = plan;
  if (checkFields !== undefined) {
    const both = (definitions: readonly FieldDefinition[]) =>
      check(features.value, definitions) ?? checkFields(definitions);
    const wrongField = refusalIn(await recheck(facts.definitions, objectType, both));
    if (wrongField !== undefined) return wrongField;
  }
  if (checkPipelines === undefined || features.value.pipeline === undefined) return undefined;
  return refusalIn(await recheck(facts.pipelines, 'all', checkPipelines));
}

async function send<T>(session: Session, { objectType, operation }: Method, plan: Plan<T>): Promise<Outcome<T>> {
  const version = session.version(plan.versionName);
  if (version === undefined) return outdatedCursor;
  const ctx = await session.context(plan.versionName);
  if (!ctx.ok) return ctx;
  const { env } = session;
  const site = { env, origin: session.origin(plan.versionName), operation: `${objectType}.${operation}` };
  const outcome = await (plan.send(version, ctx.value, site) ?? outdatedCursor);
  const aboutFields = !outcome.ok && outcome.error.issues?.some(({ path }) => path.startsWith('customFields.'));
  // The CRM knows better than the kept definitions, so they are looked up again for the next call.
  if (aboutFields === true) session.facts.definitions.drop(objectType);
  return outcome;
}

async function carryOut<T>(
  session: Session,
  method: Method,
  prepare: (session: Session) => Outcome<Plan<T>>,
): Promise<Outcome<T>> {
  const support = supportOf(method, session.current);
  const impossible = checkOperation(support(session.current.features, undefined), method.operation);
  if (impossible !== undefined) return impossible;
  const prepared = prepare(session);
  if (!prepared.ok) return prepared;
  const plan = prepared.value;
  const check: Check = (features, definitions) => {
    const capabilities = support(features, definitions);
    return checkOperation(capabilities, method.operation) ?? (capabilities && plan.check(capabilities));
  };
  const refused =
    check(session.current.features, undefined) ?? (await checkWithFacts(session, method, { plan, check }));
  return refused ?? send(session, method, plan);
}

/** Runs one call from the input of the application to the result it gets. */
export async function runCall<T>(
  { env, origin, session }: Handle,
  method: Method,
  prepare: (session: Session) => Outcome<Plan<T>>,
): Promise<Result<T>> {
  const open = session();
  const outcome = open === undefined ? aborted : await carryOut(open, method, prepare);
  return finish({ env, origin, operation: `${method.objectType}.${method.operation}` }, outcome);
}
