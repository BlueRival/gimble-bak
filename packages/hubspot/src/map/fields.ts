// How HubSpot properties become field definitions, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/properties/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/properties/get-properties
// https://developers.hubspot.com/docs/api-reference/latest/account/account-information/get-account-details
import { CurrencyCode, FieldDefinition, type FieldType, type ObjectType } from '@gimble/server';
import type { TenantSettings } from '@gimble/server/connector';
import type { Account } from '../vendor/auth.js';
import type { Property } from '../vendor/property.js';

/** The HubSpot properties of one object that back unified fields, by property name. */
export type UnifiedProperties = Readonly<Record<string, string>>;

const textTypes: Readonly<Record<string, FieldType>> = {
  textarea: 'textarea',
  html: 'textarea',
  phonenumber: 'phone',
  text: 'text',
};
const textHints: Readonly<Record<string, FieldType>> = { email: 'email', phone_number: 'phone', domain_name: 'url' };

function stringType(property: Property): FieldType {
  const hinted = property.textDisplayHint === undefined ? undefined : textHints[property.textDisplayHint];
  return hinted ?? textTypes[property.fieldType] ?? 'unsupported';
}

function enumType(property: Property): FieldType {
  if (property.fieldType === 'booleancheckbox') return 'boolean';
  if (property.referencedObjectType === 'OWNER') return 'user';
  // Options kept outside the property (such as pipelines) cannot be listed, so the values cannot be checked. The same
  // holds for a list without options, such as hs_all_contact_vids, which holds record ids (seen on 2026-12-23).
  if (property.externalOptions === true || property.options.length === 0) return 'unsupported';
  return property.fieldType === 'checkbox' ? 'multi_enum' : 'enum';
}

function numberType(property: Property): FieldType {
  return property.numberDisplayHint === 'currency' || property.showCurrencySymbol === true ? 'money' : 'number';
}

/** The unified type of a property. A type Gimble cannot convert is `unsupported`. */
export function fieldType(property: Property): FieldType {
  switch (property.type) {
    case 'string':
      return stringType(property);
    case 'enumeration':
      return enumType(property);
    case 'number':
      return numberType(property);
    case 'bool':
      return 'boolean';
    case 'date':
      return 'date';
    case 'datetime':
      return 'datetime';
    default:
      return 'unsupported';
  }
}

function optionsOf(property: Property, type: FieldType) {
  if (type !== 'enum' && type !== 'multi_enum') return {};
  const options = property.options.map(({ value, label, hidden, displayOrder }) => ({
    key: value,
    label,
    active: !hidden,
    ...(displayOrder === undefined || displayOrder < 0 ? {} : { order: displayOrder }),
  }));
  return { options };
}

/** The properties HubSpot works out from an association. They are written by changing the association. */
const fromAssociations: ReadonlySet<string> = new Set(['hs_parent_company_id']);

const isReadOnly = ({ name, modificationMetadata, calculated }: Property) =>
  !fromAssociations.has(name) && (modificationMetadata?.readOnlyValue === true || calculated === true);

/** The field definition of one property. */
export function definitionOf(objectType: ObjectType, property: Property, unified: UnifiedProperties): FieldDefinition {
  const type = fieldType(property);
  const unifiedField = unified[property.name];
  return FieldDefinition.parse({
    objectType,
    key: property.name,
    label: property.label,
    type,
    custom: property.hubspotDefined !== true,
    required: false,
    readOnly: isReadOnly(property),
    ...optionsOf(property, type),
    ...(unifiedField === undefined ? {} : { unifiedField }),
    ...(property.description === '' ? {} : { description: property.description }),
  });
}

/** The settings of the account that mappings need. */
export function settingsOf(account: Account): TenantSettings {
  const currency = CurrencyCode.safeParse(account.companyCurrency);
  return {
    ...(currency.success ? { defaultCurrency: currency.data } : {}),
    ...(account.additionalCurrencies === undefined ? {} : { multiCurrency: account.additionalCurrencies.length > 0 }),
    ...(account.timeZone === undefined ? {} : { timeZone: account.timeZone }),
  };
}
