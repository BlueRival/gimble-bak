// Changes, through webhooks: one service endpoint for each watch, one step for each table and message. Written from:
// use-webhooks (what is sent; "ParentContext, InputParameters ..." are left out of a large body, the fields read here
// are not)
// register-web-hook (contract 8; the option WebhookKey: a query string with `code` as the key)
// reference/entities/serviceendpoint (contract 8 Webhook, authtype 4 Webhook Key, connectionmode 1 Normal)
// reference/entities/sdkmessageprocessingstep (mode 1 Asynchronous, stage 40 Post-operation, supporteddeployment 0
// Server Only; the names of the lookups; deleting a service endpoint deletes its steps)
// reference/entities/sdkmessagefilter
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import { type ChangeKind, Instant, type JsonObject, type ObjectType } from '@gimble/server';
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
import { request, selectAll, sending } from './query.js';
import { tables } from './tables.js';
import { MessageFilter, VendorEvent } from './vendor/event.js';
import { rowOf } from './vendor/record.js';

const messages = new Map<string, ChangeKind>([
  ['Create', 'created'],
  ['Update', 'updated'],
  ['Delete', 'deleted'],
]);
const every = [...messages.values()];

const objectTypes = ['user', 'company', 'contact', 'lead', 'deal', 'task', 'call', 'meeting', 'email', 'note'] as const;
/** A user is disabled and not deleted. */
const kindsOf = (objectType: ObjectType) =>
  objectType === 'user' ? every.filter((kind) => kind !== 'deleted') : every;
const objects = new Map<string, ObjectType>(objectTypes.map((objectType) => [tables[objectType].name, objectType]));

const oneOf = (column: string, values: readonly string[]) =>
  `(${values.map((value) => `${column} eq '${value}'`).join(' or ')})`;

/** The messages to watch, which the environment must have for every table. */
async function filtersFor(ctx: CallContext, wanted: StartInput['objectTypes']) {
  const watched = objectTypes.filter((objectType) => wanted.includes(objectType));
  const names = watched.map((objectType) => tables[objectType].name);
  const query = {
    $select: 'primaryobjecttypecode',
    $expand: 'sdkmessageid($select=name)',
    $filter: `${oneOf('primaryobjecttypecode', names)} and ${oneOf('sdkmessageid/name', [...messages.keys()])}`,
  };
  const got = await selectAll(ctx, { operation: 'watch.messages', set: 'sdkmessagefilters', query }, MessageFilter);
  if (!got.ok) return got;
  const byName = new Map(
    got.value.map((one) => [`${one.primaryobjecttypecode} ${messages.get(one.sdkmessageid.name) ?? ''}`, one]),
  );
  const found = watched.flatMap((objectType) =>
    kindsOf(objectType).map((kind) => byName.get(`${tables[objectType].name} ${kind}`)),
  );
  const value = found.filter((one) => one !== undefined);
  if (value.length === found.length) return { ok: true, value } as const;
  return fail('rejected', 'This CRM account cannot report changes of one of these objects.');
}

/** Makes a row, and gives its id. */
async function make(ctx: CallContext, set: string, body: JsonObject): Promise<Outcome<string>> {
  const base = { ...request(ctx, 'watch.create', set), headers: { prefer: 'return=representation' } };
  const key = set.slice(0, -1);
  const made = await ctx.http.json(sending(base, 'POST', body), rowOf(`${key}id`), classify);
  return made.ok ? { ok: true, value: made.value.value.id } : made;
}

const stepFor = (endpoint: string, { sdkmessagefilterid, primaryobjecttypecode, sdkmessageid }: MessageFilter) => ({
  name: `gimble: ${sdkmessageid.name} of ${primaryobjecttypecode}`,
  mode: 1,
  stage: 40,
  rank: 1,
  supporteddeployment: 0,
  asyncautodelete: true,
  'eventhandler_serviceendpoint@odata.bind': `/serviceendpoints(${endpoint})`,
  'sdkmessageid@odata.bind': `/sdkmessages(${sdkmessageid.sdkmessageid})`,
  'sdkmessagefilterid@odata.bind': `/sdkmessagefilters(${sdkmessagefilterid})`,
});

async function remove(ctx: CallContext, endpoint: string): Promise<Outcome<void>> {
  const sent = { ...request(ctx, 'watch.delete', `serviceendpoints(${endpoint})`), method: 'DELETE' } as const;
  const done = await ctx.http.text(sent, classify);
  return done.ok ? { ok: true, value: undefined } : done;
}

async function start(ctx: CallContext, input: StartInput): ReturnType<WatchChanges['start']> {
  const filters = await filtersFor(ctx, input.objectTypes);
  if (!filters.ok) return filters;
  const own = { name: 'gimble', contract: 8, connectionmode: 1, url: input.address, authtype: 4 };
  const endpoint = await make(ctx, 'serviceendpoints', { ...own, authvalue: input.secret });
  if (!endpoint.ok) return endpoint;
  for (const filter of filters.value) {
    // One at a time, so that a refusal stops the rest.
    const step = await make(ctx, 'sdkmessageprocessingsteps', stepFor(endpoint.value, filter));
    if (!step.ok) {
      await remove(ctx, endpoint.value);
      return step;
    }
  }
  return { ok: true, value: { attributes: { endpoint: endpoint.value } } };
}

async function stop(ctx: CallContext, { attributes }: Parameters<WatchChanges['stop']>[1]): Promise<Outcome<void>> {
  const { endpoint } = attributes;
  return endpoint === undefined ? { ok: true, value: undefined } : remove(ctx, endpoint);
}

const unproven = fail('permission_denied', 'This request does not prove that it came from the CRM.');
const unreadable = fail('response_invalid', 'The body of this request is not one the CRM sends.');

/** The time in a date such as `/Date(1506409448000-0700)/`, absent when it is not one. */
function timeOf(date: string | null | undefined) {
  const time = new Date(Number(/^\/Date\((\d+)(?:[+-]\d{4})?\)\/$/.exec(date ?? '')?.[1]));
  const at = Instant.safeParse(Number.isNaN(time.getTime()) ? '' : time.toISOString());
  return at.success ? { at: at.data } : {};
}

const read: WatchChanges['read'] = ({ url, body }, { secret }) => {
  if (!sameSecret(new URL(url).searchParams.get('code') ?? '', secret)) return unproven;
  const event = parseJson(body, VendorEvent);
  if (!event.ok) return unreadable;
  const { MessageName, PrimaryEntityName, PrimaryEntityId, OrganizationId, OperationCreatedOn } = event.value;
  const [objectType, change] = [objects.get(PrimaryEntityName), messages.get(MessageName)];
  if (objectType === undefined || change === undefined) return { ok: true, value: [] };
  const [tenantId, id] = [OrganizationId.toLowerCase(), PrimaryEntityId.toLowerCase()];
  return { ok: true, value: [{ tenantId, objectType, id, change, ...timeOf(OperationCreatedOn) }] };
};

export const changes: WatchChanges = {
  proof: 'watch',
  supports: Object.fromEntries(objectTypes.map((objectType) => [objectType, kindsOf(objectType)])),
  start,
  stop,
  read,
};
