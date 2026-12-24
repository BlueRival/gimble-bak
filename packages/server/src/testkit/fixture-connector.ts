import type { ObjectType, Operation } from '../index.js';
import type {
  AuthContext,
  CallContext,
  Connector,
  ConnectorAuth,
  ConnectorVersion,
  Credentials,
  ExchangeInput,
  Failure,
  FieldsHandler,
  HttpClient,
  HttpRequest,
  LeadHandler,
  ObjectFeatures,
  ObjectHandlers,
} from '../connector.js';
import { fixtureHeader } from './fixture-network.js';

function tagged(http: HttpClient, file: string): HttpClient {
  const tag = (request: HttpRequest): HttpRequest => ({
    ...request,
    headers: { ...request.headers, [fixtureHeader]: file },
  });
  return {
    json: (request, schema, classify) => http.json(tag(request), schema, classify),
    text: (request, classify) => http.text(tag(request), classify),
  };
}

function within<C extends AuthContext>(ctx: C, file: string): C {
  return { ...ctx, http: tagged(ctx.http, file) };
}

function signIn(auth: ConnectorAuth, file: string): ConnectorAuth {
  const { exchange, verifyApiKey, refresh } = auth;
  return {
    ...auth,
    ...(exchange && { exchange: (ctx: AuthContext, input: ExchangeInput) => exchange(within(ctx, file), input) }),
    ...(verifyApiKey && {
      verifyApiKey: (ctx: AuthContext, input: Parameters<typeof verifyApiKey>[1]) =>
        verifyApiKey(within(ctx, file), input),
    }),
    ...(refresh && {
      refresh: (ctx: AuthContext, credentials: Credentials) => refresh(within(ctx, file), credentials),
    }),
  };
}

function fieldsOf(fields: FieldsHandler, version: string): FieldsHandler {
  return {
    list: (ctx, objectType, cursor) =>
      fields.list(within(ctx, `${version}/fields/${objectType}.json`), objectType, cursor),
    settings: (ctx) => fields.settings(within(ctx, `${version}/settings.json`)),
  };
}

/** The object handlers with the requests of `pipeline.list`, which core reads as a fact, marked with its fixture. */
function objectsOf({ objects }: ConnectorVersion, version: string): ObjectHandlers {
  const pipeline = objects.pipeline;
  const list = pipeline?.list;
  if (list === undefined) return objects;
  const file = `${version}/pipeline/list.json`;
  return { ...objects, pipeline: { ...pipeline, list: (ctx, query) => list(within(ctx, file), query) } };
}

/** The version with the requests of its field handlers, `narrow` and pipeline list marked with their fixture files. */
function marked(given: ConnectorVersion, version: string): ConnectorVersion {
  const { narrow } = given;
  const file = `${version}/capabilities.json`;
  return {
    ...given,
    fields: fieldsOf(given.fields, version),
    objects: objectsOf(given, version),
    ...(narrow && { narrow: (ctx: CallContext, features: ObjectFeatures) => narrow(within(ctx, file), features) }),
  };
}

/**
 * The connector with every request of its sign-in, field definitions, settings, `narrow` and pipeline list marked with
 * the fixture file of `version` that answers it. Core reads pipelines before a deal write, so `pipeline/list.json`
 * answers that read in every call. Requests of the other object handlers are not marked: the call fixture that runs
 * answers them.
 */
export function fixtureConnector(connector: Connector, version: string): Connector {
  return {
    manifest: connector.manifest,
    configure: (options) => {
      const configured = connector.configure(options);
      const given = configured.versions[version];
      const versions =
        given === undefined ? configured.versions : { ...configured.versions, [version]: marked(given, version) };
      return { ...configured, auth: signIn(configured.auth, `${version}/setup.json`), versions };
    },
  };
}

/** A handler that every operation accepts in place of its own. It gets the context core gives every handler. */
export type Probe = (ctx: CallContext) => Promise<Failure>;

/** The place of one handler: its version, object and the name of the handler function. */
export interface HandlerPlace {
  readonly version: string;
  readonly objectType: ObjectType;
  readonly handler: keyof LeadHandler;
}

/** The connector with one handler replaced by `probe`. The rest stays as it is. */
export function withProbe(connector: Connector, place: HandlerPlace, probe: Probe): Connector {
  const { version, objectType, handler } = place;
  return {
    manifest: connector.manifest,
    configure: (options) => {
      const configured = connector.configure(options);
      const given = configured.versions[version];
      if (given === undefined) return configured;
      const replaced = { ...given.objects[objectType], [handler]: probe };
      const objects: ObjectHandlers = { ...given.objects, [objectType]: replaced };
      return { ...configured, versions: { ...configured.versions, [version]: { ...given, objects } } };
    },
  };
}

/** The name of the handler function of each operation. */
export const handlerOf: Readonly<Record<Operation, keyof LeadHandler>> = {
  list: 'list',
  get: 'get',
  create: 'create',
  update: 'update',
  delete: 'delete',
  search: 'search',
  list_deleted: 'listDeleted',
  convert: 'convert',
};
