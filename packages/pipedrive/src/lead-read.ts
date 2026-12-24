// The reads of leads: a lead, and the persons and organizations it links to. Written from:
// https://developers.pipedrive.com/docs/api/v1/openapi.yaml (GET /leads/{id}: id "in the UUID format")
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET /persons and /organizations: ids "comma separated
// array of up to 100 entity ids")
import type { Lead } from '@gimble/server';
import { type CallContext, fail, type Outcome } from '@gimble/server/connector';
import type { z } from 'zod';
import { classify, messages } from './classify.js';
import { leadIdPattern, leadOf, type Linked } from './map/lead.js';
import type { View } from './map/record.js';
import { pageOf, request } from './records.js';
import { v1Request } from './v1.js';
import { OneLead, type VendorLead } from './vendor/lead.js';
import { Organization } from './vendor/organization.js';
import { Person } from './vendor/person.js';

/** The most leads on one page: the persons of a page are read in one call, which takes up to 100 ids. */
export const maxLeads = 100;

const persons = { path: 'persons', page: pageOf(Person) };
const organizations = { path: 'organizations', page: pageOf(Organization) };

type Id = number | null | undefined;

const idsOf = (ids: readonly Id[]) => [...new Set(ids.flatMap((id) => (id === null || id === undefined ? [] : [id])))];
const at = <T>(found: ReadonlyMap<number, T>, id: Id) => (id === null || id === undefined ? undefined : found.get(id));

/** The records of one kind with the ids given, by id. */
async function byIds<Raw extends { readonly id: number }>(
  ctx: CallContext,
  { path, page }: { readonly path: string; readonly page: z.ZodType<{ readonly data: readonly Raw[] | null }> },
  ids: readonly number[],
): Promise<Outcome<ReadonlyMap<number, Raw>>> {
  if (ids.length === 0) return { ok: true, value: new Map() };
  const sent = { ...request(ctx, 'lead.links', path), query: { ids: ids.join(',') } };
  const got = await ctx.http.json(sent, page, classify);
  if (!got.ok) return got;
  return { ok: true, value: new Map((got.value.value.data ?? []).map((record) => [record.id, record])) };
}

/** The persons and organizations the leads link to, read in one call each, as a lookup by lead. */
async function linksOf(ctx: CallContext, leads: readonly VendorLead[]): Promise<Outcome<(lead: VendorLead) => Linked>> {
  const linkedPersons = await byIds(ctx, persons, idsOf(leads.map(({ person_id: id }) => id)));
  if (!linkedPersons.ok) return linkedPersons;
  const linkedOrganizations = await byIds(ctx, organizations, idsOf(leads.map(({ organization_id: id }) => id)));
  if (!linkedOrganizations.ok) return linkedOrganizations;
  const linked = (lead: VendorLead) => ({
    person: at(linkedPersons.value, lead.person_id),
    organization: at(linkedOrganizations.value, lead.organization_id),
  });
  return { ok: true, value: linked };
}

/** Unified leads, with what their persons and organizations give them. */
export async function leadsOf(
  ctx: CallContext,
  leads: readonly VendorLead[],
  view: View,
): Promise<Outcome<readonly Lead[]>> {
  const links = await linksOf(ctx, leads);
  return links.ok ? { ok: true, value: leads.map((lead) => leadOf(lead, links.value(lead), view)) } : links;
}

/** One unified lead, with what its person and organization give it. */
export async function linkedLead(ctx: CallContext, lead: VendorLead, view: View): Promise<Outcome<Lead>> {
  const links = await linksOf(ctx, [lead]);
  return links.ok ? { ok: true, value: leadOf(lead, links.value(lead), view) } : links;
}

/** The lead as Pipedrive holds it. An id that is not a UUID cannot be a lead, so it is not sent. */
export async function vendorLead(ctx: CallContext, id: string): Promise<Outcome<VendorLead>> {
  if (leadIdPattern.exec(id) === null) return fail('not_found', messages[404]);
  const got = await ctx.http.json(v1Request(ctx, 'lead.get', `leads/${id}`), OneLead, classify);
  return got.ok ? { ok: true, value: got.value.value.data } : got;
}
