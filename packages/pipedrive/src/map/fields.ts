// How Pipedrive fields become field definitions, written from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET /organizationFields: field_code, field_type, options;
// POST /activities: the length of varchar and text values)
import { FieldDefinition, type FieldType, type ObjectType } from '@gimble/server';
import type { VendorField } from '../vendor/field.js';

/** The Pipedrive fields of one object that back unified fields, by field code. */
export type UnifiedFields = Readonly<Record<string, string>>;

const types: Readonly<Record<string, FieldType>> = {
  varchar: 'text',
  varchar_auto: 'text',
  text: 'textarea',
  double: 'number',
  int: 'number',
  boolean: 'boolean',
  monetary: 'money',
  enum: 'enum',
  set: 'multi_enum',
  date: 'date',
  phone: 'phone',
  user: 'user',
  org: 'reference',
  people: 'reference',
};
const lengths: Readonly<Record<string, number>> = { varchar: 255, varchar_auto: 255, phone: 255, text: 65535 };
const targets: Readonly<Record<string, ObjectType>> = { org: 'company', people: 'contact' };

function detailsOf({ field_type: vendorType, options }: VendorField, type: FieldType) {
  const length = lengths[vendorType];
  const target = targets[vendorType];
  const listed = type === 'enum' || type === 'multi_enum';
  return {
    ...(length === undefined ? {} : { maxLength: length }),
    ...(target === undefined ? {} : { referenceTo: [target] }),
    ...(listed ? { options: (options ?? []).map(({ id, label }) => ({ key: String(id), label, active: true })) } : {}),
  };
}

/**
 * The field definition of one Pipedrive field. A type Gimble cannot convert is `unsupported`. A standard field that
 * backs no unified field can only be read: the connector writes standard fields through the unified ones.
 */
export function definitionOf(objectType: ObjectType, field: VendorField, unified: UnifiedFields): FieldDefinition {
  const type = types[field.field_type] ?? 'unsupported';
  const unifiedField = unified[field.field_code];
  return FieldDefinition.parse({
    objectType,
    key: field.field_code,
    label: field.field_name,
    type,
    custom: field.is_custom_field,
    required: false,
    readOnly: !field.is_custom_field && unifiedField === undefined,
    ...detailsOf(field, type),
    ...(unifiedField === undefined ? {} : { unifiedField }),
  });
}
