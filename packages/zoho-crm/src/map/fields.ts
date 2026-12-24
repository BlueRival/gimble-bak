// How Zoho CRM fields become field definitions, written from:
// https://www.zoho.com/crm/developer/docs/api/v8/field-meta.html (data_type, pick_list_values, operation_type)
import { FieldDefinition, type FieldType, type ObjectType } from '@gimble/server';
import type { Field } from '../vendor/field.js';

/** The fields of one module that back unified fields, by API name. */
export type UnifiedFields = Readonly<Record<string, string>>;

const types = new Map<string, FieldType>([
  ['text', 'text'],
  ['textarea', 'textarea'],
  ['integer', 'number'],
  ['bigint', 'number'],
  ['decimal', 'number'],
  ['double', 'number'],
  ['percent', 'percent'],
  ['currency', 'money'],
  ['boolean', 'boolean'],
  ['date', 'date'],
  ['datetime', 'datetime'],
  ['picklist', 'enum'],
  ['multiselectpicklist', 'multi_enum'],
  ['email', 'email'],
  ['phone', 'phone'],
  ['website', 'url'],
  ['lookup', 'reference'],
  ['ownerlookup', 'user'],
  ['userlookup', 'user'],
]);
const lengthTypes: ReadonlySet<FieldType> = new Set(['text', 'textarea', 'email', 'phone', 'url']);
const decimalTypes: ReadonlySet<FieldType> = new Set(['number', 'percent', 'money']);
/** The modules that are unified objects. */
const targets = new Map<string, ObjectType>([
  ['Accounts', 'company'],
  ['Contacts', 'contact'],
  ['Leads', 'lead'],
  ['Deals', 'deal'],
]);

function limitsOf({ length, decimal_place: decimals }: Field, type: FieldType) {
  const limited = lengthTypes.has(type) && typeof length === 'number' && length > 0;
  const scaled = decimalTypes.has(type) && typeof decimals === 'number' && decimals >= 0;
  return { ...(limited ? { maxLength: length } : {}), ...(scaled ? { decimals } : {}) };
}

const optionsOf = (values: NonNullable<Field['pick_list_values']>) =>
  values.map(({ actual_value: key, display_value: label, type }, order) => ({
    key,
    label,
    active: type !== 'unused',
    order,
  }));

function targetOf(lookup: Field['lookup']) {
  const target = targets.get(lookup?.module?.api_name ?? '');
  return target === undefined ? {} : { referenceTo: [target] };
}

function choicesOf({ pick_list_values: values, lookup }: Field, type: FieldType) {
  if (type === 'enum' || type === 'multi_enum') return { options: optionsOf(values ?? []) };
  return type === 'reference' ? targetOf(lookup) : {};
}

const canWrite = ({ read_only: readOnly, operation_type: operations }: Field) =>
  readOnly !== true && !(operations?.api_create === false && operations.api_update === false);

/** The field definition of one Zoho CRM field. */
export function definitionOf(objectType: ObjectType, field: Field, unified: UnifiedFields): FieldDefinition {
  const type = types.get(field.data_type) ?? 'unsupported';
  const unifiedField = unified[field.api_name];
  return FieldDefinition.parse({
    objectType,
    key: field.api_name,
    label: field.field_label,
    type,
    custom: field.custom_field === true,
    required: field.system_mandatory === true,
    readOnly: !canWrite(field),
    ...limitsOf(field, type),
    ...choicesOf(field, type),
    ...(unifiedField === undefined ? {} : { unifiedField }),
  });
}
