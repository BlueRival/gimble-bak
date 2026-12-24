// What a connection supports when its account has no leads, written from:
// https://developers.hubspot.com/docs/apps/developer-platform/build-apps/authentication/scopes (leads need a paid plan)
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/leads/get-leads
import type { ErrorCode } from '@gimble/server';
import type { CallContext, FeatureOf, HttpRequest, ObjectFeatures, Outcome } from '@gimble/server/connector';
import { objectsUrl } from './api.js';
import { classify } from './classify.js';
import { RecordPage } from './vendor/record.js';

const oneLead: HttpRequest = {
  method: 'GET',
  url: objectsUrl('leads'),
  operation: 'lead.list',
  query: { limit: '1' },
  retrySafe: true,
  auth: 'grant',
};

/**
 * The answers that say this account has no leads to link to. HubSpot documents 403 for a missing scope, and does not
 * say how it answers an account without leads, so every refusal of this plain request counts.
 */
const refusals: ReadonlySet<ErrorCode> = new Set(['permission_denied', 'not_found', 'validation_failed', 'rejected']);

const noLeads = <F extends Pick<FeatureOf<'note'>, 'maxLinks'>>(feature: F): F => ({
  ...feature,
  maxLinks: { ...feature.maxLinks, lead: 0 },
});

function withoutLeadLinks({ note, task, call, meeting, ...others }: ObjectFeatures): ObjectFeatures {
  return {
    ...others,
    ...(note && { note: noLeads(note) }),
    ...(task && { task: noLeads(task) }),
    ...(call && { call: noLeads(call) }),
    ...(meeting && { meeting: noLeads(meeting) }),
  };
}

/** The features of a connection: activities link to leads only when the connection can read leads. */
export async function withLeadLinks(ctx: CallContext, features: ObjectFeatures): Promise<Outcome<ObjectFeatures>> {
  const got = await ctx.http.json(oneLead, RecordPage, classify);
  if (got.ok) return { ok: true, value: features };
  return refusals.has(got.error.code) ? { ok: true, value: withoutLeadLinks(features) } : got;
}
