// Deals. Written from these sections of https://developers.freshworks.com/crm/api/:
// #deals (the related records a deal is read with)
// #forget_a_deal (a hard delete is a call of its own, so a delete can be undone)
import type { Deal, DealCreate, DealUpdate } from '@gimble/server';
import type { FeatureOf, ObjectHandler } from '@gimble/server/connector';
import { common, kept, readOnly, readWrite, required, unreadable } from './features.js';
import { dealJoined, dealOf, dealSent } from './map/deal.js';
import { byView } from './pages.js';
import { recordHandlers } from './records.js';
import { searchOf } from './search.js';

const names = { objectType: 'deal', path: 'deals', name: 'deal' } as const;
const { found, ...handlers } = recordHandlers<Deal, DealUpdate>({
  ...names,
  include: 'owner,contacts,sales_account,deal_stage,deal_reason,source,currency',
  lister: byView('Recent Deals'),
  needs: ['custom_field', 'contact_ids', 'deal_pipeline_id', 'deal_stage_id', 'sales_account_id'],
  join: (row, body) => {
    const { contact_ids: contacts, ...rest } = dealJoined(row, body);
    return contacts === null || contacts === undefined ? rest : { ...rest, contact_ids: contacts };
  },
  read: dealOf,
  sent: dealSent,
  needsCurrent: ({ contactIds }) => contactIds !== undefined,
});

export const deals = {
  ...handlers,
  search: searchOf({ ...names, searchFields: ['name'], found }),
} satisfies ObjectHandler<Deal, DealCreate, DealUpdate>;

export const dealFeatures: FeatureOf<'deal'> = {
  ...common,
  deletion: 'recoverable',
  searchFields: ['name'],
  searchConsistency: 'eventual',
  customFields: true,
  fields: {
    name: required,
    amount: required,
    pipelineId: kept,
    stageId: kept,
    outcome: readOnly,
    probability: readWrite,
    closeDate: readWrite,
    closedAt: unreadable,
    lostReason: readWrite,
    companyId: required,
    contactIds: readWrite,
    ownerId: readWrite,
    source: readWrite,
    status: readOnly,
  },
};
