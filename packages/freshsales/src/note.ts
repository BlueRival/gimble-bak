// Notes. Written from these sections of https://developers.freshworks.com/crm/api/:
// #notes (create, update and delete; no address reads one, and no answer names its author or the record it is on)
import { type JsonObject, Note, type NoteCreate, type NoteUpdate } from '@gimble/server';
import type { CallContext, FeatureOf, HttpRequest, ObjectHandler, Outcome } from '@gimble/server/connector';
import { common, kept, maxLinks, unreadable } from './features.js';
import { linksSent } from './map/activity.js';
import { baseOf, entry, joinParts, text } from './map/record.js';
import { remove } from './records.js';
import { answerOf, notFound, request, sending } from './request.js';
import { numeric, oneOf, type Row } from './vendor/record.js';

const kind = { objectType: 'note', path: 'notes' } as const;

export const noteOf = (record: Row): Note =>
  Note.parse({
    ...baseOf(record, { definitions: [], settings: {} }),
    ...entry('body', text(record, 'description')),
    links: [],
  });

async function write(
  ctx: CallContext,
  changes: NoteUpdate,
  sent: (body: JsonObject) => HttpRequest,
): Promise<Outcome<Note>> {
  const body = joinParts([{ ok: true, value: entry('description', changes.body) }, linksSent(changes.links)]);
  if (!body.ok) return body;
  const got = await answerOf(ctx, sent({ note: body.value }), oneOf('note'));
  return got.ok ? { ok: true, value: noteOf(got.value.row) } : got;
}

export const notes = {
  create: (ctx, input) => write(ctx, input, (body) => sending(request(ctx, 'note.create', 'notes'), 'POST', body)),
  update: async (ctx, id, { changes }) => {
    if (!numeric.test(id)) return notFound();
    return write(ctx, changes, (body) => sending(request(ctx, 'note.update', `notes/${id}`), 'PUT', body));
  },
  delete: (ctx, id) => remove(ctx, kind, id),
} satisfies ObjectHandler<Note, NoteCreate, NoteUpdate>;

export const noteFeatures: FeatureOf<'note'> = {
  ...common,
  modifiedSince: 'none',
  deletion: 'permanent',
  searchFields: [],
  customFields: false,
  maxLinks,
  fields: {
    subject: unreadable,
    body: { ...kept, requiredOnCreate: true },
    bodyHtml: unreadable,
    ownerId: unreadable,
    links: { ...kept, readable: false, writable: 'create_only', requiredOnCreate: true },
  },
};
