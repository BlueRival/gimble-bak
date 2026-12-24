// Users can only be listed. Written from this section of https://developers.freshworks.com/crm/api/:
// #admin_configuration (selector/owners: all users, each with an id and a name)
import { type Page, User } from '@gimble/server';
import type { CallContext, FeatureOf, ObjectHandler, Outcome } from '@gimble/server/connector';
import { readOnly, unreadable } from './features.js';
import { answerOf, request } from './request.js';
import { type Owner, Owners } from './vendor/config.js';

export const userOf = ({ id, display_name: shown, name }: Owner): User =>
  User.parse({
    id,
    customFields: {},
    name: [shown, name].find((each) => each && each.trim() !== '') ?? id,
    status: 'active',
  });

async function list(ctx: CallContext): Promise<Outcome<Page<User>>> {
  const got = await answerOf(ctx, request(ctx, 'user.list', 'selector/owners'), Owners);
  return got.ok ? { ok: true, value: { items: got.value.users.map(userOf) } } : got;
}

export const users = { list } satisfies ObjectHandler<User, never, never>;

export const userFeatures: FeatureOf<'user'> = {
  modifiedSince: 'none',
  searchFields: [],
  customFields: false,
  optimisticConcurrency: false,
  fields: {
    name: readOnly,
    firstName: unreadable,
    lastName: unreadable,
    email: unreadable,
    status: readOnly,
    timeZone: unreadable,
  },
};
