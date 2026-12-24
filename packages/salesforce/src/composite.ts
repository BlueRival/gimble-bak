// Several writes in one call that succeeds or fails whole. Written from:
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/resources_composite_composite_post.htm and
// requests_composite.htm (POST composite with allOrNone, collateSubrequests and compositeRequest; each subrequest has
// a method, a url that starts with /services/data/vXX.X/, a referenceId and a body; a later subrequest can name the
// id an earlier one made as @{referenceId.id}; it answers compositeResponse, one result per subrequest, in order)
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/resources_composite_allornone.htm (with
// allOrNone the whole call is rolled back when one subrequest fails)
import type { JsonObject } from '@gimble/server';
import type { CallContext, HttpRequest } from '@gimble/server/connector';
import { z } from 'zod';
import { rest } from './api.js';
import { Created } from './vendor/sobject.js';

/** One write of a composite call. The url is a REST path from the root of the host. */
export type Subrequest = Readonly<{
  method: 'POST' | 'PATCH' | 'DELETE';
  url: string;
  referenceId: string;
  body?: JsonObject;
}>;

/** The reference of the record a composite call writes first. */
export const recordReference = 'record';

/** The id of the record the first subrequest creates, for a later subrequest to name. */
export const createdId = `@{${recordReference}.id}`;

/** One call that sends the subrequests in order, and rolls them all back when one fails. */
export const compositeRequest = (ctx: CallContext, operation: string, subrequests: readonly Subrequest[]) =>
  ({
    method: 'POST',
    url: rest(ctx.credentials, 'composite'),
    operation,
    retrySafe: false,
    auth: 'grant',
    body: { kind: 'json', value: { allOrNone: true, collateSubrequests: false, compositeRequest: subrequests } },
  }) satisfies HttpRequest;

/** The answer of a composite call whose first subrequest created a record. */
export const CompositeCreated = z.looseObject({
  compositeResponse: z.tuple([z.looseObject({ body: Created })], z.looseObject({})),
});
