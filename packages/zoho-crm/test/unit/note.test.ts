import { NoteCreate, NoteUpdate, RemoteId } from '@gimble/server';
import { describe, expect, it } from 'vitest';
import { notes } from '../../src/note.js';
import { callContext, fakeHttp } from './http.js';

const id = RemoteId.parse('2423488000000496148');
const leadId = '2423488000000495872';
const note = {
  id,
  Note_Title: 'Follow up call',
  Note_Content: 'Asked for a quote',
  Owner: { id: '2423488000000483001', name: 'Ada Example' },
  Parent_Id: { module: { api_name: 'Leads', id: '1' }, name: 'Bo Example', id: leadId },
  Created_Time: '2026-01-05T10:00:00+01:00',
};
const lead = { objectType: 'lead', id: leadId };
const fields = 'Note_Title,Note_Content,Owner,Parent_Id,Created_Time,Modified_Time';

describe('notes', () => {
  it('lists notes by page, with the record each belongs to', async () => {
    const other = { ...note, id: '2423488000000496149', Parent_Id: { module: { api_name: 'Cases' }, id: '5' } };
    const { http, sent } = fakeHttp([{ data: [note, other], info: { more_records: true } }]);
    const got = await notes.list(callContext(http), { cursor: '2', pageSize: 50 });
    expect(sent[0]).toMatchObject({
      url: 'https://www.zohoapis.eu/crm/v8/Notes',
      query: { fields, page: '2', per_page: '50' },
    });
    expect(got).toMatchObject({
      ok: true,
      value: { items: [{ subject: 'Follow up call', body: 'Asked for a quote', links: [lead] }, {}], nextCursor: '3' },
    });
    expect(got.ok && got.value.items[1]?.links).toEqual([]);
  });

  it('creates a note on its record, then reads it back', async () => {
    const { http, sent } = fakeHttp([{ data: [{ details: { id } }] }, { data: [note] }]);
    const got = await notes.create(callContext(http), NoteCreate.parse({ body: 'Asked for a quote', links: [lead] }));
    expect(sent[0]?.body).toEqual({
      kind: 'json',
      value: {
        data: [{ Note_Content: 'Asked for a quote', Parent_Id: { module: { api_name: 'Leads' }, id: leadId } }],
      },
    });
    expect(got.ok && got.value.id).toBe(id);
  });

  it('empties the title of a note', async () => {
    const { http, sent } = fakeHttp([{ data: [{ details: { id } }] }, { data: [note] }]);
    await notes.update(callContext(http), id, { changes: NoteUpdate.parse({}), options: { clear: ['subject'] } });
    expect(sent[0]).toMatchObject({ method: 'PUT', body: { value: { data: [{ Note_Title: null }] } } });
  });

  it('refuses a note on two records', async () => {
    const { http, sent } = fakeHttp([]);
    const links = [lead, { objectType: 'contact', id: '5' }];
    const got = await notes.create(callContext(http), NoteCreate.parse({ body: 'x', links }));
    expect(got.ok ? 'ok' : got.error.code).toBe('validation_failed');
    expect(sent).toEqual([]);
  });
});
