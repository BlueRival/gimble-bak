// Zoho CRM leads as unified leads. Written from:
// https://www.zoho.com/crm/developer/docs/api/v8/insert-records.html (Last_Name is mandatory)
import type { Lead, LeadUpdate } from '@gimble/server';
import type { FeatureOf, LeadHandler } from '@gimble/server/connector';
import { deletedWindowDays, readOnly, readWrite, unreadable } from './features.js';
import { convertLead } from './lead-convert.js';
import { leadColumns, leadOf, leadSent } from './map/lead.js';
import { personSearch } from './person-search.js';
import { recordHandlers } from './records.js';

const handlers = recordHandlers<Lead, LeadUpdate>({
  objectType: 'lead',
  module: 'Leads',
  read: leadOf,
  sent: leadSent,
  columns: leadColumns,
});

export const leads: LeadHandler = {
  list: handlers.list,
  get: (ctx, id, { fields }) => handlers.get(ctx, id, fields),
  create: handlers.create,
  update: (ctx, id, { changes, options }) => handlers.update(ctx, id, { changes, clear: options.clear ?? [] }),
  delete: (ctx, id) => handlers.remove(ctx, id),
  listDeleted: handlers.listDeleted,
  search: personSearch('lead', handlers),
  convert: convertLead,
};

export const leadFeatures: FeatureOf<'lead'> = {
  modifiedSince: 'reliable',
  searchFields: ['email', 'phone'],
  searchConsistency: 'eventual',
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  deletedWindowDays,
  convertRequires: ['deal.closeDate'],
  fields: {
    name: readOnly,
    firstName: readWrite,
    lastName: { ...readWrite, requiredOnCreate: true, clearable: false },
    title: readWrite,
    ownerId: { ...readWrite, clearable: false },
    companyName: readWrite,
    website: readWrite,
    source: readWrite,
    leadStatus: readWrite,
    emails: readWrite,
    phones: readWrite,
    addresses: readWrite,
    converted: readOnly,
    convertedAt: readOnly,
    convertedContactId: readOnly,
    convertedCompanyId: readOnly,
    convertedDealId: readOnly,
    status: unreadable,
  },
};
