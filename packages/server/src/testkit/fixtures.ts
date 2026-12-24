import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  Capabilities,
  ChangeKind,
  CustomFields,
  ErrorCode,
  FieldDefinition,
  Instant,
  ObjectType,
  Operation,
} from '../index.js';
import { type JsonValue, TenantSettings, UsageError } from '../connector.js';
import { z } from 'zod';

const Headers = z.record(z.string(), z.string()).readonly();

/** One response the mock fetch sends, in the order the list gives. */
const Response = z.strictObject({
  status: z.number().int().min(100).max(599),
  headers: Headers.exactOptional(),
  body: z.json(),
});
export type FixtureResponse = z.infer<typeof Response>;

const Exchange = {
  /** The vendor doc URL, or "sandbox YYYY-MM-DD". */
  source: z.string().min(1),
  /** The request the handler must send. */
  request: z
    .strictObject({
      method: z.string().min(1),
      url: z.url(),
      query: Headers.exactOptional(),
      body: z.json().exactOptional(),
    })
    .readonly()
    .exactOptional(),
  responses: z.array(Response.readonly()).min(1).readonly(),
};

/** One call to an object handler and the outcome it must give. */
export const CallFixture = z
  .strictObject({
    ...Exchange,
    operation: Operation,
    input: z.record(z.string(), z.json()).readonly().exactOptional(),
    expect: z.discriminatedUnion('ok', [
      z.strictObject({ ok: z.literal(true), customFields: CustomFields.exactOptional() }).readonly(),
      z.strictObject({ ok: z.literal(false), code: ErrorCode, retryable: z.boolean() }).readonly(),
    ]),
  })
  .readonly();
export type CallFixture = z.infer<typeof CallFixture>;

/** The call that lists one object's field definitions, and the definitions it must give. */
export const FieldsFixture = z
  .strictObject({ ...Exchange, definitions: z.array(FieldDefinition).readonly() })
  .readonly();
export type FieldsFixture = z.infer<typeof FieldsFixture>;

/** The call that reads the tenant's settings, and the settings it must give. */
export const SettingsFixture = z.strictObject({ ...Exchange, settings: TenantSettings }).readonly();
export type SettingsFixture = z.infer<typeof SettingsFixture>;

/** The calls `narrow` sends, and the capabilities the connection must give after it. */
export const CapabilitiesFixture = z.strictObject({ ...Exchange, capabilities: Capabilities }).readonly();
export type CapabilitiesFixture = z.infer<typeof CapabilitiesFixture>;

const Values = z.record(z.string(), z.string()).readonly();

/** The sign-in that opens each connection, and the responses to the requests it sends. */
export const SetupFixture = z
  .strictObject({
    source: Exchange.source,
    /** The answers to the setup form. */
    inputs: Values.exactOptional(),
    /** What the browser brings back from the sign-in page, without `state`. */
    callbackParams: Values.exactOptional(),
    /** The tenant to choose when the grant reaches several. The first one otherwise. */
    account: z.string().min(1).exactOptional(),
    responses: Exchange.responses,
  })
  .readonly();
export type SetupFixture = z.infer<typeof SetupFixture>;

/** One request the CRM sends to the application, and the changes it must give. */
const Received = z
  .strictObject({
    /** The time it arrives at, for a signature that expires. */
    at: z.string().check(z.refine((text) => Instant.safeParse(text).success, 'This is not a moment in UTC.')),
    /** A body that is not text is sent as JSON without spaces. */
    request: z.strictObject({ method: z.string().min(1), url: z.url(), headers: Headers, body: z.json() }).readonly(),
    changes: z
      .array(
        z
          .strictObject({
            tenantId: z.string().exactOptional(),
            objectType: ObjectType,
            id: z.string(),
            change: ChangeKind,
            mergedInto: z.string().exactOptional(),
            at: z.string().exactOptional(),
          })
          .readonly(),
      )
      .readonly(),
  })
  .readonly();

/** How a connector watches for changes, and what it reads from the requests of the CRM. */
export const ChangesFixture = z
  .strictObject({
    source: Exchange.source,
    /** How a watch is started and stopped. Absent for a connector whose proof is a secret of the app. */
    watch: z
      .strictObject({
        /** The secret that the received requests carry. */
        secret: z.string().min(1),
        objectTypes: z.array(ObjectType).min(1).readonly(),
        /** Empty, like `requests`, when the connector sends nothing and gives steps for a person. */
        responses: z.array(Response.readonly()).readonly(),
        /** The requests that must be sent, in order, such as "POST https://api.example.com/hooks". */
        requests: z.array(z.string().min(1)).readonly(),
      })
      .readonly()
      .exactOptional(),
    received: z.array(Received).min(1).readonly(),
  })
  .readonly();
export type ChangesFixture = z.infer<typeof ChangesFixture>;

/** The fixtures of one version of a connector. */
export interface VersionFixtures {
  readonly calls: Readonly<Partial<Record<ObjectType, Readonly<Record<string, CallFixture>>>>>;
  readonly fields: Readonly<Partial<Record<ObjectType, FieldsFixture>>>;
  readonly settings?: SettingsFixture;
  readonly capabilities?: CapabilitiesFixture;
  readonly setup?: SetupFixture;
  readonly changes?: ChangesFixture;
}

/** Every fixture of a connector, by version. */
export type Fixtures = Readonly<Record<string, VersionFixtures>>;

type Place =
  | { readonly kind: 'call'; readonly version: string; readonly objectType: ObjectType; readonly name: string }
  | { readonly kind: 'fields'; readonly version: string; readonly objectType: ObjectType }
  | { readonly kind: VersionKind; readonly version: string };

const layout =
  'use <version>/<object>/<case>.json, <version>/fields/<object>.json, <version>/settings.json, ' +
  '<version>/capabilities.json, <version>/setup.json or <version>/changes.json';

// A fixture path, split at its slashes: <version>/<kind>.json, or <version>/<folder>/<name>.json.
const VersionFile = z.enum(['settings.json', 'capabilities.json', 'setup.json', 'changes.json']);
const VersionPath = z.tuple([z.string(), VersionFile]);
type VersionKind = 'settings' | 'capabilities' | 'setup' | 'changes';
const kindOf: Readonly<Record<z.infer<typeof VersionFile>, VersionKind>> = {
  'settings.json': 'settings',
  'capabilities.json': 'capabilities',
  'setup.json': 'setup',
  'changes.json': 'changes',
};
const ObjectPath = z.tuple([z.string(), z.string(), z.string().endsWith('.json')]);

function objectPlace(version: string, folder: string, stem: string): Place | undefined {
  const objectType = ObjectType.safeParse(folder === 'fields' ? stem : folder);
  if (!objectType.success) return undefined;
  return folder === 'fields'
    ? { kind: 'fields', version, objectType: objectType.data }
    : { kind: 'call', version, objectType: objectType.data, name: stem };
}

/** Where a file belongs, from its path relative to the fixture directory, or undefined outside the layout. */
function placeOf(file: string): Place | undefined {
  const parts = file.split('/');
  const own = VersionPath.safeParse(parts);
  if (own.success) return { kind: kindOf[own.data[1]], version: own.data[0] };
  const object = ObjectPath.safeParse(parts);
  if (!object.success) return undefined;
  const [version, folder, name] = object.data;
  return objectPlace(version, folder, name.slice(0, -'.json'.length));
}

type Entry =
  | (Extract<Place, { kind: 'call' }> & { readonly value: CallFixture })
  | (Extract<Place, { kind: 'fields' }> & { readonly value: FieldsFixture })
  | { readonly kind: 'settings'; readonly version: string; readonly value: SettingsFixture }
  | { readonly kind: 'capabilities'; readonly version: string; readonly value: CapabilitiesFixture }
  | { readonly kind: 'setup'; readonly version: string; readonly value: SetupFixture }
  | { readonly kind: 'changes'; readonly version: string; readonly value: ChangesFixture };

interface Faults {
  readonly faults: readonly string[];
}

function parseJson(file: string, text: string): { readonly json: JsonValue } | Faults {
  try {
    return { json: z.json().parse(JSON.parse(text)) };
  } catch {
    return { faults: [`${file} is not JSON.`] };
  }
}

function check<T>(schema: z.ZodType<T>, file: string, json: JsonValue): Checked<T> {
  const parsed = schema.safeParse(json);
  if (parsed.success) return { value: parsed.data };
  return { faults: parsed.error.issues.map((issue) => `${file} at "${issue.path.join('.')}": ${issue.message}`) };
}

type Checked<T> = { readonly value: T } | Faults;

function placed<P extends Place, T>(place: P, checked: Checked<T>): (P & { readonly value: T }) | Faults {
  return 'value' in checked ? { ...place, value: checked.value } : checked;
}

function entryOf(place: Place, file: string, json: JsonValue): Entry | Faults {
  if (place.kind === 'call') return placed(place, check(CallFixture, file, json));
  if (place.kind === 'fields') return placed(place, check(FieldsFixture, file, json));
  const { version } = place;
  if (place.kind === 'setup') return placed({ kind: 'setup', version }, check(SetupFixture, file, json));
  if (place.kind === 'changes') return placed({ kind: 'changes', version }, check(ChangesFixture, file, json));
  if (place.kind === 'capabilities') {
    return placed({ kind: 'capabilities', version }, check(CapabilitiesFixture, file, json));
  }
  return placed({ kind: 'settings', version }, check(SettingsFixture, file, json));
}

function parse(file: string, text: string): Entry | Faults {
  const place = placeOf(file);
  if (place === undefined) return { faults: [`${file} is not a fixture path: ${layout}.`] };
  const parsed = parseJson(file, text);
  return 'json' in parsed ? entryOf(place, file, parsed.json) : parsed;
}

interface Draft {
  calls: Partial<Record<ObjectType, Readonly<Record<string, CallFixture>>>>;
  fields: Partial<Record<ObjectType, FieldsFixture>>;
  settings?: SettingsFixture;
  capabilities?: CapabilitiesFixture;
  setup?: SetupFixture;
  changes?: ChangesFixture;
}

function add(fixtures: Record<string, Draft>, entry: Entry): void {
  const draft = (fixtures[entry.version] ??= { calls: {}, fields: {} });
  if (entry.kind === 'call') {
    draft.calls[entry.objectType] = { ...draft.calls[entry.objectType], [entry.name]: entry.value };
  } else if (entry.kind === 'fields') {
    draft.fields[entry.objectType] = entry.value;
  } else if (entry.kind === 'settings') {
    draft.settings = entry.value;
  } else if (entry.kind === 'capabilities') {
    draft.capabilities = entry.value;
  } else if (entry.kind === 'changes') {
    draft.changes = entry.value;
  } else {
    draft.setup = entry.value;
  }
}

/**
 * Checks fixture files, given as their text by their path relative to the fixture directory, and gathers them into
 * one value, or gives every fault found.
 */
export function fixturesOf(
  files: Readonly<Record<string, string>>,
): { readonly ok: true; readonly fixtures: Fixtures } | { readonly ok: false; readonly faults: readonly string[] } {
  const parsed = Object.entries(files)
    .sort(([one], [other]) => one.localeCompare(other))
    .map(([file, text]) => parse(file, text));
  const faults: string[] = [];
  const fixtures: Record<string, Draft> = {};
  for (const result of parsed) {
    if ('faults' in result) faults.push(...result.faults);
    else add(fixtures, result);
  }
  return faults.length > 0 ? { ok: false, faults } : { ok: true, fixtures };
}

/**
 * Reads a connector's fixture directory into one value and checks every file against its format. Throws a
 * `UsageError` naming each file that is outside the layout, is not JSON, or fails its format.
 */
export async function loadFixtures(directory: string): Promise<Fixtures> {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  const names = entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(directory, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));
  const read = async (file: string) => [file, await readFile(path.join(directory, file), 'utf8')] as const;
  const result = fixturesOf(Object.fromEntries(await Promise.all(names.map(read))));
  if (result.ok) return result.fixtures;
  const list = result.faults.map((fault) => `- ${fault}`).join('\n');
  throw new UsageError(`The fixtures in ${directory} have faults:\n${list}`);
}
