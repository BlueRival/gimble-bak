// The conversion of a lead, written from:
// https://learn.microsoft.com/en-us/previous-versions/dynamicscrm-2016/developers-guide/mt491164(v=crm.8)
// (QualifyLead, on the lead: CreateAccount, CreateContact, CreateOpportunity, Status,
// OpportunityCustomerId; it returns the records it made)
// https://learn.microsoft.com/en-us/dynamics365/developer/reference/entities/lead (parentcontactid and
// parentaccountid; statuscode 3 is qualified)
// An existing contact or company is set on the lead first. The name, date, owner and stage of the deal are set after.
import type { JsonObject, LeadConvert, LeadConvertResult, RecordRef, RemoteId } from '@gimble/server';
import { type CallContext, fail, type Outcome } from '@gimble/server/connector';
import { z } from 'zod';
import { namespace } from './api.js';
import { classify } from './classify.js';
import { changeDeal, placed } from './deal.js';
import { ownerSent } from './map/base.js';
import { fieldLinkSent } from './map/links.js';
import { entry, joinParts } from './map/record.js';
import { request, sending } from './query.js';
import { notFound, patch } from './records.js';
import { tables } from './tables.js';
import { guid, Id } from './vendor/record.js';

const operation = 'lead.convert';
const qualified = 3;

const Made = z.looseObject({
  value: z.array(z.looseObject({ accountid: Id.nullish(), contactid: Id.nullish(), opportunityid: Id.nullish() })),
});

const existing = (target: LeadConvert['contact'] | LeadConvert['company']) =>
  target.mode === 'existing' ? target.id : undefined;

/** Sets the existing records on the lead, when there are any. */
async function prepare(ctx: CallContext, id: RemoteId, { contact, company }: LeadConvert): Promise<Outcome<void>> {
  const body = joinParts([
    fieldLinkSent('contact.id', 'parentcontactid', { table: tables.contact, id: existing(contact) }),
    fieldLinkSent('company.id', 'parentaccountid', { table: tables.company, id: existing(company) }),
  ]);
  if (!body.ok) return body;
  if (Object.keys(body.value).length === 0) return { ok: true, value: undefined };
  return patch(request(ctx, operation, `leads(${id})`), ctx, { body: body.value });
}

/** The first id of each kind among the records the vendor made. An opportunity also names its account and contact. */
function idsOf(rows: z.infer<typeof Made>['value'], input: LeadConvert) {
  const deal = rows.find((row) => row.opportunityid)?.opportunityid ?? undefined;
  const others = rows.filter((row) => !row.opportunityid);
  const contact = others.find((row) => row.contactid)?.contactid ?? existing(input.contact);
  const company = others.find((row) => row.accountid && !row.contactid)?.accountid ?? existing(input.company);
  return { contact, company, deal };
}

async function qualify(ctx: CallContext, id: RemoteId, input: LeadConvert) {
  const body: JsonObject = {
    CreateAccount: input.company.mode === 'create',
    CreateContact: input.contact.mode === 'create',
    CreateOpportunity: input.deal !== undefined,
    Status: qualified,
  };
  const target = request(ctx, operation, `leads(${id})/${namespace}.QualifyLead`);
  const got = await ctx.http.json(sending(target, 'POST', body), Made, classify);
  return got.ok ? ({ ok: true, value: idsOf(got.value.value.value, input) } as const) : got;
}

/** Gives the new deal what the action does not take. */
async function finishDeal(ctx: CallContext, id: RemoteId, input: LeadConvert): Promise<Outcome<void>> {
  const { name, closeDate, pipelineId, stageId } = input.deal ?? {};
  const changes = { ...entry('name', name), ...entry('closeDate', closeDate), ...entry('ownerId', input.ownerId) };
  const changed = await changeDeal(ctx, id, { changes, clear: [] });
  if (!changed.ok) return changed;
  return placed(ctx, operation, { id, place: { ...entry('pipelineId', pipelineId), ...entry('stageId', stageId) } });
}

/** Gives the records the conversion made to the owner it names. */
async function assign(ctx: CallContext, made: readonly RecordRef[], ownerId: RemoteId): Promise<Outcome<void>> {
  const body = ownerSent(ownerId);
  if (!body.ok) return body;
  for (const { objectType, id } of made) {
    const { set } = objectType === 'contact' ? tables.contact : tables.company;
    const done = await patch(request(ctx, operation, `${set}(${id})`), ctx, { body: body.value });
    if (!done.ok) return done;
  }
  return { ok: true, value: undefined };
}

type Ids = ReturnType<typeof idsOf>;

/** The records the vendor made, without the ones that existed. */
const madeOf = ({ contact, company, deal }: Ids, input: LeadConvert): readonly RecordRef[] => [
  ...(contact !== undefined && input.contact.mode === 'create'
    ? [{ objectType: 'contact', id: contact } as const]
    : []),
  ...(company !== undefined && input.company.mode === 'create'
    ? [{ objectType: 'company', id: company } as const]
    : []),
  ...(deal === undefined ? [] : [{ objectType: 'deal', id: deal } as const]),
];

async function finish(ctx: CallContext, ids: Ids, input: LeadConvert): Promise<Outcome<void>> {
  const people = madeOf(ids, input).filter(({ objectType }) => objectType !== 'deal');
  const given = input.ownerId === undefined ? undefined : await assign(ctx, people, input.ownerId);
  if (given?.ok === false) return given;
  return ids.deal === undefined ? { ok: true, value: undefined } : finishDeal(ctx, ids.deal, input);
}

export async function convertLead(
  ctx: CallContext,
  id: RemoteId,
  input: LeadConvert,
): Promise<Outcome<LeadConvertResult>> {
  if (!guid.test(id)) return notFound();
  const ready = await prepare(ctx, id, input);
  if (!ready.ok) return ready;
  const done = await qualify(ctx, id, input);
  if (!done.ok) return done;
  const { contact, company, deal } = done.value;
  const partial = madeOf(done.value, input);
  if (contact === undefined)
    return fail('response_invalid', 'The CRM did not name the contact of this lead.', { partial });
  const finished = await finish(ctx, done.value, input);
  if (!finished.ok) return { ...finished, error: { ...finished.error, partial } };
  return { ok: true, value: { contactId: contact, ...entry('companyId', company), ...entry('dealId', deal) } };
}
