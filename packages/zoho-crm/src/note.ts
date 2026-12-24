// Zoho CRM notes as unified notes. Written from:
// https://www.zoho.com/crm/developer/docs/api/v8/get-notes.html (GET /Notes with fields, page and per_page up to 200,
// for administrators only; GET /Notes/{id})
// https://www.zoho.com/crm/developer/docs/api/v8/create-notes.html (Parent_Id with the module and the id of the record;
// Note_Content is mandatory), update-notes.html (PUT /Notes/{id}) and delete-notes.html (DELETE /Notes/{id})
// Deleted notes are not listed, and the pages do not say that a deleted note can be brought back.
import type { ListQuery, Note, NoteCreate, NoteUpdate, Page, RemoteId } from '@gimble/server';
import {
  type CallContext,
  fail,
  type FeatureOf,
  type HttpRequest,
  type ObjectHandler,
  type Outcome,
} from '@gimble/server/connector';
import { classifyWrite, messages } from './classify.js';
import { readMaybe } from './coql.js';
import { maxLinks, readOnly, readWrite, unreadable } from './features.js';
import { noteOf, noteSent } from './map/note.js';
import { badPage, nextPage, pageNumber, request } from './records.js';
import { OneRow, Rows, Written, zohoId } from './vendor/record.js';

const fields = 'Note_Title,Note_Content,Owner,Parent_Id,Created_Time,Modified_Time';
const notFound = () => fail('not_found', messages.missing);

async function list(ctx: CallContext, { cursor = '1', pageSize = 200 }: ListQuery): Promise<Outcome<Page<Note>>> {
  if (!pageNumber.test(cursor)) return badPage();
  const query = { fields, page: cursor, per_page: String(pageSize) };
  const got = await readMaybe(ctx, { ...request(ctx, 'note.list', 'Notes'), query }, Rows);
  if (!got.ok) return got;
  if (got.value === undefined) return { ok: true, value: { items: [] } };
  return { ok: true, value: { items: got.value.data.map(noteOf), ...nextPage(cursor, got.value.info) } };
}

async function get(ctx: CallContext, id: RemoteId): Promise<Outcome<Note>> {
  if (!zohoId.test(id)) return notFound();
  const got = await readMaybe(ctx, { ...request(ctx, 'note.get', `Notes/${id}`), query: { fields } }, OneRow);
  if (!got.ok) return got;
  return got.value === undefined ? notFound() : { ok: true, value: noteOf(got.value.data[0]) };
}

interface Edit {
  readonly changes: NoteUpdate;
  readonly clear: readonly string[];
}

/** Creates or changes a note, then reads it back. */
async function write(ctx: CallContext, target: HttpRequest, { changes, clear }: Edit): Promise<Outcome<Note>> {
  const body = noteSent(changes, clear);
  if (!body.ok) return body;
  const sent: HttpRequest = { ...target, body: { kind: 'json', value: { data: [body.value] } } };
  const got = await ctx.http.json(sent, Written, classifyWrite);
  return got.ok ? get(ctx, got.value.value.data[0].details.id) : got;
}

export const notes = {
  list,
  get: (ctx: CallContext, id: RemoteId) => get(ctx, id),
  create: (ctx: CallContext, changes: NoteCreate) => {
    const target = { ...request(ctx, 'note.create', 'Notes'), method: 'POST', retrySafe: false } as const;
    return write(ctx, target, { changes, clear: [] });
  },
  update: async (ctx, id, { changes, options }) => {
    if (!zohoId.test(id)) return notFound();
    const target = { ...request(ctx, 'note.update', `Notes/${id}`), method: 'PUT' } as const;
    return write(ctx, target, { changes, clear: options.clear ?? [] });
  },
  delete: async (ctx, id) => {
    if (!zohoId.test(id)) return notFound();
    const done = await ctx.http.text(
      { ...request(ctx, 'note.delete', `Notes/${id}`), method: 'DELETE' },
      classifyWrite,
    );
    return done.ok ? { ok: true, value: undefined } : done;
  },
} satisfies ObjectHandler<Note, NoteCreate, NoteUpdate>;

/** What notes support. A note is on one record, which cannot change, and belongs to the user who made it. */
export const noteFeatures: FeatureOf<'note'> = {
  modifiedSince: 'none',
  searchFields: [],
  customFields: false,
  optimisticConcurrency: false,
  deletion: 'permanent',
  maxLinks,
  fields: {
    subject: readWrite,
    body: { ...readWrite, requiredOnCreate: true, clearable: false },
    bodyHtml: unreadable,
    ownerId: readOnly,
    links: { readable: true, writable: 'create_only', requiredOnCreate: true, clearable: false },
  },
};
