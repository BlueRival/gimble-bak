/**
 * What the fixtures of one object leave unused. Check 7: a read and a write of every custom field type its definitions
 * have. Check 9: a read of every field `capabilities()` lists as readable, and a write of every one listed as writable.
 */
import { CustomFieldWrite, type FieldDefinition, type FieldType, type ObjectCapabilities } from '../index.js';
import type { JsonValue } from '../connector.js';
import { z } from 'zod';
import type { CallFixture, FieldsFixture } from './fixtures.js';

type Definitions = FieldsFixture['definitions'];
const Writes = z.object({ customFields: CustomFieldWrite });

/** The types of the custom fields that hold a value, in the order of the definitions, each once. */
const typesOf = (definitions: readonly FieldDefinition[]): readonly FieldType[] => [
  ...new Set(definitions.filter(({ custom, type }) => custom && type !== 'unsupported').map(({ type }) => type)),
];

/** The custom field types that a call fixture returns. */
function readTypes(fixture: CallFixture): readonly string[] {
  return fixture.expect.ok ? Object.values(fixture.expect.customFields ?? {}).map(({ type }) => type) : [];
}

/** The custom field types that a create or update fixture with a recorded request writes. */
function writeTypes({ operation, request, input }: CallFixture): readonly string[] {
  if (request === undefined || (operation !== 'create' && operation !== 'update')) return [];
  const values = operation === 'create' ? input : input?.['changes'];
  const written = Writes.safeParse(values);
  return written.success ? Object.values(written.data.customFields).map(({ type }) => type) : [];
}

function missing(wanted: readonly FieldType[], fixtures: readonly CallFixture[], typesIn: typeof readTypes) {
  const seen = new Set(fixtures.flatMap(typesIn));
  return wanted.filter((type) => !seen.has(type));
}

/** What the call fixtures of one object lack: a read, and a write, of each custom field type of its definitions. */
export function coverageProblems(definitions: Definitions, fixtures: readonly CallFixture[]): readonly string[] {
  const read = missing(typesOf(definitions), fixtures, readTypes);
  const writable = typesOf(definitions.filter(({ readOnly }) => !readOnly));
  const written = missing(writable, fixtures, writeTypes);
  return [
    ...(read.length > 0 ? [`no call fixture returns a custom field of type ${read.join(', ')}.`] : []),
    ...(written.length > 0
      ? [`no create or update fixture with a request writes a custom field of type ${written.join(', ')}.`]
      : []),
  ];
}

const Keyed = z.record(z.string(), z.json());
const Paged = z.object({ items: z.array(Keyed) });

/** The keys of each record in a value a call returned: the value itself, or the items of a page. */
function heldKeys(value: JsonValue): readonly string[] {
  const page = Paged.safeParse(value);
  if (page.success) return page.data.items.flatMap((item) => Object.keys(item));
  const record = Keyed.safeParse(value);
  return record.success ? Object.keys(record.data) : [];
}

/** The keys a successful create puts in its input, or a successful update in its changes. */
function writtenKeys({ operation, input, expect }: CallFixture): readonly string[] {
  if (!expect.ok || (operation !== 'create' && operation !== 'update')) return [];
  const values = Keyed.safeParse(operation === 'create' ? input : input?.['changes']);
  return values.success ? Object.keys(values.data) : [];
}

const unusedOf = (names: readonly string[], seen: ReadonlySet<string>) => names.filter((name) => !seen.has(name));

/**
 * What the call fixtures of one object leave unused of what `capabilities()` lists for it: a field no record in
 * `returned` (the values its successful call fixtures returned) holds, and a writable field no write puts in.
 */
export function fieldGaps(
  { fields }: ObjectCapabilities,
  fixtures: readonly CallFixture[],
  returned: readonly JsonValue[],
): readonly string[] {
  const listed = Object.entries(fields);
  const readable = listed.filter(([, { readable }]) => readable).map(([name]) => name);
  const writable = listed.filter(([, { writable }]) => writable !== 'never').map(([name]) => name);
  const unread = unusedOf(readable, new Set(returned.flatMap(heldKeys)));
  const unwritten = unusedOf(writable, new Set(fixtures.flatMap(writtenKeys)));
  const read = `no call fixture returns ${unread.join(', ')}, which capabilities() lists as readable.`;
  const write = `no create or update fixture writes ${unwritten.join(', ')}, which capabilities() lists as writable.`;
  return [...(unread.length > 0 ? [read] : []), ...(unwritten.length > 0 ? [write] : [])];
}
