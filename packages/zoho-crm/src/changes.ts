// Changes, through Zoho's notifications. Written from these pages under
// https://www.zoho.com/crm/developer/docs/api/v8/notifications/
// enable.html (POST /actions/watch: channel_id, events such as "Leads.create" or "users.all", channel_expiry of at most
// a week, and one hour when it is later; token of at most 50 characters, "sent back in the callback"; the body sent to
// notify_url: module, ids, operation, token)
// disable.html (DELETE /actions/watch?channel_ids=)
import { createHash } from 'node:crypto';
import { type ChangeKind, Instant, type ObjectType } from '@gimble/server';
import {
  type CallContext,
  fail,
  type Outcome,
  parseJson,
  sameSecret,
  type StartInput,
  type WatchChanges,
} from '@gimble/server/connector';
import { classify } from './classify.js';
import { instantOf, zohoTime } from './map/time.js';
import { request } from './records.js';
import { Enabled, Notification } from './vendor/notification.js';

const path = 'actions/watch';
/** A week, less five minutes for a clock that is behind Zoho's: an expiry after a week counts as one hour. */
const longestMs = 7 * 24 * 60 * 60 * 1000 - 5 * 60 * 1000;

/** The module of each object, by its API name. */
const modules = new Map<ObjectType, string>([
  ['user', 'users'],
  ['company', 'Accounts'],
  ['contact', 'Contacts'],
  ['lead', 'Leads'],
  ['deal', 'Deals'],
  ['task', 'Tasks'],
  ['call', 'Calls'],
  ['meeting', 'Events'],
]);
const objects = new Map([...modules].map(([objectType, module]) => [module.toLowerCase(), objectType]));

/** The sample names an insert "insert" and the events name it "create". Any other operation is read as an update. */
const operations = new Map<string, ChangeKind>([
  ['insert', 'created'],
  ['create', 'created'],
  ['delete', 'deleted'],
]);

/** A number of 15 digits for a channel. The address holds a random id, so no two channels get the same one. */
function channelOf(address: string): string {
  const start = createHash('sha256').update(address).digest().readUIntBE(0, 6);
  return String(100_000_000_000_000 + start);
}

async function start(ctx: CallContext, input: StartInput): ReturnType<WatchChanges['start']> {
  const channel = channelOf(input.address);
  const asked = new Date(ctx.clock.now() + longestMs).toISOString();
  const value = {
    watch: [
      {
        channel_id: channel,
        events: [...modules]
          .filter(([objectType]) => input.objectTypes.includes(objectType))
          .map(([, module]) => `${module}.all`),
        channel_expiry: zohoTime(asked),
        token: input.secret,
        notify_url: input.address,
        notify_on_related_action: false,
      },
    ],
  };
  const sent = { ...request(ctx, 'watch.create', path), method: 'POST', retrySafe: false } as const;
  const got = await ctx.http.json({ ...sent, body: { kind: 'json', value } }, Enabled, classify);
  if (!got.ok) return got;
  const given = got.value.value.watch.flatMap(({ details }) => details.events.map((one) => one.channel_expiry));
  const [first = asked] = given.flatMap((expiry) => instantOf(expiry) ?? []).sort((a, b) => a.localeCompare(b));
  return { ok: true, value: { endsAt: Instant.parse(first), attributes: { channel } } };
}

async function stop(ctx: CallContext, { attributes }: Parameters<WatchChanges['stop']>[1]): Promise<Outcome<void>> {
  const { channel } = attributes;
  if (channel === undefined) return { ok: true, value: undefined };
  const query = { channel_ids: channel };
  const done = await ctx.http.text({ ...request(ctx, 'watch.delete', path), method: 'DELETE', query }, classify);
  return done.ok ? { ok: true, value: undefined } : done;
}

const unproven = fail('permission_denied', 'This request does not prove that it came from the CRM.');
const unreadable = fail('response_invalid', 'The body of this request is not one the CRM sends.');

/** The proof is in the body, so the body is read first. */
const read: WatchChanges['read'] = ({ body }, { secret }) => {
  const parsed = parseJson(body, Notification);
  if (!parsed.ok) return unreadable;
  const { token, module, ids, operation } = parsed.value;
  if (!sameSecret(token ?? '', secret)) return unproven;
  const objectType = objects.get(module.toLowerCase());
  if (objectType === undefined) return { ok: true, value: [] };
  const change = operations.get(operation) ?? 'updated';
  return { ok: true, value: ids.map((id) => ({ objectType, id, change })) };
};

const kinds: readonly ChangeKind[] = ['created', 'updated', 'deleted'];

export const changes: WatchChanges = {
  proof: 'watch',
  supports: Object.fromEntries([...modules.keys()].map((objectType) => [objectType, kinds])),
  start,
  stop,
  read,
};
