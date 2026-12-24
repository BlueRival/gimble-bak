// The search of leads by title, written from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET /leads/search: fields custom_fields, notes, title;
// exact_match "only full exact matches", "not case sensitive"; limit "a maximum value of 100"; cursor)
// The search answers ids and titles only, and leads have no list by ids, so each hit is read on its own. A page holds
// at most 20 hits, the fewest requests an API token may send in one 2 second window, so a page stays quick to read.
import type { Lead, Page, SearchQuery } from '@gimble/server';
import { type CallContext, fail, normalizeName, type Outcome } from '@gimble/server/connector';
import { classify } from './classify.js';
import { leadsOf, vendorLead } from './lead-read.js';
import { entry } from './map/record.js';
import { nextOf, request, viewOf } from './records.js';
import { LeadSearch, type VendorLead } from './vendor/lead.js';

/** The most hits on one page of a lead search. */
const maxHits = 20;

/** The ids of the leads titled exactly as asked. The vendor match ignores case; this does not. */
async function titlesMatching(ctx: CallContext, { value, cursor, pageSize }: SearchQuery) {
  const query = {
    term: value,
    fields: 'title',
    exact_match: 'true',
    limit: String(Math.min(pageSize ?? maxHits, maxHits)),
    ...entry('cursor', cursor),
  };
  const got = await ctx.http.json({ ...request(ctx, 'lead.search', 'leads/search'), query }, LeadSearch, classify);
  if (!got.ok) return got;
  const title = normalizeName(value);
  const items = got.value.value.data?.items ?? [];
  const ids = items.filter(({ item }) => normalizeName(item.title ?? '') === title).map(({ item }) => item.id);
  return { ok: true, value: { ids, next: nextOf(got.value.value.additional_data?.next_cursor) } } as const;
}

/** The leads with the ids given, one call each. A lead deleted since the index found it is left out. */
async function leadsById(ctx: CallContext, ids: readonly string[]): Promise<Outcome<readonly VendorLead[]>> {
  const found: VendorLead[] = [];
  for (const id of ids) {
    const got = await vendorLead(ctx, id);
    if (got.ok) found.push(got.value);
    else if (got.error.code !== 'not_found') return got;
  }
  return { ok: true, value: found };
}

export async function search(ctx: CallContext, query: SearchQuery): Promise<Outcome<Page<Lead>>> {
  if (query.field !== 'name') return fail('unsupported', 'This CRM searches leads by name only.');
  const matched = await titlesMatching(ctx, query);
  if (!matched.ok) return matched;
  const { ids, next } = matched.value;
  if (ids.length === 0) return { ok: true, value: { items: [], ...next } };
  const view = await viewOf(ctx, 'lead');
  if (!view.ok) return view;
  const raw = await leadsById(ctx, ids);
  if (!raw.ok) return raw;
  const read = await leadsOf(ctx, raw.value, view.value);
  return read.ok ? { ok: true, value: { items: read.value, ...next } } : read;
}
