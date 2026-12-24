// How Salesforce fields become field definitions, written from:
// https://developer.salesforce.com/docs/atlas.en-us.api.meta/api/ (the SOAP API Developer Guide), page
// sforce_api_calls_describesobjects_describesobjectresult.htm (FieldType; length "or 255, whichever is less"; scale;
// nillable, createable, defaultedOnCreate, updateable; PicklistEntry)
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/field_types.htm (a combobox
// is a string; currency and percent are doubles)
import { FieldDefinition, type FieldType, type ObjectType } from '@gimble/server';
import type { DescribedField } from '../vendor/describe.js';

/** The fields of one object that back unified fields, by API name. */
export type UnifiedFields = Readonly<Record<string, string>>;

const types: Readonly<Record<string, FieldType>> = {
  string: 'text',
  textarea: 'textarea',
  int: 'number',
  double: 'number',
  long: 'number',
  percent: 'percent',
  currency: 'money',
  boolean: 'boolean',
  date: 'date',
  datetime: 'datetime',
  picklist: 'enum',
  multipicklist: 'multi_enum',
  combobox: 'text',
  email: 'email',
  phone: 'phone',
  url: 'url',
  id: 'text',
  reference: 'reference',
};
const lengthTypes: ReadonlySet<FieldType> = new Set(['text', 'textarea', 'email', 'phone', 'url']);
const decimalTypes: ReadonlySet<FieldType> = new Set(['number', 'percent', 'money']);
/** The Salesforce objects that are unified objects. */
const targets: Readonly<Record<string, ObjectType>> = {
  Account: 'company',
  Contact: 'contact',
  Lead: 'lead',
  Opportunity: 'deal',
};
/** Describe gives 255 for every field that holds 255 characters or more, so only a smaller length is a limit. */
const longest = 255;

function typeOf({ type, referenceTo }: DescribedField): FieldType {
  if (type === 'reference' && referenceTo?.length === 1 && referenceTo[0] === 'User') return 'user';
  return types[type] ?? 'unsupported';
}

function limitsOf({ length, scale }: DescribedField, type: FieldType) {
  const maxLength = length ?? 0;
  const limited = lengthTypes.has(type) && maxLength > 0 && maxLength < longest;
  const scaled = decimalTypes.has(type) && typeof scale === 'number' && scale >= 0;
  return { ...(limited ? { maxLength } : {}), ...(scaled ? { decimals: scale } : {}) };
}

function choicesOf({ picklistValues, referenceTo }: DescribedField, type: FieldType) {
  const unified = (referenceTo ?? []).flatMap((name) => targets[name] ?? []);
  const options = (picklistValues ?? []).map(({ value, label, active }, order) => ({
    key: value,
    label: label ?? value,
    active,
    order,
  }));
  const listed = type === 'enum' || type === 'multi_enum';
  return {
    ...(listed ? { options } : {}),
    ...(type === 'reference' && unified.length > 0 ? { referenceTo: unified } : {}),
  };
}

/**
 * The field definition of one Salesforce field. A field is required when a create must set it, and read only when no
 * write can set it: neither a create nor an update.
 */
export function definitionOf(objectType: ObjectType, field: DescribedField, unified: UnifiedFields): FieldDefinition {
  const type = typeOf(field);
  const unifiedField = unified[field.name];
  const help = field.inlineHelpText?.trim();
  return FieldDefinition.parse({
    objectType,
    key: field.name,
    label: field.label,
    type,
    custom: field.custom,
    required: field.createable && !field.nillable && !field.defaultedOnCreate,
    readOnly: !field.createable && !field.updateable,
    ...limitsOf(field, type),
    ...choicesOf(field, type),
    ...(help ? { description: help } : {}),
    ...(unifiedField === undefined ? {} : { unifiedField }),
  });
}
