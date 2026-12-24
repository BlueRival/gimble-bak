// How Pipedrive leads become unified leads and back, written from:
// https://developers.pipedrive.com/docs/api/v1/openapi.yaml (GET /leads/{id}: title, person_id, organization_id,
// deal_id, is_archived; POST /leads: "A lead always has to be linked to a person or an organization or both"; PATCH
// /leads/{id}: "Send null to unset a property"; custom fields "in the same format as with the Deals endpoints", which
// for money is the amount under the field code and the currency under `<code>_currency`)
import { type CustomFieldWrite, type JsonObject, type Lead, RemoteId } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import type { Organization } from '../vendor/organization.js';
import type { Person } from '../vendor/person.js';
import type { VendorLead } from '../vendor/lead.js';
import { type FieldValue, FieldValues } from '../vendor/value.js';
import { contactOf } from './contact.js';
import { entry, filled, invalid, readCustom, remoteIdOf, type View } from './record.js';
import { v2Instant } from './time.js';
import { moneySent, writeValue } from './values.js';

/** The person and the organization a lead links to, when it links to them and they were found. */
export interface Linked {
  readonly person?: Person | undefined;
  readonly organization?: Organization | undefined;
}

/** A lead id is a UUID. */
export const leadIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The custom field values of a lead, which sit at its top, in the shape the version 2 records nest them. */
function customOf(lead: VendorLead, view: View) {
  // Every value is caught, so a lead always parses.
  const values: FieldValues = FieldValues.parse(lead);
  const nested = view.definitions
    .filter(({ custom }) => custom)
    .map(({ key, type }): readonly [string, FieldValue | Readonly<Record<string, FieldValue>>] => {
      const value = values[key] ?? null;
      return type === 'money' ? [key, { value, currency: values[`${key}_currency`] ?? null }] : [key, value];
    });
  return readCustom({ custom_fields: Object.fromEntries(nested) }, view);
}

/** What the person of a lead gives it: the names, the job title and the contact points. */
function personPart(person: Person | undefined, view: View) {
  if (person === undefined) return { personName: undefined, emails: [], phones: [], addresses: [] };
  const { firstName, lastName, title, emails, phones, addresses, name } = contactOf(person, {
    definitions: [],
    settings: view.settings,
  });
  return {
    personName: name,
    ...entry('firstName', firstName),
    ...entry('lastName', lastName),
    ...entry('title', title),
    emails,
    phones,
    addresses,
  };
}

/** What a converted lead says it became: the deal, and the person and organization the deal kept. */
function convertedPart(lead: VendorLead) {
  const deal = remoteIdOf(lead.deal_id);
  if (deal === undefined) return { converted: false };
  return {
    converted: true,
    convertedDealId: deal,
    ...entry('convertedContactId', remoteIdOf(lead.person_id)),
    ...entry('convertedCompanyId', remoteIdOf(lead.organization_id)),
  };
}

export function leadOf(lead: VendorLead, { person, organization }: Linked, view: View): Lead {
  const { personName, ...fromPerson } = personPart(person, view);
  return {
    id: RemoteId.parse(lead.id),
    ...entry('createdAt', v2Instant(lead.add_time)),
    ...entry('updatedAt', v2Instant(lead.update_time)),
    customFields: customOf(lead, view),
    name: filled(lead.title) ?? filled(personName) ?? lead.id,
    ...fromPerson,
    ...entry('ownerId', remoteIdOf(lead.owner_id)),
    ...entry('companyName', filled(organization?.name)),
    ...convertedPart(lead),
    status: lead.is_archived === true ? 'archived' : 'active',
  };
}

/** The custom fields of a write, at the top of the lead as Pipedrive takes them. */
export function leadCustomSent(customFields: CustomFieldWrite | undefined): Outcome<JsonObject> {
  const sent: [string, JsonObject[string]][] = [];
  for (const [key, change] of Object.entries(customFields ?? {})) {
    if (change.type === 'money') {
      const { value, currency } = moneySent(change.value);
      sent.push([key, value]);
      if (currency !== undefined) sent.push([`${key}_currency`, currency]);
      continue;
    }
    const written = writeValue(change);
    if (!written.ok) return invalid(`customFields.${key}`, written.message);
    sent.push([key, written.value]);
  }
  return { ok: true, value: Object.fromEntries(sent) };
}
