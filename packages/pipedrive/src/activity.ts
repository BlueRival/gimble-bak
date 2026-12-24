// The task, call and meeting handlers: Pipedrive keeps all three as activities, told apart by their type. Written
// from https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET, POST /activities: no filter by type,
// include_fields "attendees"; GET, PATCH, DELETE /activities/{id}: a delete "marks an activity as deleted. After 30
// days, the activity will be permanently deleted", is_deleted).
// A list keeps only the activities of its own kind, so a page can hold fewer records than asked for, or none.
import type { Call, CallCreate, CallUpdate, JsonObject, ListQuery, Meeting, MeetingCreate } from '@gimble/server';
import type { MeetingUpdate, Page, RemoteId, Task, TaskCreate, TaskUpdate } from '@gimble/server';
import { type CallContext, fail, type FeatureOf, type ObjectHandler, type Outcome } from '@gimble/server/connector';
import { classify, messages } from './classify.js';
import { readOnly, readWrite, unreadable } from './features.js';
import { type ActivityKind, type Edit, kindOf } from './map/activity.js';
import { callOf, callSent } from './map/call.js';
import { meetingOf, meetingSent } from './map/meeting.js';
import type { View } from './map/record.js';
import { taskOf, taskSent } from './map/task.js';
import { changedSince, listQuery, nextOf, numeric, oneOf, pageOf, type Readable, reader } from './records.js';
import { request, viewOf } from './records.js';
import { VendorActivity } from './vendor/activity.js';

/** One kind of activity: how it becomes a unified record and back. */
interface Kind<Unified, Changes> {
  readonly objectType: ActivityKind;
  readonly read: (raw: VendorActivity, view: View) => Unified;
  readonly sent: (changes: Changes, view: View, edit: Edit<Unified>) => Outcome<JsonObject>;
}

const one = oneOf(VendorActivity);
const page = pageOf(VendorActivity);
const path = 'activities';
/** Pipedrive returns the attendees of an activity only when asked. */
const withAttendees = { include_fields: 'attendees' };

const ofKind = (objectType: ActivityKind) => (activity: VendorActivity) =>
  kindOf(activity.type) === objectType && activity.is_deleted !== true;

async function list<Unified extends Readable, Changes>(
  kind: Kind<Unified, Changes>,
  ctx: CallContext,
  query: ListQuery,
): Promise<Outcome<Page<Unified>>> {
  const view = await viewOf(ctx, kind.objectType);
  if (!view.ok) return view;
  const sent = { ...request(ctx, `${kind.objectType}.list`, path), query: { ...listQuery(query), ...withAttendees } };
  const got = await ctx.http.json(sent, page, classify);
  if (!got.ok) return got;
  const { data, additional_data: more } = got.value.value;
  const items = (data ?? [])
    .filter(ofKind(kind.objectType))
    .map(reader(kind.read, view.value, query.fields))
    .filter(changedSince(query.modifiedSince));
  return { ok: true, value: { items, ...nextOf(more?.next_cursor) } };
}

/** The activity with this id when it is of this kind and not deleted; otherwise `not_found`. */
async function fetched(ctx: CallContext, objectType: ActivityKind, id: RemoteId): Promise<Outcome<VendorActivity>> {
  if (numeric.exec(id) === null) return fail('not_found', messages[404]);
  const sent = { ...request(ctx, `${objectType}.get`, `${path}/${id}`), query: withAttendees };
  const got = await ctx.http.json(sent, one, classify);
  if (!got.ok) return got;
  const activity = got.value.value.data;
  return ofKind(objectType)(activity) ? { ok: true, value: activity } : fail('not_found', messages[404]);
}

interface Current<Unified> {
  readonly current?: Unified;
  /** What the answer to an update leaves out unless the update wrote it. */
  readonly kept?: Pick<VendorActivity, 'attendees'>;
}

/** The activity as it is before an update, read so the update can check its kind and keep what it leaves out. */
async function currentOf<Unified, Changes>(
  kind: Kind<Unified, Changes>,
  ctx: CallContext,
  { id, view }: { readonly id: RemoteId | undefined; readonly view: View },
): Promise<Outcome<Current<Unified>>> {
  if (id === undefined) return { ok: true, value: {} };
  const got = await fetched(ctx, kind.objectType, id);
  if (!got.ok) return got;
  const { attendees } = got.value;
  return { ok: true, value: { current: kind.read(got.value, view), kept: { attendees } } };
}

/** The request of a create (no `id`) or an update, with its body. */
function writeOf(ctx: CallContext, objectType: ActivityKind, { id, body }: { id?: RemoteId; body: JsonObject }) {
  if (id === undefined) {
    const sent = { ...request(ctx, `${objectType}.create`, path), method: 'POST', retrySafe: false } as const;
    return { ...sent, body: { kind: 'json', value: { type: objectType, ...body } } } as const;
  }
  const sent = { ...request(ctx, `${objectType}.update`, `${path}/${id}`), method: 'PATCH' } as const;
  return { ...sent, body: { kind: 'json', value: body } } as const;
}

/** Sends a create (no `id`) or an update, and reads back the activity Pipedrive returns. */
async function write<Unified, Changes>(
  kind: Kind<Unified, Changes>,
  ctx: CallContext,
  edit: { readonly id?: RemoteId; readonly changes: Changes; readonly clear: readonly string[] },
): Promise<Outcome<Unified>> {
  const view = await viewOf(ctx, kind.objectType);
  if (!view.ok) return view;
  const current = await currentOf(kind, ctx, { id: edit.id, view: view.value });
  if (!current.ok) return current;
  const { kept, ...before } = current.value;
  const changed = { clear: edit.clear, ...before };
  const body = kind.sent(edit.changes, view.value, changed);
  if (!body.ok) return body;
  const sent = writeOf(ctx, kind.objectType, { ...(edit.id === undefined ? {} : { id: edit.id }), body: body.value });
  const got = await ctx.http.json(sent, one, classify);
  return got.ok ? { ok: true, value: kind.read({ ...kept, ...got.value.value.data }, view.value) } : got;
}

async function remove(ctx: CallContext, objectType: ActivityKind, id: RemoteId): Promise<Outcome<void>> {
  const found = await fetched(ctx, objectType, id);
  if (!found.ok) return found;
  const sent = { ...request(ctx, `${objectType}.delete`, `${path}/${id}`), method: 'DELETE' } as const;
  const done = await ctx.http.text(sent, classify);
  return done.ok ? { ok: true, value: undefined } : done;
}

function handlers<Unified extends Readable, Created extends Changes, Changes>(
  kind: Kind<Unified, Changes>,
): ObjectHandler<Unified, Created, Changes> {
  return {
    list: (ctx, query) => list(kind, ctx, query),
    get: async (ctx, id, { fields }) => {
      const view = await viewOf(ctx, kind.objectType);
      if (!view.ok) return view;
      const got = await fetched(ctx, kind.objectType, id);
      return got.ok ? { ok: true, value: reader(kind.read, view.value, fields)(got.value) } : got;
    },
    create: (ctx, changes) => write(kind, ctx, { changes, clear: [] }),
    update: (ctx, id, { changes, options }) => write(kind, ctx, { id, changes, clear: options.clear ?? [] }),
    delete: (ctx, id) => remove(ctx, kind.objectType, id),
  };
}

export const tasks = handlers<Task, TaskCreate, TaskUpdate>({ objectType: 'task', read: taskOf, sent: taskSent });
export const calls = handlers<Call, CallCreate, CallUpdate>({ objectType: 'call', read: callOf, sent: callSent });
export const meetings = handlers<Meeting, MeetingCreate, MeetingUpdate>({
  objectType: 'meeting',
  read: meetingOf,
  sent: meetingSent,
});

/** The links an activity can have: any number of contacts, and at most one company, deal and lead. */
const maxLinks = {
  company: 1,
  deal: 1,
  lead: 1,
  user: 0,
  pipeline: 0,
  task: 0,
  call: 0,
  meeting: 0,
  note: 0,
  email: 0,
};

/** What every kind of activity supports in the same way. */
const shared = {
  modifiedSince: 'reliable',
  searchFields: [],
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  timePrecision: 'minute',
  maxLinks,
} as const;

const sharedFields = {
  // Pipedrive names an activity without a subject after its type.
  subject: { ...readWrite, clearable: false },
  body: readWrite,
  bodyHtml: unreadable,
  ownerId: { ...readWrite, clearable: false },
  links: { readable: true, writable: 'always', requiredOnCreate: true, clearable: false },
} as const;

/** What tasks support. Pipedrive has no priority or status beyond done. */
export const taskFeatures: FeatureOf<'task'> = {
  ...shared,
  fields: {
    ...sharedFields,
    due: { ...readWrite, clearable: false },
    done: { ...readWrite, clearable: false },
    priority: unreadable,
    taskStatus: unreadable,
    completedAt: readOnly,
  },
};

/** What calls support. Pipedrive keeps no direction, outcome or phone number of a call. */
export const callFeatures: FeatureOf<'call'> = {
  ...shared,
  fields: {
    ...sharedFields,
    at: { ...readWrite, requiredOnCreate: true, clearable: false },
    durationSeconds: readWrite,
    direction: unreadable,
    outcome: unreadable,
    phone: unreadable,
  },
};

/** What meetings support. */
export const meetingFeatures: FeatureOf<'meeting'> = {
  ...shared,
  fields: {
    ...sharedFields,
    startAt: { ...readWrite, requiredOnCreate: true, clearable: false },
    endAt: { ...readWrite, requiredOnCreate: true, clearable: false },
    allDay: { ...readWrite, requiredOnCreate: true, clearable: false },
    location: readWrite,
    attendees: { ...readWrite, requiredOnCreate: true, clearable: false },
  },
};
