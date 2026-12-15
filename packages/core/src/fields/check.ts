import type { ErrorCode, Issue } from '../model/errors.js';
import type {
  CustomFieldChange,
  CustomFields,
  CustomFieldValue,
  CustomFieldWrite,
  FieldDefinition,
} from '../model/fields.js';

/** Why a write is refused. `issues` names every field that is wrong. */
export interface RefusedWrite {
  readonly code: Extract<ErrorCode, 'validation_failed' | 'unsupported'>;
  readonly issues: readonly Issue[];
}

type Problem = string | undefined;

function wrongReference(value: CustomFieldValue, definition: FieldDefinition): Problem {
  if (value.type !== 'reference' || value.value.objectType === undefined) return undefined;
  if (definition.referenceTo?.includes(value.value.objectType) === true) return undefined;
  return `This field cannot point at a record of type ${value.value.objectType}.`;
}

function optionKeys(value: CustomFieldValue): readonly string[] {
  if (value.type === 'enum') return [value.value];
  return value.type === 'multi_enum' ? value.value : [];
}

function hasEveryOption(value: CustomFieldValue, definition: FieldDefinition, activeOnly: boolean): boolean {
  const options = definition.options ?? [];
  return optionKeys(value).every((key) =>
    options.some((option) => option.key === key && (option.active || !activeOnly)),
  );
}

function wrongValue(value: CustomFieldValue, definition: FieldDefinition): Problem {
  if (value.type !== definition.type) {
    return `This field holds a value of type ${definition.type}, not ${value.type}.`;
  }
  return wrongReference(value, definition);
}

function problemOnRead(value: CustomFieldValue, definition: FieldDefinition): Problem {
  const wrong = wrongValue(value, definition);
  if (wrong !== undefined) return wrong;
  return hasEveryOption(value, definition, false) ? undefined : 'This field has no such option.';
}

function problemOnWrite(change: CustomFieldChange, definition: FieldDefinition): Problem {
  if (definition.type === 'unsupported') return 'Trailboss cannot write fields of this type.';
  if (definition.readOnly) return 'This field is read-only.';
  if (change.type === 'clear') return undefined;
  const wrong = wrongValue(change, definition);
  if (wrong !== undefined) return wrong;
  return hasEveryOption(change, definition, true) ? undefined : 'Use the key of an active option of this field.';
}

function byKey(definitions: readonly FieldDefinition[]): ReadonlyMap<string, FieldDefinition> {
  return new Map(definitions.map((definition) => [definition.key, definition]));
}

/** Finds the definition of each field, and asks `problemOf` about the fields that have a usable one. */
function issuesOf<Entry>(
  fields: Readonly<Record<string, Entry>>,
  known: ReadonlyMap<string, FieldDefinition>,
  problemOf: (entry: Entry, definition: FieldDefinition) => Problem,
): readonly Issue[] {
  const problem = (entry: Entry, definition: FieldDefinition | undefined): Problem => {
    if (definition === undefined) return 'This record type has no field with this key.';
    if (definition.unifiedField !== undefined) {
      return `Use ${definition.unifiedField} of the record in place of this field.`;
    }
    return problemOf(entry, definition);
  };
  return Object.entries(fields).flatMap(([key, entry]) => {
    const message = problem(entry, known.get(key));
    return message === undefined ? [] : [{ path: `customFields.${key}`, message }];
  });
}

/** Checks the custom fields of a record from a connector. Returns one issue for each field that is wrong. */
export function checkFieldsOnRead(fields: CustomFields, definitions: readonly FieldDefinition[]): readonly Issue[] {
  return issuesOf(fields, byKey(definitions), problemOnRead);
}

/** Checks the custom fields an application wants to write. Returns undefined when all of them can be written. */
export function checkFieldsOnWrite(
  changes: CustomFieldWrite,
  definitions: readonly FieldDefinition[],
): RefusedWrite | undefined {
  const known = byKey(definitions);
  const issues = issuesOf(changes, known, problemOnWrite);
  if (issues.length === 0) return undefined;
  const unsupported = Object.keys(changes).some((key) => known.get(key)?.type === 'unsupported');
  return { code: unsupported ? 'unsupported' : 'validation_failed', issues };
}
