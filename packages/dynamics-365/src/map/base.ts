// The columns every table has, written from:
// reference/entities/account (createdon, modifiedon, ownerid: a user or a team)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import { tables } from '../tables.js';
import type { Row } from '../vendor/record.js';
import type { UnifiedFields } from './fields.js';
import { fieldLinkSent } from './links.js';
import { entry, linkedId, linkedType, readCustom, text, type View } from './record.js';
import { instantOf } from './time.js';

export const baseUnified: UnifiedFields = { createdon: 'createdAt', modifiedon: 'updatedAt', ownerid: 'ownerId' };

/** What every record holds. A record of a team has no owner, since a team is no user. */
export const baseOf = (record: Row, view: View) => ({
  id: record.id,
  ...entry('createdAt', instantOf(text(record, 'createdon'))),
  ...entry('updatedAt', instantOf(text(record, 'modifiedon'))),
  ...entry('version', text(record, '@odata.etag')),
  customFields: readCustom(record, view),
  ...entry('ownerId', linkedType(record, 'ownerid') === 'user' ? linkedId(record, 'ownerid') : undefined),
});

export const ownerSent = (ownerId: string | undefined) =>
  fieldLinkSent('ownerId', 'ownerid', { table: tables.user, id: ownerId });
