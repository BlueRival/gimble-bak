// How HubSpot deals become unified deals and back, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/deals/guide (dealname, amount, closedate,
// pipeline, dealstage and hubspot_owner_id)
// https://knowledge.hubspot.com/properties/hubspots-default-deal-properties (the close date is "the day the deal is
// expected to close, or was closed"; the amount is in the currency of the deal)
import { CurrencyCode, Deal, type DealUpdate, Money, type StageOutcome } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import type { VendorRecord } from '../vendor/record.js';
import type { UnifiedProperties } from './fields.js';
import {
  customSent,
  entry,
  instant,
  invalid,
  joinSent,
  metaOf,
  type Properties,
  type Sent,
  text,
  textSent,
  texts,
  type View,
} from './record.js';
import { dayIn, noonOf } from './time.js';

/** The deal property that holds "The name you have given this deal". */
export const dealName = 'dealname';

const textProperties = {
  name: dealName,
  ownerId: 'hubspot_owner_id',
  pipelineId: 'pipeline',
  stageId: 'dealstage',
} as const;

/** The properties an update can empty. */
const cleared: UnifiedProperties = { amount: 'amount', closedate: 'closeDate', hubspot_owner_id: 'ownerId' };

/**
 * The currency of a deal. HubSpot's reference does not give this name, so it is used only when it is among the field
 * definitions of the account. An account with one currency does not have it.
 */
const currencyProperty = 'deal_currency_code';

/** The deal properties that back unified fields, by property name. */
export const dealUnified: UnifiedProperties = {
  ...Object.fromEntries(Object.entries(textProperties).map(([field, name]) => [name, field])),
  ...cleared,
  [currencyProperty]: 'amount',
  createdate: 'createdAt',
  hs_lastmodifieddate: 'updatedAt',
  hs_object_id: 'id',
};

/** What a deal links to, and what each stage of the account means. */
export interface DealLinks {
  readonly companyId?: string;
  readonly contactIds: readonly string[];
  readonly outcomes: ReadonlyMap<string, StageOutcome>;
}

const nothing: DealLinks = { contactIds: [], outcomes: new Map() };

/** The amount, without a currency when the account has several and the deal does not say which. */
function amountOf(properties: Properties, { settings }: View): Money | undefined {
  const own = CurrencyCode.safeParse(properties[currencyProperty]).data;
  const currency = own ?? (settings.multiCurrency === true ? undefined : settings.defaultCurrency);
  return Money.safeParse({ amount: text(properties, 'amount'), ...entry('currency', currency) }).data;
}

/** Where a deal without a pipeline or a stage is. HubSpot puts a deal that names no pipeline in the default one. */
const nowhere = { pipelineId: 'default', stageId: 'none' } as const;

/** The unified deal. One in a stage the account no longer has reads as open. */
export function dealOf(record: VendorRecord, view: View, linked: DealLinks = nothing): Deal {
  const { properties } = record;
  const { outcomes, ...links } = linked;
  const outcome = outcomes.get(properties[textProperties.stageId] ?? '') ?? 'open';
  const closing = text(properties, 'closedate');
  return Deal.parse({
    ...metaOf(record, view),
    name: record.id,
    ...nowhere,
    ...texts(properties, textProperties),
    ...links,
    ...entry('amount', amountOf(properties, view)),
    ...entry('closeDate', dayIn(closing, view.settings.timeZone)),
    ...(outcome === 'open' ? {} : entry('closedAt', instant(closing))),
    outcome,
    status: 'active',
  });
}

function amountSent(amount: DealUpdate['amount'], { definitions, settings }: View): Outcome<Sent> {
  if (amount === undefined) return { ok: true, value: {} };
  const { currency } = amount;
  const value = { amount: amount.amount };
  if (currency === undefined) return { ok: true, value };
  if (definitions.some(({ key }) => key === currencyProperty))
    return { ok: true, value: { ...value, [currencyProperty]: currency } };
  if (currency === settings.defaultCurrency) return { ok: true, value };
  return invalid('amount.currency', 'This CRM account keeps deals in its own currency. Give the amount in that one.');
}

/** The HubSpot properties to send for a create or an update of a deal. Its links are not properties. */
export function dealProperties(changes: DealUpdate, view: View, clear: readonly string[] = []): Outcome<Sent> {
  const { closeDate } = changes;
  const closing = closeDate === undefined ? undefined : noonOf(closeDate, view.settings.timeZone);
  return joinSent(cleared, clear, [
    { ok: true, value: { ...textSent(changes, textProperties), ...entry('closedate', closing) } },
    amountSent(changes.amount, view),
    customSent(changes.customFields, view.settings),
  ]);
}
