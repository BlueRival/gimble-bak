// How HubSpot lead records become unified leads and back, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/leads/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/search-the-crm (default lead properties)
import { Lead, type LeadUpdate } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import { nameOf, type Person } from './contact.js';
import type { VendorRecord } from '../vendor/record.js';
import type { UnifiedProperties } from './fields.js';
import { customSent, joinSent, metaOf, type Sent, text, textSent, texts, type View } from './record.js';

/** The lead properties behind unified text fields. `hs_lead_label` is "The current status of the lead". */
const textProperties = { leadStatus: 'hs_lead_label' } as const;

/** The lead property that holds "The full name of the lead". */
export const leadName = 'hs_lead_name';

/** The lead properties that back unified fields, by property name. */
export const leadUnified: UnifiedProperties = {
  [leadName]: 'name',
  hs_lead_label: 'leadStatus',
  createdate: 'createdAt',
  hs_lastmodifieddate: 'updatedAt',
  hs_object_id: 'id',
};

const nobody: Person = { emails: [], phones: [], addresses: [] };

/** The unified lead of a HubSpot lead record, with the person of its primary contact. */
export function leadOf(record: VendorRecord, view: View, person: Person = nobody): Lead {
  const { properties } = record;
  return Lead.parse({
    ...metaOf(record, view),
    ...texts(properties, textProperties),
    ...person,
    name: text(properties, leadName) ?? nameOf(person, record.id),
    converted: false,
    status: 'active',
  });
}

/** The HubSpot properties to send for the lead itself. The person fields are written to its primary contact. */
export function leadProperties(changes: LeadUpdate, view: View, clear: readonly string[] = []): Outcome<Sent> {
  return joinSent(leadUnified, clear, [
    { ok: true, value: textSent(changes, textProperties) },
    customSent(changes.customFields, view.settings),
  ]);
}
