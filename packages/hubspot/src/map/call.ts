// How HubSpot calls become unified calls and back, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/activities/calls/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/understanding-the-crm (object type ids)
import { Call, type CallUpdate } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import type { Link, LinkSource } from '../links.js';
import type { VendorRecord } from '../vendor/record.js';
import type { UnifiedProperties } from './fields.js';
import {
  type Created,
  customSent,
  entry,
  instant,
  invalid,
  joinSent,
  linksCreated,
  metaOf,
  type Properties,
  type Sent,
  text,
  textSent,
  texts,
  type View,
} from './record.js';

const textProperties = {
  subject: 'hs_call_title',
  body: 'hs_call_body',
  ownerId: 'hubspot_owner_id',
  outcome: 'hs_call_disposition',
} as const;

/** The number of the other party: the number called on an outbound call, the number calling on an inbound one. */
const phoneProperties = { outbound: 'hs_call_to_number', inbound: 'hs_call_from_number' } as const;
const directions = { inbound: 'INBOUND', outbound: 'OUTBOUND' } as const;

/** The call properties that back unified fields, by property name. */
export const callUnified: UnifiedProperties = {
  ...Object.fromEntries(Object.entries(textProperties).map(([field, name]) => [name, field])),
  hs_timestamp: 'at',
  hs_call_direction: 'direction',
  hs_call_duration: 'durationSeconds',
  [phoneProperties.outbound]: 'phone',
  [phoneProperties.inbound]: 'phone',
  hs_createdate: 'createdAt',
  hs_lastmodifieddate: 'updatedAt',
  hs_object_id: 'id',
};

/** The objects a call links to: their object type ids, and the default type id of a call's association to them. */
const targets = [
  { objectType: 'contact', object: '0-1', typeId: 194 },
  { objectType: 'company', object: '0-2', typeId: 182 },
  { objectType: 'deal', object: '0-3', typeId: 206 },
  { objectType: 'lead', object: '0-136', typeId: 597, optional: true },
] as const;

/** Where the links of calls are read from. */
export const callLinks: LinkSource = {
  object: '0-48',
  operation: 'call.associations',
  targets,
  refusal: 'A call in this CRM links only to contacts, companies, deals and leads.',
};

function directionOf(value: string | undefined) {
  return Object.entries(directions).find(([, name]) => name === value)?.[0];
}

/** Whole seconds from HubSpot's milliseconds. */
function secondsOf(value: string | undefined) {
  const ms = Number(value);
  return value === undefined || !Number.isFinite(ms) || ms < 0 ? undefined : Math.round(ms / 1000);
}

function phoneOf(properties: Properties, direction: string | undefined) {
  if (direction === 'inbound') return text(properties, phoneProperties.inbound);
  return direction === 'outbound' ? text(properties, phoneProperties.outbound) : undefined;
}

/** The unified call of a HubSpot call, with the records it links to. */
export function callOf(record: VendorRecord, view: View, links: readonly Link[] = []): Call {
  const { properties } = record;
  const direction = directionOf(text(properties, 'hs_call_direction'));
  return Call.parse({
    ...metaOf(record, view),
    ...texts(properties, textProperties),
    ...entry('at', instant(text(properties, 'hs_timestamp'))),
    ...entry('direction', direction),
    ...entry('durationSeconds', secondsOf(text(properties, 'hs_call_duration'))),
    ...entry('phone', phoneOf(properties, direction)),
    links,
  });
}

function phoneSent({ phone, direction }: CallUpdate): Outcome<Sent> {
  if (phone === undefined) return { ok: true, value: {} };
  if (direction === undefined) {
    return invalid('phone', 'Send direction with phone: it says whether phone is the number called or calling.');
  }
  return { ok: true, value: { [phoneProperties[direction]]: phone } };
}

function detailsSent({ at, direction, durationSeconds }: CallUpdate): Sent {
  return {
    ...entry('hs_timestamp', at),
    ...entry('hs_call_direction', direction === undefined ? undefined : directions[direction]),
    ...entry('hs_call_duration', durationSeconds === undefined ? undefined : String(durationSeconds * 1000)),
  };
}

/** The HubSpot properties to send for a create or an update of a call. Links are not properties. */
export function callProperties(changes: CallUpdate, view: View, clear: readonly string[] = []): Outcome<Sent> {
  return joinSent(callUnified, clear, [
    { ok: true, value: { ...textSent(changes, textProperties), ...detailsSent(changes) } },
    phoneSent(changes),
    customSent(changes.customFields, view.settings),
  ]);
}

/** What the create of a call sends besides its fields: its links. */
export function callCreated({ links = [] }: CallUpdate): Outcome<Created<readonly Link[]>> {
  return linksCreated(links, callLinks);
}
