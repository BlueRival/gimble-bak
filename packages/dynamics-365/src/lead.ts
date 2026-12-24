// Leads as unified leads. Written from:
// https://learn.microsoft.com/en-us/dynamics365/developer/reference/entities/lead (subject and lastname are required)
import type { Lead, LeadCreate, LeadUpdate } from '@gimble/server';
import type { FeatureOf, LeadHandler } from '@gimble/server/connector';
import { common, kept, readOnly, readWrite, required, unreadable } from './features.js';
import { convertLead } from './lead-convert.js';
import { leadOf, leadSent } from './map/lead.js';
import type { View } from './map/record.js';
import { personSearch } from './person-search.js';
import { editOf, recordHandlers } from './records.js';

/** A write of a lead, with the topic a new one needs. */
type Write = LeadUpdate & { readonly topic?: string };

function sent({ topic, ...changes }: Write, view: View, clear: readonly string[]) {
  const body = leadSent(changes, view, clear);
  if (!body.ok || topic === undefined || Object.hasOwn(changes.customFields ?? {}, 'subject')) return body;
  return { ok: true, value: { ...body.value, subject: topic } } as const;
}

const handlers = recordHandlers<Lead, Write>({
  objectType: 'lead',
  read: leadOf,
  sent,
  columns: ['statecode'],
  active: 'statecode ne 2',
});

/** The topic of a new lead, which this CRM requires: its company, else its name. */
const topicOf = ({ companyName, firstName, lastName }: LeadCreate) =>
  companyName ?? [firstName, lastName].filter((part) => part !== undefined).join(' ');

export const leads: LeadHandler = {
  list: handlers.list,
  get: handlers.get,
  create: (ctx, input) => handlers.create(ctx, { ...input, topic: topicOf(input) }),
  update: (ctx, id, edit) => handlers.update(ctx, id, editOf(edit)),
  delete: (ctx, id, options) => handlers.remove(ctx, id, options.expectedVersion),
  search: personSearch('lead', handlers),
  convert: convertLead,
};

export const leadFeatures: FeatureOf<'lead'> = {
  ...common,
  searchFields: ['email', 'phone'],
  searchConsistency: 'immediate',
  customFields: true,
  convertRequires: [],
  fields: {
    name: readOnly,
    firstName: readWrite,
    lastName: required,
    title: readWrite,
    ownerId: kept,
    companyName: readWrite,
    website: readWrite,
    source: readWrite,
    leadStatus: kept,
    emails: readWrite,
    phones: readWrite,
    addresses: readWrite,
    converted: readOnly,
    convertedAt: unreadable,
    convertedContactId: readOnly,
    convertedCompanyId: readOnly,
    convertedDealId: readOnly,
    status: readOnly,
  },
};
