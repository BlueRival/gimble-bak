// The email handlers, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/activities/emails/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/guide
import type { LoggedEmail, LoggedEmailCreate, LoggedEmailUpdate } from '@gimble/server';
import type { FeatureOf, ObjectHandler } from '@gimble/server/connector';
import { readWrite } from './features.js';
import { type Link, linkedRecords } from './links.js';
import { emailCreated, emailLinks, emailOf, emailProperties } from './map/email.js';
import { objectHandler } from './object.js';
import { activityRelinks } from './relink.js';

export const emails: ObjectHandler<LoggedEmail, LoggedEmailCreate, LoggedEmailUpdate> = objectHandler<
  LoggedEmail,
  LoggedEmailCreate,
  LoggedEmailUpdate,
  readonly Link[]
>({
  objectType: 'email',
  path: 'emails',
  modifiedProperty: 'hs_lastmodifieddate',
  links: (ctx, ids) => linkedRecords(ctx, emailLinks, ids),
  read: emailOf,
  properties: emailProperties,
  created: emailCreated,
  relinks: activityRelinks(emailLinks),
});

/** A field written once, when the email is logged. */
const createOnly = { readable: true, writable: 'create_only', requiredOnCreate: false, clearable: false } as const;

/**
 * What emails support. An email links only to contacts, companies and deals. Its time is
 * required, because `hs_timestamp` is. The sender and recipients are written together as the email's headers, so
 * they are given when the email is logged. The recipients are not read back.
 */
export const emailFeatures: FeatureOf<'email'> = {
  modifiedSince: 'best_effort',
  searchFields: [],
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  maxLinks: { user: 0, lead: 0, pipeline: 0, task: 0, call: 0, meeting: 0, note: 0, email: 0 },
  fields: {
    subject: readWrite,
    body: readWrite,
    bodyHtml: readWrite,
    ownerId: readWrite,
    at: { readable: true, writable: 'always', requiredOnCreate: true, clearable: false },
    // HubSpot requires it.
    direction: { ...readWrite, clearable: false },
    from: createOnly,
    to: { ...createOnly, readable: false },
    cc: { ...createOnly, readable: false },
    links: { readable: true, writable: 'always', requiredOnCreate: true, clearable: false },
  },
};
