// The conversion of a lead into a deal, written from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (POST /leads/{id}/convert/deal: stage_id, and pipeline_id
// "ignored if stage_id is provided"; "If the conversion is successful, the lead is marked as deleted"; GET
// /leads/{id}/convert/status/{conversion_id})
// https://developers.pipedrive.com/docs/api/v1/openapi.yaml (PATCH /leads/{id}: title, owner_id, person_id,
// organization_id, and expected_close_date, "The date of when the deal which will be created from the lead is
// expected to be closed")
// A conversion makes a deal from the lead as it stands, so the lead is first set to what the deal should have.
import { type JsonObject, type LeadConvert, type LeadConvertResult, RemoteId } from '@gimble/server';
import { type CallContext, fail, type Outcome, pollJob } from '@gimble/server/connector';
import { classify } from './classify.js';
import { vendorLead } from './lead-read.js';
import { entry, idPart, invalid, joinParts, type Part } from './map/record.js';
import { closedStageOf } from './map/stage.js';
import { request } from './records.js';
import { v1Request } from './v1.js';
import { ConversionStarted, ConversionStatus, OneLead, type VendorLead } from './vendor/lead.js';

const converted = fail('rejected', 'The lead was converted already. Read it to find its deal.');
const notConverted = fail(
  'rejected',
  'The CRM did not convert the lead. Read the lead to see its state, then try again.',
);

/** The id of the person the deal is to have. */
function contactOf(current: VendorLead, contact: LeadConvert['contact']): Outcome<string> {
  if (contact.mode === 'existing') return { ok: true, value: contact.id };
  const id = current.person_id;
  if (id === null || id === undefined) return invalid('contact.mode', 'The lead has no person. Give an existing one.');
  return { ok: true, value: String(id) };
}

/** The id of the organization the deal is to have, or undefined for none. */
function companyOf(current: VendorLead, company: LeadConvert['company']): Outcome<string | undefined> {
  if (company.mode === 'existing') return { ok: true, value: company.id };
  if (company.mode === 'none') return { ok: true, value: undefined };
  // Every other mode is a compile error here, so a new mode cannot fall through to the linked organization.
  company satisfies { readonly mode: 'create' };
  const id = current.organization_id;
  if (id !== null && id !== undefined) return { ok: true, value: String(id) };
  return invalid('company.mode', 'The lead has no organization. Give an existing one, or none.');
}

/** The stage or the pipeline the deal goes to. A conversion makes an open deal. */
function placePart({ stageId, pipelineId }: Pick<NonNullable<LeadConvert['deal']>, 'stageId' | 'pipelineId'>): Part {
  if (stageId === undefined) return idPart('deal.pipelineId', 'pipeline_id', pipelineId);
  if (closedStageOf(stageId) !== undefined) return invalid('deal.stageId', 'A lead converts into an open deal.');
  return idPart('deal.stageId', 'stage_id', stageId);
}

interface Plan {
  readonly result: Omit<LeadConvertResult, 'dealId'>;
  /** The changes the lead needs before it converts. */
  readonly changes: JsonObject;
  readonly place: JsonObject;
}

/** What the conversion sends, checked before any change. */
function planOf(current: VendorLead, input: LeadConvert): Outcome<Plan> {
  const { deal } = input;
  const contactId = contactOf(current, input.contact);
  if (!contactId.ok) return contactId;
  const companyId = companyOf(current, input.company);
  if (!companyId.ok) return companyId;
  const wanted = joinParts({ organization_id: null }, [
    { ok: true, value: entry('title', deal?.name) },
    idPart('contact.id', 'person_id', contactId.value),
    idPart('company.id', 'organization_id', companyId.value),
    idPart('ownerId', 'owner_id', input.ownerId),
    { ok: true, value: entry('expected_close_date', deal?.closeDate) },
  ]);
  if (!wanted.ok) return wanted;
  const place = placePart(deal ?? {});
  if (!place.ok) return place;
  const changes = Object.entries(wanted.value).filter(([key, value]) => (current[key] ?? null) !== value);
  const result = { contactId: RemoteId.parse(contactId.value), ...entry('companyId', companyId.value) };
  return { ok: true, value: { result, changes: Object.fromEntries(changes), place: place.value } };
}

async function changeLead(ctx: CallContext, id: string, changes: JsonObject): Promise<Outcome<void>> {
  if (Object.keys(changes).length === 0) return { ok: true, value: undefined };
  const sent = { ...v1Request(ctx, 'lead.convert', `leads/${id}`), method: 'PATCH' as const };
  const got = await ctx.http.json({ ...sent, body: { kind: 'json', value: changes } }, OneLead, classify);
  return got.ok ? { ok: true, value: undefined } : got;
}

async function startConversion(ctx: CallContext, id: string, place: JsonObject): Promise<Outcome<string>> {
  const sent = { ...request(ctx, 'lead.convert', `leads/${id}/convert/deal`), method: 'POST' as const };
  const body = { kind: 'json' as const, value: place };
  const got = await ctx.http.json({ ...sent, retrySafe: false, body }, ConversionStarted, classify);
  return got.ok ? { ok: true, value: got.value.value.data.conversion_id } : got;
}

/** The deal of a finished conversion, or undefined while it runs. */
async function dealOf(ctx: CallContext, id: string, conversion: string) {
  const sent = request(ctx, 'lead.convert', `leads/${id}/convert/status/${conversion}`);
  const got = await ctx.http.json(sent, ConversionStatus, classify);
  if (!got.ok) return got;
  const { status, deal_id: dealId } = got.value.value.data;
  if (status === 'failed' || status === 'rejected') return notConverted;
  const finished = status === 'completed' && dealId !== null && dealId !== undefined;
  return { ok: true, value: finished ? { dealId: RemoteId.parse(String(dealId)) } : undefined } as const;
}

/** Sets the lead to what the deal should have, converts it, and waits for the deal. */
export async function convert(ctx: CallContext, id: RemoteId, input: LeadConvert): Promise<Outcome<LeadConvertResult>> {
  const current = await vendorLead(ctx, id);
  if (!current.ok) return current;
  if (current.value.deal_id !== null && current.value.deal_id !== undefined) return converted;
  const plan = planOf(current.value, input);
  if (!plan.ok) return plan;
  const changed = await changeLead(ctx, id, plan.value.changes);
  if (!changed.ok) return changed;
  const conversion = await startConversion(ctx, id, plan.value.place);
  if (!conversion.ok) return conversion;
  const deal = await pollJob(ctx, () => dealOf(ctx, id, conversion.value));
  return deal.ok ? { ok: true, value: { ...plan.value.result, dealId: deal.value.dealId } } : deal;
}
