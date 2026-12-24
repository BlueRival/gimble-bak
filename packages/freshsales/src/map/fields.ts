// How fields become field definitions, written from these sections of https://developers.freshworks.com/crm/api/:
// #list_all_contact_fields (name, label, type, default, required, choices)
// #list_all_sales_activity_fields (the types of custom fields)
// #create_record_in_custom_module (a record keeps the text of a custom choice, and the id of a standard one)
import { FieldDefinition, type FieldType, type ObjectType } from '@gimble/server';
import type { VendorField } from '../vendor/config.js';

/** The fields of one object that back unified fields, by name. */
export type UnifiedFields = Readonly<Record<string, string>>;

const types = new Map<string, FieldType>([
  ['text', 'text'],
  ['textarea', 'textarea'],
  ['paragraph', 'textarea'],
  ['number', 'number'],
  ['decimal', 'number'],
  ['checkbox', 'boolean'],
  ['date', 'date'],
  ['date_time', 'datetime'],
  ['dropdown', 'enum'],
  ['radio', 'enum'],
  ['multi_select_dropdown', 'multi_enum'],
  ['auto_complete', 'reference'],
]);
const targets = new Map<string, ObjectType>([
  ['contact', 'contact'],
  ['sales_account', 'company'],
  ['deal', 'deal'],
]);

function typeOf({ type, lookup_type: target }: VendorField): FieldType {
  const found = types.get(type ?? '') ?? 'unsupported';
  return found === 'reference' && target === 'user' ? 'user' : found;
}

const isCustom = (field: VendorField) => field.default !== true;

const optionsOf = (field: VendorField) =>
  (field.choices ?? []).map(({ id, value, is_active: active }, order) => {
    const label = value ?? id;
    return { key: isCustom(field) ? label : id, label, active: active !== false, order };
  });

function detailsOf(field: VendorField, type: FieldType) {
  if (type === 'enum' || type === 'multi_enum') return { options: optionsOf(field) };
  const target = type === 'reference' ? targets.get(field.lookup_type ?? '') : undefined;
  return target === undefined ? {} : { referenceTo: [target] };
}

/**
 * The field definition of one field. A standard field that backs no unified field can only be read. So can a lookup
 * that does not say what it points to, since the id alone does not tell.
 */
export function definitionOf(objectType: ObjectType, field: VendorField, unified: UnifiedFields): FieldDefinition {
  const type = typeOf(field);
  const details = detailsOf(field, type);
  const unifiedField = Object.hasOwn(unified, field.name) ? unified[field.name] : undefined;
  const writable = type !== 'unsupported' && (type !== 'reference' || 'referenceTo' in details);
  return FieldDefinition.parse({
    objectType,
    key: field.name,
    label: field.label ?? field.name,
    type,
    custom: isCustom(field),
    required: field.required === true,
    readOnly: unifiedField === undefined && !(isCustom(field) && writable),
    ...details,
    ...(unifiedField === undefined ? {} : { unifiedField }),
  });
}
