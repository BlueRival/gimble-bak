// Zoho CRM events as unified meetings. Written from:
// https://www.zoho.com/crm/developer/docs/api/v8/insert-records.html (Event_Title, Start_DateTime and End_DateTime are
// mandatory; What_Id is an account or a deal, not a lead)
// https://www.zoho.com/crm/developer/docs/api/v8/COQL-Limitations.html (a query does not give Participants)
// https://www.zoho.com/crm/developer/docs/api/v8/get-records.html (GET /Events?ids=&fields=)
import type { ListQuery, Meeting, MeetingCreate, MeetingUpdate, Page } from '@gimble/server';
import type { CallContext, FeatureOf, ObjectHandler, Outcome } from '@gimble/server/connector';
import { readMaybe } from './coql.js';
import { deletedWindowDays, maxLinks, readWrite, unreadable } from './features.js';
import { linkColumns } from './map/activity.js';
import { changesTimes, meetingOf, meetingSent, type MeetingWrite } from './map/meeting.js';
import { recordHandlers, request } from './records.js';
import { type Row, Rows } from './vendor/record.js';

const handlers = recordHandlers<Meeting, MeetingWrite>({
  objectType: 'meeting',
  module: 'Events',
  read: meetingOf,
  sent: meetingSent,
  columns: linkColumns,
  complete: withParticipants,
});

/** The rows of a query with their participants, from one more request for the whole page. */
async function withParticipants(ctx: CallContext, page: Page<Row>): Promise<Outcome<Page<Row>>> {
  if (page.items.length === 0) return { ok: true, value: page };
  const query = { ids: page.items.map(({ id }) => id).join(','), fields: 'Participants', per_page: '200' };
  const got = await readMaybe(ctx, { ...request(ctx, 'meeting.list', 'Events'), query }, Rows);
  if (!got.ok) return got;
  const byId = new Map((got.value?.data ?? []).map((row) => [row.id, row['Participants'] ?? []]));
  return {
    ok: true,
    value: { ...page, items: page.items.map((row) => ({ ...row, Participants: byId.get(row.id) ?? [] })) },
  };
}

export const meetings = {
  list: (ctx: CallContext, query: ListQuery) => handlers.list(ctx, query),
  get: (ctx, id, { fields }) => handlers.get(ctx, id, fields),
  create: handlers.create,
  update: async (ctx, id, { changes, options }) => {
    const clear = options.clear ?? [];
    if (!changesTimes(changes)) return handlers.update(ctx, id, { changes, clear });
    const current = await handlers.get(ctx, id, []);
    return current.ok ? handlers.update(ctx, id, { changes: { ...changes, current: current.value }, clear }) : current;
  },
  delete: (ctx, id) => handlers.remove(ctx, id),
  listDeleted: handlers.listDeleted,
} satisfies ObjectHandler<Meeting, MeetingCreate, MeetingUpdate>;

const kept = { ...readWrite, clearable: false };
const required = { ...kept, requiredOnCreate: true };

export const meetingFeatures: FeatureOf<'meeting'> = {
  modifiedSince: 'reliable',
  searchFields: [],
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  deletedWindowDays,
  maxLinks: { ...maxLinks, lead: 0 },
  fields: {
    subject: required,
    body: readWrite,
    bodyHtml: unreadable,
    ownerId: kept,
    startAt: required,
    endAt: required,
    allDay: kept,
    location: readWrite,
    attendees: kept,
    links: required,
  },
};
