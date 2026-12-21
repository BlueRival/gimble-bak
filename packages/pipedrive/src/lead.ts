// The lead handlers. Leads are only in version 1, written from:
// https://developers.pipedrive.com/docs/api/v1/openapi.yaml (GET /leads: "not archived leads", start, limit, sort
// "field_name_1 ASC", updated_since, converted "When set to true, also returns converted leads"; GET /leads/archived:
// the same parameters; DELETE /leads/{id})
// The docs do not say whether a deleted lead can be brought back, so deletion is declared permanent.
import type { Lead, ListQuery, ObjectCapabilities, Page } from 'gimble';
import { type CallContext, fail, type LeadHandler, type Outcome } from 'gimble/connector';
import { bothLists, type PageOf } from './archive.js';
import { classify, messages } from './classify.js';
import { readOnly, readWrite, unreadable } from './features.js';
import { convert } from './lead-convert.js';
import { leadsOf, linkedLead, maxLeads, vendorLead } from './lead-read.js';
import { search } from './lead-search.js';
import { leadWrites } from './lead-write.js';
import { leadIdPattern } from './map/lead.js';
import { entry, type View } from './map/record.js';
import { changedSince, reader, viewOf } from './records.js';
import { foreignCursor, nextStart, offsetQuery, v1Request } from './v1.js';
import { LeadPage } from './vendor/lead.js';

/** An offset, or `archived:` and an offset into the archived leads. */
const leadCursor = /^(?:\d+|archived:\d*)$/;

interface PageAsked {
  readonly query: ListQuery;
  readonly view: View;
}

/** One page of the leads that are archived or not, converted ones included. */
async function leadPage(
  ctx: CallContext,
  { query, view }: PageAsked,
  [archived, cursor]: readonly [boolean, string | undefined],
): Promise<Outcome<Page<Lead>>> {
  const { cursor: _, ...rest } = query;
  const asked = { ...rest, pageSize: Math.min(query.pageSize ?? maxLeads, maxLeads), ...entry('cursor', cursor) };
  const sent = {
    ...v1Request(ctx, 'lead.list', archived ? 'leads/archived' : 'leads'),
    query: { ...offsetQuery(asked), converted: 'true' },
  };
  const got = await ctx.http.json(sent, LeadPage, classify);
  if (!got.ok) return got;
  const { data, additional_data: more } = got.value.value;
  const leads = await leadsOf(ctx, data ?? [], view);
  if (!leads.ok) return leads;
  const items = leads.value.map(reader((lead: Lead) => lead, view, query.fields));
  return {
    ok: true,
    value: { items: items.filter(changedSince(query.modifiedSince)), ...entry('nextCursor', nextStart(more)) },
  };
}

/** The leads that are not archived, then, when asked for, the archived ones. */
async function list(ctx: CallContext, query: ListQuery): Promise<Outcome<Page<Lead>>> {
  if (query.cursor !== undefined && leadCursor.exec(query.cursor) === null) return foreignCursor();
  const view = await viewOf(ctx, 'lead');
  if (!view.ok) return view;
  const read: PageOf<Lead> = (archived, cursor) => leadPage(ctx, { query, view: view.value }, [archived, cursor]);
  return bothLists(read, query.cursor, query.includeArchived === true);
}

async function get(ctx: CallContext, id: string, fields: ListQuery['fields']): Promise<Outcome<Lead>> {
  const raw = await vendorLead(ctx, id);
  if (!raw.ok) return raw;
  const view = await viewOf(ctx, 'lead');
  if (!view.ok) return view;
  const lead = await linkedLead(ctx, raw.value, view.value);
  return lead.ok ? { ok: true, value: reader((read: Lead) => read, view.value, fields)(lead.value) } : lead;
}

async function remove(ctx: CallContext, id: string): Promise<Outcome<void>> {
  if (leadIdPattern.exec(id) === null) return fail('not_found', messages[404]);
  const sent = { ...v1Request(ctx, 'lead.delete', `leads/${id}`), method: 'DELETE' as const };
  const done = await ctx.http.text(sent, classify);
  return done.ok ? { ok: true, value: undefined } : done;
}

export const leads: LeadHandler = {
  list,
  get: (ctx, id, { fields }) => get(ctx, id, fields),
  create: leadWrites.create,
  update: leadWrites.update,
  delete: (ctx, id) => remove(ctx, id),
  convert,
  search,
};

/**
 * What leads support. A lead keeps its name and contact points on the person it links to, and its company name on the
 * organization; its title is set from the name when it is made.
 */
export const leadFeatures: Omit<ObjectCapabilities, 'operations'> = {
  // A lead changed while a sync pages moves to the end, so the offset pages after it can skip one.
  modifiedSince: 'best_effort',
  searchFields: ['name'],
  searchConsistency: 'eventual',
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'permanent',
  // A conversion always makes a deal.
  convertRequires: ['deal'],
  fields: {
    name: readOnly,
    firstName: { ...readWrite, clearable: false },
    lastName: { ...readWrite, clearable: false },
    title: readOnly,
    ownerId: { ...readWrite, clearable: false },
    companyName: readWrite,
    website: unreadable,
    source: unreadable,
    leadStatus: unreadable,
    emails: { ...readWrite, clearable: false },
    phones: { ...readWrite, clearable: false },
    addresses: readOnly,
    converted: readOnly,
    convertedAt: unreadable,
    convertedContactId: readOnly,
    convertedCompanyId: readOnly,
    convertedDealId: readOnly,
    status: readOnly,
  },
};
