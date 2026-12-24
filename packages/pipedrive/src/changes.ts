// Changes, through Pipedrive's version 2 webhooks. Written from:
// https://developers.pipedrive.com/docs/api/v1/openapi.yaml (POST /webhooks: subscription_url, event_action,
// event_object, name, http_auth_user, http_auth_password, version; DELETE /webhooks/{id})
// https://pipedrive.readme.io/docs/guide-for-webhooks-v2 (a webhook is about one object or all; at most 40 for each
// user; one that fails for 3 days is deleted)
import type { ChangeKind } from '@gimble/server';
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
import { changesOf, entitiesOf } from './map/event.js';
import { v1Request } from './v1.js';
import { CreatedWebhook, VendorEvent } from './vendor/event.js';

const path = 'webhooks';
/** The name Pipedrive shows in the list of webhooks, and the user name it sends with the secret. */
const name = 'gimble';

async function subscribe(ctx: CallContext, entity: string, input: StartInput): Promise<Outcome<string>> {
  const value = {
    subscription_url: input.address,
    event_action: '*',
    event_object: entity,
    name,
    version: '2.0',
    http_auth_user: name,
    http_auth_password: input.secret,
  };
  const sent = { ...v1Request(ctx, 'webhook.create', path), method: 'POST', retrySafe: false } as const;
  const got = await ctx.http.json({ ...sent, body: { kind: 'json', value } }, CreatedWebhook, classify);
  return got.ok ? { ok: true, value: got.value.value.data.id } : got;
}

/** Deletes webhooks. One that is gone already counts as deleted. It tries each one, and gives the first failure. */
async function unsubscribe(ctx: CallContext, ids: readonly string[]): Promise<Outcome<void>> {
  let failure: Outcome<void> | undefined;
  for (const id of ids) {
    const sent = { ...v1Request(ctx, 'webhook.delete', `${path}/${id}`), method: 'DELETE' } as const;
    const done = await ctx.http.text(sent, classify);
    if (!done.ok && done.error.code !== 'not_found') failure ??= done;
  }
  return failure ?? { ok: true, value: undefined };
}

async function start(ctx: CallContext, input: StartInput): ReturnType<WatchChanges['start']> {
  const entities = new Set(input.objectTypes.flatMap((objectType) => entitiesOf[objectType]));
  const ids: string[] = [];
  for (const entity of entities) {
    const made = await subscribe(ctx, entity, input);
    if (!made.ok) {
      await unsubscribe(ctx, ids);
      return made;
    }
    ids.push(made.value);
  }
  return { ok: true, value: { attributes: { webhooks: ids.join(',') } } };
}

const unproven = fail('permission_denied', 'This request does not prove that it came from the CRM.');
const unreadable = fail('response_invalid', 'The body of this request is not one the CRM sends.');

const read: WatchChanges['read'] = ({ headers, body }, { secret }) => {
  const expected = `Basic ${Buffer.from(`${name}:${secret}`).toString('base64')}`;
  if (!sameSecret(headers['authorization'] ?? '', expected)) return unproven;
  const event = parseJson(body, VendorEvent);
  return event.ok ? { ok: true, value: changesOf(event.value) } : unreadable;
};

const plain: readonly ChangeKind[] = ['created', 'updated', 'deleted'];
/** Pipedrive merges companies, contacts and deals. */
const merging: readonly ChangeKind[] = [...plain, 'merged'];

export const changes: WatchChanges = {
  proof: 'watch',
  supports: {
    user: plain,
    company: merging,
    contact: merging,
    deal: merging,
    lead: plain,
    pipeline: plain,
    task: plain,
    call: plain,
    meeting: plain,
    note: plain,
  },
  start,
  stop: (ctx, { attributes }) => unsubscribe(ctx, (attributes['webhooks'] ?? '').split(',').filter(Boolean)),
  read,
};
