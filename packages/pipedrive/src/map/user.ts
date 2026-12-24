// Pipedrive users to unified users, written from:
// https://developers.pipedrive.com/docs/api/v1/openapi.yaml (GET /users)
import { User } from '@gimble/server';
import type { PipedriveUser } from '../vendor/user.js';
import { entry, filled } from './record.js';
import { v1Instant } from './time.js';

/** The unified user. A user who is not active is an archived user. */
export function userOf(user: PipedriveUser): User {
  const id = String(user.id);
  const email = filled(user.email);
  return User.parse({
    id,
    ...entry('createdAt', v1Instant(user.created)),
    ...entry('updatedAt', v1Instant(user.modified)),
    customFields: {},
    name: filled(user.name) ?? email ?? id,
    ...entry('email', email),
    status: user.active_flag ? 'active' : 'archived',
    ...entry('timeZone', filled(user.timezone_name)),
  });
}
