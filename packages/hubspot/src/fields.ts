// Field definitions and tenant settings, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/properties/get-properties
// https://developers.hubspot.com/docs/api-reference/latest/account/account-information/get-account-details
// https://developers.hubspot.com/docs/api-reference/latest/crm/owners/guide (owners have no properties)
import type { ObjectType } from 'gimble';
import { fail, type FieldsHandler, type HttpRequest } from 'gimble/connector';
import { ACCOUNT_URL, propertiesUrl } from './api.js';
import { classify } from './classify.js';
import { companyUnified } from './map/company.js';
import { contactUnified } from './map/contact.js';
import { noteUnified } from './map/note.js';
import { definitionOf, type UnifiedProperties, settingsOf } from './map/fields.js';
import { Account } from './vendor/auth.js';
import { Properties } from './vendor/property.js';

/** The HubSpot object behind each unified object this connector reads, with the properties behind unified fields. */
const objects: Partial<Record<ObjectType, { readonly name: string; readonly unified: UnifiedProperties }>> = {
  company: { name: 'companies', unified: companyUnified },
  contact: { name: 'contacts', unified: contactUnified },
  note: { name: 'notes', unified: noteUnified },
};

const read = (operation: string, url: string): HttpRequest => ({
  method: 'GET',
  url,
  operation,
  retrySafe: true,
  auth: 'grant',
});

export const fields: FieldsHandler = {
  list: async ({ http }, objectType) => {
    if (objectType === 'user') return { ok: true, value: [] };
    const object = objects[objectType];
    if (object === undefined) return fail('unsupported', `This connection has no fields for ${objectType}.`);
    const got = await http.json(read('fields.list', propertiesUrl(object.name)), Properties, classify);
    if (!got.ok) return got;
    const value = got.value.value.results.map((property) => definitionOf(objectType, property, object.unified));
    return { ok: true, value };
  },
  settings: async ({ http }) => {
    const got = await http.json(read('settings', ACCOUNT_URL), Account, classify);
    return got.ok ? { ok: true, value: settingsOf(got.value.value) } : got;
  },
};
