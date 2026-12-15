import { z } from 'zod';
import type { ConnectorVersion, ObjectHandler } from '../contract/connector.js';
import { fail, type Failure, type Outcome } from '../contract/outcome.js';
import { checkFieldsOnWrite } from '../fields/check.js';
import type { CustomFieldWrite, FieldDefinition } from '../model/fields.js';
import { DeletedRecord, ListQuery, type ObjectType, type Page, page, SearchQuery } from '../model/operations.js';
import { Instant, RemoteId } from '../model/primitives.js';
import { DeleteOptions, type RecordRef, UpdateOptions } from '../model/shared.js';
import type { Plan } from './call.js';
import {
  checkCreate,
  checkDelete,
  checkDeleted,
  checkList,
  checkSearch,
  checkUpdate,
  invalid,
  optionalNames,
} from './checks.js';
import { openCursor, wrapCursor } from './cursor.js';
import { received } from './output.js';
import { parseInput } from './parse.js';
import { receiveRecord, receiveRecords, rewrap, type Row } from './records.js';
import type { Session } from './session.js';
import { type Place, stageIssues } from './stages.js';

/** The parts of a write that are looked at here, whatever the object is. */
export interface WriteInput extends Place {
  readonly customFields?: CustomFieldWrite;
  readonly links?: readonly RecordRef[];
}

/** What makes one object type different from another. */
export interface ObjectSpec<R extends Row, C extends WriteInput, U extends WriteInput> {
  readonly objectType: ObjectType;
  readonly read: z.ZodType<R, object>;
  readonly create: z.ZodType<C, object>;
  readonly update: z.ZodType<U, object>;
  /** The fields of a record that can be empty. */
  readonly optional: ReadonlySet<string>;
  handler: (version: ConnectorVersion) => ObjectHandler<R, C, U> | undefined;
}

type AnySpec = ObjectSpec<Row, WriteInput, WriteInput>;

interface AnySchemas extends Pick<AnySpec, 'create' | 'update'> {
  readonly read: AnySpec['read'] & Parameters<typeof optionalNames>[0];
}

const WithId = z.strictObject({ id: RemoteId });
const GetOptions = ListQuery.unwrap().pick({ fields: true }).readonly();
const DeletedQuery = z.strictObject({ since: Instant, cursor: z.string().min(1).exactOptional() }).readonly();

const DeletedPage = page(DeletedRecord);

/** Checks input of the application. */
export function readInput<T>(input: object, schema: z.ZodType<T, object>): Outcome<T> {
  const parsed = parseInput(input, schema);
  return parsed.ok ? parsed : invalid(parsed.issues);
}

export function readId(id: string): Outcome<RemoteId> {
  const parsed = readInput({ id }, WithId);
  return parsed.ok ? { ok: true, value: parsed.value.id } : parsed;
}

/** Puts together a spec from the schemas of an object and the place of its handler. */
export function specOf<S extends AnySchemas, H>(
  objectType: ObjectType,
  schemas: S,
  handler: (version: ConnectorVersion) => H,
) {
  return { ...schemas, objectType, optional: optionalNames(schemas.read), handler };
}

interface Position {
  readonly versionName: string;
  /** Replaces the cursor of the application in what the connector gets. */
  readonly next: { readonly cursor?: string };
  wrap: (next: string) => string;
}

/** Finds out where a list goes on. The version that made a cursor also finishes it. */
function positionOf(session: Session, operation: string, cursor: string | undefined): Outcome<Position> {
  const owner = { connector: session.connectorId, operation };
  const position = (versionName: string, next: Position['next']): Outcome<Position> => ({
    ok: true,
    value: { versionName, next, wrap: (following) => wrapCursor(owner, versionName, following) },
  });
  if (cursor === undefined) return position(session.versionName, {});
  const opened = openCursor(owner, cursor);
  return opened.ok ? position(opened.value.version, { cursor: opened.value.next }) : opened;
}

/** Checks that each key is a custom field of the tenant. */
function checkKeys(keys: readonly string[] | undefined): Plan<Row>['checkFields'] {
  if (keys === undefined) return undefined;
  return (definitions) => {
    const custom = definitions.filter(({ unifiedField }) => unifiedField === undefined);
    const known = new Set<string>(custom.map(({ key }) => key));
    const message = 'This record type has no custom field with this key.';
    const issues = keys.flatMap((key, index) => (known.has(key) ? [] : [{ path: `fields.${index}`, message }]));
    return issues.length === 0 ? undefined : invalid(issues);
  };
}

function checkWrittenFields({ customFields = {} }: WriteInput) {
  return (definitions: readonly FieldDefinition[]): Failure | undefined => {
    const refused = checkFieldsOnWrite(customFields, definitions);
    if (refused === undefined) return undefined;
    const { code, issues } = refused;
    return fail(code, 'Some of the custom fields cannot be written this way. The issues name them.', { issues });
  };
}

/** Checks the pipeline and the stage, when the write names one. `prefix` is the start of their paths. */
export function checkPlace(place: Place, by: 'create' | 'update', prefix = ''): Plan<Row>['checkPipelines'] {
  if (place.pipelineId === undefined && place.stageId === undefined) return undefined;
  return (pipelines) => {
    const issues = stageIssues(pipelines, place, by).map((issue) => ({ ...issue, path: prefix + issue.path }));
    return issues.length === 0 ? undefined : invalid(issues);
  };
}

type Planned<T> = Outcome<Plan<T>>;

const planned = <T>(plan: Plan<T>): Planned<T> => ({ ok: true, value: plan });

export function planList<R extends Row, C extends WriteInput, U extends WriteInput>(
  session: Session,
  { objectType, read: schema, handler }: ObjectSpec<R, C, U>,
  input: object,
): Planned<Page<R>> {
  const query = readInput(input, ListQuery);
  if (!query.ok) return query;
  const position = positionOf(session, `${objectType}.list`, query.value.cursor);
  if (!position.ok) return position;
  const { versionName, next, wrap } = position.value;
  const keys = query.value.fields;
  return planned({
    versionName,
    check: (capabilities) => checkList(capabilities, query.value),
    checkFields: checkKeys(keys),
    send: (version, ctx, site) => {
      const answer = handler(version)?.list?.(ctx, { ...query.value, ...next });
      const answered = { session, site, objectType, wrote: false, keys };
      return answer?.then((outcome) => receiveRecords(answered, schema, outcome, wrap));
    },
  });
}

export function planGet<R extends Row, C extends WriteInput, U extends WriteInput>(
  session: Session,
  { objectType, read: schema, handler }: ObjectSpec<R, C, U>,
  input: { readonly id: string; readonly options: object },
): Planned<R> {
  const id = readId(input.id);
  if (!id.ok) return id;
  const options = readInput(input.options, GetOptions);
  if (!options.ok) return options;
  const keys = options.value.fields;
  return planned({
    versionName: session.versionName,
    check: () => undefined,
    checkFields: checkKeys(keys),
    send: (version, ctx, site) => {
      const answer = handler(version)?.get?.(ctx, id.value, options.value);
      const answered = { session, site, objectType, wrote: false, keys };
      return answer?.then((outcome) => receiveRecord(answered, schema, outcome));
    },
  });
}

export function planCreate<R extends Row, C extends WriteInput, U extends WriteInput>(
  session: Session,
  { objectType, read: schema, create, handler }: ObjectSpec<R, C, U>,
  given: object,
): Planned<R> {
  const input = readInput(given, create);
  if (!input.ok) return input;
  return planned({
    versionName: session.versionName,
    check: (capabilities) => checkCreate(capabilities, input.value),
    checkFields: checkWrittenFields(input.value),
    checkPipelines: checkPlace(input.value, 'create'),
    send: (version, ctx, site) => {
      const answer = handler(version)?.create?.(ctx, input.value);
      return answer?.then((outcome) => receiveRecord({ session, site, objectType, wrote: true }, schema, outcome));
    },
  });
}

export function planUpdate<R extends Row, C extends WriteInput, U extends WriteInput>(
  session: Session,
  { objectType, read: schema, update, optional, handler }: ObjectSpec<R, C, U>,
  input: { readonly id: string; readonly changes: object; readonly options: object },
): Planned<R> {
  const id = readId(input.id);
  if (!id.ok) return id;
  const changes = readInput(input.changes, update);
  if (!changes.ok) return changes;
  const options = readInput(input.options, UpdateOptions);
  if (!options.ok) return options;
  return planned({
    versionName: session.versionName,
    check: (capabilities) => checkUpdate(capabilities, { changes: changes.value, options: options.value, optional }),
    checkFields: checkWrittenFields(changes.value),
    checkPipelines: checkPlace(changes.value, 'update'),
    send: (version, ctx, site) => {
      const answer = handler(version)?.update?.(ctx, id.value, { changes: changes.value, options: options.value });
      return answer?.then((outcome) => receiveRecord({ session, site, objectType, wrote: true }, schema, outcome));
    },
  });
}

export function planDelete<R extends Row, C extends WriteInput, U extends WriteInput>(
  session: Session,
  { handler }: ObjectSpec<R, C, U>,
  input: { readonly id: string; readonly options: object },
): Planned<void> {
  const id = readId(input.id);
  if (!id.ok) return id;
  const options = readInput(input.options, DeleteOptions);
  if (!options.ok) return options;
  return planned({
    versionName: session.versionName,
    check: (capabilities) => checkDelete(capabilities, options.value),
    send: (version, ctx) => {
      const answer = handler(version)?.delete?.(ctx, id.value, options.value);
      return answer?.then((outcome) => (outcome.ok ? { ok: true, value: undefined } : outcome));
    },
  });
}

export function planSearch<R extends Row, C extends WriteInput, U extends WriteInput>(
  session: Session,
  { objectType, read: schema, handler }: ObjectSpec<R, C, U>,
  input: object,
): Planned<Page<R>> {
  const query = readInput(input, SearchQuery);
  if (!query.ok) return query;
  const position = positionOf(session, `${objectType}.search`, query.value.cursor);
  if (!position.ok) return position;
  const { versionName, next, wrap } = position.value;
  return planned({
    versionName,
    check: (capabilities) => checkSearch(capabilities, query.value),
    send: (version, ctx, site) => {
      const answer = handler(version)?.search?.(ctx, { ...query.value, ...next });
      const answered = { session, site, objectType, wrote: false };
      return answer?.then((outcome) => receiveRecords(answered, schema, outcome, wrap));
    },
  });
}

export function planDeleted<R extends Row, C extends WriteInput, U extends WriteInput>(
  session: Session,
  { objectType, handler }: ObjectSpec<R, C, U>,
  input: object,
): Planned<Page<DeletedRecord>> {
  const query = readInput(input, DeletedQuery);
  if (!query.ok) return query;
  const position = positionOf(session, `${objectType}.list_deleted`, query.value.cursor);
  if (!position.ok) return position;
  const { versionName, next, wrap } = position.value;
  return planned({
    versionName,
    check: (capabilities) => checkDeleted(capabilities, query.value.since, session.env.clock.now()),
    send: (version, ctx, site) => {
      const answer = handler(version)?.listDeleted?.(ctx, { ...query.value, ...next });
      return answer?.then(async (outcome) => {
        const listed = await received(site, DeletedPage, outcome);
        return listed.ok ? { ok: true, value: rewrap(listed.value, wrap) } : listed;
      });
    },
  });
}
