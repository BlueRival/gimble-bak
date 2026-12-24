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

/** Counts code points, so a letter outside ASCII counts once however it is stored. */
function codePoints(text: string): number {
  return Array.from(text).length;
}

function textOf(value: CustomFieldValue): string | undefined {
  switch (value.type) {
    case 'text':
    case 'textarea':
    case 'email':
    case 'phone':
    case 'url':
      return value.value;
    default:
      return undefined;
  }
}

function decimalOf(value: CustomFieldValue): string | undefined {
  if (value.type === 'money') return value.value.amount;
  return value.type === 'number' || value.type === 'percent' ? value.value : undefined;
}

function tooLong(text: string | undefined, maxLength: number | undefined): Problem {
  if (text === undefined || maxLength === undefined || codePoints(text) <= maxLength) return undefined;
  return `This field holds at most ${String(maxLength)} characters.`;
}

function tooPrecise(decimal: string | undefined, decimals: number | undefined): Problem {
  if (decimal === undefined || decimals === undefined) return undefined;
  const point = decimal.indexOf('.');
  if (point === -1 || decimal.length - point - 1 <= decimals) return undefined;
  return decimals === 0
    ? 'This field holds a whole number.'
    : `This field holds at most ${String(decimals)} digits after the decimal point.`;
}

function pastLimit(value: CustomFieldValue, { maxLength, decimals }: FieldDefinition): Problem {
  return tooLong(textOf(value), maxLength) ?? tooPrecise(decimalOf(value), decimals);
}

function problemOnWrite(change: CustomFieldChange, definition: FieldDefinition): Problem {
  if (definition.type === 'unsupported') return 'Gimble cannot write fields of this type.';
  if (definition.readOnly) return 'This field is read-only.';
  if (change.type === 'clear') return undefined;
  const wrong = wrongValue(change, definition);
  if (wrong !== undefined) return wrong;
  if (!hasEveryOption(change, definition, true)) return 'Use the key of an active option of this field.';
  return pastLimit(change, definition);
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
