// The note handlers. Notes are only in version 1, written from:
// https://developers.pipedrive.com/docs/api/v1/openapi.yaml (GET /notes: start, limit, sort "field_name_1 ASC",
// updated_since "RFC3339 format without fractional seconds"; POST /notes; GET, PUT, DELETE /notes/{id})
import type { ListQuery, Note, NoteCreate, NoteUpdate, ObjectCapabilities, Page, RemoteId } from 'gimble';
import { type CallContext, fail, type HttpRequest, type ObjectHandler, type Outcome } from 'gimble/connector';
import { v1 } from './api.js';
import { classify, messages } from './classify.js';
import { readWrite, unreadable } from './features.js';
import { noteOf, noteSent } from './map/note.js';
import { entry } from './map/record.js';
import { changedSince, numeric } from './records.js';
import { NotePage, type NotePagination, OneNote, type VendorNote } from './vendor/note.js';

const request = (ctx: CallContext, operation: string, path: string): HttpRequest => ({
  method: 'GET',
  url: v1(ctx.credentials, path),
  operation,
  retrySafe: true,
  auth: 'grant',
});

const active = (note: VendorNote) => note.active_flag !== false;

/** The query of a list: offset pages, oldest change first from the start of the second when asked for changes. */
function listQuery({ modifiedSince, cursor, pageSize }: ListQuery): Readonly<Record<string, string>> {
  return {
    start: cursor ?? '0',
    limit: String(pageSize ?? 100),
    sort: modifiedSince === undefined ? 'id ASC' : 'update_time ASC',
    ...(modifiedSince === undefined ? {} : { updated_since: `${modifiedSince.slice(0, 19)}Z` }),
  };
}

async function list(ctx: CallContext, query: ListQuery): Promise<Outcome<Page<Note>>> {
  if (query.cursor !== undefined && numeric.exec(query.cursor) === null) {
    return fail('validation_failed', 'This cursor did not come from this connection. Start the list without a cursor.');
  }
  const sent = { ...request(ctx, 'note.list', 'notes'), query: listQuery(query) };
  const got = await ctx.http.json(sent, NotePage, classify);
  if (!got.ok) return got;
  const { data, additional_data: more } = got.value.value;
  const items = (data ?? []).filter(active).map(noteOf).filter(changedSince(query.modifiedSince));
  return { ok: true, value: { items, ...entry('nextCursor', nextStart(more?.pagination)) } };
}

/** The start of the next page, given only when Pipedrive says there are more notes. */
function nextStart(pagination: NotePagination | null | undefined): string | undefined {
  const next = pagination?.more_items_in_collection === true ? pagination.next_start : undefined;
  return next === null || next === undefined ? undefined : String(next);
}

async function get(ctx: CallContext, id: RemoteId): Promise<Outcome<Note>> {
  if (numeric.exec(id) === null) return fail('not_found', messages[404]);
  const got = await ctx.http.json(request(ctx, 'note.get', `notes/${id}`), OneNote, classify);
  if (!got.ok) return got;
  const note = got.value.value.data;
  return active(note) ? { ok: true, value: noteOf(note) } : fail('not_found', messages[404]);
}

/** Sends a create or an update, and reads back the note Pipedrive returns. */
async function write(ctx: CallContext, sent: HttpRequest, changes: NoteCreate | NoteUpdate): Promise<Outcome<Note>> {
  const body = noteSent(changes);
  if (!body.ok) return body;
  const got = await ctx.http.json({ ...sent, body: { kind: 'json', value: body.value } }, OneNote, classify);
  return got.ok ? { ok: true, value: noteOf(got.value.value.data) } : got;
}

async function remove(ctx: CallContext, id: RemoteId): Promise<Outcome<void>> {
  if (numeric.exec(id) === null) return fail('not_found', messages[404]);
  const done = await ctx.http.text({ ...request(ctx, 'note.delete', `notes/${id}`), method: 'DELETE' }, classify);
  return done.ok ? { ok: true, value: undefined } : done;
}

export const notes: ObjectHandler<Note, NoteCreate, NoteUpdate> = {
  list,
  get: (ctx, id) => get(ctx, id),
  create: (ctx, changes) =>
    write(ctx, { ...request(ctx, 'note.create', 'notes'), method: 'POST', retrySafe: false }, changes),
  update: (ctx, id, { changes }) => {
    if (numeric.exec(id) === null) return Promise.resolve(fail('not_found', messages[404]));
    return write(ctx, { ...request(ctx, 'note.update', `notes/${id}`), method: 'PUT' }, changes);
  },
  delete: remove,
};

/** What notes support: HTML content, one author, and at most one contact, company, deal and lead. */
export const noteFeatures: Omit<ObjectCapabilities, 'operations'> = {
  // A note changed while a sync pages moves to the end, so the offset pages after it can skip one.
  modifiedSince: 'best_effort',
  searchFields: [],
  customFields: false,
  optimisticConcurrency: false,
  deletion: 'permanent',
  maxLinks: {
    contact: 1,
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
  },
  fields: {
    subject: unreadable,
    body: unreadable,
    bodyHtml: { ...readWrite, requiredOnCreate: true, clearable: false },
    ownerId: { ...readWrite, clearable: false },
    links: { readable: true, writable: 'create_only', requiredOnCreate: true, clearable: false },
  },
};
