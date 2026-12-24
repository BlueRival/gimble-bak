// How columns become field definitions, written from:
// webapi/query-metadata-web-api
// multi-select-picklist (its AttributeType is Virtual, so the type is read from AttributeTypeName)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import { FieldDefinition, type FieldType, type ObjectType } from '@gimble/server';
import { objectTypeOf } from '../tables.js';
import type { Column } from '../vendor/field.js';
import { entry } from './record.js';

/** The columns of one table that back unified fields, by logical name. */
export type UnifiedFields = Readonly<Record<string, string>>;

const types = new Map<string, FieldType>([
  ['StringType', 'text'],
  ['MemoType', 'textarea'],
  ['IntegerType', 'number'],
  ['BigIntType', 'number'],
  ['DecimalType', 'number'],
  ['DoubleType', 'number'],
  ['MoneyType', 'money'],
  ['BooleanType', 'boolean'],
  ['DateTimeType', 'datetime'],
  ['PicklistType', 'enum'],
  ['StatusType', 'enum'],
  ['MultiSelectPicklistType', 'multi_enum'],
  ['LookupType', 'reference'],
  ['CustomerType', 'reference'],
  ['OwnerType', 'user'],
]);
const formats = new Map<string, FieldType>([
  ['Email', 'email'],
  ['Phone', 'phone'],
  ['Url', 'url'],
  ['TextArea', 'textarea'],
]);
const lengthTypes: ReadonlySet<FieldType> = new Set(['text', 'textarea', 'email', 'phone', 'url']);

const onlyUsers = (targets: Column['Targets']) => targets?.length === 1 && targets[0] === 'systemuser';

const nameIn = (named: Column['FormatName']) => named?.Value ?? '';

function typeOf({ AttributeTypeName: name, FormatName: format, DateTimeBehavior: behavior, Targets }: Column) {
  const type = types.get(nameIn(name)) ?? 'unsupported';
  if (type === 'text') return formats.get(nameIn(format)) ?? type;
  if (type === 'datetime') return nameIn(behavior) === 'DateOnly' ? 'date' : type;
  return type === 'reference' && onlyUsers(Targets) ? 'user' : type;
}

const labelOf = (label: Column['DisplayName']) => label?.UserLocalizedLabel?.Label;

const optionsOf = ({ OptionSet }: Column) =>
  (OptionSet?.Options ?? []).map(({ Value, Label }, order) => ({
    key: String(Value),
    label: labelOf(Label) ?? String(Value),
    active: true,
    order,
  }));

/** The unified objects a lookup can point to. */
const targetsOf = ({ Targets }: Column) =>
  (Targets ?? []).flatMap((table) => {
    const objectType = objectTypeOf(table);
    return objectType === undefined ? [] : [objectType];
  });

const decimalTypes: ReadonlySet<FieldType> = new Set(['number', 'money']);

const limitsOf = ({ MaxLength: length, Precision: decimals }: Column, type: FieldType) => ({
  ...(lengthTypes.has(type) ? entry('maxLength', length ?? undefined) : {}),
  ...(decimalTypes.has(type) ? entry('decimals', decimals ?? undefined) : {}),
});

function detailsOf(column: Column, type: FieldType) {
  if (type === 'enum' || type === 'multi_enum') return { options: optionsOf(column) };
  const targets = type === 'reference' ? targetsOf(column) : [];
  return { ...(targets.length === 0 ? {} : { referenceTo: targets }), ...limitsOf(column, type) };
}

/**
 * Whether a write can set the column. A link is written when it points to one unified object, since the id alone does
 * not say which table it is in. A status goes with the state of the record, so only a unified field writes it.
 */
function canWrite(column: Column, type: FieldType, unifiedField: string | undefined): boolean {
  if (column.IsValidForCreate === false && column.IsValidForUpdate === false) return false;
  if (unifiedField !== undefined) return true;
  if (type === 'reference') return column.Targets?.length === 1 && targetsOf(column).length === 1;
  return nameIn(column.AttributeTypeName) !== 'StatusType';
}

/** Whether a column is a field of its own, and not a part of another one. */
export const isField = ({ AttributeOf: whole, IsValidForRead: readable }: Column) => !whole && readable !== false;

/** The field definition of one column. */
export function definitionOf(objectType: ObjectType, column: Column, unified: UnifiedFields): FieldDefinition {
  const type = typeOf(column);
  const unifiedField = unified[column.LogicalName];
  return FieldDefinition.parse({
    objectType,
    key: column.LogicalName,
    label: labelOf(column.DisplayName) ?? column.LogicalName,
    type,
    custom: column.IsCustomAttribute === true,
    required: ['SystemRequired', 'ApplicationRequired'].includes(nameIn(column.RequiredLevel)),
    readOnly: !canWrite(column, type, unifiedField),
    ...detailsOf(column, type),
    ...entry('unifiedField', unifiedField),
  });
}
