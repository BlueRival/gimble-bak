// Emails as unified emails, which can only be read. Written from:
// reference/entities/email
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import type { LoggedEmail, LoggedEmailCreate, LoggedEmailUpdate } from '@gimble/server';
import type { FeatureOf, ObjectHandler } from '@gimble/server/connector';
import { maxLinks, readOnly, unreadable } from './features.js';
import { emailOf } from './map/email.js';
import { recordHandlers } from './records.js';
import { partiesOf } from './vendor/party.js';

const { list, get } = recordHandlers<LoggedEmail, never>({
  objectType: 'email',
  read: emailOf,
  sent: () => ({ ok: true, value: {} }),
  columns: [
    'subject',
    'description',
    'directioncode',
    'senton',
    'sender',
    '_regardingobjectid_value',
    '_ownerid_value',
  ],
  expand: partiesOf('email'),
  fields: false,
});

export const emails: ObjectHandler<LoggedEmail, LoggedEmailCreate, LoggedEmailUpdate> = { list, get };

export const emailFeatures: FeatureOf<'email'> = {
  modifiedSince: 'reliable',
  searchFields: [],
  customFields: false,
  optimisticConcurrency: false,
  maxLinks,
  fields: {
    subject: readOnly,
    body: unreadable,
    bodyHtml: readOnly,
    ownerId: readOnly,
    at: readOnly,
    direction: readOnly,
    from: readOnly,
    to: readOnly,
    cc: readOnly,
    links: readOnly,
  },
};
