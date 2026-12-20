/** Check 7 on the fixtures of one object: they read and write a custom field of every type its definitions have. */
import { CustomFieldWrite, type FieldDefinition, type FieldType } from 'gimble';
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
